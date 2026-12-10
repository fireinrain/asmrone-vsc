import type * as vscode from "vscode";
import type {
  HistoryEntry,
  ListeningStats,
  QueueItem,
  RepeatMode,
  StatsNamedEntry,
  StatsWorkEntry,
  WorkSummary,
} from "../shared/protocol";
import { rehydrateQueueItem, rehydrateWork } from "./convert";
import type { MediaServer } from "./mediaServer";

const STORAGE_KEY = "asmrOne.store.v2";

export interface SavedPlayer {
  queue: QueueItem[];
  index: number;
  position: number;
  repeat: RepeatMode;
  shuffle: boolean;
  volume: number;
  speed: number;
}

interface StatsTrack {
  title: string;
  workId: number;
  seconds: number;
  plays: number;
}

interface StatsWork {
  title: string;
  circle: string;
  vas: string[];
  seconds: number;
  plays: number;
  /** Upstream cover URL or `local:<path>`; survives media-server restarts. */
  coverRemote?: string;
  /** Legacy per-session media URL, only used for migration. */
  coverUrl?: string;
}

interface StatsNamed {
  name: string;
  seconds: number;
  plays: number;
}

interface StatsData {
  totalSeconds: number;
  totalPlays: number;
  firstPlayedAt?: number;
  updatedAt: number;
  works: Record<string, StatsWork>;
  tracks: Record<string, StatsTrack>;
  circles: Record<string, StatsNamed>;
  vas: Record<string, StatsNamed>;
  days: Record<string, number>;
}

interface PersistedStore {
  history: HistoryEntry[];
  player?: SavedPlayer;
  stats?: StatsData;
}

const STATS_LIMITS = { works: 2000, tracks: 5000, circles: 2000, vas: 2000 };

function emptyStats(): StatsData {
  return {
    totalSeconds: 0,
    totalPlays: 0,
    updatedAt: 0,
    works: {},
    tracks: {},
    circles: {},
    vas: {},
    days: {},
  };
}

function dayKey(timestamp = Date.now()): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function prune<T extends { seconds: number }>(map: Record<string, T>, limit: number): void {
  const keys = Object.keys(map);
  if (keys.length <= limit + 200) return;
  keys
    .sort((a, b) => map[a].seconds - map[b].seconds)
    .slice(0, keys.length - limit)
    .forEach((key) => delete map[key]);
}

function computeStreak(days: Record<string, number>): number {
  let streak = 0;
  const cursor = new Date();
  if (!days[dayKey(cursor.getTime())]) cursor.setDate(cursor.getDate() - 1);
  while (days[dayKey(cursor.getTime())] > 0) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/**
 * Local persistence for data that lives only in the extension: playback
 * history, listening statistics and the restored queue. Favourites and
 * playlists are stored by asmr.one itself and fetched through the API.
 */
export class Store {
  private history: HistoryEntry[] = [];
  private savedPlayer?: SavedPlayer;
  private stats: StatsData = emptyStats();
  private saveTimer?: NodeJS.Timeout;
  private statsTimer?: NodeJS.Timeout;

  constructor(private readonly context: vscode.ExtensionContext) {}

  load(): void {
    const raw = this.context.globalState.get<PersistedStore>(STORAGE_KEY);
    if (!raw) return;
    this.history = Array.isArray(raw.history) ? raw.history : [];
    this.savedPlayer = raw.player;
    this.stats = { ...emptyStats(), ...(raw.stats || {}) };
    // Older entries stored a per-session media-server URL. Recover the
    // upstream URL (or local path) so covers survive a restart.
    for (const entry of Object.values(this.stats.works)) {
      if (entry.coverRemote || !entry.coverUrl) continue;
      try {
        const parsed = new URL(entry.coverUrl);
        const remote = parsed.searchParams.get("u");
        const local = parsed.searchParams.get("p");
        if (remote) entry.coverRemote = remote;
        else if (local) entry.coverRemote = `local:${local}`;
      } catch {
        // Not a media-server URL; leave it empty.
      }
    }
  }

  get saved(): SavedPlayer | undefined {
    return this.savedPlayer;
  }

  listHistory(media: MediaServer): HistoryEntry[] {
    return this.history.map((entry) => ({
      ...entry,
      work: rehydrateWork(entry.work, media),
    }));
  }

  addHistory(work: WorkSummary, trackTitle: string): void {
    this.history = this.history.filter((entry) => entry.work.id !== work.id);
    this.history.unshift({ work, trackTitle, playedAt: Date.now() });
    this.history = this.history.slice(0, 200);
    this.scheduleSave();
  }

  clearHistory(): void {
    this.history = [];
    this.scheduleSave();
  }

  /** Counts a track start and indexes the work / circle / voice actor. */
  recordPlay(
    work: {
      id: number;
      title: string;
      circleName: string;
      vas: string[];
      coverUrl: string;
      coverRemoteUrl?: string;
    },
    trackTitle: string,
  ): void {
    const stats = this.stats;
    stats.totalPlays += 1;
    stats.firstPlayedAt ||= Date.now();
    stats.updatedAt = Date.now();

    const workKey = String(work.id);
    const entry =
      stats.works[workKey] ||
      (stats.works[workKey] = {
        title: work.title,
        circle: work.circleName,
        vas: work.vas,
        seconds: 0,
        plays: 0,
      });
    entry.title = work.title;
    entry.circle = work.circleName;
    entry.vas = work.vas;
    if (work.coverRemoteUrl) entry.coverRemote = work.coverRemoteUrl;
    entry.plays += 1;

    if (work.circleName) {
      const circle =
        stats.circles[work.circleName] ||
        (stats.circles[work.circleName] = { name: work.circleName, seconds: 0, plays: 0 });
      circle.plays += 1;
    }
    for (const va of work.vas) {
      const item = stats.vas[va] || (stats.vas[va] = { name: va, seconds: 0, plays: 0 });
      item.plays += 1;
    }
    const trackKey = `${work.id}:${trackTitle}`;
    const track =
      stats.tracks[trackKey] ||
      (stats.tracks[trackKey] = { title: trackTitle, workId: work.id, seconds: 0, plays: 0 });
    track.plays += 1;

    prune(stats.works, STATS_LIMITS.works);
    prune(stats.tracks, STATS_LIMITS.tracks);
    prune(stats.circles, STATS_LIMITS.circles);
    prune(stats.vas, STATS_LIMITS.vas);
    this.scheduleSave();
  }

  /** Adds real listening time, attributed to the current work and track. */
  addListening(seconds: number, workId: number, trackTitle: string): void {
    if (!(seconds > 0) || seconds > 60) return;
    const stats = this.stats;
    stats.totalSeconds += seconds;
    stats.updatedAt = Date.now();
    const day = dayKey();
    stats.days[day] = (stats.days[day] || 0) + seconds;

    const work = stats.works[String(workId)];
    if (work) {
      work.seconds += seconds;
      const circle = stats.circles[work.circle];
      if (circle) circle.seconds += seconds;
      for (const va of work.vas) {
        const item = stats.vas[va];
        if (item) item.seconds += seconds;
      }
    }
    const track = stats.tracks[`${workId}:${trackTitle}`];
    if (track) track.seconds += seconds;
    this.scheduleStatsSave();
  }

  getStats(): ListeningStats {
    const stats = this.stats;
    const days = Object.entries(stats.days)
      .filter(([, seconds]) => seconds > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-60)
      .map(([day, seconds]) => ({ day, seconds }));
    const topWorks: StatsWorkEntry[] = Object.entries(stats.works)
      .map(([id, entry]) => ({
        workId: Number(id),
        title: entry.title,
        circle: entry.circle,
        coverUrl: "",
        coverRemoteUrl: entry.coverRemote || "",
        seconds: entry.seconds,
        plays: entry.plays,
      }))
      .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays)
      .slice(0, 10);
    const named = (map: Record<string, StatsNamed>): StatsNamedEntry[] =>
      Object.values(map)
        .map((entry) => ({ name: entry.name, seconds: entry.seconds, plays: entry.plays }))
        .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays)
        .slice(0, 10);
    return {
      totalSeconds: stats.totalSeconds,
      totalPlays: stats.totalPlays,
      workCount: Object.keys(stats.works).length,
      trackCount: Object.keys(stats.tracks).length,
      circleCount: Object.keys(stats.circles).length,
      vaCount: Object.keys(stats.vas).length,
      activeDays: Object.values(stats.days).filter((seconds) => seconds > 0).length,
      streak: computeStreak(stats.days),
      favoriteCount: 0,
      firstPlayedAt: stats.firstPlayedAt,
      updatedAt: stats.updatedAt,
      days,
      topWorks,
      topCircles: named(stats.circles),
      topVas: named(stats.vas),
    };
  }

  resetStats(): ListeningStats {
    this.stats = emptyStats();
    this.scheduleSave();
    return this.getStats();
  }

  savePlayer(player: SavedPlayer): void {
    this.savedPlayer = player;
    this.scheduleSave();
  }

  restoreQueue(media: MediaServer): { queue: QueueItem[]; index: number } | undefined {
    if (!this.savedPlayer || !this.savedPlayer.queue?.length) return undefined;
    return {
      queue: this.savedPlayer.queue.map((item) => rehydrateQueueItem(item, media)),
      index: Math.max(0, Math.min(this.savedPlayer.index, this.savedPlayer.queue.length - 1)),
    };
  }

  private scheduleSave(): void {
    // Throttle instead of debounce: continuous position updates must not
    // starve the save timer.
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.flush();
    }, 400);
  }

  private scheduleStatsSave(): void {
    if (this.statsTimer) return;
    this.statsTimer = setTimeout(() => {
      this.statsTimer = undefined;
      void this.flush();
    }, 5000);
  }

  async flush(): Promise<void> {
    const data: PersistedStore = {
      history: this.history,
      player: this.savedPlayer,
      stats: this.stats,
    };
    try {
      await this.context.globalState.update(STORAGE_KEY, data);
    } catch {
      // globalState failures are non-fatal
    }
  }

  disposeTimers(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    if (this.statsTimer) clearTimeout(this.statsTimer);
    this.saveTimer = undefined;
    this.statsTimer = undefined;
  }
}
