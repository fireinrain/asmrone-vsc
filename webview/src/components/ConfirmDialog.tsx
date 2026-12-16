import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Toasts";

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "确定",
  danger,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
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
            className={`btn btn-sm${danger ? " btn-danger" : " btn-primary"}`}
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy && <Loader2 size={13} className="spin" />}
            {confirmLabel}
          </button>
        </div>
      }
    >
      <p className="confirm-message">{message}</p>
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
