import { ExternalLink, FileQuestion, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { MediaResource } from "../../../shared/protocol";
import { decodeText } from "../textEncoding";
import { Modal } from "./Toasts";

const TEXT_FORMATS = new Set([
  "vtt",
  "srt",
  "txt",
  "md",
  "json",
  "csv",
  "log",
  "xml",
  "lrc",
  "yaml",
  "yml",
]);

const IMAGE_FORMATS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "svg"]);

interface ResourcePreviewDialogProps {
  resource: MediaResource;
  onClose: () => void;
  onOpenExternal: (url: string) => void;
}

/**
 * Previews resources that are cheap to render (text, images). Anything that
 * would need a heavy renderer (PDF, archives, binaries) is reported as
 * unsupported with a browser fallback.
 */
export function ResourcePreviewDialog({
  resource,
  onClose,
  onOpenExternal,
}: ResourcePreviewDialogProps) {
  const isImage = IMAGE_FORMATS.has(resource.format);
  const isText = !isImage && TEXT_FORMATS.has(resource.format);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(isText);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isText) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(resource.url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => setText(decodeText(buffer)))
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setError(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [isText, resource.url]);

  return (
    <Modal
      title={resource.title}
      className="resource-modal"
      onClose={onClose}
      footer={
        <div className="modal-footer-row">
          <span className="footer-spacer" />
          {resource.remoteUrl && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenExternal(resource.remoteUrl)}
            >
              <ExternalLink size={12} /> 在浏览器打开
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>
      }
    >
      {isImage ? (
        <img className="resource-image" src={resource.url} alt={resource.title} />
      ) : isText ? (
        loading ? (
          <div className="state-block">
            <Loader2 size={18} className="spin" />
            <p>正在载入…</p>
          </div>
        ) : error ? (
          <div className="form-error">{error}</div>
        ) : (
          <pre className="resource-text">{text}</pre>
        )
      ) : (
        <div className="state-block">
          <FileQuestion size={26} />
          <p>{resource.format === "pdf" ? "暂不支持预览 PDF。" : "暂不支持预览此格式。"}</p>
          <span className="state-hint">可以使用「在浏览器打开」查看。</span>
        </div>
      )}
    </Modal>
  );
}
