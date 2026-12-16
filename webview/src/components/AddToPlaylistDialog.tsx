import { FolderPlus, ListMusic, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import type { PlaylistSummary, WorkSummary } from "../../../shared/protocol";
import { Modal } from "./Toasts";

interface AddToPlaylistDialogProps {
  work: WorkSummary;
  playlists: PlaylistSummary[];
  onClose: () => void;
  onAdd: (playlistId: string) => Promise<void>;
  onCreate: (name: string) => Promise<void>;
}

/** asmr.one's 「添加列表」: put a work into one of the account's playlists. */
export function AddToPlaylistDialog({
  work,
  playlists,
  onClose,
  onAdd,
  onCreate,
}: AddToPlaylistDialogProps) {
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  const create = () => {
    const name = newName.trim();
    if (!name) return;
    void run(() => onCreate(name));
  };

  return (
    <Modal
      title="添加到列表"
      onClose={onClose}
      footer={
        <div className="modal-footer-row">
          <span className="footer-spacer" />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={busy}
          >
            关闭
          </button>
        </div>
      }
    >
      <div className="mark-work">
        {work.coverUrl ? <img src={work.coverUrl} alt="" /> : null}
        <div className="mark-work-text">
          <div className="mark-work-title">{work.title}</div>
          <div className="mark-work-sub">#{work.id}</div>
        </div>
      </div>

      {playlists.length ? (
        <div className="mark-list">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              className="mark-list-row"
              disabled={busy}
              onClick={() => void run(() => onAdd(playlist.id))}
            >
              <ListMusic size={14} />
              <span className="mark-list-name">{playlist.name}</span>
              <span className="mark-list-count">{playlist.count}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="state-hint">还没有列表，先创建一个吧。</p>
      )}

      <div className="mark-new-row">
        <input
          className="text-input"
          value={newName}
          placeholder="新建列表名称"
          maxLength={80}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") create();
          }}
        />
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={create}
          disabled={busy || !newName.trim()}
        >
          {busy ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
          新建并添加
        </button>
      </div>

      {error && <div className="form-error">{error}</div>}
      {!playlists.length && (
        <div className="state-hint">
          <FolderPlus size={12} /> 新建的列表默认仅自己可见。
        </div>
      )}
    </Modal>
  );
}
