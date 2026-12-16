import { createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type * as vscode from "vscode";
import type {
  AppSettings,
  DownloadPreference,
  DownloadTask,
  LocalWork,
  MediaResource,
  PlayerState,
  QueueItem,
  ServerMessage,
  SubtitleFormat,
  WorkDetail,
  WorkSummary,
  WorkTracks,
} from "../shared/protocol";
import { toSubtitleFormat } from "./convert";
import { BROWSER_USER_AGENT, createAxios } from "./http";
import type { Library } from "./library";
import { log, logError } from "./logger";
import type { MediaServer } from "./mediaServer";
import type { PlayerManager } from "./player";
import { formatSize, parseSize } from "./size";

const STORAGE_KEY = "asmrOne.downloads.v1";
const FALLBACK_DIR_KEY = "asmrOne.downloadDir.fallback";
const MAX_ACTIVE = 2;

class CancelledError extends Error {
  constructor() {
    super("cancelled");
    this.name = "CancelledError";
  }
}

interface DownloadFile {
  url: string;
  rel: string;
  size: number;
  kind: "audio" | "video" | "subtitle" | "image" | "other" | "cover";
  folderKey?: string;
  folderTitle?: string;
  trackTitle?: string;
  duration?: number;
  subtitleTitle?: string;
  subtitleFormat?: SubtitleFormat;
  subtitleUrl?: string;
  subtitleRel?: string;
}

interface InternalTask extends DownloadTask {
  abort?: AbortController;
  cancelled: boolean;
  paused?: boolean;
  resumed?: boolean;
  currentFileBytes?: number;
  limitHit?: boolean;
  limitBytes?: number;
  usageBase?: number;
  files: DownloadFile[];
}

class PausedError extends Error {
  constructor() {
    super("paused");
    this.name = "PausedError";
  }
}

interface LocalSubtitleRecord {
  title: string;
  file: string;
  format: SubtitleFormat;
}

interface LocalTrackRecord {
  title: string;
  duration: number;
  file: string;
  subtitle?: LocalSubtitleRecord;
}

interface LocalFolderRecord {
  key: string;
  title: string;
  tracks: LocalTrackRecord[];
}

interface LocalManifest {
  version: 1;
  workId: number;
  title: string;
  circleName: string;
  sourceId?: string;
  cover: string;
  sourceUrl: string;
  folders: LocalFolderRecord[];
  bytes: number;
  downloadedAt: number;
}

function safeName(input: string): string {
  const cleaned = (input || "")
    // eslint-disable-next-line no-control-regex -- strip control chars from file names
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 120) || "untitled";
}

function extFromName(name: string): string {
  const ext = path.extname(name || "").toLowerCase();
  return /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : "";
}

function extFromUrl(url: string): string {
  try {
    const ext = path.extname(new URL(url).pathname).toLowerCase();
    return /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : "";
  } catch {
    return "";
  }
}

function stripExtension(name: string): string {
  const ext = path.extname(name || "");
  return ext ? name.slice(0, -ext.length) : name;
}

/** Human-readable tab title used for a resource's download folder. */
function resourceGroupTitle(resource: MediaResource): string {
  if (resource.kind === "audio" || resource.kind === "video") {
    return (resource.format || resource.kind).toUpperCase();
  }
  if (resource.kind === "text") return "字幕";
  if (resource.kind === "image") return "图片";
  return "其他";
}

/** Applies the `asmrOne.downloadPreference` scope to a work's resources. */
export function selectResources(
  tracks: WorkTracks,
  preference: DownloadPreference,
): MediaResource[] {
  const groups = tracks.groups || [];
  if (preference === "all") return tracks.resources || [];
  if (preference === "displayed") return groups.flatMap((group) => group.resources);
  const selected = groups.find((group) => group.key === tracks.selectedGroup);
  return groups
    .filter((group) => group.kind !== "media" || group.key === selected?.key)
    .flatMap((group) => group.resources);
}

/** Prefers real subtitle files over plain text scripts. */
function subtitleRank(resource: MediaResource): number {
  if (resource.format === "vtt") return 0;
  if (resource.format === "srt") return 1;
  if (resource.format === "txt") return 2;
  return 3;
}

/**
 * Pairs each media resource with at most one subtitle, so a download never
 * contains more subtitles than the audio it actually includes.
 */
export function matchSubtitles(
  media: MediaResource[],
  texts: MediaResource[],
): Map<string, MediaResource> {
  const result = new Map<string, MediaResource>();
  const used = new Set<string>();
  for (const item of media) {
    const target = item.subtitle?.remoteUrl;
    if (!target) continue;
    const exact = texts.find((text) => text.remoteUrl === target && !used.has(text.key));
    if (exact) {
      result.set(item.key, exact);
      used.add(exact.key);
    }
  }
  const ranked = [...texts].sort((a, b) => subtitleRank(a) - subtitleRank(b));
  for (const item of media) {
    if (result.has(item.key)) continue;
    const base = stripExtension(item.title).toLowerCase();
    if (!base) continue;
    const match = ranked.find((text) => {
      if (used.has(text.key)) return false;
      const textBase = stripExtension(text.title).toLowerCase();
      return (
        textBase === base ||
        textBase.startsWith(`${base}.`) ||
        textBase.startsWith(`${base} `) ||
        textBase.startsWith(`${base}_`)
      );
    });
    if (match) {
      result.set(item.key, match);
      used.add(match.key);
    }
  }
  return result;
}

function buildFiles(
  detail: WorkDetail,
  tracks: WorkTracks,
  preference: DownloadPreference,
): DownloadFile[] {
  const files: DownloadFile[] = [];
  const seen = new Set<string>();
  const used = new Set<string>();
  const uniqueRel = (rel: string): string => {
    const ext = path.extname(rel);
    const base = rel.slice(0, rel.length - ext.length);
    let candidate = rel;
    let index = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${index})${ext}`;
      index += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
  const push = (file: DownloadFile) => {
    if (!file.url || seen.has(file.url)) return;
    seen.add(file.url);
    files.push(file);
  };

  const selected = selectResources(tracks, preference);
  if (selected.length) {
    const mediaResources = selected.filter(
      (resource) => resource.kind === "audio" || resource.kind === "video",
    );
    const textResources = selected.filter((resource) => resource.kind === "text");
    const otherResources = selected.filter(
      (resource) =>
        resource.kind !== "audio" && resource.kind !== "video" && resource.kind !== "text",
    );
    const subtitles = mediaResources.length
      ? matchSubtitles(mediaResources, textResources)
      : new Map<string, MediaResource>();
    const resources = [
      ...mediaResources,
      ...(mediaResources.length ? [...subtitles.values()] : textResources),
      ...otherResources,
    ];
    for (const resource of resources) {
      const subtitle = subtitles.get(resource.key);
      const ext = resource.format
        ? `.${resource.format}`
        : extFromName(resource.title) || extFromUrl(resource.remoteUrl);
      const base = safeName(stripExtension(resource.title) || resource.title);
      const kind: DownloadFile["kind"] =
        resource.kind === "audio" || resource.kind === "video"
          ? resource.kind
          : resource.kind === "text"
            ? "subtitle"
            : resource.kind === "image"
              ? "image"
              : "other";
      const groupTitle = resourceGroupTitle(resource);
      push({
        url: resource.remoteUrl,
        rel: uniqueRel(path.posix.join(safeName(groupTitle), `${base}${ext}`)),
        size: resource.size || 0,
        kind,
        folderKey: kind === "audio" || kind === "video" ? groupTitle : undefined,
        folderTitle: groupTitle,
        trackTitle: resource.title,
        duration: resource.duration,
        subtitleUrl: subtitle?.remoteUrl,
        subtitleTitle: subtitle?.title,
        subtitleFormat: subtitle ? toSubtitleFormat(subtitle.format) : undefined,
      });
    }
    // Link each downloaded subtitle file to its audio track in the manifest.
    const relByUrl = new Map(files.map((file) => [file.url, file.rel]));
    for (const file of files) {
      if (file.subtitleUrl) file.subtitleRel = relByUrl.get(file.subtitleUrl);
    }
  }

  if (!files.length) {
    // Older payloads may not carry resource groups; keep the folder-based path.
    for (const folder of tracks.folders || []) {
      const folderDir = safeName(folder.title);
      for (const track of folder.tracks) {
        const ext = extFromName(track.title) || extFromUrl(track.remoteUrl) || ".mp3";
        const base = safeName(stripExtension(track.title));
        push({
          url: track.remoteUrl,
          rel: uniqueRel(path.posix.join(folderDir, `${base}${ext}`)),
          size: track.size || 0,
          kind: "audio",
          folderKey: folder.key,
          folderTitle: folder.title,
          trackTitle: track.title,
          duration: track.duration,
        });
        if (track.subtitle?.remoteUrl) {
          push({
            url: track.subtitle.remoteUrl,
            rel: uniqueRel(path.posix.join(folderDir, `${base}.${track.subtitle.format}`)),
            size: 0,
            kind: "subtitle",
            folderKey: folder.key,
            folderTitle: folder.title,
            trackTitle: track.title,
            subtitleTitle: track.subtitle.title,
            subtitleFormat: track.subtitle.format,
          });
        }
      }
    }
  }

  const coverRemote = detail.mainCoverRemoteUrl || detail.coverRemoteUrl || "";
  if (coverRemote) {
    push({
      url: coverRemote,
      rel: uniqueRel(`cover${extFromUrl(coverRemote) || ".jpg"}`),
      size: 0,
      kind: "cover",
    });
  }
  return files;
}

function buildManifest(
  detail: WorkDetail,
  files: DownloadFile[],
  bytes: number,
): LocalManifest {
  const folderMap = new Map<string, LocalFolderRecord>();
  let cover = "";
  for (const file of files) {
    if (file.kind === "cover") {
      cover = file.rel;
      continue;
    }
    if (!file.folderKey) continue;
    let folder = folderMap.get(file.folderKey);
    if (!folder) {
      folder = { key: file.folderKey, title: file.folderTitle || file.folderKey, tracks: [] };
      folderMap.set(file.folderKey, folder);
    }
    if (file.kind === "audio" || file.kind === "video") {
      folder.tracks.push({
        title: file.trackTitle || "未命名音轨",
        duration: file.duration || 0,
        file: file.rel,
        subtitle: file.subtitleRel
          ? {
              title: file.subtitleTitle || "",
              file: file.subtitleRel,
              format: file.subtitleFormat || "vtt",
            }
          : undefined,
      });
    } else if (file.kind === "subtitle") {
      const track = [...folder.tracks]
        .reverse()
        .find((entry) => entry.title === file.trackTitle);
      if (track) {
        track.subtitle = {
          title: file.subtitleTitle || "",
          file: file.rel,
          format: file.subtitleFormat || "vtt",
        };
      }
    }
  }
  return {
    version: 1,
    workId: detail.id,
    title: detail.title,
    circleName: detail.circleName,
    sourceId: detail.sourceId,
    cover,
    sourceUrl: detail.sourceUrl,
    folders: [...folderMap.values()],
    bytes,
    downloadedAt: Date.now(),
  };
}

/**
 * Downloads every media file of a work into the configured directory and
 * indexes finished downloads so the 「本地」 tab can play them from disk.
 */
export class DownloadManager {
  private tasks = new Map<string, InternalTask>();
  private queue: string[] = [];
  private active = 0;
  private emitTimer?: NodeJS.Timeout;
  private fallbackDir: string;
  private usageCache?: { total: number; at: number };

  constructor(
    private readonly library: Library,
    private readonly media: MediaServer,
    private readonly player: PlayerManager,
    private readonly getSettings: () => AppSettings,
    private readonly getProxy: () => string,
    private readonly getToken: () => string | undefined,
    private readonly globalState: vscode.Memento,
    private readonly send: (message: ServerMessage) => void,
    private readonly saveSetting: (key: "downloadDir", value: string) => Promise<void>,
  ) {
    this.restore();
    this.fallbackDir = String(this.globalState.get<string>(FALLBACK_DIR_KEY) || "");
  }

  /** Configured directory, or the fallback kept in globalState if the setting is not writable. */
  get downloadDir(): string {
    return this.getSettings().downloadDir || this.fallbackDir;
  }

  /** Free space of the volume that holds the download directory. */
  async freeSpace(): Promise<number> {
    const dir = this.downloadDir;
    if (!dir) return Number.MAX_SAFE_INTEGER;
    try {
      const stats = await fs.statfs(dir);
      return Number(stats.bavail) * Number(stats.bsize);
    } catch {
      return Number.MAX_SAFE_INTEGER;
    }
  }

  /** Bytes on disk from downloaded works, cached for a short while. */
  private async localBytes(): Promise<number> {
    if (this.usageCache && Date.now() - this.usageCache.at < 30_000) {
      return this.usageCache.total;
    }
    const works = await this.listLocal().catch(() => [] as LocalWork[]);
    const total = works.reduce((sum, work) => sum + (work.bytes || 0), 0);
    this.usageCache = { total, at: Date.now() };
    return total;
  }

  /** Bytes used by local downloads plus in-flight tasks. */
  private async currentUsage(excludeId?: string): Promise<number> {
    let total = await this.localBytes();
    for (const task of this.tasks.values()) {
      if (task.id === excludeId) continue;
      if (
        task.status === "downloading" ||
        task.status === "paused" ||
        task.status === "queued"
      ) {
        total += task.bytesDone;
      }
    }
    return total;
  }

  /**
   * Saves the directory to the `asmrOne.downloadDir` setting. When the running
   * VS Code instance has not registered that setting, the value is kept in the
   * extension's global state so downloads still work.
   */
  async setDownloadDir(dir: string): Promise<boolean> {
    this.usageCache = undefined;
    try {
      await this.saveSetting("downloadDir", dir);
      if (this.getSettings().downloadDir !== dir) {
        throw new Error("asmrOne.downloadDir 未被实际写入");
      }
      this.fallbackDir = "";
      await this.globalState.update(FALLBACK_DIR_KEY, undefined);
      return true;
    } catch (error) {
      logError("无法写入 downloadDir 设置，改用扩展存储", error);
      this.fallbackDir = dir;
      await this.globalState.update(FALLBACK_DIR_KEY, dir);
      return false;
    }
  }

  private restore(): void {
    const raw = this.globalState.get<DownloadTask[]>(STORAGE_KEY);
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      if (!item || typeof item.id !== "string") continue;
      const interrupted = item.status === "downloading" || item.status === "queued";
      this.tasks.set(item.id, {
        ...item,
        status: interrupted ? "cancelled" : item.status,
        error: interrupted ? "扩展重启，下载已中断。" : item.error,
        cancelled: false,
        files: [],
      });
    }
  }

  private persist(): void {
    const list = [...this.tasks.values()]
      .filter((task) => task.status !== "queued" && task.status !== "downloading")
      .slice(-60)
      .map((task) => this.publicTask(task));
    void this.globalState.update(STORAGE_KEY, list);
  }

  private publicTask(task: InternalTask): DownloadTask {
    const {
      abort: _abort,
      cancelled: _cancelled,
      paused: _paused,
      resumed: _resumed,
      currentFileBytes: _currentFileBytes,
      limitHit: _limitHit,
      limitBytes: _limitBytes,
      usageBase: _usageBase,
      files: _files,
      ...rest
    } = task;
    return rest;
  }

  list(): DownloadTask[] {
    const isActive = (task: DownloadTask) =>
      task.status === "downloading" || task.status === "queued" || task.status === "paused";
    return [...this.tasks.values()]
      .map((task) => this.publicTask(task))
      .sort((a, b) => {
        if (isActive(a) !== isActive(b)) return isActive(a) ? -1 : 1;
        return (b.finishedAt || b.startedAt) - (a.finishedAt || a.startedAt);
      });
  }

  private emitNow(): void {
    this.send({ type: "event", method: "downloadsChanged", params: this.list() });
  }

  private emitSoon(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = undefined;
      this.emitNow();
    }, 200);
  }

  async start(work: WorkSummary): Promise<DownloadTask> {
    const id = String(work.id);
    const existing = this.tasks.get(id);
    if (existing) {
      if (existing.status === "queued" || existing.status === "downloading") {
        return this.publicTask(existing);
      }
      if (existing.status === "paused") {
        existing.status = "queued";
        existing.resumed = true;
        this.queue.push(id);
        this.emitNow();
        this.pump();
        return this.publicTask(existing);
      }
      if (existing.status === "completed") return this.publicTask(existing);
    }
    const task: InternalTask = {
      id,
      workId: work.id,
      title: work.title,
      coverUrl: work.coverUrl,
      status: "queued",
      filesTotal: 0,
      filesDone: 0,
      bytesTotal: 0,
      bytesDone: 0,
      folder: existing?.folder || "",
      startedAt: Date.now(),
      cancelled: false,
      currentFileBytes: 0,
      files: [],
    };
    this.tasks.set(id, task);
    this.queue.push(id);
    this.emitNow();
    this.pump();
    return this.publicTask(task);
  }

  private pump(): void {
    while (this.active < MAX_ACTIVE && this.queue.length) {
      const id = this.queue.shift();
      if (!id) break;
      const task = this.tasks.get(id);
      if (!task || task.status !== "queued") continue;
      const resume = task.resumed === true;
      task.resumed = false;
      this.active += 1;
      void this.run(task, resume).finally(() => {
        this.active -= 1;
        this.pump();
      });
    }
  }

  private async run(task: InternalTask, resume = false): Promise<void> {
    task.status = "downloading";
    task.abort = new AbortController();
    task.cancelled = false;
    task.paused = false;
    task.limitHit = false;
    task.error = undefined;
    if (!resume) {
      task.filesDone = 0;
      task.filesTotal = 0;
      task.bytesDone = 0;
      task.bytesTotal = 0;
      task.files = [];
    }
    task.currentFileBytes = 0;
    this.emitNow();
    try {
      const root = this.downloadDir;
      if (!root) throw new Error("未设置下载目录。");
      const detail = await this.library.getDetail(task.workId);
      const tracks = await this.library.getTracks(detail);
      task.title = detail.title;
      task.coverUrl = detail.coverUrl;
      const workDir = path.join(root, safeName(`${detail.title} [${detail.id}]`));
      task.folder = workDir;
      if (!task.files.length) {
        const files = buildFiles(detail, tracks, this.getSettings().downloadPreference);
        if (!files.length) throw new Error("这个作品没有可下载的媒体文件。");
        task.files = files;
        task.filesTotal = files.length;
        if (!task.bytesTotal) {
          task.bytesTotal = files.reduce((sum, file) => sum + file.size, 0);
        }
      }
      this.emitNow();

      const limit = parseSize(this.getSettings().downloadLimit);
      if (limit !== undefined) {
        const usage = await this.currentUsage(task.id);
        const remaining = task.files
          .slice(task.filesDone)
          .reduce((sum, file) => sum + (file.size || 0), 0);
        if (usage + task.bytesDone + remaining > limit) {
          throw new Error(
            `下载空间不足：已用 ${formatSize(usage + task.bytesDone)}，本次至少还需 ${formatSize(
              remaining,
            )}，上限 ${formatSize(limit)}。请调大下载存储限制或清理本地作品。`,
          );
        }
        task.limitBytes = limit;
        task.usageBase = usage;
      } else {
        task.limitBytes = undefined;
        task.usageBase = undefined;
      }

      await fs.mkdir(workDir, { recursive: true });
      for (let index = task.filesDone; index < task.files.length; index += 1) {
        if (task.cancelled) throw new CancelledError();
        if (task.paused) throw new PausedError();
        const file = task.files[index];
        const dest = path.join(workDir, file.rel);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        task.currentFileBytes = 0;
        await this.downloadFile(task, file, dest);
        task.filesDone = index + 1;
        task.currentFileBytes = 0;
        this.emitSoon();
      }
      const manifest = buildManifest(detail, task.files, task.bytesDone);
      await fs.writeFile(
        path.join(workDir, "manifest.json"),
        JSON.stringify(manifest, null, 2),
        "utf8",
      );
      task.status = "completed";
      task.finishedAt = Date.now();
      this.usageCache = undefined;
      this.persist();
      this.emitNow();
      this.send({ type: "toast", kind: "success", message: `已下载「${detail.title}」。` });
      log(`下载完成：${detail.title} → ${workDir}`);
      void this.listLocal()
        .then((works) => this.send({ type: "event", method: "localChanged", params: works }))
        .catch(() => {});
    } catch (error) {
      if (task.limitHit) {
        task.status = "failed";
        task.error = `下载空间超过限制（${formatSize(task.limitBytes || 0)}），已停止下载并清理。`;
        task.finishedAt = Date.now();
        if (task.folder) {
          await fs.rm(task.folder, { recursive: true, force: true }).catch(() => {});
        }
      } else if (task.paused || error instanceof PausedError) {
        // Drop the partial bytes of the aborted file; it is re-downloaded.
        task.bytesDone = Math.max(0, task.bytesDone - (task.currentFileBytes || 0));
        task.currentFileBytes = 0;
        task.status = "paused";
        task.error = undefined;
        task.finishedAt = undefined;
      } else if (task.cancelled || error instanceof CancelledError) {
        task.status = "cancelled";
        task.error = undefined;
        task.finishedAt = Date.now();
        // A cancelled download must not leave a half-written work folder.
        if (task.folder) {
          await fs.rm(task.folder, { recursive: true, force: true }).catch(() => {});
        }
      } else {
        task.status = "failed";
        task.error = error instanceof Error ? error.message : String(error);
        task.finishedAt = Date.now();
        logError(`下载失败：${task.title}`, error);
      }
      this.persist();
      this.emitNow();
    } finally {
      task.abort = undefined;
    }
  }

  private async downloadFile(
    task: InternalTask,
    file: DownloadFile,
    dest: string,
  ): Promise<void> {
    const settings = this.getSettings();
    const client = createAxios(this.getProxy(), Math.max(settings.requestTimeout, 60000));
    const headers: Record<string, string> = {
      "User-Agent": BROWSER_USER_AGENT,
      Referer: "https://asmr.one/",
      Accept: "*/*",
      "Accept-Encoding": "identity",
    };
    const token = this.getToken();
    try {
      if (token && /asmr-200\.com$/i.test(new URL(file.url).hostname)) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Invalid URL is reported by the request itself.
    }
    const response = await client.request<Readable>({
      method: "GET",
      url: file.url,
      responseType: "stream",
      signal: task.abort?.signal,
      headers,
      validateStatus: (status) => status >= 200 && status < 300,
    });
    const length = Number(response.headers["content-length"] || 0);
    if (!file.size && length > 0) task.bytesTotal += length;
    response.data.on("data", (chunk: Buffer) => {
      task.currentFileBytes = (task.currentFileBytes || 0) + chunk.length;
      task.bytesDone += chunk.length;
      if (
        task.limitBytes !== undefined &&
        task.usageBase !== undefined &&
        task.usageBase + task.bytesDone > task.limitBytes
      ) {
        task.limitHit = true;
        task.abort?.abort();
        return;
      }
      this.emitSoon();
    });
    await pipeline(response.data, createWriteStream(dest));
  }

  pause(id: string): DownloadTask[] {
    const task = this.tasks.get(id);
    if (!task) return this.list();
    if (task.status === "queued") {
      this.queue = this.queue.filter((entry) => entry !== id);
      task.status = "paused";
      this.persist();
      this.emitNow();
    } else if (task.status === "downloading") {
      task.paused = true;
      task.abort?.abort();
    }
    return this.list();
  }

  resume(id: string): DownloadTask[] {
    const task = this.tasks.get(id);
    if (!task || task.status !== "paused") return this.list();
    task.status = "queued";
    task.resumed = true;
    task.error = undefined;
    task.finishedAt = undefined;
    this.queue.push(id);
    this.emitNow();
    this.pump();
    return this.list();
  }

  async cancel(id: string): Promise<DownloadTask[]> {
    const task = this.tasks.get(id);
    if (!task) return this.list();
    if (task.status === "queued" || task.status === "paused") {
      this.queue = this.queue.filter((entry) => entry !== id);
      task.cancelled = true;
      task.status = "cancelled";
      task.finishedAt = Date.now();
      if (task.folder) {
        await fs.rm(task.folder, { recursive: true, force: true }).catch(() => {});
      }
      this.persist();
      this.emitNow();
    } else if (task.status === "downloading") {
      task.cancelled = true;
      task.abort?.abort();
    }
    return this.list();
  }

  clearFinished(): DownloadTask[] {
    for (const [id, task] of this.tasks) {
      if (
        task.status !== "queued" &&
        task.status !== "downloading" &&
        task.status !== "paused"
      ) {
        this.tasks.delete(id);
      }
    }
    this.persist();
    this.emitNow();
    return this.list();
  }

  private async findManifest(
    workId: number,
  ): Promise<{ dir: string; manifest: LocalManifest } | undefined> {
    const root = this.downloadDir;
    if (!root) return undefined;
    let entries;
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      return undefined;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(root, entry.name);
      try {
        const manifest = JSON.parse(
          await fs.readFile(path.join(dir, "manifest.json"), "utf8"),
        ) as LocalManifest;
        if (manifest && manifest.workId === workId) return { dir, manifest };
      } catch {
        // Not a downloaded work.
      }
    }
    return undefined;
  }

  async listLocal(): Promise<LocalWork[]> {
    const root = this.downloadDir;
    if (!root) return [];
    let entries;
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      return [];
    }
    const works: LocalWork[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(root, entry.name);
      try {
        const manifest = JSON.parse(
          await fs.readFile(path.join(dir, "manifest.json"), "utf8"),
        ) as LocalManifest;
        if (!manifest || typeof manifest.workId !== "number") continue;
        const trackCount = manifest.folders.reduce(
          (sum, folder) => sum + folder.tracks.length,
          0,
        );
        works.push({
          workId: manifest.workId,
          title: manifest.title,
          circleName: manifest.circleName || "",
          sourceId: manifest.sourceId || "",
          coverUrl: manifest.cover ? this.media.localUrl(path.join(dir, manifest.cover)) : "",
          directory: dir,
          trackCount,
          bytes: manifest.bytes || 0,
          downloadedAt: manifest.downloadedAt || 0,
        });
      } catch {
        // Not a downloaded work.
      }
    }
    return works.sort((a, b) => b.downloadedAt - a.downloadedAt);
  }

  async removeLocal(workId: number): Promise<LocalWork[]> {
    const found = await this.findManifest(workId);
    if (!found) throw new Error("本地作品不存在或已被删除。");
    await fs.rm(found.dir, { recursive: true, force: true });
    this.usageCache = undefined;
    this.tasks.delete(String(workId));
    this.persist();
    this.emitNow();
    log(`已删除本地作品：${found.manifest.title}`);
    return this.listLocal();
  }

  async localDirectory(workId: number): Promise<string | undefined> {
    return (await this.findManifest(workId))?.dir;
  }

  async playLocal(workId: number, folderKey?: string, startIndex = 0): Promise<PlayerState> {
    const found = await this.findManifest(workId);
    if (!found) throw new Error("本地作品不存在或已被删除。");
    const folder =
      found.manifest.folders.find((entry) => entry.key === folderKey) ||
      found.manifest.folders[0];
    if (!folder || !folder.tracks.length) throw new Error("本地作品没有可播放的音轨。");
    const cover = found.manifest.cover ? path.join(found.dir, found.manifest.cover) : "";
    const items: QueueItem[] = folder.tracks.map((track) => {
      const audioPath = path.join(found.dir, track.file);
      const subtitlePath = track.subtitle ? path.join(found.dir, track.subtitle.file) : "";
      return {
        key: `local:${workId}:${track.file}`,
        workId,
        workTitle: found.manifest.title,
        trackTitle: track.title,
        url: this.media.localUrl(audioPath),
        remoteUrl: `local:${audioPath}`,
        duration: track.duration || 0,
        coverUrl: cover ? this.media.localUrl(cover) : "",
        coverRemoteUrl: cover ? `local:${cover}` : "",
        folder: folder.key,
        sourceId: "",
        mediaKind: "audio",
        subtitle: track.subtitle
          ? {
              title: track.subtitle.title || track.subtitle.file,
              url: this.media.localUrl(subtitlePath),
              remoteUrl: `local:${subtitlePath}`,
              format: track.subtitle.format,
            }
          : undefined,
      };
    });
    return this.player.playItems(items, startIndex);
  }
}
