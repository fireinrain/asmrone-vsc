import {
  ArrowLeft,
  Clock,
  Download,
  ExternalLink,
  FolderPlus,
  Heart,
  ListPlus,
  Play,
  Sparkles,
  Star,
} from "lucide-react";
import { useState } from "react";
import type { ReviewState } from "../../../shared/protocol";
import { REVIEW_PROGRESS_LABELS } from "../../../shared/protocol";
import type { DetailPayload } from "../types";
import { formatBytes, formatCount, formatDate, formatDuration, truncate } from "../types";

interface WorkDetailViewProps {
  detail: DetailPayload;
  review: ReviewState;
  onBack: () => void;
  onPlay: (folder: string, startIndex: number) => void;
  onEnqueue: (folder: string) => void;
  onFavorite: () => void;
  onAddToPlaylist: () => void;
  onDownload: () => void;
  onOpenExternal: () => void;
}

export function WorkDetailView({
  detail,
  review,
  onBack,
  onPlay,
  onEnqueue,
  onFavorite,
  onAddToPlaylist,
  onDownload,
  onOpenExternal,
}: WorkDetailViewProps) {
  const { work, tracks } = detail;
  const [folder, setFolder] = useState(
    () => tracks.selectedFolder || tracks.folders[0]?.key || "",
  );
  const activeFolder =
    tracks.folders.find((entry) => entry.key === folder) || tracks.folders[0];
  const activeTracks = activeFolder?.tracks || [];

  return (
    <div className="detail-view">
      <div className="detail-toolbar">
        <button type="button" className="icon-btn" onClick={onBack} title="返回">
          <ArrowLeft size={17} />
        </button>
        <span className="detail-toolbar-title">作品详情</span>
        <button
          type="button"
          className="icon-btn"
          onClick={onAddToPlaylist}
          title="添加到列表"
        >
          <FolderPlus size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn${review.hasReview ? " active" : ""}`}
          onClick={onFavorite}
          title={review.hasReview ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
        >
          <Heart size={16} fill={review.hasReview ? "currentColor" : "none"} />
        </button>
      </div>

      <div className="detail-hero">
        <div className="detail-cover">
          {work.mainCoverUrl ? (
            <img
              src={work.mainCoverUrl}
              alt=""
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : null}
        </div>
        <div className="detail-head">
          <h2 className="detail-title">{work.title}</h2>
          <div className="detail-circle">
            {work.circleName || "未知社团"}
            {work.nsfw && <span className="chip chip-r18">R18</span>}
          </div>
          <div className="detail-stats">
            {work.rating > 0 && (
              <span>
                <Star size={11} /> {work.rating.toFixed(1)}
              </span>
            )}
            {work.dlCount > 0 && (
              <span>
                <Download size={11} /> {formatCount(work.dlCount)}
              </span>
            )}
            {work.release && <span>{formatDate(work.release)}</span>}
          </div>
        </div>
      </div>

      {work.tags.length > 0 && (
        <div className="detail-tags">
          {work.tags.map((tag) => (
            <span key={tag} className="chip">
              {tag}
            </span>
          ))}
        </div>
      )}

      {work.vas.length > 0 && (
        <div className="detail-line">
          <span className="detail-line-label">声优</span>
          <span>{work.vas.join(" / ")}</span>
        </div>
      )}

      {review.hasReview && (
        <div className="detail-review">
          <div className="detail-review-head">
            <span className="detail-line-label">我的收藏</span>
            {review.progress && (
              <span className="chip">{REVIEW_PROGRESS_LABELS[review.progress]}</span>
            )}
            {review.rating ? (
              <span className="detail-review-stars" title={`${review.rating} 星`}>
                {Array.from({ length: 5 }).map((_, index) => (
                  <Star
                    key={index}
                    size={11}
                    fill={index < (review.rating || 0) ? "currentColor" : "none"}
                  />
                ))}
              </span>
            ) : null}
          </div>
          {review.reviewText.trim() && (
            <p className="detail-review-text">{review.reviewText}</p>
          )}
        </div>
      )}

      <div className="detail-actions">
        <button
          type="button"
          className="btn btn-primary grow"
          onClick={() => onPlay(activeFolder?.key || "", 0)}
          disabled={!activeTracks.length}
        >
          <Play size={14} fill="currentColor" /> 播放全部
        </button>
        <button
          type="button"
          className="btn grow"
          onClick={() => onEnqueue(activeFolder?.key || "")}
          disabled={!activeTracks.length}
        >
          <ListPlus size={14} /> 加入队列
        </button>
        <button type="button" className="btn btn-icon" onClick={onDownload} title="打包下载全部媒体文件">
          <Download size={14} />
        </button>
        <button type="button" className="btn btn-icon" onClick={onOpenExternal} title="在浏览器打开">
          <ExternalLink size={14} />
        </button>
      </div>

      {tracks.folders.length > 1 && (
        <div className="folder-tabs">
          {tracks.folders.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`folder-tab${entry.key === activeFolder?.key ? " active" : ""}`}
              onClick={() => setFolder(entry.key)}
            >
              {entry.title}
              <span className="folder-count">{entry.tracks.length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="track-list">
        {activeTracks.map((track, index) => (
          <div
            key={track.key}
            className="track-row"
            role="button"
            tabIndex={0}
            onClick={() => onPlay(activeFolder?.key || "", index)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onPlay(activeFolder?.key || "", index);
            }}
          >
            <span className="track-index">{String(index + 1).padStart(2, "0")}</span>
            <div className="track-main">
              <div className="track-title">{truncate(track.title, 70)}</div>
              <div className="track-sub">
                {track.duration > 0 && (
                  <span>
                    <Clock size={10} /> {formatDuration(track.duration)}
                  </span>
                )}
                {track.size > 0 && <span>{formatBytes(track.size)}</span>}
              </div>
            </div>
            <span className="track-play">
              <Play size={13} fill="currentColor" />
            </span>
          </div>
        ))}
        {!activeTracks.length && (
          <div className="state-block">
            <Sparkles size={24} />
            <p>这个音源暂时没有可播放的音轨。</p>
          </div>
        )}
      </div>
    </div>
  );
}
