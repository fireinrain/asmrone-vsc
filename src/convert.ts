import type {
  AudioFolder,
  AudioTrack,
  MediaGroupKind,
  MediaResource,
  MediaResourceGroup,
  MediaResourceKind,
  PreferredAudio,
  QueueItem,
  ReviewState,
  SubtitleFormat,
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
const SUBTITLE_FILE = /\.(vtt|srt|lrc|ass|ssa|sub)$/i;
const SUBTITLE_FORMATS: SubtitleFormat[] = ["vtt", "srt", "lrc", "ass", "ssa", "sub"];

export function toSubtitleFormat(value: string): SubtitleFormat {
  const format = value.toLowerCase() as SubtitleFormat;
  return SUBTITLE_FORMATS.includes(format) ? format : "vtt";
}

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
  format: SubtitleFormat;
}

function stripExtension(value: string): string {
  return value
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .trim()
    .toLowerCase();
}

function extFromName(name: string): string {
  const match = /\.([a-z0-9]{2,5})$/i.exec(name || "");
  return match ? match[1].toLowerCase() : "";
}

function extFromUrl(url: string): string {
  try {
    const match = /\.([a-z0-9]{2,5})$/i.exec(new URL(url).pathname);
    return match ? match[1].toLowerCase() : "";
  } catch {
    return "";
  }
}

function toResourceKind(type: string): MediaResourceKind {
  if (type === "audio" || type === "video" || type === "text" || type === "image") {
    return type;
  }
  return "other";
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
      format: toSubtitleFormat(match[1]),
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

const AUDIO_TYPE_ORDER: PreferredAudio[] = ["mp3", "flac", "wav", "opus", "m4a", "aac"];

function folderHasSoundEffect(key: string, items: FlatTrack[]): boolean {
  const text = `${key} ${items.map((item) => item.track.title || "").join(" ")}`.toLowerCase();
  if (/无\s*se|無\s*se|no\s*se|なし|無し|without/.test(text)) return false;
  return /(^|[^a-z])se([^a-z]|$)|効果音|effect|sfx/.test(text);
}

function folderAudioType(items: FlatTrack[]): PreferredAudio | "" {
  for (const item of items) {
    if (item.track.type !== "audio") continue;
    const title = (item.track.title || "").toLowerCase();
    const stream = (
      item.track.mediaStreamUrl ||
      item.track.mediaDownloadUrl ||
      ""
    ).toLowerCase();
    for (const type of AUDIO_TYPE_ORDER) {
      if (title.endsWith(`.${type}`) || stream.includes(`.${type}`)) return type;
    }
  }
  const key = (items[0]?.folder || "").toLowerCase();
  return AUDIO_TYPE_ORDER.find((type) => key.includes(type)) || "";
}

export function buildWorkTracks(
  work: WorkSummary,
  rawTracks: RawTrack[],
  media: MediaServer,
  preferred: PreferredAudio,
  preferSoundEffect = false,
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
  const preferredOrder: PreferredAudio[] =
    preferred === "auto"
      ? AUDIO_TYPE_ORDER
      : [preferred, ...AUDIO_TYPE_ORDER.filter((type) => type !== preferred)];
  const folderRank = (key: string): number => {
    const items = topLevel.get(key) || [];
    const seRank = preferSoundEffect && folderHasSoundEffect(key, items) ? 0 : 1;
    const type = folderAudioType(items);
    const typeIndex = type ? preferredOrder.indexOf(type) : -1;
    return seRank * 10 + (typeIndex < 0 ? AUDIO_TYPE_ORDER.length : typeIndex);
  };
  variantKeys.sort((a, b) => folderRank(a) - folderRank(b));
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

  // Folders are already ranked by sound-effect and audio-type preference.
  const selected = folders[0]?.key || "";

  // Every returned file, not just audio: used by the detail tabs.
  const resources: MediaResource[] = [];
  flat.forEach((item, index) => {
    const stream = item.track.mediaStreamUrl || item.track.mediaDownloadUrl || "";
    if (!stream) return;
    const title = item.track.title || "未命名";
    const kind = toResourceKind(item.track.type);
    const format = extFromName(title) || extFromUrl(stream);
    const matched = kind === "audio" ? findSubtitle(flat, item) : undefined;
    resources.push({
      key: `${work.id}:${item.track.hash || stream || index}`,
      kind,
      title,
      format,
      size: item.track.size || 0,
      duration: item.track.duration || 0,
      url: media.streamUrl(stream),
      remoteUrl: stream,
      folder: item.folder,
      workId: work.id,
      workTitle: work.title,
      subtitle: matched
        ? {
            title: matched.title,
            url: media.streamUrl(matched.stream),
            remoteUrl: matched.stream,
            format: matched.format,
          }
        : undefined,
    });
  });

  const groupMap = new Map<string, MediaResourceGroup>();
  for (const resource of resources) {
    let key: string;
    let title: string;
    let kind: MediaGroupKind;
    if (resource.kind === "audio" || resource.kind === "video") {
      key = resource.format || resource.kind;
      title = key.toUpperCase();
      kind = "media";
    } else if (resource.kind === "text") {
      key = "subtitle";
      title = "字幕";
      kind = "subtitle";
    } else if (resource.kind === "image") {
      key = "image";
      title = "图片";
      kind = "image";
    } else {
      key = "other";
      title = "其他";
      kind = "other";
    }
    const group = groupMap.get(key) || { key, title, kind, resources: [] };
    group.resources.push(resource);
    groupMap.set(key, group);
  }
  const mediaRank = (key: string): number => {
    const index = preferredOrder.indexOf(key as PreferredAudio);
    return index < 0 ? AUDIO_TYPE_ORDER.length : index;
  };
  const groupRank = (group: MediaResourceGroup): number =>
    group.kind === "media"
      ? mediaRank(group.key)
      : group.kind === "subtitle"
        ? 100
        : group.kind === "image"
          ? 101
          : 102;
  const groups = [...groupMap.values()].sort((a, b) => groupRank(a) - groupRank(b));

  // Within one format, collapse same-named files: keep the longest duration,
  // and on a tie keep the first occurrence (also keeping its position).
  for (const group of groups) {
    if (group.kind !== "media") continue;
    const indexByTitle = new Map<string, number>();
    const deduped: MediaResource[] = [];
    for (const resource of group.resources) {
      const index = indexByTitle.get(resource.title);
      if (index === undefined) {
        indexByTitle.set(resource.title, deduped.length);
        deduped.push(resource);
      } else if (resource.duration > deduped[index].duration) {
        deduped[index] = resource;
      }
    }
    group.resources = deduped;
  }

  const selectedGroup =
    groups.find((group) => group.kind === "media" && group.key === preferred)?.key ||
    groups.find((group) => group.kind === "media")?.key ||
    groups[0]?.key ||
    "";

  return {
    workId: work.id,
    workTitle: work.title,
    folders,
    selectedFolder: selected,
    groups,
    resources,
    selectedGroup,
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
    mediaKind: "audio",
    subtitle: track.subtitle,
  }));
}

export function findFolder(tracks: WorkTracks, folderKey?: string): AudioFolder | undefined {
  if (folderKey) {
    const found = tracks.folders.find((folder) => folder.key === folderKey);
    if (found) return found;
  }
  return (
    tracks.folders.find((folder) => folder.key === tracks.selectedFolder) || tracks.folders[0]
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

export interface MediaUrlResolver {
  imageUrl(url: string): string;
  streamUrl(url: string): string;
  localUrl(url: string): string;
}

export function rehydrateQueueItem(item: QueueItem, media: MediaUrlResolver): QueueItem {
  const mediaUrl = (stored: string | undefined, fallback: string): string => {
    if (!stored) return fallback;
    // Local files keep an absolute path marker so a new media-server token can
    // be applied after restarting the extension.
    if (stored.startsWith("local:")) return media.localUrl(stored.slice(6));
    return media.streamUrl(stored);
  };
  return {
    ...item,
    url: item.remoteUrl ? mediaUrl(item.remoteUrl, item.url) : item.url,
    coverUrl: item.coverRemoteUrl
      ? item.coverRemoteUrl.startsWith("local:")
        ? media.localUrl(item.coverRemoteUrl.slice(6))
        : media.imageUrl(item.coverRemoteUrl)
      : item.coverUrl,
    subtitle: item.subtitle
      ? {
          ...item.subtitle,
          url: item.subtitle.remoteUrl
            ? mediaUrl(item.subtitle.remoteUrl, item.subtitle.url)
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
