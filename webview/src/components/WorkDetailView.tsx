import {
  ArrowLeft,
  Captions,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileQuestion,
  FileText,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  ListPlus,
  Play,
  Sparkles,
  Star,
} from "lucide-react";
import { useState } from "react";
import type { MediaResource, ReviewState } from "../../../shared/protocol";
import { REVIEW_PROGRESS_LABELS } from "../../../shared/protocol";
import type { DetailPayload } from "../types";
import { formatBytes, formatCount, formatDate, formatDuration, truncate } from "../types";
import { ResourcePreviewDialog } from "./ResourcePreviewDialog";

interface WorkDetailViewProps {
  detail: DetailPayload;
  review: ReviewState;
  onBack: () => void;
  onPlayGroup: (group: string, startIndex: number) => void;
  onEnqueueGroup: (group: string) => void;
  onFavorite: () => void;
  onAddToPlaylist: () => void;
  onDownload: () => void;
  onOpenExternal: () => void;
  onOpenResource: (url: string) => void;
}

function isPlayable(resource: MediaResource): boolean {
  return resource.kind === "audio" || resource.kind === "video";
}

function ResourceIcon({ resource }: { resource: MediaResource }) {
  if (isPlayable(resource)) return <Play size={13} fill="currentColor" />;
  if (resource.kind === "text") return <FileText size={13} />;
  if (resource.kind === "image") return <ImageIcon size={13} />;
  return <FileQuestion size={13} />;
}

export function WorkDetailView({
  detail,
  review,
  onBack,
  onPlayGroup,
  onEnqueueGroup,
  onFavorite,
  onAddToPlaylist,
  onDownload,
  onOpenExternal,
  onOpenResource,
}: WorkDetailViewProps) {
  const { work, tracks } = detail;
  const groups = tracks.groups || [];
  const [groupKey, setGroupKey] = useState(() => tracks.selectedGroup || groups[0]?.key || "");
  const [preview, setPreview] = useState<MediaResource | null>(null);
  const activeGroup = groups.find((entry) => entry.key === groupKey) || groups[0];
  const resources = activeGroup?.resources || [];
  const mediaResources = resources.filter(isPlayable);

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
          onClick={() => onPlayGroup(activeGroup?.key || "", 0)}
          disabled={!mediaResources.length}
        >
          <Play size={14} fill="currentColor" /> 播放全部
        </button>
        <button
          type="button"
          className="btn grow"
          onClick={() => onEnqueueGroup(activeGroup?.key || "")}
          disabled={!mediaResources.length}
        >
          <ListPlus size={14} /> 加入队列
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onDownload}
          title="打包下载全部媒体文件"
        >
          <Download size={14} />
        </button>
        <button type="button" className="btn btn-icon" onClick={onOpenExternal} title="在浏览器打开">
          <ExternalLink size={14} />
        </button>
      </div>

      {groups.length > 0 && (
        <div className="folder-tabs resource-tabs">
          {groups.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`folder-tab${entry.key === activeGroup?.key ? " active" : ""}`}
              onClick={() => setGroupKey(entry.key)}
            >
              {entry.title}
              <span className="folder-count">{entry.resources.length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="track-list">
        {resources.map((resource) => {
          const playable = isPlayable(resource);
          const mediaIndex = playable
            ? mediaResources.findIndex((entry) => entry.key === resource.key)
            : -1;
          return (
            <div
              key={resource.key}
              className="track-row"
              role="button"
              tabIndex={0}
              onClick={() =>
                playable ? onPlayGroup(activeGroup?.key || "", mediaIndex) : setPreview(resource)
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                if (playable) onPlayGroup(activeGroup?.key || "", mediaIndex);
                else setPreview(resource);
              }}
            >
              <span className="resource-icon">
                <ResourceIcon resource={resource} />
              </span>
              <div className="track-main">
                <div className="track-title">{truncate(resource.title, 70)}</div>
                <div className="track-sub">
                  <span>{resource.format.toUpperCase() || resource.kind}</span>
                  {resource.duration > 0 && (
                    <span>
                      <Clock size={10} /> {formatDuration(resource.duration)}
                    </span>
                  )}
                  {resource.size > 0 && <span>{formatBytes(resource.size)}</span>}
                  {resource.subtitle && (
                    <span>
                      <Captions size={10} /> 字幕
                    </span>
                  )}
                </div>
              </div>
              <span className="track-play">
                {playable ? <Play size={13} fill="currentColor" /> : <Eye size={13} />}
              </span>
            </div>
          );
        })}
        {!resources.length && (
          <div className="state-block">
            <Sparkles size={24} />
            <p>这个作品暂时没有可展示的资源。</p>
          </div>
        )}
      </div>

      {preview && (
        <ResourcePreviewDialog
          resource={preview}
          onClose={() => setPreview(null)}
          onOpenExternal={onOpenResource}
        />
      )}
    </div>
  );
}
