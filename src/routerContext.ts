import type { AppSettings, AuthState } from "../shared/protocol";
import type { AsmrApi } from "./api";
import type { AuthService } from "./auth";
import type { DlsiteService } from "./dlsite";
import type { DownloadManager } from "./downloadManager";
import type { Library } from "./library";
import type { MediaCache } from "./mediaCache";
import type { MediaServer } from "./mediaServer";
import type { PlayerManager } from "./player";
import type { ProxyResolver } from "./proxyResolver";
import type { Store } from "./store";

export type ToastKind = "info" | "success" | "error";

/** Services and callbacks the RPC router operates on. */
export interface RouterContext {
  version: string;
  api: AsmrApi;
  auth: AuthService;
  library: Library;
  store: Store;
  player: PlayerManager;
  media: MediaServer;
  downloads: DownloadManager;
  dlsite: DlsiteService;
  cache: MediaCache;
  builtinBackgroundsDir: string;
  proxy: ProxyResolver;
  getSettings: () => AppSettings;
  updateSetting: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => Promise<AppSettings>;
  createApi: (settings: AppSettings, proxy?: string) => AsmrApi;
  onSettingsChanged: (settings: AppSettings) => void;
  onFavoritesChanged: (ids: number[]) => void;
  onHistoryChanged: () => void;
  onAuthChanged: (state: AuthState) => void;
  /** Mirrors the active subtitle line into the editor status bar. */
  onSubtitleActive: (text: string) => void;
  /** Opens a video resource in its own webview panel. */
  openVideo: (url: string, title: string) => void;
  /** External random-image background cache. */
  remoteBackground?: { current(): string; refresh(url?: string): Promise<string> };
  /** Settings kept in extension storage because VS Code did not register them. */
  settingOverrides: Partial<AppSettings>;
  saveSettingOverrides: (overrides: Partial<AppSettings>) => Promise<void>;
  toast: (message: string, kind?: ToastKind) => void;
}
