import { Play, Trash2, X } from "lucide-react";
import type { QueueState } from "../../../shared/protocol";
import { formatDuration, truncate } from "../types";
import { SourceIdBadge } from "./SourceIdBadge";

interface QueuePanelProps {
  queue: QueueState;
  onClose: () => void;
  onJump: (index: number) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
}

export function QueuePanel({ queue, onClose, onJump, onRemove, onClear }: QueuePanelProps) {
  return (
    <div className="queue-panel">
      <div className="queue-header">
        <div className="queue-title">
          播放队列
          <span className="queue-count">{queue.items.length}</span>
        </div>
        <div className="queue-actions">
          {queue.items.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              onClick={onClear}
              title="清空队列"
              aria-label="清空队列"
            >
              <Trash2 size={14} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="关闭"
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>
      </div>
      <div className="queue-list">
        {queue.items.length === 0 && (
          <div className="state-block">
            <p>播放队列是空的。</p>
            <span className="state-hint">在作品上点击播放即可加入。</span>
          </div>
        )}
        {queue.items.map((item, index) => (
          <div
            key={`${item.key}-${index}`}
            className={`queue-row${index === queue.index ? " current" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => onJump(index)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onJump(index);
            }}
          >
            <span className="queue-index">
              {index === queue.index ? <Play size={11} fill="currentColor" /> : index + 1}
            </span>
            <div className="queue-main">
              <div className="queue-track">{truncate(item.trackTitle, 60)}</div>
              <div className="queue-work">
                {truncate(item.workTitle, 60)}
                <SourceIdBadge id={item.sourceId} />
              </div>
            </div>
            <span className="queue-duration">{formatDuration(item.duration)}</span>
            <button
              type="button"
              className="icon-btn queue-remove"
              title="从队列移除"
              onClick={(event) => {
                event.stopPropagation();
                onRemove(index);
              }}
              aria-label="从队列移除"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
