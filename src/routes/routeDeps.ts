import type { AppSettings, WorkListResult } from "../../shared/protocol";
import type { RawWorkList } from "../api";
import type { FavoriteIndex } from "../favoriteIndex";
import type { Params } from "../routerParams";
import type { RouterContext } from "../routerContext";

/** Capabilities a route module may use without touching Router internals. */
export interface RouteDeps {
  ctx: RouterContext;
  /** Effective settings (includes extension-storage fallbacks). */
  settings: () => AppSettings;
  applySetting: (
    key: keyof AppSettings,
    value: AppSettings[keyof AppSettings],
  ) => Promise<boolean>;
  noteUnregistered: (keys: string[]) => void;
  favorites: FavoriteIndex;
  toListResult: (
    raw: RawWorkList,
    page: number,
    pageSize: number,
    mode: WorkListResult["mode"],
  ) => WorkListResult;
}

export type RouteHandler = (deps: RouteDeps, params: Params) => unknown;
