import type { AxiosInstance } from "axios";
import type { AppSettings, SearchParams, SortOrder, TagInfo } from "../shared/protocol";
import { createAxios, requestJson } from "./http";
import { errorMessage, log, logError } from "./logger";

export interface ApiUser {
  loggedIn: boolean;
  name: string;
  group?: string;
  email?: string | null;
  recommenderUuid?: string;
}

export interface LoginResult {
  user: ApiUser;
  token: string;
}

export interface RawCircle {
  id?: number;
  name?: string;
  source_id?: string;
  count?: number;
  i18n?: Record<string, { name?: string | null }>;
}

export interface RawVa {
  id?: string;
  name?: string;
  count?: number;
  i18n?: Record<string, { name?: string | null }>;
}

export interface RawTag {
  id: number;
  name: string;
  count?: number;
  i18n?: Record<string, { name?: string | null }>;
}

export interface RawWork {
  id: number;
  title?: string;
  name?: string;
  circle?: RawCircle;
  circle_id?: number;
  vas?: { id?: string; name?: string }[];
  tags?: RawTag[];
  nsfw?: boolean;
  release?: string;
  create_date?: string;
  dl_count?: number;
  price?: number;
  review_count?: number;
  rate_count?: number;
  rate_average_2dp?: number;
  duration?: number;
  has_subtitle?: boolean;
  age_category_string?: string;
  source_id?: string;
  source_url?: string;
  progress?: string | null;
  userRating?: number | null;
  review_text?: string | null;
  samCoverUrl?: string;
  thumbnailCoverUrl?: string;
  mainCoverUrl?: string;
  language_editions?: unknown[];
}

export interface RawTrack {
  type: string;
  title?: string;
  hash?: string;
  children?: RawTrack[];
  work?: { id?: number; source_id?: string; source_type?: string };
  workTitle?: string;
  mediaStreamUrl?: string;
  mediaDownloadUrl?: string;
  streamLowQualityUrl?: string;
  duration?: number;
  size?: number;
}

export interface RawPagination {
  currentPage: number;
  pageSize: number;
  totalCount: number;
}

export interface RawWorkList {
  works?: RawWork[];
  pagination?: RawPagination;
}

export interface RawPlaylist {
  id: string;
  name: string;
  privacy?: number;
  description?: string;
  works_count?: number;
  latestWorkID?: number;
}

export interface RawPlaylistList {
  playlists?: RawPlaylist[];
  pagination?: RawPagination;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function normalizeAxiosError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const maybe = error as {
    response?: { status?: number; data?: unknown };
    code?: string;
    message?: string;
  };
  if (maybe.response) {
    const status = maybe.response.status;
    let detail = "";
    const data = maybe.response.data;
    if (typeof data === "string" && data && data.length < 500) {
      detail = data
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    } else if (data && typeof data === "object") {
      const candidate = data as Record<string, unknown>;
      if (typeof candidate.error === "string") detail = candidate.error;
      else if (typeof candidate.message === "string") detail = candidate.message;
    }
    const code = status === 401 ? "UNAUTHORIZED" : status === 403 ? "FORBIDDEN" : undefined;
    return new ApiError(
      `请求失败（HTTP ${status ?? "?"}）${detail ? `：${detail.slice(0, 160)}` : ""}`,
      status,
      code,
    );
  }
  if (maybe.code === "ECONNABORTED" || /timeout/i.test(maybe.message || "")) {
    return new ApiError(
      "请求超时。请检查网络代理设置（asmrOne.proxy）是否能访问 asmr.one。",
      undefined,
      "TIMEOUT",
    );
  }
  if (maybe.code === "ENOTFOUND" || maybe.code === "EAI_AGAIN") {
    return new ApiError(
      "无法解析 asmr.one 域名。请设置 HTTP / SOCKS5 代理后重试。",
      undefined,
      "DNS",
    );
  }
  return new ApiError(errorMessage(error), undefined, maybe.code);
}

const NETWORK_FAILURE_CODES = new Set([
  "TIMEOUT",
  "DNS",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ERR_SOCKET_CLOSED",
]);

function isNetworkFailure(code: string | undefined): boolean {
  return Boolean(code && NETWORK_FAILURE_CODES.has(code));
}

function tagLocalizedName(tag: RawTag): string {
  return tag.name || tag.i18n?.["zh-cn"]?.name || tag.i18n?.["ja-jp"]?.name || "";
}

export class AsmrApi {
  private cachedKey = "";
  private client?: AxiosInstance;

  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly getToken: () => string | undefined,
    private readonly getProxy?: () => string,
    private readonly onNetworkFailure?: () => void,
  ) {}

  private proxy(): string {
    return this.getProxy ? this.getProxy() : this.getSettings().proxy;
  }

  private axios(): AxiosInstance {
    const settings = this.getSettings();
    const proxy = this.proxy();
    const key = `${proxy}|${settings.requestTimeout}|${settings.apiBaseUrl}`;
    if (!this.client || this.cachedKey !== key) {
      this.client = createAxios(proxy, settings.requestTimeout);
      this.cachedKey = key;
    }
    return this.client;
  }

  private baseUrl(): string {
    const base = this.getSettings().apiBaseUrl;
    return base.endsWith("/") ? base : `${base}/`;
  }

  private authHeaders(): Record<string, string> {
    const token = this.getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private buildUrl(route: string): string {
    return `${this.baseUrl()}${route.replace(/^\/+/, "")}`;
  }

  private async request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    route: string,
    options: {
      params?: Record<string, string | number | boolean | undefined>;
      data?: unknown;
      auth?: boolean;
    } = {},
  ): Promise<T> {
    const url = /^https?:\/\//i.test(route) ? route : this.buildUrl(route);
    try {
      const result = await requestJson<T>(this.axios(), method, url, {
        params: options.params,
        data: options.data,
        headers: options.auth === false ? {} : this.authHeaders(),
      });
      if (result && typeof result === "object" && "error" in result) {
        const message = (result as { error?: unknown }).error;
        throw new ApiError(typeof message === "string" ? message : "服务器返回了错误");
      }
      return result;
    } catch (error) {
      const normalized = normalizeAxiosError(error);
      if (normalized.status !== 401) {
        logError(`${method} ${route} 失败: ${normalized.message}`);
      }
      if (normalized.status === undefined && isNetworkFailure(normalized.code)) {
        this.onNetworkFailure?.();
      }
      throw normalized;
    }
  }

  async login(name: string, password: string): Promise<LoginResult> {
    const result = await this.request<LoginResult>("POST", "auth/me", {
      data: { name, password },
      auth: false,
    });
    if (!result?.token || !result?.user) {
      throw new ApiError("登录响应格式不正确");
    }
    log(`已登录 asmr.one：${result.user.name}`);
    return result;
  }

  async me(): Promise<{ user?: ApiUser }> {
    return this.request<{ user?: ApiUser }>("GET", "auth/me");
  }

  /** Whether the site currently allows new registrations. */
  async registrationStatus(): Promise<boolean> {
    const result = await this.request<{ reg?: boolean }>("GET", "auth/reg", {
      auth: false,
    });
    return Boolean(result?.reg);
  }

  async register(
    name: string,
    password: string,
    recommenderUuid?: string,
  ): Promise<LoginResult> {
    const data: Record<string, unknown> = { name, password };
    if (recommenderUuid) data.recommenderUuid = recommenderUuid;
    const result = await this.request<LoginResult>("POST", "auth/reg", {
      data,
      auth: false,
    });
    if (!result?.token || !result?.user) {
      throw new ApiError("注册响应格式不正确");
    }
    log(`已注册 asmr.one 账号：${result.user.name}`);
    return result;
  }

  private listParams(
    page: number,
    pageSize: number,
    order: SortOrder,
    asc: boolean,
    subtitle: boolean,
  ): Record<string, string> {
    return {
      page: String(page),
      pageSize: String(pageSize),
      subtitle: subtitle ? "1" : "0",
      order,
      sort: asc ? "asc" : "desc",
    };
  }

  async listWorks(
    page: number,
    pageSize: number,
    order: SortOrder,
    asc: boolean,
    subtitle: boolean,
  ): Promise<RawWorkList> {
    return this.request<RawWorkList>("GET", "works", {
      params: this.listParams(page, pageSize, order, asc, subtitle),
    });
  }

  async popular(page: number, subtitle: boolean): Promise<RawWorkList> {
    return this.request<RawWorkList>("POST", "recommender/popular", {
      data: {
        keyword: " ",
        page,
        subtitle: subtitle ? 1 : 0,
        localSubtitledWorks: [],
        withPlaylistStatus: [],
      },
    });
  }

  async recommend(
    page: number,
    subtitle: boolean,
    recommenderUuid: string,
  ): Promise<RawWorkList> {
    return this.request<RawWorkList>("POST", "recommender/recommend-for-user", {
      data: {
        keyword: " ",
        recommenderUuid,
        page,
        subtitle: subtitle ? 1 : 0,
        localSubtitledWorks: [],
        withPlaylistStatus: [],
      },
    });
  }

  /** Works similar to `itemId` (numeric work id). May be empty for guests. */
  async similarWorks(itemId: number): Promise<RawWorkList> {
    return this.request<RawWorkList>("POST", "recommender/item-neighbors", {
      data: {
        keyword: "",
        itemId,
        localSubtitledWorks: [],
        withPlaylistStatus: [],
      },
    });
  }

  async search(params: SearchParams, page: number, pageSize: number): Promise<RawWorkList> {
    const filters: string[] = [];
    const clean = (value: string) => value.replace(/\$/g, "").trim();
    for (const tag of params.tags) {
      const value = clean(tag);
      if (value) filters.push(`$tag:${value}$`);
    }
    for (const tag of params.greyTags) {
      const value = clean(tag);
      if (value) filters.push(`$tagw:${value}$`);
    }
    if (params.circle.trim()) filters.push(`$circle:${clean(params.circle)}$`);
    if (params.va.trim()) filters.push(`$va:${clean(params.va)}$`);
    if (params.age) filters.push(`$age:${params.age}$`);
    if (params.keyword.trim()) filters.push(params.keyword.trim());
    const content = filters.join(" ");
    const query = this.listParams(page, pageSize, params.order, params.asc, params.subtitle);
    if (!content) {
      return this.request<RawWorkList>("GET", "works", { params: query });
    }
    // encodeURIComponent keeps the filter delimiters safe for the path segment.
    const encoded = encodeURIComponent(content).replace(/%2F/gi, "%252F");
    return this.request<RawWorkList>("GET", `search/${encoded}`, { params: query });
  }

  async getWork(workId: number): Promise<RawWork> {
    return this.request<RawWork>("GET", `work/${workId}`);
  }

  async getTracks(workId: number): Promise<RawTrack[]> {
    const result = await this.request<RawTrack[] | { error?: string }>(
      "GET",
      `tracks/${workId}`,
      {
        params: { v: "2" },
      },
    );
    if (!Array.isArray(result)) {
      throw new ApiError((result as { error?: string })?.error || "服务器没有返回可用的音轨");
    }
    return result;
  }

  async getTags(): Promise<TagInfo[]> {
    const result = await this.request<RawTag[]>("GET", "tags/");
    if (!Array.isArray(result)) return [];
    return result
      .map((tag) => ({ id: tag.id, name: tagLocalizedName(tag), count: tag.count }))
      .filter((tag) => Boolean(tag.name))
      .sort((a, b) => (b.count || 0) - (a.count || 0));
  }

  async getCircles(): Promise<RawCircle[]> {
    const result = await this.request<RawCircle[]>("GET", "circles");
    return Array.isArray(result) ? result : [];
  }

  async getVas(): Promise<RawVa[]> {
    const result = await this.request<RawVa[]>("GET", "vas");
    return Array.isArray(result) ? result : [];
  }

  /** `works?order=betterRandom` behind the 「随心听」 tab. */
  async randomWorks(page: number, pageSize: number, subtitle: boolean): Promise<RawWorkList> {
    return this.request<RawWorkList>("GET", "works", {
      params: {
        page: String(page),
        pageSize: String(pageSize),
        subtitle: subtitle ? "1" : "0",
        order: "betterRandom",
      },
    });
  }

  async getReviews(page = 1, pageSize = 100, progress?: string): Promise<RawWorkList> {
    const params: Record<string, string | number> = {
      order: "id",
      sort: "asc",
      page,
      pageSize,
    };
    if (progress) params.filter = progress;
    return this.request<RawWorkList>("GET", "review", { params });
  }

  /** Loads every work ID in the account's favourites (paged `GET review`). */
  async getAllReviewIds(): Promise<number[]> {
    const pageSize = 100;
    const ids = new Set<number>();
    const collect = (result: RawWorkList | undefined): void => {
      const works = Array.isArray(result?.works) ? result.works : [];
      for (const work of works) {
        if (typeof work.id === "number" && work.id > 0) ids.add(work.id);
      }
    };
    const first = await this.getReviews(1, pageSize);
    collect(first);
    const total = first?.pagination?.totalCount || 0;
    if (total <= 0) {
      // Unknown total: fall back to sequential paging.
      for (let page = 2; page <= 50; page += 1) {
        const result = await this.getReviews(page, pageSize);
        const works = Array.isArray(result?.works) ? result.works : [];
        if (!works.length) break;
        collect(result);
        if (page * pageSize >= (result?.pagination?.totalCount || 0)) break;
      }
      return [...ids];
    }
    const pages = Math.min(50, Math.ceil(total / pageSize));
    const queue = Array.from({ length: Math.max(0, pages - 1) }, (_, index) => index + 2);
    const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length) {
        const page = queue.shift();
        if (!page) break;
        try {
          collect(await this.getReviews(page, pageSize));
        } catch {
          // A single failed page should not drop the whole index.
        }
      }
    });
    await Promise.all(workers);
    return [...ids];
  }

  async saveReview(
    workId: number,
    changes: { rating?: number | null; reviewText?: string; progress?: string | null },
  ): Promise<void> {
    const body: Record<string, unknown> = { work_id: workId };
    if ("rating" in changes) body.rating = changes.rating;
    if ("reviewText" in changes) body.review_text = changes.reviewText;
    if ("progress" in changes) body.progress = changes.progress;
    const result = await this.request<{ message?: unknown }>("PUT", "review", {
      data: body,
      params: { starOnly: "false" },
    });
    if (!result || typeof result.message !== "string") {
      throw new ApiError("保存收藏失败：服务器没有确认结果。");
    }
  }

  async deleteReview(workId: number): Promise<void> {
    await this.request("DELETE", "review", { params: { work_id: workId } });
  }

  async getPlaylists(page = 1, pageSize = 100, filterBy = "all"): Promise<RawPlaylistList> {
    return this.request<RawPlaylistList>("GET", "playlist/get-playlists", {
      params: { page, pageSize, filterBy },
    });
  }

  async getPlaylistWorks(playlistId: string, page = 1, pageSize = 30): Promise<RawWorkList> {
    return this.request<RawWorkList>("GET", "playlist/get-playlist-works", {
      params: { id: playlistId, page, pageSize },
    });
  }

  async createPlaylist(name: string, description = "", privacy = 0): Promise<{ id: string }> {
    return this.request<{ id: string }>("POST", "playlist/create-playlist", {
      data: {
        name,
        description,
        privacy,
        locale: "zh-CN",
        works: [],
      },
    });
  }

  async editPlaylist(
    playlistId: string,
    data: { name: string; description: string; privacy: number },
  ): Promise<unknown> {
    return this.request("POST", "playlist/edit-playlist-metadata", {
      data: { id: playlistId, data },
    });
  }

  async addWorksToPlaylist(playlistId: string, workIds: number[]): Promise<unknown> {
    return this.request("POST", "playlist/add-works-to-playlist", {
      data: { id: playlistId, works: workIds },
    });
  }

  async removeWorksFromPlaylist(playlistId: string, workIds: number[]): Promise<unknown> {
    return this.request("POST", "playlist/remove-works-from-playlist", {
      data: { id: playlistId, works: workIds },
    });
  }

  async deletePlaylist(playlistId: string): Promise<unknown> {
    return this.request("POST", "playlist/delete-playlist", {
      data: { id: playlistId },
    });
  }

  async ping(): Promise<{ latency: number }> {
    const started = Date.now();
    await this.request<RawWorkList>("GET", "works", {
      params: { page: 1, pageSize: 1 },
      auth: false,
    });
    return { latency: Date.now() - started };
  }

  async testConnection(): Promise<{ ok: boolean; latency: number; user?: string }> {
    const started = Date.now();
    const result = await this.me();
    return {
      ok: Boolean(result?.user?.loggedIn),
      latency: Date.now() - started,
      user: result?.user?.name,
    };
  }
}
