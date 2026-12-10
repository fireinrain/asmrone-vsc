import { Download, FolderCheck, FolderPlus, Heart, Music, Play, Star } from "lucide-react";
import type { WorkSummary } from "../../../shared/protocol";
import { formatCount, formatDuration } from "../types";

interface WorkCardProps {
  work: WorkSummary;
  favorite: boolean;
  listed: boolean;
  playing: boolean;
  onOpen: (work: WorkSummary) => void;
  onPlay: (work: WorkSummary) => void;
  onToggleFavorite: (work: WorkSummary) => void;
  onMark: (work: WorkSummary) => void;
}

export function WorkCard({
  work,
  favorite,
  listed,
  playing,
  onOpen,
  onPlay,
  onToggleFavorite,
  onMark,
}: WorkCardProps) {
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
        {listed && (
          <span className="work-listed-badge" title="已在「我的列表」中">
            <FolderCheck size={10} />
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
          {work.tags.slice(0, 2).map((tag) => (
            <span key={tag} className="chip">
              {tag}
            </span>
          ))}
        </div>
        <div className="work-meta">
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
        </div>
      </div>
      <div className="work-side">
        <button
          type="button"
          className={`icon-btn work-mark${listed ? " active" : ""}`}
          title={listed ? "已在「我的列表」中，点击管理标记" : "标记到我的列表"}
          onClick={(event) => {
            event.stopPropagation();
            onMark(work);
          }}
        >
          {listed ? <FolderCheck size={15} /> : <FolderPlus size={15} />}
        </button>
        <button
          type="button"
          className={`icon-btn work-fav${favorite ? " active" : ""}`}
          title={favorite ? "取消收藏" : "收藏"}
          onClick={(event) => {
            event.stopPropagation();
            onToggleFavorite(work);
          }}
        >
          <Heart size={15} fill={favorite ? "currentColor" : "none"} />
        </button>
      </div>
    </div>
  );
}

interface WorkListProps {
  works: WorkSummary[];
  loading: boolean;
  error?: string;
  total: number;
  favorites: Set<number>;
  listed?: Set<number>;
  currentWorkId?: number;
  onOpen: (work: WorkSummary) => void;
  onPlay: (work: WorkSummary) => void;
  onToggleFavorite: (work: WorkSummary) => void;
  onMark: (work: WorkSummary) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

export function WorkList({
  works,
  loading,
  error,
  total,
  favorites,
  listed,
  currentWorkId,
  onOpen,
  onPlay,
  onToggleFavorite,
  onMark,
  onLoadMore,
  onRetry,
}: WorkListProps) {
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
    <div className="work-list">
      {works.map((work) => (
        <WorkCard
          key={work.id}
          work={work}
          favorite={favorites.has(work.id)}
          listed={listed?.has(work.id) || false}
          playing={currentWorkId === work.id}
          onOpen={onOpen}
          onPlay={onPlay}
          onToggleFavorite={onToggleFavorite}
          onMark={onMark}
        />
      ))}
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
}
