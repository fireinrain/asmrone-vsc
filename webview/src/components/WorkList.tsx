import { memo, useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Calendar,
  Captions,
  Download,
  FolderPlus,
  Heart,
  MessageSquare,
  Music,
  Play,
  Star,
  Trash2,
} from "lucide-react";
import type { WorkSummary } from "../../../shared/protocol";
import { formatCount, formatDate, formatDuration } from "../types";
import { SourceIdBadge } from "./SourceIdBadge";

interface WorkCardProps {
  work: WorkSummary;
  favorite: boolean;
  playing: boolean;
  onOpen: (work: WorkSummary) => void;
  onPlay: (work: WorkSummary) => void;
  onFavorite: (work: WorkSummary) => void;
  onAddToPlaylist: (work: WorkSummary) => void;
  onRemove?: (work: WorkSummary) => void;
  reviewCount?: number;
  onOpenReviews?: (work: WorkSummary) => void;
}

export function WorkCard({
  work,
  favorite,
  playing,
  onOpen,
  onPlay,
  onFavorite,
  onAddToPlaylist,
  onRemove,
  reviewCount,
  onOpenReviews,
}: WorkCardProps) {
  const rating = typeof work.userRating === "number" ? work.userRating : 0;
  return (
    <div
      className={`work-card${playing ? " is-playing" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(work)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(work);
        }
      }}
      title={work.title}
    >
      <div className="work-cover">
        {work.coverUrl ? (
          <img
            src={work.coverUrl}
            alt=""
            loading="lazy"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : (
          <Music size={22} />
        )}
        {rating > 0 && (
          <span className="work-listed-badge" title={`已收藏 · ${rating} 星`}>
            <Star size={10} fill="currentColor" />
          </span>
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
          <Play size={14} fill="currentColor" />
        </button>
        {work.duration > 0 && (
          <span className="cover-duration">{formatDuration(work.duration)}</span>
        )}
      </div>
      <div className="work-info">
        <div className="work-title">
          {playing && <span className="playing-dot" />}
          <span>{work.title}</span>
        </div>
        <div className="work-sub">{work.circleName || work.vas[0] || "未知社团"}</div>
        <div className="work-tags">
          {work.nsfw && <span className="chip chip-r18">R18</span>}
          {work.hasSubtitle && (
            <span className="chip chip-sub" title="带字幕">
              <Captions size={10} /> 字幕
            </span>
          )}
          {work.tags.slice(0, 2).map((tag) => (
            <span key={tag} className="chip">
              {tag}
            </span>
          ))}
        </div>
        <div className="work-meta">
          <SourceIdBadge id={work.sourceId} />
          {reviewCount !== undefined && reviewCount > 0 && onOpenReviews && (
            <button
              type="button"
              className="review-count"
              title="查看 DLsite 评论"
              onClick={(event) => {
                event.stopPropagation();
                onOpenReviews(work);
              }}
              aria-label="查看 DLsite 评论"
            >
              <MessageSquare size={10} /> {formatCount(reviewCount)}
            </button>
          )}
          {work.rating > 0 && (
            <span>
              <Star size={10} /> {work.rating.toFixed(1)}
            </span>
          )}
          {work.dlCount > 0 && (
            <span>
              <Download size={10} /> {formatCount(work.dlCount)}
            </span>
          )}
          {work.release && (
            <span title="发布时间">
              <Calendar size={10} /> {formatDate(work.release)}
            </span>
          )}
        </div>
      </div>
      <div className="work-side">
        <button
          type="button"
          className="icon-btn work-mark"
          title="添加到列表"
          onClick={(event) => {
            event.stopPropagation();
            onAddToPlaylist(work);
          }}
          aria-label="添加到列表"
        >
          <FolderPlus size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn work-fav${favorite ? " active" : ""}`}
          title={favorite ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
          onClick={(event) => {
            event.stopPropagation();
            onFavorite(work);
          }}
          aria-label={favorite ? "查看 / 修改收藏" : "收藏（标记 / 评论）"}
        >
          <Heart size={15} fill={favorite ? "currentColor" : "none"} />
        </button>
        {onRemove && (
          <button
            type="button"
            className="icon-btn work-remove"
            title="从列表移除"
            onClick={(event) => {
              event.stopPropagation();
              onRemove(work);
            }}
            aria-label="从列表移除"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

interface WorkListProps {
  works: WorkSummary[];
  loading: boolean;
  error?: string;
  total: number;
  favoriteIds: Set<number>;
  currentWorkId?: number;
  onOpen: (work: WorkSummary) => void;
  onPlay: (work: WorkSummary) => void;
  onFavorite: (work: WorkSummary) => void;
  onAddToPlaylist: (work: WorkSummary) => void;
  onRemove?: (work: WorkSummary) => void;
  reviewCounts?: Record<string, number>;
  onOpenReviews?: (work: WorkSummary) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

export const WorkList = memo(function WorkList({
  works,
  loading,
  error,
  total,
  favoriteIds,
  currentWorkId,
  onOpen,
  onPlay,
  onFavorite,
  onAddToPlaylist,
  onRemove,
  reviewCounts,
  onOpenReviews,
  onLoadMore,
  onRetry,
}: WorkListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  // The list shares the main scroll container with the search panel and header.
  useLayoutEffect(() => {
    const element = listRef.current?.closest(".main-scroll") as HTMLElement | null;
    setScrollElement(element);
    if (element && listRef.current) {
      const listRect = listRef.current.getBoundingClientRect();
      const elementRect = element.getBoundingClientRect();
      setScrollMargin(listRect.top - elementRect.top + element.scrollTop);
    }
  });

  const virtualizer = useVirtualizer({
    count: works.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 90,
    overscan: 6,
    scrollMargin,
  });

  if (error) {
    return (
      <div className="state-block error-state">
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          重试
        </button>
      </div>
    );
  }

  if (!works.length && loading) {
    return (
      <div className="skeleton-list">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="skeleton-card">
            <div className="skeleton skeleton-cover" />
            <div className="skeleton-lines">
              <div className="skeleton skeleton-line" />
              <div className="skeleton skeleton-line short" />
              <div className="skeleton skeleton-line tiny" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!works.length) {
    return (
      <div className="state-block">
        <Music size={28} />
        <p>这里还没有作品。</p>
        {total === 0 && <span className="state-hint">换个关键词或分类试试。</span>}
      </div>
    );
  }

  return (
    <div className="work-list" ref={listRef}>
      <div className="work-virtual" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const work = works[virtualRow.index];
          if (!work) return null;
          return (
            <div
              key={work.id}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              className="work-virtual-row"
              style={{ transform: `translateY(${virtualRow.start - scrollMargin}px)` }}
            >
              <WorkCard
                work={work}
                favorite={favoriteIds.has(work.id)}
                playing={currentWorkId === work.id}
                onOpen={onOpen}
                onPlay={onPlay}
                onFavorite={onFavorite}
                onAddToPlaylist={onAddToPlaylist}
                onRemove={onRemove}
                reviewCount={reviewCounts?.[work.sourceId]}
                onOpenReviews={onOpenReviews}
              />
            </div>
          );
        })}
      </div>
      <div className="list-footer">
        {loading ? (
          <span className="loading-text">加载中…</span>
        ) : works.length < total ? (
          <button type="button" className="btn btn-ghost" onClick={onLoadMore}>
            加载更多（{works.length}/{total}）
          </button>
        ) : (
          <span className="loading-text">已经到底了 · 共 {total} 个作品</span>
        )}
      </div>
    </div>
  );
});
