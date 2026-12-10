import type {
  AudioFolder,
  AudioTrack,
  PreferredAudio,
  QueueItem,
  ReviewState,
  TagInfo,
  WorkDetail,
  WorkSummary,
  WorkTracks,
} from "../shared/protocol";
import { isReviewProgress } from "../shared/protocol";
import type { RawTrack, RawWork } from "./api";
import type { MediaServer } from "./mediaServer";

const QUALITY_FOLDER = /(mp3|wav|flac|ogg|m4a|opus|aac|wma|高音质|无损|hi-?res)/i;

function normalizeRating(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(5, Math.round(value))
    : null;
}

function normalizeReviewText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function toWorkSummary(raw: RawWork, media: MediaServer): WorkSummary {
  const cover = raw.thumbnailCoverUrl || raw.samCoverUrl || raw.mainCoverUrl || "";
  const main = raw.mainCoverUrl || raw.samCoverUrl || cover;
  return {
    id: raw.id,
    title: raw.title || raw.name || `作品 #${raw.id}`,
    circleName: raw.circle?.name || raw.name || "",
    circleId: raw.circle?.id ?? raw.circle_id,
    coverUrl: media.imageUrl(cover),
    mainCoverUrl: media.imageUrl(main),
    coverRemoteUrl: cover,
    mainCoverRemoteUrl: main,
    tags: (raw.tags || []).map((tag) => tag.name).filter(Boolean),
    vas: (raw.vas || []).map((va) => va.name || "").filter(Boolean),
    nsfw: Boolean(raw.nsfw),
    rating: raw.rate_average_2dp || 0,
    reviewCount: raw.review_count || 0,
    dlCount: raw.dl_count || 0,
    price: raw.price || 0,
    release: raw.release || "",
    createDate: raw.create_date || "",
    duration: raw.duration || 0,
    hasSubtitle: Boolean(raw.has_subtitle),
    sourceId: raw.source_id || "",
    sourceUrl: raw.source_url || `https://asmr.one/work/${raw.id}`,
    ageCategory: raw.age_category_string || "",
    progress: isReviewProgress(raw.progress) ? raw.progress : null,
    userRating: normalizeRating(raw.userRating),
    reviewText: normalizeReviewText(raw.review_text),
  };
}

/** Builds the site's review/favourite state from a work summary. */
export function toReviewState(work: WorkSummary): ReviewState {
  const rating = normalizeRating(work.userRating);
  const reviewText = normalizeReviewText(work.reviewText);
  const progress = isReviewProgress(work.progress) ? work.progress : null;
  return {
    workId: work.id,
    rating,
    reviewText,
    progress,
    hasReview: Boolean(rating || reviewText.trim() || progress),
  };
}

export function toWorkDetail(raw: RawWork, media: MediaServer): WorkDetail {
  const summary = toWorkSummary(raw, media);
  const tagDetails: TagInfo[] = (raw.tags || [])
    .map((tag) => ({
      id: tag.id,
      name: tag.name || tag.i18n?.["zh-cn"]?.name || tag.i18n?.["ja-jp"]?.name || "",
      count: tag.count,
    }))
    .filter((tag) => Boolean(tag.name));
  const vaDetails: TagInfo[] = (raw.vas || []).map((va, index) => ({
    id: index,
    name: va.name || "",
  }));
  return { ...summary, tagDetails, vaDetails };
}

interface FlatTrack {
  track: RawTrack;
  path: string[];
  folder: string;
  order: number;
}

/** Recognizes the synced subtitle files asmr.one ships beside audio tracks. */
const SUBTITLE_FILE = /\.(vtt|srt)$/i;

function flattenTracks(
  nodes: RawTrack[],
  path: string[],
  out: FlatTrack[],
  counter: { value: number },
): void {
  for (const node of nodes) {
    if (!node) continue;
    if (node.type === "folder" || Array.isArray(node.children)) {
      const title = (node.title || "").trim();
      flattenTracks(node.children || [], title ? [...path, title] : path, out, counter);
      continue;
    }
    if (node.type !== "audio" && node.type !== "text") continue;
    const stream = node.mediaStreamUrl || node.mediaDownloadUrl || "";
    if (!stream) continue;
    out.push({
      track: node,
      path,
      folder: path.length ? path[path.length - 1] : "默认",
      order: counter.value++,
    });
  }
}

interface SubtitleMatch {
  title: string;
  stream: string;
  format: "vtt" | "srt";
}

function stripExtension(value: string): string {
  return value.replace(/\.[a-z0-9]{2,5}$/i, "").trim().toLowerCase();
}

/**
 * Finds the subtitle that belongs to an audio node. asmr.one names them
 * `<audio file name>.vtt` and places them in the same folder (and sometimes
 * inside a matching quality folder). Match the folder first, then title.
 */
function findSubtitle(items: FlatTrack[], audio: FlatTrack): SubtitleMatch | undefined {
  const audioTitle = (audio.track.title || "").trim();
  if (!audioTitle) return undefined;
  const wanted = [audioTitle.toLowerCase(), stripExtension(audioTitle)];
  let fallback: SubtitleMatch | undefined;
  for (const item of items) {
    if (item.track.type !== "text") continue;
    const title = (item.track.title || "").trim();
    const match = SUBTITLE_FILE.exec(title);
    if (!match) continue;
    const base = title.slice(0, -match[0].length).trim().toLowerCase();
    if (!wanted.includes(base)) continue;
    const stream = item.track.mediaStreamUrl || item.track.mediaDownloadUrl || "";
    if (!stream) continue;
    const candidate: SubtitleMatch = {
      title,
      stream,
      format: match[1].toLowerCase() === "srt" ? "srt" : "vtt",
    };
    // Prefer a subtitle stored in the exact same folder (e.g. "WAV/无SE").
    if (item.folder === audio.folder) return candidate;
    fallback ||= candidate;
  }
  return fallback;
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "ja", { numeric: true, sensitivity: "base" });
}

function sortFlatTracks(tracks: FlatTrack[]): FlatTrack[] {
  return [...tracks].sort((a, b) => {
    const byTitle = naturalCompare(a.track.title || "", b.track.title || "");
    if (byTitle !== 0) return byTitle;
    return a.order - b.order;
  });
}

export function buildWorkTracks(
  work: WorkSummary,
  rawTracks: RawTrack[],
  media: MediaServer,
  preferred: PreferredAudio,
): WorkTracks {
  const flat: FlatTrack[] = [];
  flattenTracks(rawTracks, [], flat, { value: 0 });

  const topLevel = new Map<string, FlatTrack[]>();
  for (const item of flat) {
    const key = item.path.length > 1 ? item.path[0] : item.folder;
    const list = topLevel.get(key) || [];
    list.push(item);
    topLevel.set(key, list);
  }

  const variantKeys = [...topLevel.keys()].filter((key) => QUALITY_FOLDER.test(key));
  const folders: AudioFolder[] = [];

  const makeTracks = (items: FlatTrack[], folderKey: string): AudioTrack[] =>
    sortFlatTracks(items.filter((item) => item.track.type === "audio")).map((item) => {
      const stream = item.track.mediaStreamUrl || item.track.mediaDownloadUrl || "";
      const hash = (item.track.hash || "").split("/").pop() || "";
      const subtitle = findSubtitle(items, item);
      return {
        key: `${work.id}:${hash || stream}`,
        title: item.track.title || "未命名音轨",
        duration: item.track.duration || 0,
        size: item.track.size || 0,
        url: media.streamUrl(stream),
        remoteUrl: stream,
        workId: work.id,
        workTitle: work.title,
        coverUrl: work.coverUrl,
        coverRemoteUrl: work.coverRemoteUrl || "",
        folder: folderKey,
        subtitle: subtitle
          ? {
              title: subtitle.title,
              url: media.streamUrl(subtitle.stream),
              remoteUrl: subtitle.stream,
              format: subtitle.format,
            }
          : undefined,
      };
    });

  if (variantKeys.length > 0) {
    for (const key of variantKeys) {
      const tracks = makeTracks(topLevel.get(key) || [], key);
      if (tracks.length) folders.push({ key, title: key, tracks });
    }
    const other = flat.filter((item) => {
      const key = item.path.length > 1 ? item.path[0] : item.folder;
      return !variantKeys.includes(key);
    });
    if (other.length) {
      const tracks = makeTracks(other, "其它音轨");
      if (tracks.length) folders.push({ key: "other", title: "其它音轨", tracks });
    }
  } else {
    const tracks = makeTracks(flat, "全部音轨");
    if (tracks.length) folders.push({ key: "all", title: "全部音轨", tracks });
  }

  let selected = "";
  if (preferred === "mp3") {
    selected = folders.find((folder) => /mp3/i.test(folder.key))?.key || "";
  } else if (preferred === "wav") {
    selected = folders.find((folder) => /wav/i.test(folder.key))?.key || "";
  }
  if (!selected) selected = folders.find((folder) => /mp3/i.test(folder.key))?.key || "";
  if (!selected) selected = folders[0]?.key || "";

  return {
    workId: work.id,
    workTitle: work.title,
    folders,
    selectedFolder: selected,
  };
}

export function folderToQueue(folder: AudioFolder, work: WorkSummary): QueueItem[] {
  return folder.tracks.map((track) => ({
    key: `${track.key}@${work.id}`,
    workId: work.id,
    workTitle: work.title,
    trackTitle: track.title,
    url: track.url,
    remoteUrl: track.remoteUrl,
    duration: track.duration,
    coverUrl: work.coverUrl,
    coverRemoteUrl: work.coverRemoteUrl || "",
    folder: folder.key,
    sourceId: work.sourceId,
    subtitle: track.subtitle,
  }));
}

export function findFolder(tracks: WorkTracks, folderKey?: string): AudioFolder | undefined {
  if (folderKey) {
    const found = tracks.folders.find((folder) => folder.key === folderKey);
    if (found) return found;
  }
  return (
    tracks.folders.find((folder) => folder.key === tracks.selectedFolder) ||
    tracks.folders[0]
  );
}

export function rehydrateWork(work: WorkSummary, media: MediaServer): WorkSummary {
  return {
    ...work,
    coverUrl: work.coverRemoteUrl ? media.imageUrl(work.coverRemoteUrl) : work.coverUrl,
    mainCoverUrl: work.mainCoverRemoteUrl
      ? media.imageUrl(work.mainCoverRemoteUrl)
      : work.mainCoverUrl,
  };
}

export function rehydrateQueueItem(item: QueueItem, media: MediaServer): QueueItem {
  return {
    ...item,
    url: item.remoteUrl ? media.streamUrl(item.remoteUrl) : item.url,
    coverUrl: item.coverRemoteUrl ? media.imageUrl(item.coverRemoteUrl) : item.coverUrl,
    subtitle: item.subtitle
      ? {
          ...item.subtitle,
          url: item.subtitle.remoteUrl
            ? media.streamUrl(item.subtitle.remoteUrl)
            : item.subtitle.url,
        }
      : undefined,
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
