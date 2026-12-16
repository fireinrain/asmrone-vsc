import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getMacSystemProxy, type MacProxySettings } from "mac-system-proxy";
import { errorMessage, log, logError, normalizeProxy } from "./logger";

interface ResolvedProxyEntry {
  kind?: "direct" | "http" | "https" | "socks" | string;
  host?: string;
}

interface OsProxyResolverModule {
  resolveProxy(url: string): Promise<ResolvedProxyEntry[]>;
}

let osProxyModule: OsProxyResolverModule | null | undefined;

/**
 * Load `@vscode/os-proxy-resolver` lazily. It is a native Node-API addon, so a
 * missing binary (unsupported platform / older VS Code) must not break startup;
 * in that case the built-in platform detectors below are used instead.
 */
function loadOsProxyResolver(): OsProxyResolverModule | undefined {
  if (osProxyModule !== undefined) return osProxyModule || undefined;
  try {
    // Keep this a runtime require: esbuild marks the package external.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    osProxyModule = require("@vscode/os-proxy-resolver") as OsProxyResolverModule;
    return osProxyModule;
  } catch (error) {
    osProxyModule = null;
    log(`@vscode/os-proxy-resolver 不可用，使用内置系统代理探测：${errorMessage(error)}`);
    return undefined;
  }
}

/**
 * Resolve the OS proxy (including PAC/WPAD) through the VSCode-maintained
 * resolver. Returns `undefined` when the addon is unavailable so callers can
 * fall back to the legacy detectors.
 */
async function libraryCandidates(
  targetUrl: string,
): Promise<SystemProxyCandidate[] | undefined> {
  const module = loadOsProxyResolver();
  if (!module) return undefined;
  try {
    const entries = await module.resolveProxy(targetUrl);
    if (!Array.isArray(entries)) return undefined;
    const list: SystemProxyCandidate[] = [];
    for (const entry of entries) {
      if (!entry || entry.kind === "direct" || !entry.host) continue;
      const socks = entry.kind === "socks";
      const url = `${socks ? "socks5h" : "http"}://${entry.host}`;
      push(list, url, `系统代理（${socks ? "SOCKS" : "HTTP"}，os-proxy-resolver）`);
    }
    return list;
  } catch (error) {
    logError("@vscode/os-proxy-resolver 解析系统代理失败，回退到内置探测", error);
    return undefined;
  }
}

const execFileAsync = promisify(execFile);

export interface SystemProxyCandidate {
  /** Normalized proxy URL, ready for the proxy agents. */
  url: string;
  /** Where the setting came from, used in logs and the settings UI. */
  origin: string;
}

interface CacheEntry {
  list: SystemProxyCandidate[];
  at: number;
}

const CACHE_TTL = 15_000;
let cache: CacheEntry | undefined;

function push(
  list: SystemProxyCandidate[],
  url: string | undefined | null,
  origin: string,
): void {
  if (!url) return;
  const normalized = normalizeProxy(url);
  if (!normalized) return;
  if (list.some((entry) => entry.url === normalized)) return;
  list.push({ url: normalized, origin });
}

function envCandidates(): SystemProxyCandidate[] {
  const list: SystemProxyCandidate[] = [];
  push(list, process.env.HTTPS_PROXY || process.env.https_proxy, "环境变量 HTTPS_PROXY");
  push(list, process.env.HTTP_PROXY || process.env.http_proxy, "环境变量 HTTP_PROXY");
  push(list, process.env.ALL_PROXY || process.env.all_proxy, "环境变量 ALL_PROXY");
  return list;
}

function macUrl(
  settings: MacProxySettings,
  kind: "HTTP" | "HTTPS" | "SOCKS",
): string | undefined {
  if (kind === "HTTP") {
    if (settings.HTTPEnable !== "1" || !settings.HTTPProxy || !settings.HTTPPort)
      return undefined;
    return `http://${settings.HTTPProxy}:${settings.HTTPPort}`;
  }
  if (kind === "HTTPS") {
    if (settings.HTTPSEnable !== "1" || !settings.HTTPSProxy || !settings.HTTPSPort)
      return undefined;
    // macOS stores the address of the HTTPS proxy; the hop itself is normally
    // plain HTTP CONNECT, so `http://` is the correct URL for the agent.
    return `http://${settings.HTTPSProxy}:${settings.HTTPSPort}`;
  }
  if (settings.SOCKSEnable !== "1" || !settings.SOCKSProxy || !settings.SOCKSPort)
    return undefined;
  return `socks5h://${settings.SOCKSProxy}:${settings.SOCKSPort}`;
}

async function macCandidates(): Promise<SystemProxyCandidate[]> {
  const settings = await getMacSystemProxy();
  const list: SystemProxyCandidate[] = [];
  push(list, macUrl(settings, "HTTP"), "macOS 系统设置（HTTP）");
  push(list, macUrl(settings, "HTTPS"), "macOS 系统设置（HTTPS）");
  push(list, macUrl(settings, "SOCKS"), "macOS 系统设置（SOCKS）");
  if (
    list.length === 0 &&
    settings.ProxyAutoConfigEnable === "1" &&
    settings.ProxyAutoConfigURLString
  ) {
    log(
      `检测到 macOS 自动代理配置（PAC）：${settings.ProxyAutoConfigURLString}。` +
        "暂不支持解析 PAC，将回退到自定义代理或直连。",
    );
  }
  return list;
}

function parseWindowsValues(stdout: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*(\S+)\s+(REG_[A-Z_]+)\s+(.*?)\s*$/.exec(line);
    if (!match) continue;
    values.set(match[1], match[3]);
  }
  return values;
}

function windowsProxyUrl(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  if (value.includes("=")) {
    const parts = new Map<string, string>();
    for (const pair of value.split(";")) {
      const index = pair.indexOf("=");
      if (index <= 0) continue;
      parts.set(pair.slice(0, index).trim().toLowerCase(), pair.slice(index + 1).trim());
    }
    const http = parts.get("http");
    if (http) return `http://${http}`;
    const https = parts.get("https");
    if (https) return `http://${https}`;
    const socks = parts.get("socks");
    if (socks) return `socks5h://${socks}`;
    return undefined;
  }
  return `http://${value}`;
}

async function windowsCandidates(): Promise<SystemProxyCandidate[]> {
  const { stdout } = await execFileAsync(
    "reg",
    ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"],
    { windowsHide: true, timeout: 4000 },
  );
  const values = parseWindowsValues(stdout);
  const enabled = /^(0x)?1$/i.test(values.get("ProxyEnable") || "");
  const server = values.get("ProxyServer");
  const pac = values.get("AutoConfigURL");
  const list: SystemProxyCandidate[] = [];
  if (enabled && server) {
    push(list, windowsProxyUrl(server), "Windows 系统代理");
  }
  if (list.length === 0 && pac) {
    log(
      `检测到 Windows 自动代理配置（PAC）：${pac}。暂不支持解析 PAC，将回退到自定义代理或直连。`,
    );
  }
  return list;
}

async function gsettingsGet(schema: string, key: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync("gsettings", ["get", schema, key], {
      timeout: 3000,
    });
    return stdout.trim().replace(/^'(.*)'$/, "$1");
  } catch {
    return undefined;
  }
}

async function linuxCandidates(): Promise<SystemProxyCandidate[]> {
  const list: SystemProxyCandidate[] = [];
  const mode = await gsettingsGet("org.gnome.system.proxy", "mode");
  if (mode === "manual") {
    const parts = await Promise.all([
      gsettingsGet("org.gnome.system.proxy.http", "host"),
      gsettingsGet("org.gnome.system.proxy.http", "port"),
      gsettingsGet("org.gnome.system.proxy.https", "host"),
      gsettingsGet("org.gnome.system.proxy.https", "port"),
      gsettingsGet("org.gnome.system.proxy.socks", "host"),
      gsettingsGet("org.gnome.system.proxy.socks", "port"),
    ]);
    const [httpHost, httpPort, httpsHost, httpsPort, socksHost, socksPort] = parts;
    if (httpHost && httpPort && Number(httpPort) > 0) {
      push(list, `http://${httpHost}:${httpPort}`, "GNOME 系统代理（HTTP）");
    }
    if (httpsHost && httpsPort && Number(httpsPort) > 0) {
      push(list, `http://${httpsHost}:${httpsPort}`, "GNOME 系统代理（HTTPS）");
    }
    if (socksHost && socksPort && Number(socksPort) > 0) {
      push(list, `socks5h://${socksHost}:${socksPort}`, "GNOME 系统代理（SOCKS）");
    }
  }
  return list;
}

/**
 * Detect proxy servers configured by the OS or the process environment.
 *
 * When `@vscode/os-proxy-resolver` is available it handles environment
 * variables, static OS settings, PAC and WPAD on every platform. Otherwise the
 * built-in fallback is used: macOS `scutil --proxy`, the Windows Internet
 * Settings registry key and GNOME `gsettings` (PAC is logged but not
 * evaluated).
 */
export async function detectSystemProxies(
  force = false,
  targetUrl = "https://asmr.one/",
): Promise<SystemProxyCandidate[]> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL) {
    return cache.list;
  }
  let list: SystemProxyCandidate[] | undefined;
  try {
    list = await libraryCandidates(targetUrl);
  } catch (error) {
    logError("系统代理库探测失败", error);
  }
  if (list === undefined) {
    list = [];
    // The process environment is the most explicit signal, so probe it first.
    list.push(...envCandidates());
    try {
      if (process.platform === "darwin") {
        list.push(...(await macCandidates()));
      } else if (process.platform === "win32") {
        list.push(...(await windowsCandidates()));
      } else {
        list.push(...(await linuxCandidates()));
      }
    } catch (error) {
      logError("检测系统代理失败", error);
    }
  }
  // De-duplicate: different sources may point at the same server.
  const unique: SystemProxyCandidate[] = [];
  for (const entry of list) {
    if (!unique.some((item) => item.url === entry.url)) unique.push(entry);
  }
  cache = { list: unique, at: Date.now() };
  return unique;
}
