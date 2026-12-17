import * as vscode from "vscode";
import type {
  AppSettings,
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
  QueueItem,
  QueueState,
  ReviewState,
  TagInfo,
  WorkDetail,
  WorkListResult,
  WorksMode,
  WorkTracks,
  WorkSummary,
} from "../shared/protocol";
import { DEFAULT_SETTINGS, isReviewProgress } from "../shared/protocol";
import type { RawPlaylist, RawWork, RawWorkList } from "./api";
import { ApiError } from "./api";
import { AuthService } from "./auth";
import { listBuiltinBackgrounds } from "./backgrounds";
import { toReviewState, toWorkSummary } from "./convert";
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
import { FavoriteIndex } from "./favoriteIndex";
import { logError } from "./logger";
import { accountRoutes } from "./routes/accountRoutes";
import { mediaRoutes } from "./routes/mediaRoutes";
import { loadPlaylists, socialRoutes } from "./routes/socialRoutes";
import type { RouteDeps } from "./routes/routeDeps";
import type { RouterContext } from "./routerContext";
import {
  bool,
  clampPage,
  num,
  paginate,
  record,
  str,
  toSearchParams,
  toSortOrder,
} from "./routerParams";
import type { Params } from "./routerParams";

export type { RouterContext } from "./routerContext";

export class Router {
  private tagCache?: { tags: TagInfo[]; at: number };
  private catalogCache?: { data: CatalogResult; at: number };
  private readonly favoriteIndex = new FavoriteIndex();
  /** Values that could not be persisted because the setting is unregistered. */
  private settingOverrides: Partial<AppSettings> = {};

  constructor(private readonly ctx: RouterContext) {
    this.settingOverrides = { ...ctx.settingOverrides };
  }

  /** The effective settings, including values kept in extension storage. */
  settingsSnapshot(): AppSettings {
    return this.effectiveSettings();
  }

  private routeDeps(): RouteDeps {
    return {
      ctx: this.ctx,
      settings: () => this.effectiveSettings(),
      applySetting: (key, value) => this.applySetting(key, value),
      noteUnregistered: (keys) => this.noteUnregistered(keys),
      favorites: this.favoriteIndex,
      toListResult: (raw, page, pageSize, mode) => this.toListResult(raw, page, pageSize, mode),
    };
  }

  isFavorite(workId: number): boolean {
    return this.favoriteIndex.isFavorite(workId);
  }

  favoriteIdsSnapshot(): number[] {
    return this.favoriteIndex.snapshot();
  }

  private get isGuest(): boolean {
    return this.ctx.auth.currentUser.isGuest;
  }

  /** Refreshes the cached favourite index; failures keep the previous set. */
  async refreshFavorites(): Promise<number[]> {
    return this.favoriteIndex.refresh(this.ctx.api, this.isGuest);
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
    const deps = this.routeDeps();
    const media = mediaRoutes[method];
    if (media) return media(deps, p);
    const social = socialRoutes[method];
    if (social) return social(deps, p);
    const account = accountRoutes[method];
    if (account) return account(deps, p);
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
      case "history/list":
        return this.history(p);
      case "history/clear":
        this.ctx.store.clearHistory();
        this.ctx.onHistoryChanged();
        this.ctx.toast("已清空播放历史。", "success");
        return [] as HistoryEntry[];
      case "auth/state":
        return this.ctx.auth.authState;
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
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          "@ext:fireinrain.asmr-one",
        );
        return { ok: true };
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
        raw === undefined || raw === null || raw === "" || raw === DEFAULT_SETTINGS[key];
      if (isDefault) {
        Object.assign(merged, { [key]: this.settingOverrides[key] });
      }
    }
    const downloadDir = this.ctx.downloads.downloadDir;
    if (downloadDir !== merged.downloadDir) merged.downloadDir = downloadDir;
    const backgroundPath =
      merged.backgroundType === "remote"
        ? this.ctx.remoteBackground?.current() || ""
        : merged.backgroundImage;
    merged.backgroundImageUrl = backgroundPath
      ? this.ctx.media.backgroundUrl(undefined, backgroundPath)
      : "";
    return merged;
  }

  private async bootstrap(): Promise<Bootstrap> {
    const settings = this.effectiveSettings();
    await this.refreshFavorites();
    const playlists = await loadPlaylists(this.ctx.api, this.isGuest).catch(
      () => [] as PlaylistSummary[],
    );
    return {
      version: this.ctx.version,
      settings,
      proxy: this.ctx.proxy.resolution(),
      auth: this.ctx.auth.authState,
      favoriteIds: this.favoriteIndex.snapshot(),
      favoriteCount: this.favoriteIndex.size,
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
    const mapped = this.filterNsfw(
      works.map((raw: RawWork) => toWorkSummary(raw, this.ctx.media)),
    );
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

  private history(p: Params): WorkListResult {
    const settings = this.ctx.getSettings();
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
    // The raw resource list is only needed by the download manager, so it is
    // not duplicated into the webview payload.
    const { resources: _rawResources, ...viewTracks } = tracks;
    return {
      work,
      tracks: viewTracks,
      favorite: this.favoriteIndex.isFavorite(workId),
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

  private async groupItems(p: Params): Promise<{ groupKey: string; items: QueueItem[] }> {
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
