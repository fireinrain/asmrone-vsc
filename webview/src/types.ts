import type {
  QueueState,
  ReviewState,
  WorkDetail,
  WorkListResult,
  WorkSummary,
  WorkTracks,
} from "../../shared/protocol";

export type Tab =
  | "recommend"
  | "latest"
  | "popular"
  | "random"
  | "search"
  | "favorites"
  | "history"
  | "playlists"
  | "local"
  | "downloads"
  | "stats";

export interface DetailPayload {
  work: WorkDetail;
  tracks: WorkTracks;
  favorite: boolean;
  review: ReviewState;
  queue: QueueState;
}

/** Minimal work info the favourite dialog needs. */
export interface FavoriteTarget {
  workId: number;
  title: string;
  coverUrl?: string;
  review: ReviewState;
}

export interface ToastEntry {
  id: number;
  message: string;
  kind: "info" | "success" | "error";
}

export type ListResult = WorkListResult;

export const TAB_LABELS: Array<{ id: Tab; label: string }> = [
  { id: "recommend", label: "推荐" },
  { id: "latest", label: "最新" },
  { id: "popular", label: "热门" },
  { id: "search", label: "搜索" },
  { id: "favorites", label: "收藏" },
  { id: "playlists", label: "列表" },
  { id: "random", label: "随心听" },
  { id: "history", label: "历史" },
  { id: "local", label: "本地" },
  { id: "downloads", label: "下载" },
  { id: "stats", label: "统计" },
];

/** Rebuilds the review/favourite state from a work summary sent by the API. */
export function reviewFromWork(work: WorkSummary): ReviewState {
  const rating =
    typeof work.userRating === "number" && work.userRating > 0
      ? Math.min(5, Math.round(work.userRating))
      : null;
  const reviewText = work.reviewText || "";
  const progress = work.progress || null;
  return {
    workId: work.id,
    rating,
    reviewText,
    progress,
    hasReview: Boolean(rating || reviewText.trim() || progress),
  };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 10000) return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}万`;
  return String(value);
}

export function formatDate(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
