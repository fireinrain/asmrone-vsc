import type {
  AppSettings,
  AudioFolder,
  WorkDetail,
  WorkSummary,
  WorkTracks,
} from "../shared/protocol";
import { AsmrApi, type RawWork } from "./api";
import { buildWorkTracks, findFolder, toWorkDetail, toWorkSummary } from "./convert";
import type { MediaServer } from "./mediaServer";

interface WorkCacheEntry {
  detail: WorkDetail;
  raw: RawWork;
  at: number;
}

interface TrackCacheEntry {
  tracks: WorkTracks;
  preferred: string;
  at: number;
}

const WORK_TTL = 5 * 60 * 1000;
const TRACK_TTL = 5 * 60 * 1000;

export class Library {
  private works = new Map<number, WorkCacheEntry>();
  private tracks = new Map<number, TrackCacheEntry>();

  constructor(
    private readonly api: AsmrApi,
    private readonly media: MediaServer,
    private readonly getSettings: () => AppSettings,
  ) {}

  async getDetail(workId: number, force = false): Promise<WorkDetail> {
    const cached = this.works.get(workId);
    if (!force && cached && Date.now() - cached.at < WORK_TTL) return cached.detail;
    const raw = await this.api.getWork(workId);
    const detail = toWorkDetail(raw, this.media);
    this.works.set(workId, { detail, raw, at: Date.now() });
    return detail;
  }

  async getTracks(work: WorkSummary, force = false): Promise<WorkTracks> {
    const cached = this.tracks.get(work.id);
    const preferred = this.getSettings().preferredAudio;
    const preferSoundEffect = this.getSettings().preferSoundEffect;
    const cacheKey = `${preferred}|${preferSoundEffect}`;
    if (
      !force &&
      cached &&
      cached.preferred === cacheKey &&
      Date.now() - cached.at < TRACK_TTL
    ) {
      return cached.tracks;
    }
    const rawTracks = await this.api.getTracks(work.id);
    const tracks = buildWorkTracks(work, rawTracks, this.media, preferred, preferSoundEffect);
    this.tracks.set(work.id, { tracks, preferred: cacheKey, at: Date.now() });
    return tracks;
  }

  async resolvePlayable(
    workOrId: WorkSummary | number,
    folderKey?: string,
  ): Promise<{ work: WorkSummary; tracks: WorkTracks; folder: AudioFolder }> {
    let work: WorkSummary;
    if (typeof workOrId === "number") {
      work = await this.getDetail(workOrId);
    } else {
      work = workOrId;
    }
    const tracks = await this.getTracks(work);
    const folder = findFolder(tracks, folderKey);
    if (!folder || !folder.tracks.length) {
      throw new Error("这个作品没有可播放的音频。");
    }
    return { work, tracks, folder };
  }

  async refreshWork(workId: number): Promise<{ work: WorkDetail; tracks: WorkTracks }> {
    const work = await this.getDetail(workId, true);
    const tracks = await this.getTracks(work, true);
    return { work, tracks };
  }

  invalidate(workId?: number): void {
    if (workId === undefined) {
      this.works.clear();
      this.tracks.clear();
      return;
    }
    this.works.delete(workId);
    this.tracks.delete(workId);
  }

  get cachedWorkList(): WorkSummary[] {
    return [...this.works.values()].map((entry) => entry.detail);
  }
}
