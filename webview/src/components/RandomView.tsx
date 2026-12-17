import {
  Calendar,
  Captions,
  Download,
  FolderPlus,
  Heart,
  Loader2,
  Play,
  Shuffle,
  Sparkles,
  Star,
} from "lucide-react";
import type { WorkSummary } from "../../../shared/protocol";
import { formatCount, formatDate, formatDuration } from "../types";
import { SourceIdBadge } from "./SourceIdBadge";

interface RandomViewProps {
  work: WorkSummary | null;
  loading: boolean;
  error?: string;
  favorite: boolean;
  playing: boolean;
  onRefresh: () => void;
  onPlay: (work: WorkSummary) => void;
  onOpen: (work: WorkSummary) => void;
  onFavorite: (work: WorkSummary) => void;
  onAddToPlaylist: (work: WorkSummary) => void;
}

/** 「随心听」: one random work at a time from `works?order=betterRandom`. */
export function RandomView({
  work,
  loading,
  error,
  favorite,
  playing,
  onRefresh,
  onPlay,
  onOpen,
  onFavorite,
  onAddToPlaylist,
}: RandomViewProps) {
  return (
    <div className="random-view">
      <div className="random-head">
        <span className="random-head-title">
          <Shuffle size={14} /> 随心听
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh}>
          <Shuffle size={12} /> 换一首
        </button>
      </div>

      {error ? (
        <div className="state-block error-state">
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={onRefresh}>
            重试
          </button>
        </div>
      ) : !work ? (
        <div className="state-block">
          {loading ? <Loader2 size={22} className="spin" /> : <Sparkles size={24} />}
          <p>{loading ? "正在挑选…" : "暂时没有可推荐的作品。"}</p>
        </div>
      ) : (
        <div className={`random-card${playing ? " is-playing" : ""}`}>
          <div
            className="random-cover"
            role="button"
            tabIndex={0}
            onClick={() => onOpen(work)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onOpen(work);
            }}
            title={work.title}
          >
            {work.mainCoverUrl || work.coverUrl ? (
              <img
                src={work.mainCoverUrl || work.coverUrl}
                alt=""
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <Sparkles size={28} />
            )}
            <button
              type="button"
              className="cover-play"
              title="播放"
              onClick={(event) => {
                event.stopPropagation();
                onPlay(work);
              }}
              aria-label="播放"
            >
              <Play size={16} fill="currentColor" />
            </button>
            {loading && (
              <span className="random-loading">
                <Loader2 size={18} className="spin" />
              </span>
            )}
          </div>

          <div className="random-title" title={work.title}>
            {playing && <span className="playing-dot" />}
            {work.title}
          </div>
          <div className="random-sub">
            {work.circleName || work.vas[0] || "未知社团"}
            {work.duration > 0 ? ` · ${formatDuration(work.duration)}` : ""}
          </div>

          <div className="random-meta">
            <SourceIdBadge id={work.sourceId} />
            {work.nsfw && <span className="chip chip-r18">R18</span>}
            {work.hasSubtitle && (
              <span className="chip chip-sub" title="带字幕">
                <Captions size={10} /> 字幕
              </span>
            )}
            {work.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="chip">
                {tag}
              </span>
            ))}
            {work.rating > 0 && (
              <span className="random-stat">
                <Star size={10} /> {work.rating.toFixed(1)}
              </span>
            )}
            {work.dlCount > 0 && (
              <span className="random-stat">
                <Download size={10} /> {formatCount(work.dlCount)}
              </span>
            )}
            {work.release && (
              <span className="random-stat" title="发布时间">
                <Calendar size={10} /> {formatDate(work.release)}
              </span>
            )}
          </div>

          <div className="random-actions">
            <button type="button" className="btn btn-primary grow" onClick={() => onPlay(work)}>
              <Play size={14} fill="currentColor" /> 播放
            </button>
            <button
              type="button"
              className={`btn btn-icon${favorite ? " active" : ""}`}
              title={favorite ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
              onClick={() => onFavorite(work)}
              aria-label={favorite ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
            >
              <Heart size={14} fill={favorite ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              title="添加到列表"
              onClick={() => onAddToPlaylist(work)}
              aria-label="添加到列表"
            >
              <FolderPlus size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
