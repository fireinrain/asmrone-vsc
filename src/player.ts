import type {
  AppSettings,
  PlayerClientEvent,
  PlayerState,
  QueueItem,
  QueueState,
  RepeatMode,
  ServerMessage,
  WorkSummary,
} from "../shared/protocol";
import { folderToQueue } from "./convert";
import type { Library } from "./library";
import type { Store } from "./store";

type Sender = (message: ServerMessage) => void;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export class PlayerManager {
  private queue: QueueItem[] = [];
  private index = -1;
  private playing = false;
  private loading = false;
  private hasLoaded = false;
  private position = 0;
  private duration = 0;
  private volume = 80;
  private speed = 1;
  private repeat: RepeatMode = "off";
  private shuffle = false;
  private error?: string;
  private shuffleHistory: number[] = [];
  private lastPositionEvent = 0;
  private savePositionTimer?: NodeJS.Timeout;
  private sender: Sender = () => {};

  constructor(
    private readonly library: Library,
    private readonly store: Store,
    private readonly getSettings: () => AppSettings,
    private readonly onChange: () => void,
  ) {
    this.restore();
  }

  setSender(sender: Sender): void {
    this.sender = sender;
  }

  private restore(): void {
    const settings = this.getSettings();
    this.volume = clamp(settings.defaultVolume, 0, 100);
    this.speed = clamp(settings.defaultSpeed, 0.5, 2);
    // The queue URLs stored in globalState contain a previous session's local
    // media-proxy token. The extension rehydrates them once the media server
    // exists; see reloadQueueFromStore().
    const raw = this.store.saved;
    if (raw) {
      this.volume = clamp(raw.volume ?? this.volume, 0, 100);
      this.speed = clamp(raw.speed ?? this.speed, 0.5, 2);
      this.repeat = raw.repeat || "off";
      this.shuffle = Boolean(raw.shuffle);
      this.position = raw.position || 0;
    }
  }

  /** Called after the media server exists so saved queue URLs can be rehydrated. */
  reloadQueueFromStore(media: { imageUrl(url: string): string; streamUrl(url: string): string }): void {
    const restored = this.store.restoreQueue(media as never);
    if (!restored) return;
    this.queue = restored.queue;
    this.index = restored.index;
    this.hasLoaded = false;
    this.playing = false;
    this.loading = false;
    this.duration = this.queue[this.index]?.duration || 0;
    this.position = Math.max(0, this.store.saved?.position || 0);
    this.error = undefined;
  }

  snapshot(): PlayerState {
    return {
      playing: this.playing,
      loading: this.loading,
      position: this.position,
      duration: this.duration,
      volume: this.volume,
      speed: this.speed,
      repeat: this.repeat,
      shuffle: this.shuffle,
      index: this.index,
      queueLength: this.queue.length,
      current: this.queue[this.index] || null,
      error: this.error,
    };
  }

  queueSnapshot(): QueueState {
    return { items: this.queue, index: this.index };
  }

  current(): QueueItem | undefined {
    return this.queue[this.index];
  }

  isPlaying(): boolean {
    return this.playing;
  }

  broadcastQueue(): void {
    this.sender({ type: "queueState", state: this.queueSnapshot() });
  }

  broadcastState(): void {
    this.sender({ type: "playerState", state: this.snapshot() });
    this.onChange();
    this.persist();
  }

  private persistPositionSoon(): void {
    if (this.savePositionTimer) return;
    this.savePositionTimer = setTimeout(() => {
      this.savePositionTimer = undefined;
      this.persist();
    }, 5000);
  }

  private persist(): void {
    this.store.savePlayer({
      queue: this.queue,
      index: this.index,
      position: this.position,
      repeat: this.repeat,
      shuffle: this.shuffle,
      volume: this.volume,
      speed: this.speed,
    });
  }

  private loadCurrent(autoplay: boolean, position = 0): void {
    const item = this.current();
    if (!item) {
      this.stop();
      return;
    }
    this.hasLoaded = false;
    this.loading = true;
    this.playing = false;
    this.lastPositionEvent = 0;
    this.position = clamp(position, 0, item.duration || Number.MAX_SAFE_INTEGER);
    this.duration = item.duration || 0;
    this.error = undefined;
    this.sender({
      type: "playerLoad",
      item,
      autoplay,
      position: this.position,
      volume: this.volume,
      speed: this.speed,
    });
    this.hasLoaded = true;
    this.playing = autoplay;
    this.broadcastQueue();
    this.broadcastState();
    if (autoplay) {
      void this.recordHistory(item);
    }
  }

  private async recordHistory(item: QueueItem): Promise<void> {
    const work = this.library.cachedWorkList.find((entry) => entry.id === item.workId);
    if (work) {
      this.store.addHistory(work, item.trackTitle);
      this.store.recordPlay(work, item.trackTitle);
      return;
    }
    try {
      const detail = await this.library.getDetail(item.workId);
      this.store.addHistory(detail, item.trackTitle);
      this.store.recordPlay(detail, item.trackTitle);
    } catch {
      // Offline or local-only work: statistics can still use the queue item.
      this.store.recordPlay(
        {
          id: item.workId,
          title: item.workTitle,
          circleName: "",
          vas: [],
          coverUrl: item.coverUrl,
          coverRemoteUrl: item.coverRemoteUrl,
        },
        item.trackTitle,
      );
    }
  }

  async playWork(
    workOrId: WorkSummary | number,
    folderKey?: string,
    startIndex = 0,
  ): Promise<PlayerState> {
    const { work, folder } = await this.library.resolvePlayable(workOrId, folderKey);
    const items = folderToQueue(folder, work);
    if (!items.length) throw new Error("这个作品没有可播放的音频。");
    this.queue = items;
    this.index = clamp(startIndex, 0, items.length - 1);
    this.shuffleHistory = [];
    this.position = 0;
    this.duration = items[this.index].duration || 0;
    this.error = undefined;
    this.loadCurrent(true);
    return this.snapshot();
  }

  /** Plays an already-built queue, e.g. local files served by the media server. */
  playItems(items: QueueItem[], startIndex = 0): PlayerState {
    if (!items.length) throw new Error("没有可播放的音轨。");
    this.queue = items;
    this.index = clamp(startIndex, 0, items.length - 1);
    this.shuffleHistory = [];
    this.position = 0;
    this.duration = items[this.index].duration || 0;
    this.error = undefined;
    this.loadCurrent(true);
    return this.snapshot();
  }

  /** Appends an already-built queue (e.g. a media resource group). */
  enqueueItems(items: QueueItem[]): QueueState {
    if (!items.length) throw new Error("没有可播放的音轨。");
    const wasEmpty = this.queue.length === 0;
    this.queue.push(...items);
    if (wasEmpty) {
      this.index = 0;
      this.duration = this.queue[0].duration || 0;
    }
    this.broadcastQueue();
    this.persist();
    return this.queueSnapshot();
  }

  async enqueueWork(workOrId: WorkSummary | number, folderKey?: string): Promise<QueueState> {    const { work, folder } = await this.library.resolvePlayable(workOrId, folderKey);
    const items = folderToQueue(folder, work);
    if (!items.length) throw new Error("这个作品没有可播放的音频。");
    const wasEmpty = this.queue.length === 0;
    this.queue.push(...items);
    if (wasEmpty) {
      this.index = 0;
      this.duration = this.queue[0].duration || 0;
    }
    this.broadcastQueue();
    this.persist();
    return this.queueSnapshot();
  }

  play(): PlayerState {
    const item = this.current();
    if (!item) return this.snapshot();
    if (!this.hasLoaded || this.error) {
      this.loadCurrent(true, this.position);
      return this.snapshot();
    }
    this.playing = true;
    this.sender({ type: "playerControl", action: "play" });
    this.broadcastState();
    return this.snapshot();
  }

  pause(): PlayerState {
    if (!this.current()) return this.snapshot();
    this.playing = false;
    this.sender({ type: "playerControl", action: "pause" });
    this.broadcastState();
    return this.snapshot();
  }

  toggle(): PlayerState {
    return this.playing ? this.pause() : this.play();
  }

  private nextIndex(): number | undefined {
    if (!this.queue.length) return undefined;
    if (this.shuffle && this.queue.length > 1) {
      let candidate = this.index;
      for (let i = 0; i < 8 && candidate === this.index; i += 1) {
        candidate = Math.floor(Math.random() * this.queue.length);
      }
      if (candidate === this.index) candidate = (this.index + 1) % this.queue.length;
      return candidate;
    }
    if (this.index + 1 < this.queue.length) return this.index + 1;
    if (this.repeat === "all") return 0;
    return undefined;
  }

  next(): PlayerState {
    const next = this.nextIndex();
    if (next === undefined) {
      if (this.queue.length) {
        this.playing = false;
        this.hasLoaded = false;
        this.position = 0;
        this.sender({ type: "playerControl", action: "pause" });
        this.broadcastState();
      }
      return this.snapshot();
    }
    this.shuffleHistory.push(this.index);
    this.index = next;
    this.position = 0;
    this.loadCurrent(true);
    return this.snapshot();
  }

  previous(): PlayerState {
    if (!this.queue.length) return this.snapshot();
    if (this.position > 4) {
      this.seek(0);
      return this.snapshot();
    }
    let prev: number | undefined;
    if (this.shuffle && this.shuffleHistory.length) {
      prev = this.shuffleHistory.pop();
    } else if (this.index > 0) {
      prev = this.index - 1;
    } else if (this.repeat === "all") {
      prev = this.queue.length - 1;
    }
    if (prev === undefined) {
      this.seek(0);
      return this.snapshot();
    }
    this.index = prev;
    this.position = 0;
    this.loadCurrent(true);
    return this.snapshot();
  }

  jumpTo(index: number): PlayerState {
    if (index < 0 || index >= this.queue.length) return this.snapshot();
    if (index === this.index) return this.snapshot();
    this.shuffleHistory.push(this.index);
    this.index = index;
    this.position = 0;
    this.loadCurrent(true);
    return this.snapshot();
  }

  seek(position: number): PlayerState {
    if (!this.current()) return this.snapshot();
    this.position = clamp(position, 0, this.duration || Number.MAX_SAFE_INTEGER);
    if (!this.hasLoaded) {
      this.broadcastState();
      return this.snapshot();
    }
    this.sender({ type: "playerControl", action: "seek", position: this.position });
    this.broadcastState();
    return this.snapshot();
  }

  seekBy(delta: number): PlayerState {
    return this.seek(this.position + delta);
  }

  setVolume(volume: number): PlayerState {
    this.volume = clamp(Math.round(volume), 0, 100);
    this.broadcastState();
    return this.snapshot();
  }

  setSpeed(speed: number): PlayerState {
    this.speed = clamp(Math.round(speed * 100) / 100, 0.5, 2);
    this.broadcastState();
    return this.snapshot();
  }

  setRepeat(repeat: RepeatMode): PlayerState {
    this.repeat = repeat;
    this.broadcastState();
    return this.snapshot();
  }

  cycleRepeat(): PlayerState {
    const order: RepeatMode[] = ["off", "all", "one"];
    return this.setRepeat(order[(order.indexOf(this.repeat) + 1) % order.length]);
  }

  setShuffle(shuffle: boolean): PlayerState {
    this.shuffle = shuffle;
    this.shuffleHistory = [];
    this.broadcastState();
    return this.snapshot();
  }

  removeFromQueue(index: number): QueueState {
    if (index < 0 || index >= this.queue.length) return this.queueSnapshot();
    const wasCurrent = index === this.index;
    const wasPlaying = this.playing;
    this.queue.splice(index, 1);
    if (!this.queue.length) {
      this.clearQueue();
      return this.queueSnapshot();
    }
    if (index < this.index) {
      this.index -= 1;
    } else if (wasCurrent) {
      this.index = Math.min(this.index, this.queue.length - 1);
      this.position = 0;
      this.duration = this.queue[this.index]?.duration || 0;
      this.loadCurrent(wasPlaying);
      return this.queueSnapshot();
    }
    this.broadcastQueue();
    this.broadcastState();
    return this.queueSnapshot();
  }

  clearQueue(): QueueState {
    this.queue = [];
    this.index = -1;
    this.position = 0;
    this.duration = 0;
    this.playing = false;
    this.loading = false;
    this.hasLoaded = false;
    this.shuffleHistory = [];
    this.sender({ type: "playerControl", action: "pause" });
    this.broadcastQueue();
    this.broadcastState();
    return this.queueSnapshot();
  }

  stop(): void {
    this.playing = false;
    this.loading = false;
    this.position = 0;
    this.sender({ type: "playerControl", action: "pause" });
    this.broadcastState();
  }

  handleClientEvent(event: PlayerClientEvent): void {
    switch (event.type) {
      case "loaded": {
        this.loading = false;
        if (Number.isFinite(event.duration) && event.duration > 0) {
          this.duration = event.duration;
        }
        this.broadcastState();
        break;
      }
      case "position": {
        const next = Number.isFinite(event.position) ? Math.max(0, event.position) : 0;
        const previous = this.lastPositionEvent;
        const item = this.current();
        if (this.playing && item && next > previous && next - previous <= 5) {
          this.store.addListening(next - previous, item.workId, item.trackTitle);
        }
        this.lastPositionEvent = next;
        this.position = next;
        if (Number.isFinite(event.duration) && event.duration > 0) {
          this.duration = event.duration;
        }
        this.persistPositionSoon();
        break;
      }
      case "playing": {
        this.loading = false;
        this.playing = event.playing;
        if (event.playing) this.error = undefined;
        this.broadcastState();
        break;
      }
      case "ended": {
        this.onEnded();
        break;
      }
      case "error": {
        this.loading = false;
        this.playing = false;
        // Force the next play() to reload the current item from this position
        // instead of poking an audio element stuck in an error state.
        this.hasLoaded = false;
        this.error = event.message;
        this.broadcastState();
        this.sender({ type: "toast", kind: "error", message: event.message });
        break;
      }
      case "volume": {
        this.volume = clamp(event.volume, 0, 100);
        this.broadcastState();
        break;
      }
      case "speed": {
        this.speed = clamp(event.speed, 0.5, 2);
        this.broadcastState();
        break;
      }
    }
  }

  private onEnded(): void {
    if (!this.current()) return;
    if (this.repeat === "one") {
      this.position = 0;
      this.loadCurrent(true, 0);
      return;
    }
    const settings = this.getSettings();
    if (settings.autoNext || this.repeat === "all") {
      const before = this.index;
      this.next();
      if (this.index === before) {
        this.playing = false;
        this.position = 0;
        this.broadcastState();
      }
    } else {
      this.playing = false;
      this.hasLoaded = false;
      this.position = 0;
      this.sender({ type: "playerControl", action: "pause" });
      this.broadcastState();
    }
  }
}
