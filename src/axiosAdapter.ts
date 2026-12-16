import axios, {
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import http from "node:http";
import { type Readable } from "node:stream";
import zlib from "node:zlib";

/**
 * VS Code's extension host installs `@vscode/proxy-agent`, which replaces
 * `http.request` / `https.request` globally. With the default
 * `http.proxySupport = "override"`, those patched entrypoints discard any
 * custom agent passed by the caller and resolve the proxy from VS Code's own
 * settings (usually `DIRECT`), so a `SocksProxyAgent` never gets used.
 *
 * The patch only replaces the module-level helper functions; the
 * `http.ClientRequest` class is untouched. This adapter builds requests from
 * `http.ClientRequest` directly, so our proxy agents actually take effect.
 * `secureEndpoint` tells the agent (socks/http-proxy) to perform the TLS
 * handshake for `https:` targets while the request line stays plain HTTP.
 */

export interface BypassAgents {
  httpAgent?: http.Agent;
  httpsAgent?: http.Agent;
}

interface RawResponse {
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  stream: Readable;
  location?: string;
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

function headersToObject(
  headers: InternalAxiosRequestConfig["headers"],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  const source =
    typeof (headers as { toJSON?: () => unknown }).toJSON === "function"
      ? (headers as { toJSON: () => unknown }).toJSON()
      : (headers as unknown);
  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    out[key] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  return out;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());
}

function decodeStream(stream: Readable, encoding?: string): Readable {
  const value = (encoding || "").toLowerCase();
  if (!value || value === "identity") return stream;
  if (value.includes("br")) return stream.pipe(zlib.createBrotliDecompress());
  if (value.includes("gzip")) return stream.pipe(zlib.createGunzip());
  if (value.includes("deflate")) return stream.pipe(zlib.createInflate());
  return stream;
}

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

function networkError(error: unknown, config: InternalAxiosRequestConfig): Error {
  const base = error instanceof Error ? error : new Error(String(error));
  const wrapped = base as Error & {
    config?: unknown;
    isAxiosError?: boolean;
    code?: string;
  };
  wrapped.config = config;
  wrapped.isAxiosError = true;
  return wrapped;
}

function timeoutError(config: InternalAxiosRequestConfig): Error {
  const error = new Error(`timeout of ${config.timeout}ms exceeded`) as Error & {
    config?: unknown;
    isAxiosError?: boolean;
    code?: string;
  };
  error.config = config;
  error.isAxiosError = true;
  error.code = "ECONNABORTED";
  return error;
}

function cancelledError(config: InternalAxiosRequestConfig): Error {
  const error = new Error("canceled") as Error & {
    config?: unknown;
    isAxiosError?: boolean;
    code?: string;
  };
  error.config = config;
  error.isAxiosError = true;
  error.code = "ERR_CANCELED";
  return error;
}

function writeBody(request: http.ClientRequest, body: unknown): void {
  if (body === undefined || body === null) {
    request.end();
    return;
  }
  if (typeof body === "string" || Buffer.isBuffer(body)) {
    request.end(body);
    return;
  }
  if (body instanceof ArrayBuffer) {
    request.end(Buffer.from(body));
    return;
  }
  if (typeof (body as Readable).pipe === "function") {
    (body as Readable).pipe(request);
    return;
  }
  request.end(Buffer.from(String(body)));
}

export function createBypassAdapter(agents: BypassAgents): AxiosAdapter {
  function pickAgent(secure: boolean): http.Agent | undefined {
    return secure
      ? (agents.httpsAgent ?? agents.httpAgent)
      : (agents.httpAgent ?? agents.httpsAgent);
  }

  function once(
    url: string,
    method: string,
    body: unknown,
    headers: Record<string, string>,
    config: InternalAxiosRequestConfig,
  ): Promise<RawResponse> {
    return new Promise<RawResponse>((resolve, reject) => {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        reject(new Error(`Unsupported protocol: ${parsed.protocol}`));
        return;
      }
      const secure = parsed.protocol === "https:";
      const agent = pickAgent(secure);
      const protocol = (agent as { protocol?: string } | undefined)?.protocol || "http:";
      const outgoing = { ...headers };
      if (!hasHeader(outgoing, "accept-encoding"))
        outgoing["accept-encoding"] = "gzip, deflate, br";
      if (!hasHeader(outgoing, "host")) {
        outgoing.host = parsed.host;
      }

      const options: http.RequestOptions & { secureEndpoint?: boolean; servername?: string } = {
        protocol,
        secureEndpoint: secure,
        host: parsed.hostname,
        hostname: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : secure ? 443 : 80,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        agent,
        servername: secure ? parsed.hostname : undefined,
        headers: outgoing,
      };

      const request = new http.ClientRequest(options, (response) => {
        resolve({
          status: response.statusCode || 0,
          statusText: response.statusMessage || "",
          headers: response.headers,
          stream: response,
          location: response.headers.location,
        });
      });

      if (config.timeout && config.timeout > 0) {
        request.setTimeout(config.timeout, () => {
          request.destroy(timeoutError(config));
        });
      }

      const signal = config.signal as AbortSignal | undefined;
      if (signal) {
        if (signal.aborted) {
          request.destroy(cancelledError(config));
        } else {
          const onAbort = () => request.destroy(cancelledError(config));
          signal.addEventListener("abort", onAbort, { once: true });
          request.once("close", () => signal.removeEventListener("abort", onAbort));
        }
      }

      request.on("error", (error) => reject(networkError(error, config)));
      writeBody(request, body);
    });
  }

  return async function adapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    let url = axios.getUri(config);
    let method = (config.method || "get").toUpperCase();
    let body = config.data as unknown;
    const headers = headersToObject(config.headers);
    const maxRedirects = config.maxRedirects ?? 5;
    let redirects = 0;

    for (;;) {
      const raw = await once(url, method, body, headers, config);
      if (REDIRECT_STATUS.has(raw.status) && raw.location && redirects < maxRedirects) {
        redirects += 1;
        raw.stream.resume();
        url = new URL(raw.location, url).toString();
        if (
          raw.status === 303 ||
          ((raw.status === 301 || raw.status === 302) && method !== "GET" && method !== "HEAD")
        ) {
          method = "GET";
          body = undefined;
          for (const key of Object.keys(headers)) {
            if (/^(content-length|content-type)$/i.test(key)) delete headers[key];
          }
        }
        for (const key of Object.keys(headers)) {
          if (/^host$/i.test(key)) delete headers[key];
        }
        continue;
      }
      return finalize(raw, config);
    }
  };
}

async function finalize(
  raw: RawResponse,
  config: InternalAxiosRequestConfig,
): Promise<AxiosResponse> {
  const validateStatus =
    config.validateStatus || ((status: number) => status >= 200 && status < 300);
  const ok = validateStatus(raw.status);
  const decompress = config.decompress !== false;

  if (config.responseType === "stream") {
    if (!ok) {
      const text = decompress
        ? (
            await collect(decodeStream(raw.stream, raw.headers["content-encoding"] as string))
          ).toString("utf8")
        : (await collect(raw.stream)).toString("utf8");
      throw buildStatusError(raw, config, text);
    }
    return {
      data: decompress
        ? decodeStream(raw.stream, raw.headers["content-encoding"] as string)
        : raw.stream,
      status: raw.status,
      statusText: raw.statusText,
      headers: raw.headers,
      config,
      request: undefined,
    } as AxiosResponse;
  }

  const source = decompress
    ? decodeStream(raw.stream, raw.headers["content-encoding"] as string)
    : raw.stream;
  const buffer = await collect(source);
  const text = buffer.toString("utf8");

  let data: unknown;
  if (config.responseType === "arraybuffer") {
    data = buffer;
  } else if (config.responseType === "text") {
    data = text;
  } else {
    data = parseJson(text);
  }

  if (!ok) {
    throw buildStatusError(raw, config, typeof data === "string" ? data : text, data);
  }

  return {
    data,
    status: raw.status,
    statusText: raw.statusText,
    headers: raw.headers,
    config,
    request: undefined,
  } as AxiosResponse;
}

function parseJson(text: string): unknown {
  if (!text) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function buildStatusError(
  raw: RawResponse,
  config: InternalAxiosRequestConfig,
  text: string,
  parsed?: unknown,
): Error {
  const data = parsed !== undefined ? parsed : parseJson(text);
  const error = new Error(`Request failed with status code ${raw.status}`) as Error & {
    config?: unknown;
    isAxiosError?: boolean;
    code?: string;
    response?: unknown;
  };
  error.config = config;
  error.isAxiosError = true;
  error.code = raw.status === 401 ? "ERR_BAD_REQUEST" : undefined;
  error.response = {
    data,
    status: raw.status,
    statusText: raw.statusText,
    headers: raw.headers,
    config,
  };
  return error;
}
