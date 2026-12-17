import * as vscode from "vscode";
import { resolveApiBase } from "./apiMirrors";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  LANGUAGE_NAMES,
  THEME_NAMES,
  type ApiMirrorId,
  normalizeProxyMode,
  type Language,
  type ThemeName,
} from "../shared/protocol";

const SECTION = "asmrOne";

let channel: vscode.OutputChannel | undefined;

export function output(): vscode.OutputChannel {
  if (!channel) channel = vscode.window.createOutputChannel("ASMR.ONE");
  return channel;
}

export function log(...args: unknown[]): void {
  const line = args
    .map((value) => (typeof value === "string" ? value : safeStringify(value)))
    .join(" ");
  output().appendLine(`[${new Date().toISOString()}] ${line}`);
}

export function logError(...args: unknown[]): void {
  log("ERROR", ...args);
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return safeStringify(error);
}

export function normalizeBaseUrl(input: string): string {
  let url = (input || DEFAULT_SETTINGS.apiBaseUrl).trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!url.endsWith("/")) url += "/";
  return url;
}

export function normalizeProxy(input: string): string {
  let proxy = (input || "").trim();
  if (!proxy) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(proxy)) {
    proxy = `http://${proxy}`;
  }
  // SOCKS5 with local DNS breaks when the asmr.one domains are not resolvable
  // locally. Use the remote-DNS variants by default.
  proxy = proxy.replace(/^socks:\/\//i, "socks5h://");
  proxy = proxy.replace(/^socks5:\/\//i, "socks5h://");
  proxy = proxy.replace(/^socks4:\/\//i, "socks4a://");
  return proxy;
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function readSettings(): AppSettings {
  const config = vscode.workspace.getConfiguration(SECTION);
  const pageSize = clamp(
    config.get<number>("pageSize", DEFAULT_SETTINGS.pageSize),
    5,
    50,
    DEFAULT_SETTINGS.pageSize,
  );
  const defaultVolume = clamp(
    config.get<number>("defaultVolume", DEFAULT_SETTINGS.defaultVolume),
    0,
    100,
    DEFAULT_SETTINGS.defaultVolume,
  );
  const defaultSpeed = clamp(
    config.get<number>("defaultSpeed", DEFAULT_SETTINGS.defaultSpeed),
    0.5,
    2,
    DEFAULT_SETTINGS.defaultSpeed,
  );
  const requestTimeout = clamp(
    config.get<number>("requestTimeout", DEFAULT_SETTINGS.requestTimeout),
    5000,
    120000,
    DEFAULT_SETTINGS.requestTimeout,
  );
  const rawTheme = config.get<string>("theme", DEFAULT_SETTINGS.theme);
  const theme = (THEME_NAMES as readonly string[]).includes(rawTheme)
    ? (rawTheme as ThemeName)
    : DEFAULT_SETTINGS.theme;
  const rawLanguage = config.get<string>("language", DEFAULT_SETTINGS.language);
  const language = (LANGUAGE_NAMES as readonly string[]).includes(rawLanguage)
    ? (rawLanguage as Language)
    : DEFAULT_SETTINGS.language;
  const rawBackground = config.get<string>("backgroundType", DEFAULT_SETTINGS.backgroundType);
  const backgroundType =
    rawBackground === "color" || rawBackground === "image" || rawBackground === "none"
      ? rawBackground
      : DEFAULT_SETTINGS.backgroundType;
  const backgroundOpacity = clamp(
    config.get<number>("backgroundOpacity", DEFAULT_SETTINGS.backgroundOpacity),
    0,
    100,
    DEFAULT_SETTINGS.backgroundOpacity,
  );
  const rawFit = config.get<string>("backgroundFit", DEFAULT_SETTINGS.backgroundFit);
  const backgroundFit = rawFit === "contain" || rawFit === "stretch" ? rawFit : "cover";
  const backgroundPositionX = clamp(
    config.get<number>("backgroundPositionX", DEFAULT_SETTINGS.backgroundPositionX),
    0,
    100,
    DEFAULT_SETTINGS.backgroundPositionX,
  );
  const backgroundPositionY = clamp(
    config.get<number>("backgroundPositionY", DEFAULT_SETTINGS.backgroundPositionY),
    0,
    100,
    DEFAULT_SETTINGS.backgroundPositionY,
  );
  const rawMirror = config.get<string>("apiMirror", DEFAULT_SETTINGS.apiMirror);
  const apiMirror: ApiMirrorId =
    rawMirror === "original" ||
    rawMirror === "mirror100" ||
    rawMirror === "mirror200" ||
    rawMirror === "mirror300" ||
    rawMirror === "custom" ||
    rawMirror === "auto"
      ? rawMirror
      : "auto";
  const customApiBase = config.get<string>("apiBaseUrl", DEFAULT_SETTINGS.apiBaseUrl);
  const backgroundZoom = clamp(
    config.get<number>("backgroundZoom", DEFAULT_SETTINGS.backgroundZoom),
    1,
    4,
    DEFAULT_SETTINGS.backgroundZoom,
  );
  return {
    proxy: normalizeProxy(config.get<string>("proxy", DEFAULT_SETTINGS.proxy)),
    proxyMode: normalizeProxyMode(
      config.get<string>("proxyMode", DEFAULT_SETTINGS.proxyMode),
      DEFAULT_SETTINGS.proxyMode,
    ),
    forceCustomProxy: config.get<boolean>(
      "forceCustomProxy",
      DEFAULT_SETTINGS.forceCustomProxy,
    ),
    apiMirror,
    apiBaseUrl: resolveApiBase(apiMirror, customApiBase),
    pageSize,
    preferredAudio:
      config.get<AppSettings["preferredAudio"]>(
        "preferredAudio",
        DEFAULT_SETTINGS.preferredAudio,
      ) || DEFAULT_SETTINGS.preferredAudio,
    autoNext: config.get<boolean>("autoNext", DEFAULT_SETTINGS.autoNext),
    preferSoundEffect: config.get<boolean>(
      "preferSoundEffect",
      DEFAULT_SETTINGS.preferSoundEffect,
    ),
    downloadPreference:
      config.get<AppSettings["downloadPreference"]>(
        "downloadPreference",
        DEFAULT_SETTINGS.downloadPreference,
      ) || DEFAULT_SETTINGS.downloadPreference,
    defaultVolume,
    defaultSpeed,
    hideNsfw: config.get<boolean>("hideNsfw", DEFAULT_SETTINGS.hideNsfw),
    showStatusBar: config.get<boolean>("showStatusBar", DEFAULT_SETTINGS.showStatusBar),
    subtitles: config.get<boolean>("subtitles", DEFAULT_SETTINGS.subtitles),
    subtitleStatusBar: config.get<boolean>(
      "subtitleStatusBar",
      DEFAULT_SETTINGS.subtitleStatusBar,
    ),
    subtitleColor:
      config.get<string>("subtitleColor", DEFAULT_SETTINGS.subtitleColor) ||
      DEFAULT_SETTINGS.subtitleColor,
    subtitleHighlightColor:
      config.get<string>("subtitleHighlightColor", DEFAULT_SETTINGS.subtitleHighlightColor) ||
      "",
    subtitleFontSize: clamp(
      config.get<number>("subtitleFontSize", DEFAULT_SETTINGS.subtitleFontSize),
      8,
      24,
      DEFAULT_SETTINGS.subtitleFontSize,
    ),
    subtitleTextOpacity: clamp(
      config.get<number>("subtitleTextOpacity", DEFAULT_SETTINGS.subtitleTextOpacity),
      0,
      100,
      DEFAULT_SETTINGS.subtitleTextOpacity,
    ),
    subtitleBackgroundOpacity: clamp(
      config.get<number>(
        "subtitleBackgroundOpacity",
        DEFAULT_SETTINGS.subtitleBackgroundOpacity,
      ),
      0,
      100,
      DEFAULT_SETTINGS.subtitleBackgroundOpacity,
    ),
    subtitleBackgroundSync: config.get<boolean>(
      "subtitleBackgroundSync",
      DEFAULT_SETTINGS.subtitleBackgroundSync,
    ),
    downloadDir: config.get<string>("downloadDir", DEFAULT_SETTINGS.downloadDir) || "",
    downloadLimit:
      config.get<string>("downloadLimit", DEFAULT_SETTINGS.downloadLimit) ||
      DEFAULT_SETTINGS.downloadLimit,
    cacheLimit:
      config.get<string>("cacheLimit", DEFAULT_SETTINGS.cacheLimit) ||
      DEFAULT_SETTINGS.cacheLimit,
    theme,
    language,
    dlsiteReviews: config.get<boolean>("dlsiteReviews", DEFAULT_SETTINGS.dlsiteReviews),
    dlsiteTranslate: config.get<boolean>("dlsiteTranslate", DEFAULT_SETTINGS.dlsiteTranslate),
    dlsiteTranslateMode:
      config.get<string>("dlsiteTranslateMode", DEFAULT_SETTINGS.dlsiteTranslateMode) === "auto"
        ? "auto"
        : "manual",
    backgroundType,
    backgroundColor:
      config.get<string>("backgroundColor", DEFAULT_SETTINGS.backgroundColor) ||
      DEFAULT_SETTINGS.backgroundColor,
    backgroundImage:
      config.get<string>("backgroundImage", DEFAULT_SETTINGS.backgroundImage) || "",
    backgroundRemoteUrl:
      config.get<string>("backgroundRemoteUrl", DEFAULT_SETTINGS.backgroundRemoteUrl) || "",
    backgroundRemoteLimit: clamp(
      config.get<number>("backgroundRemoteLimit", DEFAULT_SETTINGS.backgroundRemoteLimit),
      1,
      50,
      DEFAULT_SETTINGS.backgroundRemoteLimit,
    ),
    backgroundOpacity,
    backgroundFit,
    backgroundPositionX,
    backgroundPositionY,
    backgroundZoom,
    requestTimeout,
  };
}

export async function updateSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K],
): Promise<AppSettings> {
  const config = vscode.workspace.getConfiguration(SECTION);
  await config.update(key, value, vscode.ConfigurationTarget.Global);
  return readSettings();
}

export async function openSettings(query?: string): Promise<void> {
  await vscode.commands.executeCommand(
    "workbench.action.openSettings",
    query ? `@ext:fireinrain.asmr-one ${query}` : "@ext:fireinrain.asmr-one",
  );
}
