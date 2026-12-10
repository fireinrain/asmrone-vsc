import { Loader2, StickyNote } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Toasts";

interface NoteDialogProps {
  listName: string;
  workTitle: string;
  initialNote?: string;
  onClose: () => void;
  onSubmit: (note: string) => Promise<void>;
}

/** Edits the note/mark attached to a work inside one of the custom lists. */
export function NoteDialog({
  listName,
  workTitle,
  initialNote = "",
  onClose,
  onSubmit,
}: NoteDialogProps) {
  const [note, setNote] = useState(initialNote);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(note);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="标记 / 评论"
      onClose={onClose}
      footer={
        <div className="modal-footer-row">
          <span className="footer-spacer" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy ? <Loader2 size={13} className="spin" /> : <StickyNote size={13} />}
            保存
          </button>
        </div>
      }
    >
      <div className="dialog-hint">
        列表「{listName}」 · {workTitle}
      </div>
      <textarea
        className="text-area"
        rows={5}
        autoFocus
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="写点什么：适合的场景、喜欢的桥段，或者一个简单的标记…"
        maxLength={4000}
      />
      <div className="dialog-hint">留空会移除这条评论，但作品仍保留在列表中。</div>
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
