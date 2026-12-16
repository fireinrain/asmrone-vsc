import type {
  ApiMirrorProbe,
  AppSettings,
  AuthState,
  ProxyTestResult,
} from "../../shared/protocol";
import { normalizeProxyMode } from "../../shared/protocol";
import { probeApiMirrors } from "../apiMirrorProbe";
import { record, str, type Params } from "../routerParams";
import type { RouteDeps, RouteHandler } from "./routeDeps";

async function login(deps: RouteDeps, p: Params): Promise<AuthState> {
  const name = str(p.name).trim();
  const password = str(p.password);
  if (!name || !password) throw new Error("请输入用户名和密码。");
  const state = await deps.ctx.auth.login(name, password);
  deps.ctx.onAuthChanged(state);
  deps.ctx.toast(
    state.user.isGuest ? "已切换为访客账号。" : `欢迎回来，${state.user.name}！`,
    "success",
  );
  deps.ctx.library.invalidate();
  return state;
}

async function register(deps: RouteDeps, p: Params): Promise<AuthState> {
  const name = str(p.name).trim();
  const password = str(p.password);
  if (!name || !password) throw new Error("请输入用户名和密码。");
  const state = await deps.ctx.auth.register(
    name,
    password,
    str(p.recommenderUuid).trim() || undefined,
  );
  deps.ctx.onAuthChanged(state);
  deps.ctx.library.invalidate();
  deps.ctx.toast(`注册成功，欢迎 ${state.user.name}！`, "success");
  return state;
}

async function updateSettings(deps: RouteDeps, p: Params): Promise<AppSettings> {
  const key = str(p.key) as keyof AppSettings;
  if (!key || !(key in deps.settings())) throw new Error("未知设置项。");
  const value = p.value as AppSettings[keyof AppSettings];
  const ok = await deps.applySetting(key, value);
  if (!ok) deps.noteUnregistered([key]);
  const settings = deps.settings();
  deps.ctx.onSettingsChanged(settings);
  return settings;
}

async function updateSettingsMany(deps: RouteDeps, p: Params): Promise<AppSettings> {
  const patch = record(p.settings);
  const current = deps.settings();
  const failed: string[] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in current)) continue;
    const ok = await deps.applySetting(
      key as keyof AppSettings,
      value as AppSettings[keyof AppSettings],
    );
    if (!ok) failed.push(key);
  }
  deps.noteUnregistered(failed);
  const settings = deps.settings();
  deps.ctx.onSettingsChanged(settings);
  return settings;
}

async function probeMirrors(deps: RouteDeps): Promise<ApiMirrorProbe[]> {
  const results = await probeApiMirrors(deps.ctx.proxy.effectiveProxy, 5000);
  deps.ctx.onSettingsChanged(deps.settings());
  return results;
}

async function testSettings(deps: RouteDeps, p: Params): Promise<ProxyTestResult> {
  const current = deps.settings();
  const candidate: AppSettings = {
    ...current,
    proxy: str(p.proxy, current.proxy),
    apiBaseUrl: str(p.apiBaseUrl, current.apiBaseUrl),
    proxyMode: normalizeProxyMode(p.proxyMode ?? current.proxyMode, current.proxyMode),
    forceCustomProxy:
      typeof p.forceCustomProxy === "boolean" ? p.forceCustomProxy : current.forceCustomProxy,
  };

  // Probe every candidate so the UI can show why a choice was made, then
  // verify the winning path with the real API client.
  const resolution = await deps.ctx.proxy.resolve(candidate, true, true);
  if (!resolution.candidates.some((entry) => entry.ok)) {
    return {
      ok: false,
      latency: 0,
      message: resolution.error || "无法连接 asmr.one。",
      resolution,
    };
  }
  try {
    const api = deps.ctx.createApi(candidate, resolution.effective);
    const result = await api.ping();
    const used = resolution.effective
      ? `${resolution.source === "system" ? "系统代理" : "自定义代理"} ${resolution.effective}`
      : "直连";
    return {
      ok: true,
      latency: result.latency,
      message: `连接成功（${used}），耗时 ${result.latency} ms。`,
      resolution,
    };
  } catch (error) {
    return {
      ok: false,
      latency: 0,
      message: error instanceof Error ? error.message : String(error),
      resolution,
    };
  }
}

/** Authentication, settings and proxy testing. */
export const accountRoutes: Record<string, RouteHandler> = {
  "auth/login": (deps, p) => login(deps, p),
  "auth/register": (deps, p) => register(deps, p),
  "settings/update": (deps, p) => updateSettings(deps, p),
  "settings/updateMany": (deps, p) => updateSettingsMany(deps, p),
  "settings/test": (deps, p) => testSettings(deps, p),
  "settings/probeApiMirrors": (deps) => probeMirrors(deps),
};
