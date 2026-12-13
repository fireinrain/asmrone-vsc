import {
  API_MIRRORS,
  DEFAULT_SETTINGS,
  type ApiMirror,
  type ApiMirrorId,
} from "../shared/protocol";

let bestId: ApiMirror["id"] = "mirror200";

/** The fastest built-in endpoint found by the last probe. */
export function setBestApiMirror(id: ApiMirror["id"]): void {
  bestId = id;
}

export function bestApiMirror(): ApiMirror {
  return API_MIRRORS.find((mirror) => mirror.id === bestId) || API_MIRRORS[2];
}

export function findApiMirror(id: string): ApiMirror | undefined {
  return API_MIRRORS.find((mirror) => mirror.id === id);
}

export function normalizeApiBase(input: string): string {
  let url = (input || DEFAULT_SETTINGS.apiBaseUrl).trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!url.endsWith("/")) url += "/";
  return url;
}

/** Effective API base for the selected mirror mode. */
export function resolveApiBase(mirror: ApiMirrorId, custom: string): string {
  if (mirror === "custom") return normalizeApiBase(custom);
  const found = mirror === "auto" ? bestApiMirror() : findApiMirror(mirror);
  return found?.url || normalizeApiBase(custom);
}
