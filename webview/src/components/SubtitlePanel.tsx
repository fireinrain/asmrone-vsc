import { Captions, Loader2, Palette, RefreshCw, Sparkle, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_SETTINGS, type AppSettings } from "../../../shared/protocol";
import { findActiveCue, findPendingCue, type SubtitleCue, formatCueTime } from "../subtitles";
import { usePlaybackPosition } from "../playbackStore";

type SubtitleAppearance = Pick<
  AppSettings,
  | "subtitleColor"
  | "subtitleHighlightColor"
  | "subtitleFontSize"
  | "subtitleTextOpacity"
  | "subtitleBackgroundOpacity"
  | "subtitleBackgroundSync"
>;

interface SubtitlePanelProps {
  title: string;
  cues: SubtitleCue[];
  loading: boolean;
  error?: string;
  appearance: SubtitleAppearance;
  /** Theme accent shown when no explicit highlight colour is set. */
  themeAccent: string;
  /** Opacity of the whole player backdrop, used by 「同步全局」. */
  globalBackgroundOpacity: number;
  onAppearanceChange: (patch: Partial<AppSettings>) => void;
  onReload: () => void;
  onSeek: (time: number) => void;
  onClose: () => void;
}

/**
 * The ASMR.one subtitle files are full scripts rather than short lyric lines,
 * so the panel shows the whole timed script with the active line highlighted
 * and kept in view. Clicking any line seeks to it.
 */
export function SubtitlePanel({
  title,
  cues,
  loading,
  error,
  appearance,
  themeAccent,
  globalBackgroundOpacity,
  onAppearanceChange,
  onReload,
  onSeek,
  onClose,
}: SubtitlePanelProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const position = usePlaybackPosition();
  const activeIndex = useMemo(() => findActiveCue(cues, position), [cues, position]);
  const pendingIndex = useMemo(() => findPendingCue(cues, position), [cues, position]);
  const focusIndex = activeIndex >= 0 ? activeIndex : pendingIndex;

  useEffect(() => {
    if (focusIndex < 0) return;
    const container = listRef.current;
    const element = activeRef.current;
    if (!container || !element) return;
    // Measure both rects so the math stays correct regardless of which
    // ancestor happens to be the offsetParent.
    const containerRect = container.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    const offsetInContainer = elementRect.top - containerRect.top + container.scrollTop;
    const target = offsetInContainer - container.clientHeight / 2 + elementRect.height / 2;
    const maxScroll = container.scrollHeight - container.clientHeight;
    const top = Math.max(0, Math.min(target, maxScroll));
    if (Math.abs(top - container.scrollTop) < 2) return;
    container.scrollTo({ top, behavior: "smooth" });
  }, [focusIndex]);

  return (
    <div className="subtitle-panel">
      <div className="subtitle-header">
        <div className="subtitle-title">
          <Captions size={13} />
          字幕
          {cues.length > 0 && <span className="subtitle-count">{cues.length} 句</span>}
        </div>
        <div className="subtitle-header-actions">
          <button
            type="button"
            className={`icon-btn${appearanceOpen ? " active" : ""}`}
            onClick={() => setAppearanceOpen((value) => !value)}
            title="字幕外观"
            aria-label="字幕外观"
          >
            <Palette size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onReload}
            title="强制刷新字幕"
            aria-label="强制刷新字幕"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="关闭字幕"
            aria-label="关闭字幕"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {appearanceOpen && (
        <div className="subtitle-appearance">
          <label className="subtitle-setting">
            <span>颜色</span>
            <input
              type="color"
              className="color-input"
              value={appearance.subtitleColor}
              onChange={(event) => onAppearanceChange({ subtitleColor: event.target.value })}
            />
          </label>
          <label className="subtitle-setting">
            <span>高亮</span>
            <input
              type="color"
              className="color-input"
              value={appearance.subtitleHighlightColor || themeAccent}
              onChange={(event) =>
                onAppearanceChange({ subtitleHighlightColor: event.target.value })
              }
            />
          </label>
          <label className="subtitle-setting">
            <span>大小</span>
            <input
              type="range"
              className="range"
              min={8}
              max={24}
              value={appearance.subtitleFontSize}
              onChange={(event) =>
                onAppearanceChange({ subtitleFontSize: Number(event.target.value) })
              }
            />
            <b>{appearance.subtitleFontSize}px</b>
          </label>
          <label className="subtitle-setting">
            <span>文字</span>
            <input
              type="range"
              className="range"
              min={0}
              max={100}
              value={appearance.subtitleTextOpacity}
              onChange={(event) =>
                onAppearanceChange({ subtitleTextOpacity: Number(event.target.value) })
              }
            />
            <b>{appearance.subtitleTextOpacity}%</b>
          </label>
          <div className="subtitle-setting">
            <span>背景</span>
            <input
              type="range"
              className="range"
              min={0}
              max={100}
              disabled={appearance.subtitleBackgroundSync}
              value={
                appearance.subtitleBackgroundSync
                  ? globalBackgroundOpacity
                  : appearance.subtitleBackgroundOpacity
              }
              onChange={(event) =>
                onAppearanceChange({ subtitleBackgroundOpacity: Number(event.target.value) })
              }
            />
            <b>
              {appearance.subtitleBackgroundSync
                ? globalBackgroundOpacity
                : appearance.subtitleBackgroundOpacity}
              %
            </b>
            <label className="subtitle-sync" title="跟随全局背景透明度">
              <input
                type="checkbox"
                checked={appearance.subtitleBackgroundSync}
                onChange={(event) =>
                  onAppearanceChange({ subtitleBackgroundSync: event.target.checked })
                }
              />
              同步全局
            </label>
          </div>
          <div className="subtitle-appearance-hint">仅影响字幕弹窗，不影响状态栏字幕。</div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              onAppearanceChange({
                subtitleColor: DEFAULT_SETTINGS.subtitleColor,
                subtitleHighlightColor: DEFAULT_SETTINGS.subtitleHighlightColor,
                subtitleFontSize: DEFAULT_SETTINGS.subtitleFontSize,
                subtitleTextOpacity: DEFAULT_SETTINGS.subtitleTextOpacity,
                subtitleBackgroundOpacity: DEFAULT_SETTINGS.subtitleBackgroundOpacity,
                subtitleBackgroundSync: DEFAULT_SETTINGS.subtitleBackgroundSync,
              })
            }
          >
            恢复默认
          </button>
        </div>
      )}

      <div className="subtitle-list" ref={listRef}>
        {loading && (
          <div className="subtitle-state">
            <Loader2 size={16} className="spin" />
            <span>正在载入字幕…</span>
          </div>
        )}
        {!loading && error && <div className="subtitle-state error">{error}</div>}
        {!loading && !error && cues.length === 0 && (
          <div className="subtitle-state">这条音轨没有可用的字幕。</div>
        )}
        {cues.map((cue, index) => (
          <button
            key={`${cue.start}-${index}`}
            ref={index === focusIndex ? activeRef : undefined}
            type="button"
            className={`subtitle-row${index === activeIndex ? " active" : ""}${
              index === pendingIndex && activeIndex < 0 ? " waiting" : ""
            }`}
            onClick={() => onSeek(cue.start)}
            title={`跳转到 ${formatCueTime(cue.start)}`}
            aria-label={`跳转到 ${formatCueTime(cue.start)}`}
          >
            <span className="subtitle-time">{formatCueTime(cue.start)}</span>
            <span className="subtitle-text">
              {cue.text}
              {index === pendingIndex && activeIndex < 0 && (
                <span className="subtitle-waiting" aria-label="等待下一句">
                  <Sparkle size={11} />
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
      {title && (
        <div className="subtitle-source" title={title}>
          {title}
        </div>
      )}
    </div>
  );
}
