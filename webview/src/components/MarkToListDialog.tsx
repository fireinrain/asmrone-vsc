import { FolderPlus, Loader2, X } from "lucide-react";
import { useState } from "react";
import type { CustomListSummary, WorkSummary } from "../../../shared/protocol";
import { truncate } from "../types";

export interface MarkPayload {
  listId?: string;
  newName?: string;
  note: string;
}

interface MarkToListDialogProps {
  work: WorkSummary;
  lists: CustomListSummary[];
  containing: string[];
  initialListId?: string;
  initialNote?: string;
  onClose: () => void;
  onSelectList?: (listId: string) => Promise<string | undefined>;
  onSubmit: (payload: MarkPayload) => Promise<void>;
}

/**
 * "标记并评论" entry point used by work cards and the detail view: pick an
 * existing list or create one, optionally attach a note.
 */
export function MarkToListDialog({
  work,
  lists,
  containing,
  initialListId,
  initialNote = "",
  onClose,
  onSelectList,
  onSubmit,
}: MarkToListDialogProps) {
  const [listId, setListId] = useState(initialListId || lists[0]?.id || "");
  const [creating, setCreating] = useState(lists.length === 0);
  const [newName, setNewName] = useState("");
  const [note, setNote] = useState(initialNote);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selected = lists.find((list) => list.id === listId);
  const already = Boolean(listId && containing.includes(listId));
  const canSubmit = !busy && (creating ? newName.trim().length > 0 : Boolean(listId));

  const chooseList = async (id: string) => {
    setCreating(false);
    setListId(id);
    if (!onSelectList) return;
    try {
      const existing = await onSelectList(id);
      setNote(existing || "");
    } catch {
      // Keep the current note if the lookup fails.
    }
  };

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit({
        listId: creating ? undefined : listId,
        newName: creating ? newName.trim() : undefined,
        note,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal modal-wide" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <span>标记到我的列表</span>
          <button type="button" className="icon-btn" onClick={onClose} title="关闭">
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div className="mark-work">
            {work.coverUrl ? (
              <img src={work.coverUrl} alt="" />
            ) : (
              <FolderPlus size={16} />
            )}
            <div className="mark-work-text">
              <div className="mark-work-title">{truncate(work.title, 60)}</div>
              <div className="mark-work-sub">{work.circleName || "未知社团"}</div>
            </div>
          </div>

          <div className="settings-section-title">选择列表</div>
          {lists.length > 0 && (
            <div className="mark-list">
              {lists.map((list) => (
                <button
                  key={list.id}
                  type="button"
                  className={`mark-list-row${
                    !creating && listId === list.id ? " active" : ""
                  }`}
                  onClick={() => {
                    void chooseList(list.id);
                  }}
                >
                  <span className="mark-list-radio" />
                  <span className="mark-list-name">{list.name}</span>
                  <span className="mark-list-count">{list.count}</span>
                  {containing.includes(list.id) && (
                    <span className="mark-list-badge">已标记</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {creating ? (
            <input
              className="text-input"
              autoFocus
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="新列表名称，例如：睡前必听"
              maxLength={80}
            />
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-sm mark-new"
              onClick={() => setCreating(true)}
            >
              <FolderPlus size={12} /> 新建列表
            </button>
          )}

          <div className="settings-section-title mark-note-title">
            标记 / 评论（可选）
          </div>
          <textarea
            className="text-area"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="记录为什么收藏它、适合什么场景，或者打一个标记…"
            maxLength={4000}
          />
          <div className="dialog-hint">
            {already
              ? `这个作品已在「${selected?.name || "所选列表"}」中，保存会更新评论并刷新标记时间。`
              : "保存后可在「我的列表」中查看、编辑评论或移除。"}
          </div>
          {error && <div className="test-result bad">{error}</div>}
        </div>
        <div className="modal-footer">
          <div className="modal-footer-row">
            <span className="footer-spacer" />
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void submit()}
              disabled={!canSubmit}
            >
              {busy ? <Loader2 size={13} className="spin" /> : <FolderPlus size={13} />}
              {already ? "更新标记" : "存入列表"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
