import * as vscode from "vscode";
import type {
  ApiMirrorProbe,
  AppSettings,
  AuthState,
  Bootstrap,
  BrowseEntry,
  CatalogResult,
  DownloadTask,
  HistoryEntry,
  DlsiteReviewPage,
  ListeningStats,
  PlaylistSummary,
  PlayerState,
  ProxyResolution,
  ProxyTestResult,
  QueueItem,
  QueueState,
  ReviewState,
  SearchParams,
  SortOrder,
  TagInfo,
  WorkDetail,
  WorkListResult,
  WorksMode,
  WorkTracks,
  WorkSummary,
} from "../shared/protocol";
import {
  DEFAULT_SETTINGS,
  isReviewProgress,
  normalizeProxyMode,
} from "../shared/protocol";
import type { AsmrApi, RawPlaylist, RawWork, RawWorkList } from "./api";
import { ApiError } from "./api";
import { AuthService } from "./auth";
import { listBuiltinBackgrounds } from "./backgrounds";
import { toReviewState, toWorkSummary } from "./convert";
import { probeApiMirrors } from "./apiMirrorProbe";
import { translationLanguage } from "./dlsite";
import type { DlsiteService } from "./dlsite";
import type { DownloadManager } from "./downloadManager";
import type { Library } from "./library";
import type { MediaCache } from "./mediaCache";
import type { MediaServer } from "./mediaServer";
import type { PlayerManager } from "./player";
import type { ProxyResolver } from "./proxyResolver";
import { formatSize, parseSize } from "./size";
import type { Store } from "./store";
import { logError } from "./logger";

type ToastKind = "info" | "success" | "error";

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
  /** Settings kept in extension storage because VS Code did not register them. */
  settingOverrides: Partial<AppSettings>;
  saveSettingOverrides: (overrides: Partial<AppSettings>) => Promise<void>;
  toast: (message: string, kind?: ToastKind) => void;
}

type Params = Record<string, unknown>;

const SORT_ORDERS: SortOrder[] = [
  "release",
  "create_date",
  "rating",
  "rate_average_2dp",
  "dl_count",
  "price",
  "review_count",
  "id",
  "random",
];

function record(value: unknown): Params {
  return value && typeof value === "object" ? (value as Params) : {};
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function paginate<T>(items: T[], page: number, pageSize: number): T[] {
  const start = Math.max(0, (page - 1) * pageSize);
  return items.slice(start, start + pageSize);
}

function clampPage(value: unknown, total: number, pageSize: number): number {
  const page = Math.max(1, Math.floor(num(value, 1)));
  const max = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  return Math.min(page, max);
}

function toSortOrder(value: unknown): SortOrder {
  const order = str(value) as SortOrder;
  return SORT_ORDERS.includes(order) ? order : "release";
}

function toSearchParams(value: unknown): SearchParams {
  const raw = record(value);
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((tag): tag is string => typeof tag === "string")
    : [];
  const age = str(raw.age);
  return {
    keyword: str(raw.keyword),
    tags,
    circle: str(raw.circle),
    va: str(raw.va),
    age: age === "general" || age === "adult" ? age : "",
    order: toSortOrder(raw.order),
    asc: bool(raw.asc),
    subtitle: bool(raw.subtitle),
  };
}

export class Router {
  private tagCache?: { tags: TagInfo[]; at: number };
  private catalogCache?: { data: CatalogResult; at: number };
  private favoriteIds = new Set<number>();
  /** Values that could not be persisted because the setting is unregistered. */
  private settingOverrides: Partial<AppSettings> = {};

  constructor(private readonly ctx: RouterContext) {
    this.settingOverrides = { ...ctx.settingOverrides };
  }

  /** The effective settings, including values kept in extension storage. */
  settingsSnapshot(): AppSettings {
    return this.effectiveSettings();
  }

  isFavorite(workId: number): boolean {
    return this.favoriteIds.has(workId);
  }

  favoriteIdsSnapshot(): number[] {
    return [...this.favoriteIds];
  }

  private get isGuest(): boolean {
    return this.ctx.auth.currentUser.isGuest;
  }

  /** Refreshes the cached favourite index; failures keep the previous set. */
  async refreshFavorites(): Promise<number[]> {
    // The guest account is shared by everyone, so its review list is not "mine".
    if (this.isGuest) {
      this.favoriteIds = new Set();
      return [];
    }
    try {
      const ids = await this.ctx.api.getAllReviewIds();
      this.favoriteIds = new Set(ids);
    } catch {
      // A missing/expired session or offline network simply keeps the old index.
    }
    return this.favoriteIdsSnapshot();
  }

  async handle(method: string, params: unknown): Promise<unknown> {
    const p = record(params);
    try {
      return await this.dispatch(method, p);
    } catch (error) {
      if (error instanceof ApiError && error.code === "UNAUTHORIZED") {
        const state = await this.ctx.auth.handleUnauthorized();
        this.ctx.onAuthChanged(state);
        this.ctx.toast("登录状态已过期，已切换为访客。", "error");
      }
      throw error;
    }
  }

  private async dispatch(method: string, p: Params): Promise<unknown> {
    switch (method) {
      case "bootstrap":
        return this.bootstrap();
      case "works/list":
        return this.listWorks(p);
      case "works/search":
        return this.search(p);
      case "tags/list":
        return this.tags();
      case "catalog/list":
        return this.catalog();
      case "work/detail":
        return this.workDetail(p);
      case "work/tracks":
        return this.workTracks(p);
      case "work/play":
        return this.playWork(p);
      case "work/enqueue":
        return this.enqueueWork(p);
      case "work/playGroup":
        return this.playGroup(p);
      case "work/enqueueGroup":
        return this.enqueueGroup(p);
      case "work/similar":
        return this.similarWorks(p);
      case "work/openExternal":
        return this.openExternal(p);
      case "player/state":
        return this.ctx.player.snapshot();
      case "player/queue":
        return this.ctx.player.queueSnapshot();
      case "player/toggle":
        return this.ctx.player.toggle();
      case "player/play":
        return this.ctx.player.play();
      case "player/pause":
        return this.ctx.player.pause();
      case "player/next":
        return this.ctx.player.next();
      case "player/previous":
        return this.ctx.player.previous();
      case "player/jump":
        return this.ctx.player.jumpTo(Math.floor(num(p.index, -1)));
      case "player/seek":
        return this.ctx.player.seek(num(p.position, 0));
      case "player/seekBy":
        return this.ctx.player.seekBy(num(p.delta, 0));
      case "player/volume":
        return this.ctx.player.setVolume(num(p.volume, 80));
      case "player/speed":
        return this.ctx.player.setSpeed(num(p.speed, 1));
      case "player/repeat": {
        const mode = str(p.mode);
        if (mode === "off" || mode === "all" || mode === "one") {
          return this.ctx.player.setRepeat(mode);
        }
        return this.ctx.player.cycleRepeat();
      }
      case "player/shuffle": {
        const shuffle =
          typeof p.shuffle === "boolean" ? p.shuffle : !this.ctx.player.snapshot().shuffle;
        return this.ctx.player.setShuffle(shuffle);
      }
      case "player/removeFromQueue":
        return this.ctx.player.removeFromQueue(Math.floor(num(p.index, -1)));
      case "player/clearQueue":
        return this.ctx.player.clearQueue();
      case "subtitle/active":
        this.ctx.onSubtitleActive(str(p.text));
        return { ok: true };
      case "video/open":
        return this.openVideo(p);
      case "dlsite/reviews":
        return this.dlsiteReviews(p);
      case "dlsite/translate":
        return this.dlsiteTranslate(p);
      case "favorites/list":
        return this.favorites(p);
      case "favorites/ids":
        return this.favoriteBundle();
      case "favorites/save":
        return this.saveFavorite(p);
      case "favorites/remove":
        return this.removeFavorite(p);
      case "history/list":
        return this.history(p);      case "history/clear":
        this.ctx.store.clearHistory();
        this.ctx.onHistoryChanged();
        this.ctx.toast("已清空播放历史。", "success");
        return [] as HistoryEntry[];
      case "stats/get":
        return this.statsSnapshot();
      case "stats/reset":
        return this.resetStats();
      case "auth/state":
        return this.ctx.auth.authState;
      case "auth/login":
        return this.login(p);
      case "auth/register":
        return this.register(p);
      case "auth/regStatus":
        return { open: await this.ctx.api.registrationStatus() };
      case "auth/logout": {
        const state = await this.ctx.auth.logout();
        this.ctx.onAuthChanged(state);
        this.ctx.toast("已退出登录，当前使用访客账号。", "success");
        return state;
      }
      case "auth/test":
        return this.ctx.api.testConnection();
      case "settings/get":
        return this.effectiveSettings();
      case "settings/update":
        return this.updateSettings(p);
      case "settings/updateMany":
        return this.updateSettingsMany(p);
      case "settings/test":
        return this.testSettings(p);
      case "settings/probeApiMirrors":
        return this.probeMirrors();
      case "proxy/state":
        return this.ctx.proxy.resolution();
      case "proxy/detect":
        return this.ctx.proxy.refresh(true, true);
      case "library/refresh": {
        const workId = num(p.workId, 0);
        this.ctx.library.invalidate(workId > 0 ? workId : undefined);
        return { ok: true };
      }
      case "shell/openExternal":
        return this.openUrl(p);
      case "shell/openSettings":
        await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:fireinrain.asmr-one");
        return { ok: true };
      case "playlists/list":
        return this.listPlaylists(p);
      case "playlists/works":
        return this.playlistWorks(p);
      case "playlists/create":
        return this.createPlaylist(p);
      case "playlists/edit":
        return this.editPlaylist(p);
      case "playlists/delete":
        return this.deletePlaylist(p);
      case "playlists/addWork":
        return this.addWorkToPlaylist(p);
      case "playlists/removeWork":
        return this.removeWorkFromPlaylist(p);
      case "download/start":
        return this.startDownload(p);
      case "download/cancel":
        return this.ctx.downloads.cancel(str(p.id));
      case "download/pause":
        return this.ctx.downloads.pause(str(p.id));
      case "download/resume":
        return this.ctx.downloads.resume(str(p.id));
      case "download/list":
        return this.ctx.downloads.list();
      case "download/clear":
        return this.ctx.downloads.clearFinished();
      case "download/pickDir":
        return this.pickDownloadDir();
      case "background/pickImage":
        return this.pickBackgroundImage();
      case "background/builtins":
        return this.builtinBackgrounds();
      case "cache/info":
        return this.ctx.cache.info();
      case "cache/clear":
        return this.ctx.cache.clear();
      case "local/list":
        return this.ctx.downloads.listLocal();
      case "local/remove":
        return this.ctx.downloads.removeLocal(Math.floor(num(p.workId, 0)));
      case "local/reveal":
        return this.revealLocal(p);
      case "local/play":
        return this.ctx.downloads.playLocal(
          Math.floor(num(p.workId, 0)),
          str(p.folder) || undefined,
          Math.max(0, Math.floor(num(p.startIndex, 0))),
        );
      default:
        throw new Error(`未知操作：${method}`);
    }
  }

  private effectiveSettings(): AppSettings {
    const base = this.ctx.getSettings();
    const merged: AppSettings = { ...base };
    for (const key of Object.keys(this.settingOverrides) as Array<keyof AppSettings>) {
      const raw = base[key];
      // A value explicitly written to settings.json wins over a stored fallback.
      const isDefault =
        raw === undefined ||
        raw === null ||
        raw === "" ||
        raw === DEFAULT_SETTINGS[key];
      if (isDefault) {
        (merged as unknown as Record<string, unknown>)[key] = this.settingOverrides[key];
      }
    }
    const downloadDir = this.ctx.downloads.downloadDir;
    if (downloadDir !== merged.downloadDir) merged.downloadDir = downloadDir;
    merged.backgroundImageUrl = merged.backgroundImage
      ? this.ctx.media.backgroundUrl()
      : "";
    return merged;
  }

  private async bootstrap(): Promise<Bootstrap> {
    const settings = this.effectiveSettings();
    await this.refreshFavorites();
    const playlists = await this.loadPlaylists().catch(() => [] as PlaylistSummary[]);
    return {
      version: this.ctx.version,
      settings,
      proxy: this.ctx.proxy.resolution(),
      auth: this.ctx.auth.authState,
      favoriteIds: this.favoriteIdsSnapshot(),
      favoriteCount: this.favoriteIds.size,
      history: this.ctx.store.listHistory(this.ctx.media),
      playlists,
      player: this.ctx.player.snapshot(),
      queue: this.ctx.player.queueSnapshot(),
    };
  }

  private filterNsfw(works: WorkSummary[]): WorkSummary[] {
    return this.ctx.getSettings().hideNsfw ? works.filter((work) => !work.nsfw) : works;
  }

  private mapRaw(result: RawWorkList): WorkSummary[] {
    const works = Array.isArray(result?.works) ? result.works : [];
    const mapped = this.filterNsfw(works.map((raw: RawWork) => toWorkSummary(raw, this.ctx.media)));
    // Per-work review fields belong to the shared guest account, not to the user.
    if (!this.isGuest) return mapped;
    return mapped.map((work) => ({
      ...work,
      userRating: null,
      reviewText: "",
      progress: null,
    }));
  }

  private async listWorks(p: Params): Promise<WorkListResult> {
    const settings = this.ctx.getSettings();
    const mode = (str(p.mode, "latest") as WorksMode) || "latest";
    const page = Math.max(1, Math.floor(num(p.page, 1)));
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    const order = toSortOrder(p.order);
    const asc = bool(p.asc);
    const subtitle = bool(p.subtitle);

    if (mode === "popular") {
      const result = await this.ctx.api.popular(page, subtitle);
      return this.toListResult(result, page, pageSize, "popular");
    }
    if (mode === "random") {
      const result = await this.ctx.api.randomWorks(page, pageSize, subtitle);
      return this.toListResult(result, page, pageSize, "random");
    }
    if (mode === "recommend") {
      const uuid = this.ctx.auth.currentUser.recommenderUuid;
      if (!uuid) {
        // The guest session may not be ready yet; popular works are a useful
        // stand-in until the recommender UUID arrives.
        const fallback = await this.ctx.api.popular(page, subtitle);
        return this.toListResult(fallback, page, pageSize, "recommend");
      }
      const result = await this.ctx.api.recommend(page, subtitle, uuid);
      return this.toListResult(result, page, pageSize, "recommend");
    }
    const result = await this.ctx.api.listWorks(page, pageSize, order, asc, subtitle);
    return this.toListResult(result, page, pageSize, "latest");
  }

  private toListResult(
    raw: RawWorkList,
    fallbackPage: number,
    pageSize: number,
    mode: WorkListResult["mode"],
  ): WorkListResult {
    return {
      works: this.mapRaw(raw),
      page: raw?.pagination?.currentPage || fallbackPage,
      pageSize: raw?.pagination?.pageSize || pageSize,
      total: raw?.pagination?.totalCount || 0,
      mode,
    };
  }

  private async search(p: Params): Promise<WorkListResult> {
    const settings = this.ctx.getSettings();
    const searchParams = toSearchParams(p.search ?? p);
    const page = Math.max(1, Math.floor(num(p.page, 1)));
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    const result = await this.ctx.api.search(searchParams, page, pageSize);
    return this.toListResult(result, page, pageSize, "search");
  }

  private async favorites(p: Params): Promise<WorkListResult> {
    const settings = this.ctx.getSettings();
    const page = Math.max(1, Math.floor(num(p.page, 1)));
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    if (this.isGuest) {
      return { works: [], page, pageSize, total: 0, mode: "favorites" };
    }
    const filter = isReviewProgress(p.filter) ? p.filter : undefined;
    const result = await this.ctx.api.getReviews(page, pageSize, filter);
    return this.toListResult(result, page, pageSize, "favorites");
  }

  private statsSnapshot(): ListeningStats {
    const stats = this.ctx.store.getStats();
    return {
      ...stats,
      favoriteCount: this.favoriteIds.size,
      topWorks: stats.topWorks.map((work) => {
        const remote = work.coverRemoteUrl || "";
        const coverUrl = remote.startsWith("local:")
          ? this.ctx.media.localUrl(remote.slice(6))
          : remote
            ? this.ctx.media.imageUrl(remote)
            : "";
        return { ...work, coverUrl };
      }),
    };
  }

  private resetStats(): ListeningStats {
    this.ctx.store.resetStats();
    this.ctx.toast("已重置统计。", "success");
    return this.statsSnapshot();
  }

  private history(p: Params): WorkListResult {    const settings = this.ctx.getSettings();
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    const all = this.filterNsfw(
      this.ctx.store.listHistory(this.ctx.media).map((entry) => entry.work),
    );
    const page = clampPage(p.page, all.length, pageSize);
    return {
      works: paginate(all, page, pageSize),
      page,
      pageSize,
      total: all.length,
      mode: "history",
    };
  }

  private async tags(): Promise<TagInfo[]> {
    if (this.tagCache && Date.now() - this.tagCache.at < 30 * 60 * 1000) {
      return this.tagCache.tags;
    }
    const tags = await this.ctx.api.getTags();
    this.tagCache = { tags, at: Date.now() };
    return tags;
  }

  private toBrowseEntries(
    items: Array<{ id?: string | number; name?: string; count?: number }>,
  ): BrowseEntry[] {
    return items
      .map((item) => ({
        id: String(item.id ?? item.name ?? ""),
        name: item.name || "",
        count: item.count || 0,
      }))
      .filter((entry) => Boolean(entry.name) && Boolean(entry.id))
      .sort((a, b) => b.count - a.count);
  }

  /** Tag / circle / voice-actor dictionaries for the search panel. */
  private async catalog(): Promise<CatalogResult> {
    if (this.catalogCache && Date.now() - this.catalogCache.at < 30 * 60 * 1000) {
      return this.catalogCache.data;
    }
    const [tags, circles, vas] = await Promise.all([
      this.tags().catch(() => [] as TagInfo[]),
      this.ctx.api.getCircles().catch(() => []),
      this.ctx.api.getVas().catch(() => []),
    ]);
    const data: CatalogResult = {
      tags: tags.map((tag) => ({
        id: String(tag.id),
        name: tag.name,
        count: tag.count || 0,
      })),
      circles: this.toBrowseEntries(circles),
      vas: this.toBrowseEntries(vas),
    };
    this.catalogCache = { data, at: Date.now() };
    return data;
  }

  private async workDetail(p: Params): Promise<{
    work: WorkDetail;
    tracks: WorkTracks;
    favorite: boolean;
    review: ReviewState;
    queue: QueueState;
  }> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const work = await this.ctx.library.getDetail(workId, bool(p.force));
    const tracks = await this.ctx.library.getTracks(work, bool(p.force));
    return {
      work,
      tracks,
      favorite: this.favoriteIds.has(workId),
      review: this.isGuest
        ? { workId, rating: null, reviewText: "", progress: null, hasReview: false }
        : toReviewState(work),
      queue: this.ctx.player.queueSnapshot(),
    };
  }

  private async workTracks(p: Params): Promise<WorkTracks> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const work = await this.ctx.library.getDetail(workId, bool(p.force));
    return this.ctx.library.getTracks(work, bool(p.force));
  }

  private async playWork(p: Params): Promise<PlayerState> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const folder = str(p.folder) || undefined;
    const startIndex = Math.max(0, Math.floor(num(p.startIndex, 0)));
    return this.ctx.player.playWork(workId, folder, startIndex);
  }

  private async enqueueWork(p: Params): Promise<QueueState> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const state = await this.ctx.player.enqueueWork(workId, str(p.folder) || undefined);
    this.ctx.toast("已加入播放队列。", "success");
    return state;
  }

  private async groupItems(
    p: Params,
  ): Promise<{ groupKey: string; items: QueueItem[] }> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const groupKey = str(p.group);
    const work = await this.ctx.library.getDetail(workId);
    const tracks = await this.ctx.library.getTracks(work);
    const group =
      tracks.groups.find((entry) => entry.key === groupKey) ||
      tracks.groups.find((entry) => entry.kind === "media");
    if (!group) throw new Error("找不到可播放的资源。");
    const items: QueueItem[] = group.resources
      .filter((resource) => resource.kind === "audio" || resource.kind === "video")
      .map((resource) => ({
        key: resource.key,
        workId,
        workTitle: work.title,
        trackTitle: resource.title,
        url: resource.url,
        remoteUrl: resource.remoteUrl,
        duration: resource.duration,
        coverUrl: work.coverUrl,
        coverRemoteUrl: work.coverRemoteUrl || "",
        folder: group.key,
        sourceId: work.sourceId,
        mediaKind: resource.kind === "video" ? "video" : "audio",
        subtitle: resource.subtitle,
      }));
    if (!items.length) throw new Error("这个分组没有可播放的媒体。");
    return { groupKey: group.key, items };
  }

  private async playGroup(p: Params): Promise<PlayerState> {
    const { items } = await this.groupItems(p);
    return this.ctx.player.playItems(items, Math.max(0, Math.floor(num(p.startIndex, 0))));
  }

  private async enqueueGroup(p: Params): Promise<QueueState> {
    const { items } = await this.groupItems(p);
    const state = this.ctx.player.enqueueItems(items);
    this.ctx.toast("已加入播放队列。", "success");
    return state;
  }

  private async similarWorks(p: Params): Promise<WorkListResult> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const settings = this.ctx.getSettings();
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    const result = await this.ctx.api.similarWorks(workId);
    return this.toListResult(result, 1, pageSize, "similar");
  }

  private requireAccount(): void {
    if (this.ctx.auth.currentUser.isGuest) {
      throw new ApiError(
        "请先登录 asmr.one 账号后再使用收藏 / 列表功能。",
        undefined,
        "LOGIN_REQUIRED",
      );
    }
  }

  private async favoriteBundle(): Promise<{ ids: number[]; count: number }> {
    const ids = await this.refreshFavorites();
    this.ctx.onFavoritesChanged(ids);
    return { ids, count: ids.length };
  }

  private async saveFavorite(p: Params): Promise<ReviewState> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    this.requireAccount();
    const rawRating = num(p.rating, 0);
    const rating = rawRating >= 1 ? Math.min(5, Math.round(rawRating)) : null;
    const reviewText = str(p.reviewText).slice(0, 4000);
    const progress = isReviewProgress(p.progress) ? p.progress : null;
    const hasReview = Boolean(rating || reviewText.trim() || progress);
    if (hasReview) {
      await this.ctx.api.saveReview(workId, { rating, reviewText, progress });
      this.favoriteIds.add(workId);
    } else {
      // An all-empty review is the site's way of clearing the favourite.
      await this.ctx.api.deleteReview(workId);
      this.favoriteIds.delete(workId);
    }
    this.ctx.onFavoritesChanged(this.favoriteIdsSnapshot());
    this.ctx.toast(hasReview ? "已保存收藏。" : "已取消收藏。", "success");
    this.ctx.library.invalidate(workId);
    return { workId, rating, reviewText, progress, hasReview };
  }

  private async removeFavorite(p: Params): Promise<ReviewState> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    this.requireAccount();
    await this.ctx.api.deleteReview(workId);
    this.favoriteIds.delete(workId);
    this.ctx.onFavoritesChanged(this.favoriteIdsSnapshot());
    this.ctx.toast("已取消收藏。", "success");
    this.ctx.library.invalidate(workId);
    return { workId, rating: null, reviewText: "", progress: null, hasReview: false };
  }

  private toPlaylistSummary(raw: RawPlaylist): PlaylistSummary {
    const name = raw.name || "未命名列表";
    return {
      id: raw.id,
      name,
      description: raw.description || "",
      count: raw.works_count || 0,
      privacy: typeof raw.privacy === "number" ? raw.privacy : 0,
      latestWorkId: raw.latestWorkID,
      system: name.startsWith("__SYS_PLAYLIST_"),
    };
  }

  /** Loads the account's playlists, hiding the site's internal system lists. */
  private async loadPlaylists(page = 1, pageSize = 100): Promise<PlaylistSummary[]> {
    if (this.isGuest) return [];
    const result = await this.ctx.api.getPlaylists(page, pageSize, "all");
    const playlists = Array.isArray(result?.playlists) ? result.playlists : [];
    return playlists
      .map((raw) => this.toPlaylistSummary(raw))
      .filter((playlist) => !playlist.system);
  }

  private async listPlaylists(_p: Params): Promise<PlaylistSummary[]> {
    return this.loadPlaylists();
  }

  private async playlistWorks(p: Params): Promise<WorkListResult> {
    const id = str(p.id);
    if (!id) throw new Error("缺少列表 ID。");
    const settings = this.ctx.getSettings();
    const page = Math.max(1, Math.floor(num(p.page, 1)));
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    if (this.isGuest) {
      return { works: [], page, pageSize, total: 0, mode: "playlist" };
    }
    const result = await this.ctx.api.getPlaylistWorks(id, page, pageSize);
    return this.toListResult(result, page, pageSize, "playlist");
  }

  private normalizePrivacy(value: unknown): number {
    const privacy = Math.floor(num(value, 0));
    return privacy === 1 || privacy === 2 ? privacy : 0;
  }

  private async createPlaylist(p: Params): Promise<PlaylistSummary[]> {
    this.requireAccount();
    const name = str(p.name).trim();
    if (!name) throw new Error("请输入列表名称。");
    const created = await this.ctx.api.createPlaylist(
      name,
      str(p.description),
      this.normalizePrivacy(p.privacy),
    );
    if (!created?.id) throw new ApiError("创建列表失败：服务器没有返回列表 ID。");
    const workId = Math.floor(num(p.workId, 0));
    if (workId > 0) await this.ctx.api.addWorksToPlaylist(created.id, [workId]);
    this.ctx.toast(`已创建列表「${name}」。`, "success");
    return this.loadPlaylists();
  }

  private async editPlaylist(p: Params): Promise<PlaylistSummary[]> {
    this.requireAccount();
    const id = str(p.id);
    const name = str(p.name).trim();
    if (!id) throw new Error("缺少列表 ID。");
    if (!name) throw new Error("请输入列表名称。");
    await this.ctx.api.editPlaylist(id, {
      name,
      description: str(p.description),
      privacy: this.normalizePrivacy(p.privacy),
    });
    this.ctx.toast("列表信息已更新。", "success");
    return this.loadPlaylists();
  }

  private async deletePlaylist(p: Params): Promise<PlaylistSummary[]> {
    this.requireAccount();
    const id = str(p.id);
    if (!id) throw new Error("缺少列表 ID。");
    await this.ctx.api.deletePlaylist(id);
    this.ctx.toast("列表已删除。", "success");
    return this.loadPlaylists();
  }

  private async addWorkToPlaylist(p: Params): Promise<PlaylistSummary[]> {
    this.requireAccount();
    const id = str(p.id ?? p.playlistId);
    const workId = Math.floor(num(p.workId, 0));
    if (!id || !workId) throw new Error("缺少列表或作品 ID。");
    await this.ctx.api.addWorksToPlaylist(id, [workId]);
    this.ctx.toast("已添加到列表。", "success");
    return this.loadPlaylists();
  }

  private async removeWorkFromPlaylist(p: Params): Promise<PlaylistSummary[]> {
    this.requireAccount();
    const id = str(p.id ?? p.playlistId);
    const workId = Math.floor(num(p.workId, 0));
    if (!id || !workId) throw new Error("缺少列表或作品 ID。");
    await this.ctx.api.removeWorksFromPlaylist(id, [workId]);
    this.ctx.toast("已从列表移除。", "success");
    return this.loadPlaylists();
  }

  private async ensureDownloadDir(): Promise<string> {
    const current = this.ctx.downloads.downloadDir;
    if (current) return current;
    const picked = await this.pickDownloadDir();
    if (!picked) throw new Error("已取消选择下载目录。");
    return picked;
  }

  private async pickDownloadDir(): Promise<string> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: "选择下载目录",
      title: "选择 ASMR.ONE 作品下载目录",
    });
    const dir = picked?.[0]?.fsPath;
    if (!dir) return "";
    const persisted = await this.ctx.downloads.setDownloadDir(dir);
    if (persisted) {
      this.ctx.onSettingsChanged(this.ctx.getSettings());
    } else {
      this.ctx.toast(
        "无法写入 asmrOne.downloadDir 设置，已在扩展本地存储中记住该目录。",
        "error",
      );
    }
    return dir;
  }

  private async builtinBackgrounds(): Promise<Array<{ name: string; url: string }>> {
    const names = await listBuiltinBackgrounds(this.ctx.builtinBackgroundsDir);
    return names.map((name) => ({ name, url: this.ctx.media.backgroundUrl(name) }));
  }

  private async pickBackgroundImage(): Promise<{ file: string; url: string } | null> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      openLabel: "选择背景图片",
      filters: { 图片: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"] },
    });
    const file = picked?.[0]?.fsPath;
    if (!file) return null;
    const ok = await this.applySetting("backgroundImage", file);
    if (!ok) this.noteUnregistered(["backgroundImage"]);
    const settings = this.effectiveSettings();
    this.ctx.onSettingsChanged(settings);
    return { file, url: settings.backgroundImageUrl || "" };
  }

  private async startDownload(p: Params): Promise<DownloadTask> {    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    await this.ensureDownloadDir();
    const work = await this.ctx.library.getDetail(workId);
    const task = await this.ctx.downloads.start(work);
    if (task.status === "completed") {
      this.ctx.toast("该作品已下载。", "info");
    } else if (task.status === "queued" || task.status === "downloading") {
      this.ctx.toast("已加入下载队列。", "success");
    }
    return task;
  }

  private async revealLocal(p: Params): Promise<{ ok: boolean }> {
    const workId = Math.floor(num(p.workId, 0));
    const dir = await this.ctx.downloads.localDirectory(workId);
    if (!dir) throw new Error("本地作品不存在或已被删除。");
    await vscode.env.openExternal(vscode.Uri.file(dir));
    return { ok: true };
  }

  private async dlsiteReviews(p: Params): Promise<DlsiteReviewPage> {
    const page = Math.max(1, Math.floor(num(p.page, 1)));
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, 20))));
    return this.ctx.dlsite.getReviews(
      str(p.sourceId),
      page,
      pageSize,
      Math.max(0, Math.floor(num(p.total, 0))),
    );
  }

  private async dlsiteTranslate(p: Params): Promise<string[]> {
    const texts = Array.isArray(p.texts)
      ? p.texts.filter((value): value is string => typeof value === "string").slice(0, 80)
      : [];
    const target = translationLanguage(this.effectiveSettings().language);
    return this.ctx.dlsite.translate(texts, target);
  }

  private openVideo(p: Params): { ok: boolean } {
    const url = str(p.url);
    if (!/^https?:\/\//i.test(url)) throw new Error("只能播放 http(s) 媒体。");
    this.ctx.openVideo(url, str(p.title, "视频"));
    return { ok: true };
  }

  private async login(p: Params): Promise<AuthState> {
    const name = str(p.name).trim();
    const password = str(p.password);
    if (!name || !password) throw new Error("请输入用户名和密码。");
    const state = await this.ctx.auth.login(name, password);
    this.ctx.onAuthChanged(state);
    this.ctx.toast(
      state.user.isGuest ? "已切换为访客账号。" : `欢迎回来，${state.user.name}！`,
      "success",
    );
    this.ctx.library.invalidate();
    return state;
  }

  private async applySetting(
    key: keyof AppSettings,
    value: AppSettings[keyof AppSettings],
  ): Promise<boolean> {
    if (key === "downloadLimit" || key === "cacheLimit") {
      const bytes = parseSize(value as string);
      if (bytes === undefined) {
        throw new Error(
          `${key === "downloadLimit" ? "下载存储限制" : "媒体缓存上限"}必须是非负大小，例如 10GB。`,
        );
      }
      if (key === "downloadLimit") {
        const free = await this.ctx.downloads.freeSpace();
        if (bytes > free) {
          throw new Error(
            `下载存储限制不能超过下载目录所在磁盘的可用空间（${formatSize(free)}）。`,
          );
        }
      }
    }
    if (key === "downloadDir" && typeof value === "string") {
      return this.ctx.downloads.setDownloadDir(value.trim());
    }
    try {
      const updated = await this.ctx.updateSetting(key, value);
      // Some VS Code builds resolve update() without actually persisting an
      // unregistered setting; verify before trusting it.
      if (updated[key] !== value) {
        throw new Error(`asmrOne.${key} 未被实际写入`);
      }
      if (key in this.settingOverrides) {
        delete this.settingOverrides[key];
        await this.ctx.saveSettingOverrides(this.settingOverrides);
      }
      return true;
    } catch (error) {
      logError(`写入设置失败：asmrOne.${key}`, error);
      (this.settingOverrides as Record<string, unknown>)[key] = value;
      await this.ctx.saveSettingOverrides(this.settingOverrides);
      return false;
    }
  }

  private noteUnregistered(keys: string[]): void {
    for (const key of keys) {
      logError(`配置未注册，已保存到扩展存储：asmrOne.${key}`);
    }
  }

  private async register(p: Params): Promise<AuthState> {
    const name = str(p.name).trim();
    const password = str(p.password);
    if (!name || !password) throw new Error("请输入用户名和密码。");
    const state = await this.ctx.auth.register(
      name,
      password,
      str(p.recommenderUuid).trim() || undefined,
    );
    this.ctx.onAuthChanged(state);
    this.ctx.library.invalidate();
    this.ctx.toast(`注册成功，欢迎 ${state.user.name}！`, "success");
    return state;
  }

  private async updateSettings(p: Params): Promise<AppSettings> {
    const key = str(p.key) as keyof AppSettings;
    if (!key || !(key in this.ctx.getSettings())) throw new Error("未知设置项。");
    const value = p.value as AppSettings[keyof AppSettings];
    const ok = await this.applySetting(key, value);
    if (!ok) this.noteUnregistered([key]);
    const settings = this.effectiveSettings();
    this.ctx.onSettingsChanged(settings);
    return settings;
  }

  private async updateSettingsMany(p: Params): Promise<AppSettings> {
    const patch = record(p.settings);
    const current = this.ctx.getSettings();
    const failed: string[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in current)) continue;
      const ok = await this.applySetting(
        key as keyof AppSettings,
        value as AppSettings[keyof AppSettings],
      );
      if (!ok) failed.push(key);
    }
    this.noteUnregistered(failed);
    const settings = this.effectiveSettings();
    this.ctx.onSettingsChanged(settings);
    return settings;
  }

  private async probeMirrors(): Promise<ApiMirrorProbe[]> {
    const results = await probeApiMirrors(this.ctx.proxy.effectiveProxy, 5000);
    this.ctx.onSettingsChanged(this.effectiveSettings());
    return results;
  }

  private async testSettings(p: Params): Promise<ProxyTestResult> {
    const current = this.ctx.getSettings();
    const candidate: AppSettings = {
      ...current,
      proxy: str(p.proxy, current.proxy),
      apiBaseUrl: str(p.apiBaseUrl, current.apiBaseUrl),
      proxyMode: normalizeProxyMode(p.proxyMode ?? current.proxyMode, current.proxyMode),
      forceCustomProxy:
        typeof p.forceCustomProxy === "boolean"
          ? p.forceCustomProxy
          : current.forceCustomProxy,
    };

    // Probe every candidate so the UI can show why a choice was made, then
    // verify the winning path with the real API client.
    const resolution = await this.ctx.proxy.resolve(candidate, true, true);
    if (!resolution.candidates.some((entry) => entry.ok)) {
      return {
        ok: false,
        latency: 0,
        message: resolution.error || "无法连接 asmr.one。",
        resolution,
      };
    }
    try {
      const api = this.ctx.createApi(candidate, resolution.effective);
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

  private async openExternal(p: Params): Promise<{ ok: boolean }> {
    const url = str(p.url);
    if (!/^https?:\/\//i.test(url)) throw new Error("只能打开 http(s) 链接。");
    await vscode.env.openExternal(vscode.Uri.parse(url));
    return { ok: true };
  }

  private async openUrl(p: Params): Promise<{ ok: boolean }> {
    return this.openExternal(p);
  }
}
