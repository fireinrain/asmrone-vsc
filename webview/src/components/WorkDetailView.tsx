import {
  ArrowLeft,
  Captions,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileQuestion,
  FileText,
  Film,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  ListPlus,
  Loader2,
  MessageSquare,
  Music,
  Play,
  Sparkles,
  Star,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  MediaResource,
  ReviewState,
  WorkListResult,
  WorkSummary,
} from "../../../shared/protocol";
import { REVIEW_PROGRESS_LABELS } from "../../../shared/protocol";
import type { DetailPayload } from "../types";
import { formatBytes, formatCount, formatDate, formatDuration, truncate } from "../types";
import { ResourcePreviewDialog } from "./ResourcePreviewDialog";
import { SourceIdBadge } from "./SourceIdBadge";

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
  onOpenVideo: (resource: MediaResource) => void;
  reviewCount?: number;
  onOpenReviews?: () => void;
  onLoadSimilar: () => Promise<WorkListResult>;
  onOpenWork: (workId: number) => void;
  /** Cached similar list for this work, restored when navigating back. */
  initialSimilar?: WorkSummary[];
  onSimilarLoaded?: (works: WorkSummary[]) => void;
  /** Currently playing track, used to highlight its row. */
  currentTrack?: {
    workId: number;
    title: string;
    remoteUrl: string;
    key: string;
  } | null;
}

function isPlayable(resource: MediaResource): boolean {
  return resource.kind === "audio" || resource.kind === "video";
}

/** MP4/WebM files may be typed as audio but still belong in the video panel. */
function isVideoResource(resource: MediaResource): boolean {
  if (resource.kind === "video") return true;
  return /\.(mp4|m4v|webm|ogv|mov|mkv)$/i.test(resource.title || resource.remoteUrl);
}

function ResourceIcon({ resource }: { resource: MediaResource }) {
  if (isVideoResource(resource)) return <Film size={13} />;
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
  onOpenVideo,
  reviewCount,
  onOpenReviews,
  onLoadSimilar,
  onOpenWork,
  initialSimilar,
  onSimilarLoaded,
  currentTrack,
}: WorkDetailViewProps) {
  const { work, tracks } = detail;
  const groups = tracks.groups || [];
  const isCurrent = (resource: MediaResource): boolean =>
    Boolean(currentTrack) &&
    currentTrack!.workId === work.id &&
    (resource.remoteUrl === currentTrack!.remoteUrl ||
      resource.key === currentTrack!.key ||
      resource.title === currentTrack!.title);
  const [groupKey, setGroupKey] = useState(() => {
    const playing = groups.find((entry) => entry.resources.some(isCurrent));
    return playing?.key || tracks.selectedGroup || groups[0]?.key || "";
  });
  const [preview, setPreview] = useState<MediaResource | null>(null);
  const [similarOpen, setSimilarOpen] = useState(() => initialSimilar !== undefined);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [similarError, setSimilarError] = useState("");
  const [similarWorks, setSimilarWorks] = useState<WorkSummary[]>(() => initialSimilar || []);
  const [similarLoaded, setSimilarLoaded] = useState(() => initialSimilar !== undefined);
  const activeGroup = groups.find((entry) => entry.key === groupKey) || groups[0];
  const resources = activeGroup?.resources || [];
  const mediaResources = resources.filter(isPlayable);
  const playingRef = useRef<HTMLDivElement>(null);

  // Keep the currently playing row in view when the detail opens.
  useEffect(() => {
    playingRef.current?.scrollIntoView({ block: "center" });
  }, []);

  const toggleSimilar = async () => {
    if (similarOpen) {
      setSimilarOpen(false);
      return;
    }
    setSimilarOpen(true);
    if (similarLoaded) return;
    setSimilarLoading(true);
    setSimilarError("");
    try {
      const result = await onLoadSimilar();
      const list = Array.isArray(result.works) ? result.works : [];
      setSimilarWorks(list);
      setSimilarLoaded(true);
      onSimilarLoaded?.(list);
    } catch (error) {
      setSimilarError(error instanceof Error ? error.message : String(error));
    } finally {
      setSimilarLoading(false);
    }
  };

  return (
    <div className="detail-view">
      <div className="detail-toolbar">
        <button
          type="button"
          className="icon-btn"
          onClick={onBack}
          title="返回"
          aria-label="返回"
        >
          <ArrowLeft size={17} />
        </button>
        <span className="detail-toolbar-title">作品详情</span>
        <button
          type="button"
          className="icon-btn"
          onClick={onAddToPlaylist}
          title="添加到列表"
          aria-label="添加到列表"
        >
          <FolderPlus size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn${review.hasReview ? " active" : ""}`}
          onClick={onFavorite}
          title={review.hasReview ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
          aria-label={review.hasReview ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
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
            <SourceIdBadge id={work.sourceId} />
            {onOpenReviews && (
              <button
                type="button"
                className="review-count"
                title="查看 DLsite 评论"
                onClick={onOpenReviews}
                aria-label="查看 DLsite 评论"
              >
                <MessageSquare size={10} /> {reviewCount ?? 0}
              </button>
            )}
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
          aria-label="打包下载全部媒体文件"
        >
          <Download size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenExternal}
          title="在浏览器打开"
          aria-label="在浏览器打开"
        >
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
          <button
            type="button"
            className={`folder-tab similar-tab${similarOpen ? " active" : ""}`}
            onClick={() => void toggleSimilar()}
            title="相似作品推荐"
            aria-label="相似作品推荐"
          >
            <Sparkles size={12} /> 相似推荐
          </button>
        </div>
      )}

      {similarOpen ? (
        <div className="similar-panel">
          {similarLoading ? (
            <div className="state-block">
              <Loader2 size={20} className="spin" />
              <p>正在获取相似推荐…</p>
            </div>
          ) : similarError ? (
            <div className="state-block error-state">
              <p>{similarError}</p>
            </div>
          ) : similarWorks.length ? (
            <div className="similar-list">
              {similarWorks.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="similar-card"
                  onClick={() => onOpenWork(entry.id)}
                >
                  <span className="similar-cover">
                    {entry.coverUrl ? (
                      <img
                        src={entry.coverUrl}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <Music size={16} />
                    )}
                  </span>
                  <span className="similar-main">
                    <span className="similar-title">{entry.title}</span>
                    <span className="similar-sub">
                      {entry.circleName || entry.vas[0] || "未知社团"}
                      {entry.tags.length ? ` · ${entry.tags.slice(0, 2).join(" / ")}` : ""}
                    </span>
                  </span>
                  <ChevronRight size={13} className="similar-arrow" />
                </button>
              ))}
            </div>
          ) : (
            <div className="state-block">
              <Sparkles size={24} />
              <p>当前作品无相似推荐。</p>
              <span className="state-hint">登录并积累一些收听记录后再试试。</span>
            </div>
          )}
        </div>
      ) : (
        <div className="track-list">
          {resources.map((resource) => {
            const playable = isPlayable(resource);
            const video = isVideoResource(resource);
            const playing = isCurrent(resource);
            const mediaIndex = playable
              ? mediaResources.findIndex((entry) => entry.key === resource.key)
              : -1;
            return (
              <div
                key={resource.key}
                ref={playing ? playingRef : undefined}
                className={`track-row${playing ? " is-playing" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (video) onOpenVideo(resource);
                  else if (playable) onPlayGroup(activeGroup?.key || "", mediaIndex);
                  else setPreview(resource);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  if (video) onOpenVideo(resource);
                  else if (playable) onPlayGroup(activeGroup?.key || "", mediaIndex);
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
                    {playing && <span className="playing-label">正在播放</span>}
                  </div>
                </div>
                <span className="track-play">
                  {playing ? (
                    <span className="playing-dot" />
                  ) : playable ? (
                    <Play size={13} fill="currentColor" />
                  ) : (
                    <Eye size={13} />
                  )}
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
      )}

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
