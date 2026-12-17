import {
  Captions,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { PlayerState, QueueState, RepeatMode } from "../../../shared/protocol";
import { usePlaybackPosition } from "../playbackStore";
import { findActiveCue, type SubtitleCue } from "../subtitles";
import { formatDuration, truncate } from "../types";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_PRESETS = [15, 30, 45, 60, 90, 120];
const SLEEP_UNITS: Array<{ factor: number; label: string }> = [
  { factor: 1000, label: "秒" },
  { factor: 60_000, label: "分" },
  { factor: 3_600_000, label: "时" },
  { factor: 86_400_000, label: "天" },
  { factor: 2_592_000_000, label: "月" },
  { factor: 31_536_000_000, label: "年" },
];

function formatSleep(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  if (days > 0) return `${days}d`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}`;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

interface PlayerBarProps {
  player: PlayerState;
  queue: QueueState;
  cues: SubtitleCue[];
  duration: number;
  favorite: boolean;
  /** Seconds left on the sleep timer, or null when inactive. */
  sleepRemaining: number | null;
  onSetSleepTimer: (milliseconds: number | null, label?: string) => void;
  queueOpen: boolean;
  subtitleAvailable: boolean;
  subtitlesOpen: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (position: number) => void;
  onVolume: (volume: number) => void;
  onSpeed: (speed: number) => void;
  onRepeat: () => void;
  onShuffle: () => void;
  onToggleFavorite: () => void;
  onToggleQueue: () => void;
  onToggleSubtitles: () => void;
  onOpenDetail: () => void;
}

const REPEAT_TITLES: Record<RepeatMode, string> = {
  off: "循环：关闭",
  all: "循环：列表",
  one: "循环：单曲",
};

export function PlayerBar({
  player,
  queue,
  cues,
  duration,
  favorite,
  sleepRemaining,
  onSetSleepTimer,
  queueOpen,
  subtitleAvailable,
  subtitlesOpen,
  onTogglePlay,
  onNext,
  onPrevious,
  onSeek,
  onVolume,
  onSpeed,
  onRepeat,
  onShuffle,
  onToggleFavorite,
  onToggleQueue,
  onToggleSubtitles,
  onOpenDetail,
}: PlayerBarProps) {
  const current = player.current;
  const position = usePlaybackPosition();
  const total = duration || player.duration || current?.duration || 0;
  const activeCueIndex = useMemo(() => findActiveCue(cues, position), [cues, position]);
  const activeCue = activeCueIndex >= 0 ? cues[activeCueIndex]?.text : undefined;
  const overallProgress = useMemo(() => {
    const items = queue.items;
    if (!items.length || queue.index < 0) return 0;
    const durationAt = (index: number) =>
      Math.max(
        0,
        items[index]?.duration ||
          (index === queue.index ? duration || player.duration || 0 : 0),
      );
    let sum = 0;
    for (let index = 0; index < items.length; index += 1) sum += durationAt(index);
    if (sum <= 0) return 0;
    let elapsed = 0;
    for (let index = 0; index < queue.index; index += 1) elapsed += durationAt(index);
    elapsed += Math.min(position, durationAt(queue.index) || position);
    return Math.min(100, Math.max(0, (elapsed / sum) * 100));
  }, [queue, position, duration, player.duration]);
  const [dragging, setDragging] = useState<number | null>(null);
  const [volume, setVolume] = useState(player.volume);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [customMinutes, setCustomMinutes] = useState("");
  const [sleepUnit, setSleepUnit] = useState(SLEEP_UNITS[1].factor);

  useEffect(() => {
    setVolume(player.volume);
  }, [player.volume]);

  if (!current) return null;

  const shownPosition = dragging ?? Math.min(position, total || position);
  const progressPercent =
    total > 0 ? Math.min(100, Math.max(0, (shownPosition / total) * 100)) : 0;
  const nextSpeed =
    SPEEDS[(SPEEDS.findIndex((value) => value >= player.speed - 0.001) + 1) % SPEEDS.length];
  const RepeatIcon = player.repeat === "one" ? Repeat1 : Repeat;

  const submitCustomSleep = () => {
    const value = Number(customMinutes);
    if (!(value > 0)) return;
    const unit = SLEEP_UNITS.find((entry) => entry.factor === sleepUnit) || SLEEP_UNITS[1];
    onSetSleepTimer(value * unit.factor, `${value} ${unit.label}`);
    setSleepOpen(false);
    setCustomMinutes("");
  };

  return (
    <div className={`player-bar${player.error ? " has-error" : ""}`}>
      <div
        className="player-top"
        style={{ "--overall": `${overallProgress}%` } as CSSProperties}
      >
        <button
          type="button"
          className="player-cover"
          onClick={onOpenDetail}
          title="查看作品"
          aria-label="查看作品"
        >
          {current.coverUrl ? (
            <img
              src={current.coverUrl}
              alt=""
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : null}
        </button>
        <div className="player-text">
          <div className="player-title" title={`${current.workTitle} · ${current.trackTitle}`}>
            {truncate(current.trackTitle, 64)}
          </div>
          <div className="player-sub" title={current.workTitle}>
            {truncate(current.workTitle, 64)}
          </div>
          {!subtitlesOpen && activeCue && (
            <button
              type="button"
              className="player-cue"
              onClick={onToggleSubtitles}
              title="展开字幕"
              aria-label="展开字幕"
            >
              {truncate(activeCue, 80)}
            </button>
          )}
        </div>
        <button
          type="button"
          className={`icon-btn${subtitlesOpen ? " active" : ""}`}
          onClick={onToggleSubtitles}
          disabled={!subtitleAvailable}
          title={
            subtitleAvailable ? (subtitlesOpen ? "关闭字幕" : "显示字幕") : "当前音轨没有字幕"
          }
          aria-label={
            subtitleAvailable ? (subtitlesOpen ? "关闭字幕" : "显示字幕") : "当前音轨没有字幕"
          }
        >
          <Captions size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn${favorite ? " active" : ""}`}
          onClick={onToggleFavorite}
          title={favorite ? "取消收藏当前作品" : "收藏当前作品"}
          aria-label={favorite ? "取消收藏当前作品" : "收藏当前作品"}
        >
          <Heart size={15} fill={favorite ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          className={`icon-btn${queueOpen ? " active" : ""}`}
          onClick={onToggleQueue}
          title="播放队列"
          aria-label="播放队列"
        >
          <ListMusic size={16} />
          <span className="icon-badge">{player.queueLength}</span>
        </button>
      </div>

      <div className="player-progress">
        <span className="time">{formatDuration(shownPosition)}</span>
        <input
          className={`range progress-range${player.playing ? " is-playing" : ""}`}
          type="range"
          min={0}
          max={Math.max(1, total)}
          step={0.1}
          value={shownPosition}
          disabled={!total}
          style={{ "--progress": `${progressPercent}%` } as CSSProperties}
          onChange={(event) => setDragging(Number(event.target.value))}
          onPointerUp={() => {
            if (dragging !== null) onSeek(dragging);
            setDragging(null);
          }}
          onKeyUp={() => {
            if (dragging !== null) onSeek(dragging);
            setDragging(null);
          }}
        />
        <span className="time">{formatDuration(total)}</span>
      </div>

      <div className="player-controls">
        <div className="player-controls-side player-controls-left">
          <button
            type="button"
            className={`icon-btn${player.repeat !== "off" ? " active" : ""}`}
            onClick={onRepeat}
            title={REPEAT_TITLES[player.repeat]}
            aria-label={REPEAT_TITLES[player.repeat]}
          >
            <RepeatIcon size={15} />
          </button>
          <button
            type="button"
            className={`icon-btn${player.shuffle ? " active" : ""}`}
            onClick={onShuffle}
            title={player.shuffle ? "随机播放：开启" : "随机播放：关闭"}
            aria-label={player.shuffle ? "随机播放：开启" : "随机播放：关闭"}
          >
            <Shuffle size={15} />
          </button>
          <div className="sleep-wrap">
            <button
              type="button"
              className={`icon-btn${sleepRemaining ? " active" : ""}`}
              onClick={() => setSleepOpen((value) => !value)}
              title="定时停止"
              aria-label="定时停止"
            >
              <Timer size={15} />
              {sleepRemaining ? (
                <span className="sleep-remaining">{formatSleep(sleepRemaining)}</span>
              ) : null}
            </button>
            {sleepOpen && (
              <div className="sleep-menu" onMouseLeave={() => setSleepOpen(false)}>
                <div className="sleep-menu-title">定时停止</div>
                {SLEEP_PRESETS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    className="sleep-option"
                    onClick={() => {
                      onSetSleepTimer(minutes * 60_000, `${minutes} 分钟`);
                      setSleepOpen(false);
                    }}
                  >
                    {minutes} 分钟
                  </button>
                ))}
                <div className="sleep-custom">
                  <input
                    className="text-input sleep-custom-input"
                    type="number"
                    min={1}
                    placeholder="自定义"
                    value={customMinutes}
                    onChange={(event) => setCustomMinutes(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") submitCustomSleep();
                    }}
                  />
                  <select
                    className="select-input sleep-unit"
                    value={sleepUnit}
                    onChange={(event) => setSleepUnit(Number(event.target.value))}
                    title="单位"
                  >
                    {SLEEP_UNITS.map((unit) => (
                      <option key={unit.factor} value={unit.factor}>
                        {unit.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="sleep-option"
                    disabled={!(Number(customMinutes) > 0)}
                    onClick={submitCustomSleep}
                  >
                    确定
                  </button>
                </div>
                {sleepRemaining ? (
                  <button
                    type="button"
                    className="sleep-option danger"
                    onClick={() => {
                      onSetSleepTimer(null);
                      setSleepOpen(false);
                    }}
                  >
                    关闭定时
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
        <div className="player-controls-center">
          <button
            type="button"
            className="icon-btn"
            onClick={onPrevious}
            title="上一首"
            aria-label="上一首"
          >
            <SkipBack size={17} fill="currentColor" />
          </button>
          <button
            type="button"
            className="play-button"
            onClick={onTogglePlay}
            title={player.playing ? "暂停" : "播放"}
            aria-label={player.playing ? "暂停" : "播放"}
          >
            {player.loading ? (
              <Loader2 size={18} className="spin" />
            ) : player.playing ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onNext}
            title="下一首"
            aria-label="下一首"
          >
            <SkipForward size={17} fill="currentColor" />
          </button>
        </div>
        <div className="player-controls-side player-controls-right">
          <button
            type="button"
            className="speed-button"
            onClick={() => onSpeed(nextSpeed)}
            title="切换播放速度"
            aria-label="切换播放速度"
          >
            {player.speed.toFixed(2)}x
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onVolume(volume > 0 ? 0 : 80)}
            title={volume > 0 ? "静音" : "取消静音"}
            aria-label={volume > 0 ? "静音" : "取消静音"}
          >
            {volume > 0 ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
          <input
            className="range volume-range"
            type="range"
            min={0}
            max={100}
            step={1}
            value={volume}
            onChange={(event) => {
              const value = Number(event.target.value);
              setVolume(value);
              onVolume(value);
            }}
            title={`音量 ${volume}%`}
          />
        </div>
      </div>
    </div>
  );
}
