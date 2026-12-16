import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Toasts";

interface PlaylistEditorDialogProps {
  mode: "create" | "edit";
  initialName?: string;
  initialDescription?: string;
  initialPrivacy?: number;
  onClose: () => void;
  onSubmit: (name: string, description: string, privacy: number) => Promise<void>;
}

/** Creates a new asmr.one playlist or edits an existing one's metadata. */
export function PlaylistEditorDialog({
  mode,
  initialName = "",
  initialDescription = "",
  initialPrivacy = 0,
  onClose,
  onSubmit,
}: PlaylistEditorDialogProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [privacy, setPrivacy] = useState(initialPrivacy);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canSubmit = !busy && name.trim().length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(name.trim(), description.trim(), privacy);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={mode === "create" ? "新建列表" : "编辑列表"}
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
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void submit()}
            disabled={!canSubmit}
          >
            {busy && <Loader2 size={13} className="spin" />}
            {mode === "create" ? "创建" : "保存"}
          </button>
        </div>
      }
    >
      <label className="form-field">
        <span>名称</span>
        <input
          className="text-input"
          value={name}
          maxLength={80}
          autoFocus
          placeholder="列表名称"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />
      </label>
      <label className="form-field">
        <span>简介</span>
        <textarea
          className="text-input"
          value={description}
          maxLength={500}
          placeholder="可选"
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <label className="form-field">
        <span>可见性</span>
        <select
          className="select-input"
          value={privacy}
          onChange={(event) => setPrivacy(Number(event.target.value))}
        >
          <option value={0}>私密</option>
          <option value={1}>不公开</option>
          <option value={2}>公开</option>
        </select>
      </label>
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
