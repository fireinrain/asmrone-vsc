import { Captions, Loader2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { type SubtitleCue, formatCueTime } from "../subtitles";

interface SubtitlePanelProps {
  title: string;
  cues: SubtitleCue[];
  activeIndex: number;
  loading: boolean;
  error?: string;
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
  activeIndex,
  loading,
  error,
  onSeek,
  onClose,
}: SubtitlePanelProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (activeIndex < 0) return;
    const container = listRef.current;
    const element = activeRef.current;
    if (!container || !element) return;
    const top = element.offsetTop;
    const height = element.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    if (top < viewTop + 8 || top + height > viewBottom - 8) {
      container.scrollTo({
        top: Math.max(0, top - container.clientHeight / 2 + height / 2),
        behavior: "smooth",
      });
    }
  }, [activeIndex]);

  return (
    <div className="subtitle-panel">
      <div className="subtitle-header">
        <div className="subtitle-title">
          <Captions size={13} />
          字幕
          {cues.length > 0 && <span className="subtitle-count">{cues.length} 句</span>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} title="关闭字幕">
          <X size={14} />
        </button>
      </div>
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
            ref={index === activeIndex ? activeRef : undefined}
            type="button"
            className={`subtitle-row${index === activeIndex ? " active" : ""}`}
            onClick={() => onSeek(cue.start)}
            title={`跳转到 ${formatCueTime(cue.start)}`}
          >
            <span className="subtitle-time">{formatCueTime(cue.start)}</span>
            <span className="subtitle-text">{cue.text}</span>
          </button>
        ))}
      </div>
      {title && <div className="subtitle-source" title={title}>{title}</div>}
    </div>
  );
}
