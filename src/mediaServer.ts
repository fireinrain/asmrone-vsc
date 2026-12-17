import crypto from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { promises as fsp } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Readable } from "node:stream";
import type { AxiosResponse } from "axios";
import type { AppSettings } from "../shared/protocol";
import { BROWSER_USER_AGENT, createAxios, isSafeRemoteUrl, requestBuffer } from "./http";
import { log, logError } from "./logger";
import type { MediaCache } from "./mediaCache";

const MEDIA_HOST_SUFFIXES = [
  "asmr.one",
  "asmr-200.com",
  "asmr-300.com",
  "asmr-400.com",
  "kiko-play-niptan.one",
];

const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".wav",
  ".flac",
  ".ogg",
  ".m4a",
  ".opus",
  ".aac",
  ".wma",
]);

const LOCAL_CONTENT_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".opus": "audio/opus",
  ".aac": "audio/aac",
  ".wma": "audio/x-ms-wma",
  ".vtt": "text/vtt; charset=utf-8",
  ".srt": "application/x-subrip; charset=utf-8",
  ".lrc": "text/plain; charset=utf-8",
  ".ass": "text/plain; charset=utf-8",
  ".ssa": "text/plain; charset=utf-8",
  ".sub": "text/plain; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

interface CachedImage {
  data: Buffer;
  contentType: string;
  at: number;
}

export class MediaServer {
  private server?: http.Server;
  private port = 0;
  private readonly token = crypto.randomBytes(24).toString("hex");
  private readonly images = new Map<string, CachedImage>();
  private readonly maxImages = 140;

  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly getApiToken: () => string | undefined,
    private readonly getProxy?: () => string,
    private readonly getDownloadDir?: () => string,
    private readonly cache?: MediaCache,
    private readonly getBackgroundImage?: () => string,
    private readonly getBuiltinDir?: () => string,
  ) {}

  private proxy(): string {
    return this.getProxy ? this.getProxy() : this.getSettings().proxy;
  }

  get baseUrl(): string {
    return this.port ? `http://127.0.0.1:${this.port}` : "";
  }

  get sessionToken(): string {
    return this.token;
  }

  async start(): Promise<void> {
    if (this.server) return;
    const server = http.createServer((request, response) => {
      void this.handle(request, response).catch((error) => {
        logError("本地媒体服务请求失败", error);
        if (!response.headersSent) {
          response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
        }
        response.end("media proxy error");
      });
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address() as AddressInfo | null;
        this.port = address?.port || 0;
        resolve();
      });
    });
    log(`本地媒体代理已启动：${this.baseUrl}`);
  }

  stop(): void {
    this.server?.close();
    this.server = undefined;
    this.port = 0;
    this.images.clear();
  }

  streamUrl(remoteUrl: string): string {
    if (!remoteUrl) return "";
    return `${this.baseUrl}/stream?token=${this.token}&u=${encodeURIComponent(remoteUrl)}`;
  }

  imageUrl(remoteUrl: string): string {
    if (!remoteUrl) return "";
    return `${this.baseUrl}/image?token=${this.token}&u=${encodeURIComponent(remoteUrl)}`;
  }

  /** Serves a file from the download directory to the webview. */
  localUrl(filePath: string): string {
    if (!filePath) return "";
    return `${this.baseUrl}/local?token=${this.token}&p=${encodeURIComponent(filePath)}`;
  }

  /** URL of the configured player background image (no arbitrary path). */
  backgroundUrl(name?: string, versionSource = ""): string {
    if (name) {
      return `${this.baseUrl}/background?token=${this.token}&name=${encodeURIComponent(name)}`;
    }
    // Include the image identity: the webview keeps the previous picture when
    // the URL does not change, even though the setting did. The caller passes
    // it in so this never re-enters the settings resolver.
    const version = versionSource
      ? `&v=${crypto.createHash("sha1").update(versionSource).digest("hex").slice(0, 10)}`
      : "";
    return `${this.baseUrl}/background?token=${this.token}${version}`;
  }

  private trustedHost(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    const apiHost = (() => {
      try {
        return new URL(this.getSettings().apiBaseUrl).hostname.toLowerCase();
      } catch {
        return "";
      }
    })();
    if (apiHost && (host === apiHost || host.endsWith(`.${apiHost}`))) return true;
    return MEDIA_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  }

  private setCors(response: http.ServerResponse): void {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    response.setHeader(
      "Access-Control-Allow-Headers",
      "Range, If-Range, If-None-Match, If-Modified-Since, Content-Type",
    );
    response.setHeader(
      "Access-Control-Expose-Headers",
      "Content-Length, Content-Range, Accept-Ranges",
    );
    response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  }

  private async handle(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> {
    this.setCors(response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    const url = new URL(request.url || "/", this.baseUrl || "http://127.0.0.1");
    if (url.pathname === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true, version: 1 }));
      return;
    }
    if (url.searchParams.get("token") !== this.token) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("forbidden");
      return;
    }
    if (url.pathname === "/local") {
      await this.serveLocal(request, response, url.searchParams.get("p") || "");
      return;
    }
    if (url.pathname === "/background") {
      const name = url.searchParams.get("name");
      if (name) {
        const dir = this.getBuiltinDir?.() || "";
        const safe = path.basename(name);
        if (!dir || safe !== name) {
          response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("forbidden path");
          return;
        }
        await this.serveFile(request, response, path.join(dir, safe));
        return;
      }
      const file = this.getBackgroundImage?.() || "";
      if (!file) {
        response.writeHead(404);
        response.end("not found");
        return;
      }
      await this.serveFile(request, response, file);
      return;
    }
    const target = url.searchParams.get("u");
    if (!target) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("missing url");
      return;
    }
    if (!isSafeRemoteUrl(target)) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("invalid url");
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(target);
    } catch {
      response.writeHead(400);
      response.end("invalid url");
      return;
    }
    if (!this.trustedHost(parsed)) {
      logError(`拒绝代理未知域名：${parsed.hostname}`);
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("untrusted host");
      return;
    }

    if (url.pathname === "/stream") {
      await this.proxyStream(request, response, target, Boolean(this.cache));
      return;
    }
    if (url.pathname === "/image") {
      await this.proxyImage(request, response, target);
      return;
    }
    response.writeHead(404);
    response.end("not found");
  }

  private async serveLocal(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    filePath: string,
  ): Promise<void> {
    const root = path.resolve(this.getDownloadDir?.() || "");
    const resolved = path.resolve(filePath || "/");
    const relative = root ? path.relative(root, resolved) : "";
    if (!root || !relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("forbidden path");
      return;
    }
    await this.serveFile(request, response, resolved);
  }

  /** Streams a file from disk with Range support and an extension-based type. */
  private async serveFile(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    filePath: string,
  ): Promise<void> {
    const contentType = LOCAL_CONTENT_TYPES[path.extname(filePath).toLowerCase()];
    if (!contentType) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("unsupported file type");
      return;
    }
    let size: number;
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) throw new Error("not a file");
      size = stat.size;
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("not found");
      return;
    }

    const baseHeaders: http.OutgoingHttpHeaders = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
    };
    const range = typeof request.headers.range === "string" ? request.headers.range : "";
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    let start = 0;
    let end = size - 1;
    let status = 200;
    if (match && (match[1] || match[2])) {
      if (match[1]) {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : size - 1;
      } else {
        const suffix = Number(match[2]);
        start = Math.max(0, size - suffix);
      }
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        response.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${size}` });
        response.end();
        return;
      }
      status = 206;
      baseHeaders["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    baseHeaders["Content-Length"] = end - start + 1;
    response.writeHead(status, baseHeaders);
    if (request.method === "HEAD" || size === 0) {
      response.end();
      return;
    }
    const stream = createReadStream(filePath, { start, end });
    stream.on("error", (error) => {
      logError("本地媒体读取失败", error);
      response.destroy(error);
    });
    stream.pipe(response);
  }

  private async proxyImage(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    target: string,
  ): Promise<void> {
    const cached = this.images.get(target);
    if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
      // Refresh recency so the eviction below behaves as LRU.
      this.images.delete(target);
      cached.at = Date.now();
      this.images.set(target, cached);
      response.writeHead(200, {
        "Content-Type": cached.contentType,
        "Content-Length": cached.data.byteLength,
        "Cache-Control": "public, max-age=3600",
        "Access-Control-Allow-Origin": "*",
      });
      response.end(request.method === "HEAD" ? undefined : cached.data);
      return;
    }
    const settings = this.getSettings();
    const client = createAxios(this.proxy(), Math.min(settings.requestTimeout, 20000));
    const headers: Record<string, string> = {
      "User-Agent": BROWSER_USER_AGENT,
      Referer: "https://asmr.one/",
      Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    };
    const token = this.getApiToken();
    if (token && /asmr/i.test(new URL(target).hostname)) {
      headers.Authorization = `Bearer ${token}`;
    }
    const result = await requestBuffer(client, target, { headers });
    const contentType = result.contentType || "image/jpeg";
    this.images.set(target, { data: result.data, contentType, at: Date.now() });
    while (this.images.size > this.maxImages) {
      const oldest = this.images.keys().next().value as string | undefined;
      if (!oldest) break;
      this.images.delete(oldest);
    }
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": result.data.byteLength,
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(request.method === "HEAD" ? undefined : result.data);
  }

  private async proxyStream(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    target: string,
    cacheable = false,
  ): Promise<void> {
    const settings = this.getSettings();
    const cache = cacheable ? this.cache : undefined;
    if (cache) {
      const cached = await cache.lookup(target);
      if (cached) {
        await this.serveFile(request, response, cached);
        return;
      }
    }
    const client = createAxios(this.proxy(), settings.requestTimeout);
    const abort = new AbortController();
    let cacheOut: ReturnType<typeof createWriteStream> | undefined;
    let cachePart = "";
    response.on("close", () => {
      if (response.writableFinished) return;
      abort.abort();
      cacheOut?.destroy();
      if (cachePart) void fsp.rm(cachePart, { force: true });
    });
    const forwarded: Record<string, string> = {
      "User-Agent": BROWSER_USER_AGENT,
      Referer: "https://asmr.one/",
      Accept: "*/*",
      "Accept-Encoding": "identity",
    };
    for (const header of ["range", "if-range", "if-none-match", "if-modified-since"]) {
      const value = request.headers[header];
      if (typeof value === "string" && value) {
        forwarded[
          header.replace(/(^|-)([a-z])/g, (_, p: string, c: string) => `${p}${c.toUpperCase()}`)
        ] = value;
      }
    }
    const token = this.getApiToken();
    if (token && /asmr-200\.com$/i.test(new URL(target).hostname)) {
      forwarded.Authorization = `Bearer ${token}`;
    }
    const method = request.method === "HEAD" ? "HEAD" : "GET";
    try {
      let upstream: AxiosResponse<Readable> | undefined;
      let lastError: unknown;
      // Retry once when the upstream connection fails before any bytes reach
      // the client; the browser will also retry Range requests on its own.
      for (let attempt = 0; attempt < 2 && !upstream; attempt += 1) {
        try {
          upstream = await client.request<Readable>({
            method,
            url: target,
            responseType: "stream",
            decompress: false,
            signal: abort.signal,
            headers: forwarded,
            validateStatus: (status) =>
              (status >= 200 && status < 300) ||
              status === 206 ||
              status === 304 ||
              status === 416,
          });
        } catch (error) {
          if (abort.signal.aborted) return;
          lastError = error;
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        }
      }
      if (!upstream) throw lastError ?? new Error("upstream unavailable");
      const headers = upstream.headers as Record<string, string | string[] | undefined>;
      if (upstream.status === 304 || upstream.status === 416) {
        response.writeHead(upstream.status, filterResponseHeaders(headers));
        response.end();
        upstream.data.destroy();
        return;
      }
      const outHeaders = filterResponseHeaders(headers);
      outHeaders["Access-Control-Allow-Origin"] = "*";
      outHeaders["Cross-Origin-Resource-Policy"] = "cross-origin";
      response.writeHead(upstream.status, outHeaders);
      if (method === "HEAD") {
        response.end();
        upstream.data.destroy();
        return;
      }
      upstream.data.on("error", (error) => {
        logError("媒体流读取失败", error);
        response.destroy(error as Error);
      });
      const ext = (() => {
        try {
          return path.extname(new URL(target).pathname).toLowerCase();
        } catch {
          return "";
        }
      })();
      const contentLength = Number(headers["content-length"] || 0);
      const contentRange = String(headers["content-range"] || "");
      let totalBytes = 0;
      if (upstream.status === 200 && contentLength > 0) {
        totalBytes = contentLength;
      } else {
        const rangeMatch = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange);
        if (
          rangeMatch &&
          Number(rangeMatch[1]) === 0 &&
          Number(rangeMatch[2]) === Number(rangeMatch[3]) - 1
        ) {
          totalBytes = Number(rangeMatch[3]);
        }
      }
      if (cache && AUDIO_EXTENSIONS.has(ext) && totalBytes > 0 && method === "GET") {
        // Fill the cache while the first play streams: the file is only
        // committed once the complete representation has been received.
        cachePart = cache.partPath(target, ext);
        await fsp.mkdir(path.dirname(cachePart), { recursive: true }).catch(() => {});
        cacheOut = createWriteStream(cachePart);
        let written = 0;
        cacheOut.on("error", () => {
          cacheOut = undefined;
          void fsp.rm(cachePart, { force: true });
        });
        upstream.data.on("data", (chunk: Buffer) => {
          if (!cacheOut) return;
          written += chunk.length;
          if (!cacheOut.write(chunk)) {
            upstream.data.pause();
            cacheOut.once("drain", () => upstream.data.resume());
          }
        });
        upstream.data.on("end", () => {
          const out = cacheOut;
          cacheOut = undefined;
          if (!out) return;
          out.end(() => {
            if (written === totalBytes) void cache.commit(target, ext, cachePart);
            else void fsp.rm(cachePart, { force: true });
          });
        });
      }
      upstream.data.pipe(response);
    } catch (error) {
      const maybe = error as {
        response?: { status?: number };
        message?: string;
        code?: string;
      };
      if (abort.signal.aborted) return;
      const status = maybe.response?.status;
      logError(`媒体代理失败 ${target}: ${maybe.message || maybe.code || "unknown"}`);
      if (!response.headersSent) {
        response.writeHead(status && status >= 400 ? status : 502, {
          "Content-Type": "text/plain; charset=utf-8",
        });
      }
      response.end("upstream error");
    }
  }
}

function filterResponseHeaders(
  headers: Record<string, string | string[] | undefined>,
): http.OutgoingHttpHeaders {
  const allowed = [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "etag",
    "last-modified",
    "cache-control",
    "content-disposition",
  ];
  const result: http.OutgoingHttpHeaders = {};
  for (const key of allowed) {
    const value = headers[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}
