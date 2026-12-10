import * as vscode from "vscode";
import type {
  AppSettings,
  AuthState,
  Bootstrap,
  HistoryEntry,
  PlaylistSummary,
  PlayerState,
  ProxyResolution,
  ProxyTestResult,
  QueueState,
  ReviewProgress,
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
  isReviewProgress,
  normalizeProxyMode,
  REVIEW_PROGRESS_VALUES,
} from "../shared/protocol";
import type { AsmrApi, RawPlaylist, RawWork, RawWorkList } from "./api";
import { ApiError } from "./api";
import type { AuthService } from "./auth";
import { toReviewState, toWorkSummary } from "./convert";
import type { Library } from "./library";
import type { MediaServer } from "./mediaServer";
import type { PlayerManager } from "./player";
import type { ProxyResolver } from "./proxyResolver";
import type { Store } from "./store";

type ToastKind = "info" | "success" | "error";

export interface RouterContext {
  version: string;
  api: AsmrApi;
  auth: AuthService;
  library: Library;
  store: Store;
  player: PlayerManager;
  media: MediaServer;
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

/** Accepts a WorkSummary snapshot sent by the webview for list operations. */
function providedWork(value: unknown): WorkSummary | undefined {
  const raw = record(value);
  if (typeof raw.id !== "number" || !Number.isFinite(raw.id) || raw.id <= 0) return undefined;
  if (typeof raw.title !== "string" || !raw.title.trim()) return undefined;
  return value as WorkSummary;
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

export class Router {
  private tagCache?: { tags: TagInfo[]; at: number };
  private favoriteIds = new Set<number>();

  constructor(private readonly ctx: RouterContext) {}

  isFavorite(workId: number): boolean {
    return this.favoriteIds.has(workId);
  }

  favoriteIdsSnapshot(): number[] {
    return [...this.favoriteIds];
  }

  /** Refreshes the cached favourite index; failures keep the previous set. */
  async refreshFavorites(): Promise<number[]> {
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
      case "work/detail":
        return this.workDetail(p);
      case "work/tracks":
        return this.workTracks(p);
      case "work/play":
        return this.playWork(p);
      case "work/enqueue":
        return this.enqueueWork(p);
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
      case "favorites/list":
        return this.favorites(p);
      case "favorites/ids":
        return this.favoriteBundle();
      case "favorites/save":
        return this.saveFavorite(p);
      case "favorites/remove":
        return this.removeFavorite(p);
      case "history/list":
        return this.history(p);
      case "history/clear":
        this.ctx.store.clearHistory();
        this.ctx.onHistoryChanged();
        this.ctx.toast("已清空播放历史。", "success");
        return [] as HistoryEntry[];
      case "auth/state":
        return this.ctx.auth.authState;
      case "auth/login":
        return this.login(p);
      case "auth/logout": {
        const state = await this.ctx.auth.logout();
        this.ctx.onAuthChanged(state);
        this.ctx.toast("已退出登录，当前使用访客账号。", "success");
        return state;
      }
      case "auth/test":
        return this.ctx.api.testConnection();
      case "settings/get":
        return this.ctx.getSettings();
      case "settings/update":
        return this.updateSettings(p);
      case "settings/updateMany":
        return this.updateSettingsMany(p);
      case "settings/test":
        return this.testSettings(p);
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
        await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:asmrone.asmr-one");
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
      default:
        throw new Error(`未知操作：${method}`);
    }
  }

  private async bootstrap(): Promise<Bootstrap> {
    const settings = this.ctx.getSettings();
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
    return this.filterNsfw(works.map((raw: RawWork) => toWorkSummary(raw, this.ctx.media)));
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

  private favorites(p: Params): WorkListResult {
    const settings = this.ctx.getSettings();
    const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
    const all = this.filterNsfw(
      this.ctx.store.listFavorites(this.ctx.media).map((entry) => entry.work),
    );
    const page = clampPage(p.page, all.length, pageSize);
    return {
      works: paginate(all, page, pageSize),
      page,
      pageSize,
      total: all.length,
      mode: "favorites",
    };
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

  private async workDetail(p: Params): Promise<{
    work: WorkDetail;
    tracks: WorkTracks;
    favorite: boolean;
    queue: QueueState;
  }> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    const work = await this.ctx.library.getDetail(workId, bool(p.force));
    const tracks = await this.ctx.library.getTracks(work, bool(p.force));
    return {
      work,
      tracks,
      favorite: this.ctx.store.isFavorite(workId),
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

  private async toggleFavorite(p: Params): Promise<{
    favorited: boolean;
    favorites: FavoriteEntry[];
  }> {
    const workId = Math.floor(num(p.workId, 0));
    if (!workId) throw new Error("缺少作品 ID。");
    let work: WorkSummary | undefined = this.ctx.store
      .listFavorites(this.ctx.media)
      .find((entry) => entry.work.id === workId)?.work;
    if (!work) {
      const current = this.ctx.player.current();
      if (current && current.workId === workId) {
        work = this.ctx.library.cachedWorkList.find((entry) => entry.id === workId);
      }
    }
    if (!work) {
      work = await this.ctx.library.getDetail(workId);
    }
    const favorited = this.ctx.store.toggleFavorite(work);
    this.ctx.onFavoritesChanged();
    this.ctx.toast(favorited ? "已加入收藏。" : "已取消收藏。", "success");
    return {
      favorited,
      favorites: this.ctx.store.listFavorites(this.ctx.media),
    };
  }

  private listBundle(listId: string): {
    list: CustomList;
    lists: CustomListSummary[];
  } {
    const list = this.ctx.store.getCustomList(listId, this.ctx.media);
    if (!list) throw new Error("列表不存在或已被删除。");
    return { list, lists: this.ctx.store.listCustomLists(this.ctx.media) };
  }

  private customList(p: Params): CustomList {
    const id = str(p.id ?? p.listId);
    const list = this.ctx.store.getCustomList(id, this.ctx.media);
    if (!list) throw new Error("列表不存在或已被删除。");
    return list;
  }

  private createList(p: Params): { list: CustomList; lists: CustomListSummary[] } {
    const name = str(p.name).trim();
    if (!name) throw new Error("请输入列表名称。");
    const created = this.ctx.store.createCustomList(name, str(p.description));
    this.ctx.onListsChanged();
    this.ctx.toast(`已创建列表「${created.name}」。`, "success");
    return this.listBundle(created.id);
  }

  private updateList(p: Params): { list: CustomList; lists: CustomListSummary[] } {
    const id = str(p.id ?? p.listId);
    const updated = this.ctx.store.updateCustomList(id, {
      name: typeof p.name === "string" ? p.name : undefined,
      description: typeof p.description === "string" ? p.description : undefined,
    });
    if (!updated) throw new Error("列表不存在或已被删除。");
    this.ctx.onListsChanged();
    return this.listBundle(id);
  }

  private deleteList(p: Params): CustomListSummary[] {
    const id = str(p.id ?? p.listId);
    const list = this.ctx.store.getCustomList(id, this.ctx.media);
    if (!list) throw new Error("列表不存在或已被删除。");
    this.ctx.store.deleteCustomList(id);
    this.ctx.onListsChanged();
    this.ctx.toast(`已删除列表「${list.name}」。`, "success");
    return this.ctx.store.listCustomLists(this.ctx.media);
  }

  private async addWorkToList(p: Params): Promise<{
    list: CustomList;
    lists: CustomListSummary[];
  }> {
    const id = str(p.id ?? p.listId);
    const workId = Math.floor(num(p.workId, 0));
    const note = str(p.note);
    if (!this.ctx.store.getCustomList(id, this.ctx.media)) {
      throw new Error("列表不存在或已被删除。");
    }
    let work = providedWork(p.work);
    if (!work) {
      if (!workId) throw new Error("缺少作品 ID。");
      work = await this.ctx.library.getDetail(workId);
    }
    const list = this.ctx.store.addWorkToList(id, work, note);
    if (!list) throw new Error("列表不存在或已被删除。");
    this.ctx.onListsChanged();
    this.ctx.toast(
      note.trim()
        ? `已标记并评论到「${list.name}」。`
        : `已存入列表「${list.name}」。`,
      "success",
    );
    return this.listBundle(id);
  }

  private removeWorkFromList(p: Params): {
    list: CustomList;
    lists: CustomListSummary[];
  } {
    const id = str(p.id ?? p.listId);
    const workId = Math.floor(num(p.workId, 0));
    this.ctx.store.removeWorkFromList(id, workId);
    this.ctx.onListsChanged();
    return this.listBundle(id);
  }

  private setListNote(p: Params): {
    list: CustomList;
    lists: CustomListSummary[];
  } {
    const id = str(p.id ?? p.listId);
    const workId = Math.floor(num(p.workId, 0));
    this.ctx.store.setListNote(id, workId, str(p.note));
    this.ctx.onListsChanged();
    return this.listBundle(id);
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

  private async updateSettings(p: Params): Promise<AppSettings> {
    const key = str(p.key) as keyof AppSettings;
    if (!key || !(key in this.ctx.getSettings())) throw new Error("未知设置项。");
    const value = p.value as AppSettings[keyof AppSettings];
    const settings = await this.ctx.updateSetting(key, value);
    this.ctx.onSettingsChanged(settings);
    return settings;
  }

  private async updateSettingsMany(p: Params): Promise<AppSettings> {
    const patch = record(p.settings);
    const current = this.ctx.getSettings();
    let settings = current;
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in current)) continue;
      settings = await this.ctx.updateSetting(
        key as keyof AppSettings,
        value as AppSettings[keyof AppSettings],
      );
    }
    this.ctx.onSettingsChanged(settings);
    return settings;
  }

  private async testSettings(p: Params): Promise<ProxyTestResult> {
    const current = this.ctx.getSettings();
    const candidate: AppSettings = {
      ...current,
      proxy: str(p.proxy, current.proxy),
      apiBaseUrl: str(p.apiBaseUrl, current.apiBaseUrl),
      proxyMode: normalizeProxyMode(p.proxyMode ?? current.proxyMode, current.proxyMode),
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
