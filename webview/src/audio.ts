import type { QueueItem } from "../../shared/protocol";
import { postPlayerEvent } from "./vscode";

export interface LoadRequest {
  item: QueueItem;
  autoplay: boolean;
  position: number;
  volume: number;
  speed: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

const MAX_RETRIES = 3;
const STALL_TIMEOUT = 15_000;

export class AudioEngine {
  private audio: HTMLMediaElement = new Audio();
  private pending?: { position: number; autoplay: boolean };
  private loading = false;
  private loadedMetadata = false;
  private lastPlaying: boolean | null = null;
  private lastPositionSentAt = 0;
  private src = "";
  private lastRequest?: LoadRequest;
  private lastKnownPosition = 0;
  private retries = 0;
  private retryTimer?: number;
  private waitingTimer?: number;
  private videoContainer: HTMLElement | null = null;
  private mediaKind: "audio" | "video" = "audio";
  private forceAudio = false;
  private hasPicture = false;
  private videoProbe?: HTMLVideoElement;

  onTime?: (position: number, duration: number) => void;

  constructor() {
    this.bindEvents(this.audio);
  }

  private bindEvents(element: HTMLMediaElement): void {
    element.preload = "auto";
    element.addEventListener("loadedmetadata", this.handleLoadedMetadata);
    element.addEventListener("durationchange", this.handleDurationChange);
    element.addEventListener("timeupdate", this.handleTimeUpdate);
    element.addEventListener("play", this.handlePlay);
    element.addEventListener("playing", this.handlePlay);
    element.addEventListener("pause", this.handlePause);
    element.addEventListener("ended", this.handleEnded);
    element.addEventListener("error", this.handleError);
    element.addEventListener("waiting", this.handleWaiting);
  }

  /**
   * Audio keeps the lightweight <audio> element; a <video> element is only
   * created for video resources (and replaces the old one).
   */
  private ensureElement(kind: "audio" | "video"): void {
    const isVideo = this.audio instanceof HTMLVideoElement;
    if ((kind === "video") === isVideo) return;
    const volume = this.audio.volume;
    const speed = this.audio.playbackRate;
    try {
      this.audio.pause();
    } catch {
      // ignore
    }
    this.audio.parentElement?.removeChild(this.audio);
    this.audio.removeAttribute("src");
    try {
      this.audio.load();
    } catch {
      // ignore
    }
    const next: HTMLMediaElement =
      kind === "video" ? document.createElement("video") : new Audio();
    if (next instanceof HTMLVideoElement) {
      next.controls = false;
      next.setAttribute("playsinline", "");
    }
    next.volume = volume;
    next.playbackRate = speed;
    this.audio = next;
    this.bindEvents(next);
  }

  load(request: LoadRequest): void {
    this.lastRequest = request;
    this.retries = 0;
    this.forceAudio = false;
    this.startLoad(request);
  }

  private startLoad(request: LoadRequest): void {
    const { item } = request;
    if (!item.url) {
      postPlayerEvent({ type: "error", message: "音频地址为空，无法播放。" });
      return;
    }
    const source = item.remoteUrl || item.url;
    const wantsVideo = item.mediaKind === "video" || this.isVideoContainer(source);
    this.mediaKind =
      wantsVideo && !this.forceAudio && this.supportsVideo(source) ? "video" : "audio";
    this.hasPicture = false;
    this.ensureElement(this.mediaKind);
    this.updateStage();
    this.loading = true;
    this.loadedMetadata = false;
    this.pending = { position: Math.max(0, request.position || 0), autoplay: request.autoplay };
    this.lastPlaying = null;
    this.lastPositionSentAt = 0;
    this.lastKnownPosition = Math.max(0, request.position || 0);
    this.clearWaiting();
    try {
      this.audio.pause();
    } catch {
      // ignore
    }
    this.src = item.url;
    this.audio.src = item.url;
    this.setVolume(request.volume);
    this.setSpeed(request.speed);
    try {
      this.audio.load();
    } catch {
      postPlayerEvent({ type: "error", message: "无法加载音频，请检查网络代理设置。" });
    }
  }

  /** Container the <video> element is mounted into while playing video. */
  setVideoContainer(container: HTMLElement | null): void {
    this.videoContainer = container;
    this.updateStage();
  }

  requestFullscreen(): void {
    if (
      this.mediaKind !== "video" ||
      !this.hasPicture ||
      !(this.audio instanceof HTMLVideoElement)
    ) {
      return;
    }
    const request = this.audio.requestFullscreen?.();
    if (request) void request.catch(() => {});
  }

  private updateStage(): void {
    const stage = this.videoContainer?.parentElement as HTMLElement | null;
    if (this.mediaKind === "video" && this.hasPicture && this.videoContainer) {
      if (stage) stage.style.display = "block";
      if (this.audio.parentElement !== this.videoContainer) {
        this.videoContainer.appendChild(this.audio);
      }
      return;
    }
    this.audio.parentElement?.removeChild(this.audio);
    if (stage) stage.style.display = "none";
  }

  /** MP4/WebM can be audio-only, but they still need a <video> element. */
  private isVideoContainer(source: string): boolean {
    const ext = (source.split("?")[0].match(/\.([a-z0-9]{2,5})$/i)?.[1] || "").toLowerCase();
    return ["mp4", "m4v", "webm", "ogv", "mov", "mkv"].includes(ext);
  }

  /** Chromium reports "" for containers it cannot demux. */
  private supportsVideo(source: string): boolean {
    // Probe with a real <video> element: an <audio> element always reports
    // "" for video MIME types.
    this.videoProbe ||= document.createElement("video");
    const ext = (source.split("?")[0].match(/\.([a-z0-9]{2,5})$/i)?.[1] || "").toLowerCase();
    const types: Record<string, string> = {
      mp4: "video/mp4",
      m4v: "video/mp4",
      webm: "video/webm",
      ogv: "video/ogg",
      ogg: "video/ogg",
      mov: "video/quicktime",
      mkv: "video/x-matroska",
      avi: "video/x-msvideo",
    };
    return this.videoProbe.canPlayType(types[ext] || "video/mp4") !== "";
  }

  handleControl(action: "play" | "pause" | "seek", position?: number): void {
    if (action === "pause") {
      try {
        this.audio.pause();
      } catch {
        // ignore
      }
      return;
    }
    if (action === "seek") {
      if (typeof position === "number" && Number.isFinite(position) && this.loadedMetadata) {
        try {
          this.audio.currentTime = Math.max(0, position);
          this.lastKnownPosition = this.audio.currentTime;
          this.lastPositionSentAt = 0;
          this.onTime?.(this.audio.currentTime, this.audio.duration || 0);
        } catch {
          // ignore
        }
      }
      return;
    }
    if (!this.src) return;
    if (this.audio.error || this.retryTimer) {
      if (this.retryTimer) {
        window.clearTimeout(this.retryTimer);
        this.retryTimer = undefined;
      }
      if (this.lastRequest) {
        this.retries = 0;
        this.startLoad({
          ...this.lastRequest,
          autoplay: true,
          position: this.lastKnownPosition,
        });
      }
      return;
    }
    void this.audio.play().catch(() => {
      postPlayerEvent({
        type: "error",
        message: "无法开始播放。浏览器可能阻止了自动播放，请点击播放按钮。",
      });
    });
  }

  setVolume(volume: number): void {
    this.audio.volume = clamp(volume, 0, 100) / 100;
  }

  setSpeed(speed: number): void {
    this.audio.playbackRate = clamp(speed, 0.5, 2);
  }

  dispose(): void {
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.clearWaiting();
    this.audio.parentElement?.removeChild(this.audio);
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
  }

  private clearWaiting(): void {
    if (this.waitingTimer) {
      window.clearTimeout(this.waitingTimer);
      this.waitingTimer = undefined;
    }
  }

  private scheduleRetry(message: string): void {
    const wasPlaying = this.lastPlaying !== false;
    if (!this.lastRequest || !this.src || this.retries >= MAX_RETRIES) {
      this.lastPlaying = false;
      postPlayerEvent({ type: "error", message });
      return;
    }
    const delay = 800 * 2 ** this.retries;
    this.retries += 1;
    // Keep the extension's position in sync so a manual play resumes here.
    postPlayerEvent({
      type: "position",
      position: this.lastKnownPosition,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
    });
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      if (!this.lastRequest) return;
      this.startLoad({
        ...this.lastRequest,
        autoplay: wasPlaying,
        position: this.lastKnownPosition,
      });
    }, delay);
  }

  private handleLoadedMetadata = (): void => {
    this.loadedMetadata = true;
    this.clearWaiting();
    const pending = this.pending;
    this.pending = undefined;
    if (pending && pending.position > 0) {
      try {
        this.audio.currentTime = Math.min(
          pending.position,
          this.audio.duration || pending.position,
        );
      } catch {
        // ignore
      }
    }
    if (this.mediaKind === "video" && this.audio instanceof HTMLVideoElement) {
      // Audio-only MP4s have no picture; keep playing without the stage.
      this.hasPicture = this.audio.videoWidth > 0 && this.audio.videoHeight > 0;
      this.updateStage();
    }
    this.sendLoaded();
    this.onTime?.(this.audio.currentTime || 0, this.audio.duration || 0);
    if (pending?.autoplay) {
      void this.audio.play().catch(() => {
        this.loading = false;
        postPlayerEvent({
          type: "error",
          message: "无法开始播放。请点击播放按钮，或检查代理是否可用。",
        });
      });
    } else {
      this.loading = false;
    }
  };

  private handleDurationChange = (): void => {
    if (!Number.isFinite(this.audio.duration)) return;
    this.sendLoaded();
  };

  private handleTimeUpdate = (): void => {
    const position = this.audio.currentTime || 0;
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    this.lastKnownPosition = position;
    this.onTime?.(position, duration);
    const now = Date.now();
    if (now - this.lastPositionSentAt > 1000) {
      this.lastPositionSentAt = now;
      postPlayerEvent({ type: "position", position, duration });
    }
  };

  private handlePlay = (): void => {
    this.loading = false;
    this.loadedMetadata = true;
    this.retries = 0;
    this.clearWaiting();
    if (this.lastPlaying === true) return;
    this.lastPlaying = true;
    postPlayerEvent({ type: "playing", playing: true });
  };

  private handlePause = (): void => {
    this.clearWaiting();
    if (this.loading) return;
    if (this.lastPlaying === false) return;
    this.lastPlaying = false;
    postPlayerEvent({ type: "playing", playing: false });
  };

  private handleEnded = (): void => {
    this.lastPlaying = false;
    postPlayerEvent({ type: "ended" });
  };

  private handleError = (): void => {
    if (!this.src) return;
    this.loading = false;
    const code = this.audio.error?.code;
    let message = "音频加载失败，请检查网络代理设置。";
    if (code === 2) message = "音频加载失败：网络中断或代理不可用。";
    else if (code === 3) message = "音频解码失败，请尝试切换到其它音源。";
    else if (code === 4) message = "音频格式不受支持，请尝试切换到其它音源。";
    if (code === 2) {
      // Transient network failure: retry with backoff before surfacing it.
      this.scheduleRetry(message);
      return;
    }
    if (code === 4 && this.mediaKind === "video" && !this.forceAudio && this.lastRequest) {
      // The video container/codec is unsupported: fall back to audio-only.
      this.forceAudio = true;
      this.startLoad({
        ...this.lastRequest,
        autoplay: true,
        position: this.lastKnownPosition,
      });
      return;
    }
    this.lastPlaying = false;
    postPlayerEvent({ type: "error", message });
  };

  private handleWaiting = (): void => {
    if (this.waitingTimer || this.audio.paused) return;
    this.waitingTimer = window.setTimeout(() => {
      this.waitingTimer = undefined;
      if (this.audio.paused) return;
      this.scheduleRetry("音频加载超时：网络中断或代理不可用。");
    }, STALL_TIMEOUT);
  };

  private sendLoaded(): void {
    if (!this.loadedMetadata) return;
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    postPlayerEvent({ type: "loaded", duration });
  }
}
