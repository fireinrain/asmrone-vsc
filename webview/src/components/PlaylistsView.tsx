import { ArrowLeft, ListMusic, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import type { PlaylistSummary, WorkSummary } from "../../../shared/protocol";
import { WorkList } from "./WorkList";

const PRIVACY_LABELS: Record<number, string> = {
  0: "私密",
  1: "不公开",
  2: "公开",
};

interface PlaylistsViewProps {
  playlists: PlaylistSummary[];
  selected: PlaylistSummary | null;
  works: WorkSummary[];
  total: number;
  loading: boolean;
  error?: string;
  favoriteIds: Set<number>;
  currentWorkId?: number;
  onOpenPlaylist: (playlist: PlaylistSummary) => void;
  onBack: () => void;
  onCreate: () => void;
  onEdit: (playlist: PlaylistSummary) => void;
  onDelete: (playlist: PlaylistSummary) => void;
  onPlay: (work: WorkSummary) => void;
  onOpenWork: (workId: number) => void;
  onFavorite: (work: WorkSummary) => void;
  onAddToPlaylist: (work: WorkSummary) => void;
  onRemoveWork: (work: WorkSummary) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

export function PlaylistsView({
  playlists,
  selected,
  works,
  total,
  loading,
  error,
  favoriteIds,
  currentWorkId,
  onOpenPlaylist,
  onBack,
  onCreate,
  onEdit,
  onDelete,
  onPlay,
  onOpenWork,
  onFavorite,
  onAddToPlaylist,
  onRemoveWork,
  onLoadMore,
  onRetry,
}: PlaylistsViewProps) {
  if (selected) {
    return (
      <div className="playlists-view">
        <div className="detail-toolbar">
          <button
            type="button"
            className="icon-btn"
            onClick={onBack}
            title="返回列表列表"
            aria-label="返回列表列表"
          >
            <ArrowLeft size={17} />
          </button>
          <span className="detail-toolbar-title">{selected.name}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onEdit(selected)}
            title="编辑列表"
            aria-label="编辑列表"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onDelete(selected)}
            title="删除列表"
            aria-label="删除列表"
          >
            <Trash2 size={15} />
          </button>
        </div>
        {selected.description && <p className="playlist-desc">{selected.description}</p>}
        <WorkList
          works={works}
          loading={loading}
          error={error}
          total={total}
          favoriteIds={favoriteIds}
          currentWorkId={currentWorkId}
          onOpen={(work) => onOpenWork(work.id)}
          onPlay={onPlay}
          onFavorite={onFavorite}
          onAddToPlaylist={onAddToPlaylist}
          onRemove={onRemoveWork}
          onLoadMore={onLoadMore}
          onRetry={onRetry}
        />
      </div>
    );
  }

  return (
    <div className="playlists-view">
      <div className="list-header">
        <div className="list-title">我的列表</div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
          <Plus size={13} /> 新建
        </button>
      </div>
      {playlists.length ? (
        <div className="playlist-grid">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              className="playlist-card"
              onClick={() => onOpenPlaylist(playlist)}
            >
              <span className="playlist-icon">
                <ListMusic size={18} />
              </span>
              <span className="playlist-main">
                <span className="playlist-name">{playlist.name}</span>
                <span className="playlist-sub">
                  {playlist.count} 个作品 · {PRIVACY_LABELS[playlist.privacy] || "私密"}
                </span>
              </span>
              {playlist.privacy === 0 && <Lock size={12} className="playlist-lock" />}
            </button>
          ))}
        </div>
      ) : (
        <div className="state-block">
          <ListMusic size={28} />
          <p>还没有列表。</p>
          <span className="state-hint">登录 asmr.one 账号后即可创建列表。</span>
        </div>
      )}
    </div>
  );
}
