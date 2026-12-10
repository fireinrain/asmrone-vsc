import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from "axios";
import { HttpProxyAgent } from "http-proxy-agent";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import type { Agent } from "node:http";
import { createBypassAdapter } from "./axiosAdapter";
import { errorMessage, normalizeProxy } from "./logger";

export interface ProxyAgentPair {
  httpAgent?: Agent;
  httpsAgent?: Agent;
}

const agentCache = new Map<string, ProxyAgentPair>();

/** A realistic desktop Chrome User-Agent for the current platform. */
export const BROWSER_USER_AGENT = (() => {
  const chrome = "Chrome/134.0.0.0";
  if (process.platform === "win32") {
    return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`;
  }
  if (process.platform === "linux") {
    return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`;
  }
  return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`;
})();

function isSocksProxy(proxy: URL): boolean {
  return proxy.protocol === "socks:" || proxy.protocol === "socks4:" ||
    proxy.protocol === "socks4a:" || proxy.protocol === "socks5:" ||
    proxy.protocol === "socks5h:";
}

export function createProxyAgents(proxyInput: string): ProxyAgentPair {
  const proxy = normalizeProxy(proxyInput);
  if (!proxy) return {};
  const cached = agentCache.get(proxy);
  if (cached) return cached;

  const parsed = new URL(proxy);
  let pair: ProxyAgentPair;
  if (isSocksProxy(parsed)) {
    const agent = new SocksProxyAgent(proxy) as unknown as Agent;
    pair = { httpAgent: agent, httpsAgent: agent };
  } else {
    // HttpProxyAgent also supports TLS proxies (`https://`).
    pair = {
      httpAgent: new HttpProxyAgent(proxy) as unknown as Agent,
      httpsAgent: new HttpsProxyAgent(proxy) as unknown as Agent,
    };
  }
  agentCache.set(proxy, pair);
  return pair;
}

export function createAxios(proxy: string, timeout: number): AxiosInstance {
  const base = {
    timeout,
    proxy: false as const,
    maxRedirects: 5,
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      "Accept-Language": "zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.6",
    },
    validateStatus: (status: number) => status >= 200 && status < 400,
  };
  const normalized = normalizeProxy(proxy);
  if (!normalized) {
    // No extension proxy configured: use axios' native adapter so VS Code's
    // own patched networking (system / http.proxy settings) still applies.
    return axios.create(base);
  }
  const agents = createProxyAgents(normalized);
  return axios.create({
    ...base,
    // Bypass the patched http.request/https.request so our agent is honored.
    adapter: createBypassAdapter(agents),
  });
}

export interface ProxyProbeResult {
  ok: boolean;
  latency: number;
  status?: number;
  error?: string;
}

/**
 * Probe a proxy by requesting `url` through it. Any server response below 500
 * counts as success: even a 401/403 proves that the proxy can reach the host.
 * An empty proxy string probes the direct / VS Code-managed connection.
 */
export async function probeProxy(
  proxy: string,
  url: string,
  timeout: number,
): Promise<ProxyProbeResult> {
  const started = Date.now();
  try {
    const client = createAxios(proxy, timeout);
    const response = await client.request({
      method: "GET",
      url,
      responseType: "text",
      headers: { "Cache-Control": "no-cache" },
      validateStatus: (status) => status > 0,
    });
    const status = response.status;
    return {
      ok: status < 500,
      latency: Date.now() - started,
      status,
      error: status < 500 ? undefined : `HTTP ${status}`,
    };
  } catch (error) {
    return {
      ok: false,
      latency: Date.now() - started,
      error: errorMessage(error),
    };
  }
}

export async function requestJson<T>(
  client: AxiosInstance,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  options: {
    params?: Record<string, string | number | boolean | undefined>;
    data?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const config: AxiosRequestConfig = {
    method,
    url,
    params: options.params,
    data: options.data,
    headers: options.headers,
    signal: options.signal,
    responseType: "json",
  };
  const response: AxiosResponse<T> = await client.request<T>(config);
  return response.data;
}

export async function requestBuffer(
  client: AxiosInstance,
  url: string,
  options: {
    params?: Record<string, string | number | boolean | undefined>;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<{ data: Buffer; contentType?: string; status: number; headers: Record<string, unknown> }> {
  const response = await client.request<ArrayBuffer>({
    method: "GET",
    url,
    params: options.params,
    headers: options.headers,
    signal: options.signal,
    responseType: "arraybuffer",
  });
  return {
    data: Buffer.from(response.data),
    contentType: String(response.headers["content-type"] || ""),
    status: response.status,
    headers: response.headers as Record<string, unknown>,
  };
}

export function isSafeRemoteUrl(input: string): boolean {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") {
    return false;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) {
    return false;
  }
  return true;
}
