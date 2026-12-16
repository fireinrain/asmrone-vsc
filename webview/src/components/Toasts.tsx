import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { ToastEntry } from "../types";

interface ToastsProps {
  toasts: ToastEntry[];
  onDismiss: (id: number) => void;
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  return (
    <div className="toast-stack">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`}>
          <span>{toast.message}</span>
          <button type="button" className="icon-btn" onClick={() => onDismiss(toast.id)}>
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

interface ModalProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  headerActions?: ReactNode;
  wide?: boolean;
  className?: string;
}

export function Modal({
  title,
  children,
  onClose,
  footer,
  headerActions,
  wide,
  className,
}: ModalProps) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal${wide ? " modal-wide" : ""}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <span>{title}</span>
          <div className="modal-header-actions">
            {headerActions}
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title="关闭"
              aria-label="关闭"
            >
              <X size={15} />
            </button>
          </div>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function useDelayedFlag(duration: number): [boolean, () => void] {
  const [flag, setFlag] = useState(false);
  useEffect(() => {
    if (!flag) return;
    const timer = window.setTimeout(() => setFlag(false), duration);
    return () => window.clearTimeout(timer);
  }, [flag, duration]);
  return [flag, () => setFlag(true)];
}
