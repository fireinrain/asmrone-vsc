export type RepeatMode = "off" | "all" | "one";

export type PreferredAudio = "auto" | "mp3" | "flac" | "wav" | "opus" | "m4a" | "aac";

/**
 * How the effective proxy is chosen:
 * - `auto`: system/environment proxy first, then the custom proxy, then direct.
 * - `system`: system/environment proxy only, then direct.
 * - `custom`: the configured `asmrOne.proxy` only, then direct.
 * - `direct`: never use a proxy (VS Code's own networking still applies).
 */
export type ProxyMode = "auto" | "system" | "custom" | "direct";

export type ProxySource = "system" | "custom" | "direct";

export function normalizeProxyMode(value: unknown, fallback: ProxyMode = "auto"): ProxyMode {
  return value === "auto" || value === "system" || value === "custom" || value === "direct"
    ? value
    : fallback;
}

export interface ProxyCandidateInfo {
  /** Normalized proxy URL, or "" for a direct connection. */
  url: string;
  kind: ProxySource;
  /** Human-readable origin, e.g. "环境变量 HTTPS_PROXY" or "macOS 系统设置". */
  origin: string;
  ok: boolean;
  latency: number;
  status?: number;
  error?: string;
}

export interface ProxyResolution {
  mode: ProxyMode;
  /** The proxy that passed the connectivity probe, or "" for direct. */
  effective: string;
  source: ProxySource;
  candidates: ProxyCandidateInfo[];
  error?: string;
  resolvedAt: number;
}

export interface ProxyTestResult {
  ok: boolean;
  latency: number;
  message: string;
  resolution: ProxyResolution;
}

export const REVIEW_PROGRESS_VALUES = [
  "marked",
  "listening",
  "listened",
  "replay",
  "postponed",
] as const;

export type ReviewProgress = (typeof REVIEW_PROGRESS_VALUES)[number];

export const REVIEW_PROGRESS_LABELS: Record<ReviewProgress, string> = {
  marked: "想听",
  listening: "在听",
  listened: "听过",
  replay: "重听",
  postponed: "搁置",
};

export function isReviewProgress(value: unknown): value is ReviewProgress {
  return (
    typeof value === "string" && (REVIEW_PROGRESS_VALUES as readonly string[]).includes(value)
  );
}

/** asmr.one review = the site's 「收藏」 (star rating + comment + listening progress). */
export interface ReviewState {
  workId: number;
  /** 1-5, or null when unrated. */
  rating: number | null;
  reviewText: string;
  progress: ReviewProgress | null;
  /** True when any of rating / comment / progress is set, i.e. the work is favourited. */
  hasReview: boolean;
}

export type WorksMode = "latest" | "popular" | "recommend" | "random";

export type ThemeName = "red" | "blue" | "green" | "purple" | "amber" | "pink" | "teal";

export const THEME_NAMES: ThemeName[] = [
  "red",
  "blue",
  "green",
  "purple",
  "amber",
  "pink",
  "teal",
];

/** Accent hex per theme, mirroring the CSS variables. */
export const THEME_ACCENTS: Record<ThemeName, string> = {
  red: "#e5484d",
  blue: "#4f8cff",
  green: "#3fb27f",
  purple: "#a06bff",
  amber: "#e0a458",
  pink: "#f06aa8",
  teal: "#2fb8c0",
};

export type Language = "zh-cn" | "zh-tw" | "en" | "ja";

export const LANGUAGE_NAMES: Language[] = ["zh-cn", "zh-tw", "en", "ja"];

export type BackgroundType = "none" | "color" | "image" | "remote";

export type ApiMirrorId =
  "auto" | "original" | "mirror100" | "mirror200" | "mirror300" | "custom";

export interface ApiMirror {
  id: Exclude<ApiMirrorId, "auto" | "custom">;
  label: string;
  url: string;
}

/** Built-in asmr.one API endpoints. */
export const API_MIRRORS: ApiMirror[] = [
  { id: "original", label: "Original", url: "https://api.asmr.one/api/" },
  { id: "mirror100", label: "Mirror 100", url: "https://api.asmr-100.com/api/" },
  { id: "mirror200", label: "Mirror 200", url: "https://api.asmr-200.com/api/" },
  { id: "mirror300", label: "Mirror 300", url: "https://api.asmr-300.com/api/" },
];

export interface ApiMirrorProbe extends ApiMirror {
  ok: boolean;
  latency: number;
  error?: string;
}

export type BackgroundFit = "cover" | "contain" | "stretch";

export type SortOrder =
  | "release"
  | "create_date"
  | "rating"
  | "rate_average_2dp"
  | "dl_count"
  | "price"
  | "review_count"
  | "id"
  | "random";

export interface AppSettings {
  proxy: string;
  proxyMode: ProxyMode;
  /** Ignore system/environment proxies and always use `proxy` when set. */
  forceCustomProxy: boolean;
  /** Which API endpoint to use; `auto` picks the fastest built-in one. */
  apiMirror: ApiMirrorId;
  /** Effective API base URL (custom URL when `apiMirror` is `custom`). */
  apiBaseUrl: string;
  pageSize: number;
  preferredAudio: PreferredAudio;
  /** Prefer folders that contain sound effects (SE). */
  preferSoundEffect: boolean;
  autoNext: boolean;
  defaultVolume: number;
  defaultSpeed: number;
  hideNsfw: boolean;
  showStatusBar: boolean;
  subtitles: boolean;
  /** Mirror the active subtitle line into the editor status bar. */
  subtitleStatusBar: boolean;
  /** Subtitle panel appearance. */
  subtitleColor: string;
  /** Empty follows the current theme accent. */
  subtitleHighlightColor: string;
  subtitleFontSize: number;
  subtitleTextOpacity: number;
  subtitleBackgroundOpacity: number;
  /** Use the global player-background opacity for the subtitle panel too. */
  subtitleBackgroundSync: boolean;
  /** Root directory for downloaded works; empty asks the OS on first download. */
  downloadDir: string;
  /** Resource scope used by 「打包下载」. */
  downloadPreference: DownloadPreference;
  /** Maximum total size of downloaded works, e.g. "10GB". */
  downloadLimit: string;
  /** Maximum size of the on-disk media cache, e.g. "2GB". */
  cacheLimit: string;
  /** Accent colour palette used by the webview. */
  theme: ThemeName;
  /** UI language; defaults to Simplified Chinese. */
  language: Language;
  /** Enable DLsite review fetching. */
  dlsiteReviews: boolean;
  /** Enable translation of DLsite reviews. */
  dlsiteTranslate: boolean;
  /** Auto-translate a page when it is opened, or only on demand. */
  dlsiteTranslateMode: "auto" | "manual";
  /** Player backdrop: none (theme), solid colour or an image. */
  backgroundType: BackgroundType;
  backgroundColor: string;
  /** Absolute path to the chosen background image. */
  backgroundImage: string;
  /** External URL that returns a random image on each request. */
  backgroundRemoteUrl: string;
  /** How many external images to cache. */
  backgroundRemoteLimit: number;
  /** Backdrop opacity, 0-100. */
  backgroundOpacity: number;
  /** How the image fills the viewport. */
  backgroundFit: BackgroundFit;
  /** Image focal point, 0-100 (like CSS background-position). */
  backgroundPositionX: number;
  backgroundPositionY: number;
  /** Extra zoom applied on top of `backgroundFit` (1 = no zoom). */
  backgroundZoom: number;
  /** Transient: current media-server URL for `backgroundImage`. */
  backgroundImageUrl?: string;
  requestTimeout: number;
}

export interface UserInfo {
  loggedIn: boolean;
  name: string;
  group: string;
  recommenderUuid: string;
  isGuest: boolean;
}

export interface TagInfo {
  id: number;
  name: string;
  count?: number;
}

/** One selectable entry in the tag / circle / voice-actor catalog. */
export interface BrowseEntry {
  id: string;
  name: string;
  count: number;
}

export interface CatalogResult {
  tags: BrowseEntry[];
  circles: BrowseEntry[];
  vas: BrowseEntry[];
}

export interface WorkSummary {
  id: number;
  title: string;
  circleName: string;
  circleId?: number;
  coverUrl: string;
  mainCoverUrl: string;
  coverRemoteUrl?: string;
  mainCoverRemoteUrl?: string;
  tags: string[];
  vas: string[];
  nsfw: boolean;
  rating: number;
  reviewCount: number;
  dlCount: number;
  price: number;
  release: string;
  createDate: string;
  duration: number;
  hasSubtitle: boolean;
  sourceId: string;
  sourceUrl: string;
  ageCategory: string;
  progress?: ReviewProgress | null;
  /** The signed-in user's star rating for this work (asmr.one review). */
  userRating?: number | null;
  /** The signed-in user's review comment for this work. */
  reviewText?: string;
}

export interface WorkDetail extends WorkSummary {
  tagDetails: TagInfo[];
  vaDetails: TagInfo[];
}

export type SubtitleFormat = "vtt" | "srt" | "lrc" | "ass" | "ssa" | "sub";

export interface SubtitleTrack {
  /** Local loopback URL used by the webview to fetch the subtitle text. */
  url: string;
  /** Upstream subtitle URL, kept so it can be rehydrated next session. */
  remoteUrl: string;
  format: SubtitleFormat;
  title: string;
}

export interface AudioTrack {
  key: string;
  title: string;
  duration: number;
  size: number;
  url: string;
  remoteUrl: string;
  workId: number;
  workTitle: string;
  coverUrl: string;
  coverRemoteUrl: string;
  folder: string;
  subtitle?: SubtitleTrack;
}

export interface AudioFolder {
  key: string;
  title: string;
  tracks: AudioTrack[];
}

export type MediaResourceKind = "audio" | "video" | "text" | "image" | "other";

/** One file returned by the tracks API (audio, video, subtitle, image, pdf…). */
export interface MediaResource {
  key: string;
  kind: MediaResourceKind;
  title: string;
  /** Lower-case extension without the dot, e.g. "mp3", "vtt", "pdf". */
  format: string;
  size: number;
  duration: number;
  url: string;
  remoteUrl: string;
  folder: string;
  workId: number;
  workTitle: string;
  subtitle?: SubtitleTrack;
}

export type MediaGroupKind = "media" | "subtitle" | "image" | "other";

export interface MediaResourceGroup {
  key: string;
  title: string;
  kind: MediaGroupKind;
  resources: MediaResource[];
}

export interface WorkTracks {
  workId: number;
  workTitle: string;
  folders: AudioFolder[];
  selectedFolder: string;
  /** Every returned file, grouped by media format or by subtitle/image/other. */
  groups: MediaResourceGroup[];
  /** Every returned file before per-format deduplication.
   *  Kept extension-side; omitted from the RPC payload sent to the webview. */
  resources?: MediaResource[];
  selectedGroup: string;
}

export interface WorkListResult {
  works: WorkSummary[];
  page: number;
  pageSize: number;
  total: number;
  mode: WorksMode | "search" | "favorites" | "history" | "playlist" | "similar";
}

export interface SearchParams {
  keyword: string;
  tags: string[];
  /** Grey tags use the same catalogue but are sent as `$tagw:` filters. */
  greyTags: string[];
  circle: string;
  va: string;
  age: "" | "general" | "adult";
  order: SortOrder;
  asc: boolean;
  subtitle: boolean;
}

export interface QueueItem {
  key: string;
  workId: number;
  workTitle: string;
  trackTitle: string;
  url: string;
  remoteUrl: string;
  duration: number;
  coverUrl: string;
  coverRemoteUrl: string;
  folder: string;
  sourceId: string;
  /** Audio by default; video resources are rendered in the video stage. */
  mediaKind?: "audio" | "video";
  subtitle?: SubtitleTrack;
}

export interface PlayerState {
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  volume: number;
  speed: number;
  repeat: RepeatMode;
  shuffle: boolean;
  index: number;
  queueLength: number;
  current: QueueItem | null;
  error?: string;
}

export interface QueueState {
  items: QueueItem[];
  index: number;
}

export interface HistoryEntry {
  work: WorkSummary;
  trackTitle: string;
  playedAt: number;
}

/** One of the user's asmr.one playlists (the site's 「添加列表」 target). */
export interface PlaylistSummary {
  id: string;
  name: string;
  description: string;
  count: number;
  /** 0 = private, 1 = unlisted, 2 = public. */
  privacy: number;
  latestWorkId?: number;
  /** System playlists such as __SYS_PLAYLIST_MARKED are hidden by default. */
  system: boolean;
}

export type DownloadStatus =
  "queued" | "downloading" | "paused" | "completed" | "cancelled" | "failed";

/** Which resources 「打包下载」 includes. */
export type DownloadPreference = "all" | "displayed" | "default";

/** One work being downloaded (all media files) to the local disk. */
export interface DownloadTask {
  id: string;
  workId: number;
  title: string;
  coverUrl: string;
  status: DownloadStatus;
  filesTotal: number;
  filesDone: number;
  bytesTotal: number;
  bytesDone: number;
  folder: string;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

/** A downloaded work discovered from its on-disk manifest. */
export interface LocalWork {
  workId: number;
  title: string;
  circleName: string;
  /** RJ / VJ / BJ code when the manifest has one. */
  sourceId?: string;
  coverUrl: string;
  directory: string;
  trackCount: number;
  bytes: number;
  downloadedAt: number;
}

export interface StatsWorkEntry {
  workId: number;
  title: string;
  circle: string;
  coverUrl: string;
  /** Upstream cover URL, or `local:<path>` for downloaded works. */
  coverRemoteUrl?: string;
  seconds: number;
  plays: number;
}

export interface DlsiteReview {
  id: string;
  author: string;
  title: string;
  text: string;
  rating: number | null;
  date: string;
  spoiler: boolean;
  recommend: boolean;
}

export interface DlsiteReviewPage {
  sourceId: string;
  productName: string;
  reviews: DlsiteReview[];
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

export interface StatsNamedEntry {
  name: string;
  seconds: number;
  plays: number;
}

/** Aggregated listening statistics shown in the 「统计」 tab. */
export interface ListeningStats {
  totalSeconds: number;
  totalPlays: number;
  workCount: number;
  trackCount: number;
  circleCount: number;
  vaCount: number;
  activeDays: number;
  streak: number;
  favoriteCount: number;
  firstPlayedAt?: number;
  updatedAt: number;
  /** Recent days, oldest first, only days with listening time. */
  days: Array<{ day: string; seconds: number }>;
  topWorks: StatsWorkEntry[];
  topCircles: StatsNamedEntry[];
  topVas: StatsNamedEntry[];
}

export interface AuthState {
  user: UserInfo;
  apiBaseUrl: string;
  hasStoredToken: boolean;
}

export interface Bootstrap {
  version: string;
  settings: AppSettings;
  proxy: ProxyResolution;
  auth: AuthState;
  favoriteIds: number[];
  favoriteCount: number;
  history: HistoryEntry[];
  playlists: PlaylistSummary[];
  player: PlayerState;
  queue: QueueState;
}

export interface RpcRequest {
  id: number;
  method: string;
  params?: unknown;
}

export interface RpcError {
  message: string;
  code?: string;
}

export interface RpcResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: RpcError;
}

export type PlayerClientEvent =
  | { type: "loaded"; duration: number }
  | { type: "position"; position: number; duration: number }
  | { type: "playing"; playing: boolean }
  | { type: "ended" }
  | { type: "error"; message: string }
  | { type: "volume"; volume: number }
  | { type: "speed"; speed: number };

export type ClientMessage =
  | { type: "ready" }
  | { type: "rpc"; request: RpcRequest }
  | { type: "playerEvent"; event: PlayerClientEvent };

export type ServerMessage =
  | { type: "rpcResult"; response: RpcResponse }
  | { type: "event"; method: string; params?: unknown }
  | {
      type: "playerLoad";
      item: QueueItem;
      autoplay: boolean;
      position: number;
      volume: number;
      speed: number;
    }
  | { type: "playerControl"; action: "play" | "pause" | "seek"; position?: number }
  | { type: "playerState"; state: PlayerState }
  | { type: "queueState"; state: QueueState }
  | { type: "toast"; message: string; kind: "info" | "success" | "error" };

export const DEFAULT_SETTINGS: AppSettings = {
  proxy: "",
  proxyMode: "auto",
  forceCustomProxy: false,
  apiMirror: "auto",
  apiBaseUrl: "https://api.asmr-200.com/api/",
  pageSize: 20,
  preferredAudio: "auto",
  preferSoundEffect: false,
  autoNext: true,
  defaultVolume: 80,
  defaultSpeed: 1,
  hideNsfw: false,
  showStatusBar: true,
  subtitles: true,
  subtitleStatusBar: true,
  subtitleColor: "#e0e0e0",
  subtitleHighlightColor: "",
  subtitleFontSize: 11,
  subtitleTextOpacity: 100,
  subtitleBackgroundOpacity: 100,
  subtitleBackgroundSync: false,
  downloadDir: "",
  downloadPreference: "default",
  downloadLimit: "10GB",
  cacheLimit: "2GB",
  theme: "red",
  language: "zh-cn",
  dlsiteReviews: false,
  dlsiteTranslate: false,
  dlsiteTranslateMode: "manual",
  backgroundType: "none",
  backgroundColor: "#1e1e1e",
  backgroundImage: "",
  backgroundRemoteUrl: "",
  backgroundRemoteLimit: 8,
  backgroundOpacity: 40,
  backgroundFit: "cover",
  backgroundPositionX: 50,
  backgroundPositionY: 50,
  backgroundZoom: 1,
  requestTimeout: 30000,
};
