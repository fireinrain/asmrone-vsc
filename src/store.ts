import type * as vscode from "vscode";
import type {
  HistoryEntry,
  QueueItem,
  RepeatMode,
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

interface PersistedStore {
  history: HistoryEntry[];
  player?: SavedPlayer;
}

/**
 * Local persistence for data that lives only in the extension: playback
 * history and the restored queue. Favourites and playlists are stored by
 * asmr.one itself and fetched through the API, never cached here.
 */
export class Store {
  private history: HistoryEntry[] = [];
  private savedPlayer?: SavedPlayer;
  private saveTimer?: NodeJS.Timeout;

  constructor(private readonly context: vscode.ExtensionContext) {}

  load(): void {
    const raw = this.context.globalState.get<PersistedStore>(STORAGE_KEY);
    if (!raw) return;
    this.history = Array.isArray(raw.history) ? raw.history : [];
    this.savedPlayer = raw.player;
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
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.flush();
    }, 400);
  }

  async flush(): Promise<void> {
    const data: PersistedStore = {
      history: this.history,
      player: this.savedPlayer,
    };
    try {
      await this.context.globalState.update(STORAGE_KEY, data);
    } catch {
      // globalState failures are non-fatal
    }
  }
}
