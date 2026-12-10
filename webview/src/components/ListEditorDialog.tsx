import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Toasts";

interface ListEditorDialogProps {
  mode: "create" | "edit";
  initialName?: string;
  initialDescription?: string;
  onClose: () => void;
  onSubmit: (name: string, description: string) => Promise<void>;
}

/** Creates a new list or edits an existing list's name and description. */
export function ListEditorDialog({
  mode,
  initialName = "",
  initialDescription = "",
  onClose,
  onSubmit,
}: ListEditorDialogProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canSubmit = !busy && name.trim().length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(name.trim(), description.trim());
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
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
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
      <label className="field">
        <span>列表名称</span>
        <input
          className="text-input"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="例如：睡前必听、白噪音、耳语…"
          maxLength={80}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />
      </label>
      <label className="field">
        <span>列表说明（可选）</span>
        <textarea
          className="text-area"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="这个列表适合什么场景？"
          maxLength={300}
        />
      </label>
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
