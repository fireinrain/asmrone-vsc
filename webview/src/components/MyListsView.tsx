import {
  ArrowLeft,
  FolderOpen,
  FolderPlus,
  Music,
  Pencil,
  Play,
  StickyNote,
  Trash2,
} from "lucide-react";
import type {
  CustomList,
  CustomListEntry,
  CustomListSummary,
  WorkSummary,
} from "../../../shared/protocol";
import { formatDate, truncate } from "../types";

interface MyListsViewProps {
  lists: CustomListSummary[];
  selected: CustomList | null;
  loading: boolean;
  onOpenList: (id: string) => void;
  onBack: () => void;
  onCreate: () => void;
  onEditList: (list: CustomList) => void;
  onDeleteList: (list: CustomList) => void;
  onPlay: (work: WorkSummary) => void;
  onOpenWork: (workId: number) => void;
  onEditNote: (list: CustomList, entry: CustomListEntry) => void;
  onRemoveWork: (listId: string, workId: number) => void;
}

function shortDate(timestamp: number): string {
  if (!timestamp) return "";
  return formatDate(new Date(timestamp).toISOString());
}

export function MyListsView({
  lists,
  selected,
  loading,
  onOpenList,
  onBack,
  onCreate,
  onEditList,
  onDeleteList,
  onPlay,
  onOpenWork,
  onEditNote,
  onRemoveWork,
}: MyListsViewProps) {
  if (selected) {
    return (
      <div className="my-lists">
        <div className="detail-toolbar">
          <button type="button" className="icon-btn" onClick={onBack} title="返回我的列表">
            <ArrowLeft size={17} />
          </button>
          <span className="detail-toolbar-title">{selected.name}</span>
          <span className="list-count-badge">{selected.entries.length}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onEditList(selected)}
            title="编辑列表信息"
          >
            <Pencil size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onDeleteList(selected)}
            title="删除列表"
          >
            <Trash2 size={15} />
          </button>
        </div>

        {selected.description && <p className="list-description">{selected.description}</p>}

        {selected.entries.length === 0 ? (
          <div className="state-block">
            <FolderOpen size={26} />
            <p>这个列表还是空的。</p>
            <span className="state-hint">在任意作品上点击「标记」即可存入。</span>
          </div>
        ) : (
          <div className="list-entry-list">
            {selected.entries.map((entry) => (
              <div key={entry.workId} className="list-entry">
                <button
                  type="button"
                  className="list-entry-cover"
                  onClick={() => onOpenWork(entry.workId)}
                  title="查看作品"
                >
                  {entry.work.coverUrl ? (
                    <img src={entry.work.coverUrl} alt="" loading="lazy" />
                  ) : (
                    <Music size={16} />
                  )}
                </button>
                <div className="list-entry-main">
                  <button
                    type="button"
                    className="list-entry-title"
                    onClick={() => onOpenWork(entry.workId)}
                    title={entry.work.title}
                  >
                    {truncate(entry.work.title, 70)}
                  </button>
                  <div className="list-entry-meta">
                    <span>{entry.work.circleName || "未知社团"}</span>
                    <span>{shortDate(entry.addedAt)}</span>
                  </div>
                  {entry.note ? (
                    <button
                      type="button"
                      className="list-entry-note"
                      onClick={() => onEditNote(selected, entry)}
                      title="编辑评论"
                    >
                      <StickyNote size={10} />
                      <span>{entry.note}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="list-entry-note empty"
                      onClick={() => onEditNote(selected, entry)}
                    >
                      <StickyNote size={10} />
                      <span>添加评论 / 标记</span>
                    </button>
                  )}
                </div>
                <div className="list-entry-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onPlay(entry.work)}
                    title="播放"
                  >
                    <Play size={13} fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onEditNote(selected, entry)}
                    title="编辑评论"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onRemoveWork(selected.id, entry.workId)}
                    title="从列表移除"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="my-lists">
      <div className="list-header">
        <div className="list-title">
          我的列表
          <span className="list-total">{lists.length} 个</span>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onCreate}>
          <FolderPlus size={13} /> 新建列表
        </button>
      </div>

      {loading && lists.length === 0 ? (
        <div className="state-block">
          <p>正在载入列表…</p>
        </div>
      ) : lists.length === 0 ? (
        <div className="state-block">
          <FolderOpen size={28} />
          <p>还没有自定义列表。</p>
          <span className="state-hint">
            新建一个列表，然后在作品列表里用「标记」把作品存进来，并写下评论。
          </span>
          <button type="button" className="btn btn-primary" onClick={onCreate}>
            <FolderPlus size={14} /> 新建列表
          </button>
        </div>
      ) : (
        <div className="list-grid">
          {lists.map((list) => (
            <button
              key={list.id}
              type="button"
              className="list-card"
              onClick={() => onOpenList(list.id)}
              title={list.name}
            >
              <span className="list-card-cover">
                {list.coverUrl ? <img src={list.coverUrl} alt="" loading="lazy" /> : <FolderOpen size={20} />}
              </span>
              <span className="list-card-body">
                <span className="list-card-name">{list.name}</span>
                <span className="list-card-sub">
                  {list.count} 个作品 · {shortDate(list.updatedAt)}
                </span>
                {list.description && (
                  <span className="list-card-desc">{truncate(list.description, 48)}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
