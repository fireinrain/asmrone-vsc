import type {
  ListeningStats,
  PlaylistSummary,
  ReviewState,
  WorkListResult,
} from "../../shared/protocol";
import { isReviewProgress } from "../../shared/protocol";
import { ApiError, type AsmrApi, type RawPlaylist } from "../api";
import { num, str, type Params } from "../routerParams";
import type { RouteHandler, RouteDeps } from "./routeDeps";

function isGuest(deps: RouteDeps): boolean {
  return deps.ctx.auth.currentUser.isGuest;
}

function requireAccount(deps: RouteDeps): void {
  if (!isGuest(deps)) return;
  throw new ApiError(
    "请先登录 asmr.one 账号后再使用收藏 / 列表功能。",
    undefined,
    "LOGIN_REQUIRED",
  );
}

async function favorites(deps: RouteDeps, p: Params): Promise<WorkListResult> {
  const settings = deps.settings();
  const page = Math.max(1, Math.floor(num(p.page, 1)));
  const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
  if (isGuest(deps)) {
    return { works: [], page, pageSize, total: 0, mode: "favorites" };
  }
  const filter = isReviewProgress(p.filter) ? p.filter : undefined;
  const result = await deps.ctx.api.getReviews(page, pageSize, filter);
  return deps.toListResult(result, page, pageSize, "favorites");
}

async function favoriteBundle(deps: RouteDeps): Promise<{ ids: number[]; count: number }> {
  const ids = await deps.favorites.refresh(deps.ctx.api, isGuest(deps));
  deps.ctx.onFavoritesChanged(ids);
  return { ids, count: ids.length };
}

async function saveFavorite(deps: RouteDeps, p: Params): Promise<ReviewState> {
  const workId = Math.floor(num(p.workId, 0));
  if (!workId) throw new Error("缺少作品 ID。");
  requireAccount(deps);
  const rawRating = num(p.rating, 0);
  const rating = rawRating >= 1 ? Math.min(5, Math.round(rawRating)) : null;
  const reviewText = str(p.reviewText).slice(0, 4000);
  const progress = isReviewProgress(p.progress) ? p.progress : null;
  const hasReview = Boolean(rating || reviewText.trim() || progress);
  if (hasReview) {
    await deps.ctx.api.saveReview(workId, { rating, reviewText, progress });
    deps.favorites.add(workId);
  } else {
    // An all-empty review is the site's way of clearing the favourite.
    await deps.ctx.api.deleteReview(workId);
    deps.favorites.remove(workId);
  }
  deps.ctx.onFavoritesChanged(deps.favorites.snapshot());
  deps.ctx.toast(hasReview ? "已保存收藏。" : "已取消收藏。", "success");
  deps.ctx.library.invalidate(workId);
  return { workId, rating, reviewText, progress, hasReview };
}

async function removeFavorite(deps: RouteDeps, p: Params): Promise<ReviewState> {
  const workId = Math.floor(num(p.workId, 0));
  if (!workId) throw new Error("缺少作品 ID。");
  requireAccount(deps);
  await deps.ctx.api.deleteReview(workId);
  deps.favorites.remove(workId);
  deps.ctx.onFavoritesChanged(deps.favorites.snapshot());
  deps.ctx.toast("已取消收藏。", "success");
  deps.ctx.library.invalidate(workId);
  return { workId, rating: null, reviewText: "", progress: null, hasReview: false };
}

function toPlaylistSummary(raw: RawPlaylist): PlaylistSummary {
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
export async function loadPlaylists(
  api: AsmrApi,
  guest: boolean,
  page = 1,
  pageSize = 100,
): Promise<PlaylistSummary[]> {
  if (guest) return [];
  const result = await api.getPlaylists(page, pageSize, "all");
  const playlists = Array.isArray(result?.playlists) ? result.playlists : [];
  return playlists
    .map((raw) => toPlaylistSummary(raw))
    .filter((playlist) => !playlist.system);
}

async function listPlaylists(deps: RouteDeps): Promise<PlaylistSummary[]> {
  return loadPlaylists(deps.ctx.api, isGuest(deps));
}

async function playlistWorks(deps: RouteDeps, p: Params): Promise<WorkListResult> {
  const id = str(p.id);
  if (!id) throw new Error("缺少列表 ID。");
  const settings = deps.settings();
  const page = Math.max(1, Math.floor(num(p.page, 1)));
  const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, settings.pageSize))));
  if (isGuest(deps)) {
    return { works: [], page, pageSize, total: 0, mode: "playlist" };
  }
  const result = await deps.ctx.api.getPlaylistWorks(id, page, pageSize);
  return deps.toListResult(result, page, pageSize, "playlist");
}

function normalizePrivacy(value: unknown): number {
  const privacy = Math.floor(num(value, 0));
  return privacy === 1 || privacy === 2 ? privacy : 0;
}

async function createPlaylist(deps: RouteDeps, p: Params): Promise<PlaylistSummary[]> {
  requireAccount(deps);
  const name = str(p.name).trim();
  if (!name) throw new Error("请输入列表名称。");
  const created = await deps.ctx.api.createPlaylist(
    name,
    str(p.description),
    normalizePrivacy(p.privacy),
  );
  if (!created?.id) throw new ApiError("创建列表失败：服务器没有返回列表 ID。");
  const workId = Math.floor(num(p.workId, 0));
  if (workId > 0) await deps.ctx.api.addWorksToPlaylist(created.id, [workId]);
  deps.ctx.toast(`已创建列表「${name}」。`, "success");
  return loadPlaylists(deps.ctx.api, isGuest(deps));
}

async function editPlaylist(deps: RouteDeps, p: Params): Promise<PlaylistSummary[]> {
  requireAccount(deps);
  const id = str(p.id);
  const name = str(p.name).trim();
  if (!id) throw new Error("缺少列表 ID。");
  if (!name) throw new Error("请输入列表名称。");
  await deps.ctx.api.editPlaylist(id, {
    name,
    description: str(p.description),
    privacy: normalizePrivacy(p.privacy),
  });
  deps.ctx.toast("列表信息已更新。", "success");
  return loadPlaylists(deps.ctx.api, isGuest(deps));
}

async function deletePlaylist(deps: RouteDeps, p: Params): Promise<PlaylistSummary[]> {
  requireAccount(deps);
  const id = str(p.id);
  if (!id) throw new Error("缺少列表 ID。");
  await deps.ctx.api.deletePlaylist(id);
  deps.ctx.toast("列表已删除。", "success");
  return loadPlaylists(deps.ctx.api, isGuest(deps));
}

async function addWorkToPlaylist(deps: RouteDeps, p: Params): Promise<PlaylistSummary[]> {
  requireAccount(deps);
  const id = str(p.id ?? p.playlistId);
  const workId = Math.floor(num(p.workId, 0));
  if (!id || !workId) throw new Error("缺少列表或作品 ID。");
  await deps.ctx.api.addWorksToPlaylist(id, [workId]);
  deps.ctx.toast("已添加到列表。", "success");
  return loadPlaylists(deps.ctx.api, isGuest(deps));
}

async function removeWorkFromPlaylist(deps: RouteDeps, p: Params): Promise<PlaylistSummary[]> {
  requireAccount(deps);
  const id = str(p.id ?? p.playlistId);
  const workId = Math.floor(num(p.workId, 0));
  if (!id || !workId) throw new Error("缺少列表或作品 ID。");
  await deps.ctx.api.removeWorksFromPlaylist(id, [workId]);
  deps.ctx.toast("已从列表移除。", "success");
  return loadPlaylists(deps.ctx.api, isGuest(deps));
}

function statsSnapshot(deps: RouteDeps): ListeningStats {
  const stats = deps.ctx.store.getStats();
  return {
    ...stats,
    favoriteCount: deps.favorites.size,
    topWorks: stats.topWorks.map((work) => {
      const remote = work.coverRemoteUrl || "";
      const coverUrl = remote.startsWith("local:")
        ? deps.ctx.media.localUrl(remote.slice(6))
        : remote
          ? deps.ctx.media.imageUrl(remote)
          : "";
      return { ...work, coverUrl };
    }),
  };
}

function resetStats(deps: RouteDeps): ListeningStats {
  deps.ctx.store.resetStats();
  deps.ctx.toast("已重置统计。", "success");
  return statsSnapshot(deps);
}

/** Favourites, playlists and listening statistics. */
export const socialRoutes: Record<string, RouteHandler> = {
  "favorites/list": (deps, p) => favorites(deps, p),
  "favorites/ids": (deps) => favoriteBundle(deps),
  "favorites/save": (deps, p) => saveFavorite(deps, p),
  "favorites/remove": (deps, p) => removeFavorite(deps, p),
  "playlists/list": (deps) => listPlaylists(deps),
  "playlists/works": (deps, p) => playlistWorks(deps, p),
  "playlists/create": (deps, p) => createPlaylist(deps, p),
  "playlists/edit": (deps, p) => editPlaylist(deps, p),
  "playlists/delete": (deps, p) => deletePlaylist(deps, p),
  "playlists/addWork": (deps, p) => addWorkToPlaylist(deps, p),
  "playlists/removeWork": (deps, p) => removeWorkFromPlaylist(deps, p),
  "stats/get": (deps) => statsSnapshot(deps),
  "stats/reset": (deps) => resetStats(deps),
};
