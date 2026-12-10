import { useEffect, useRef, useState } from "react";
import { Modal } from "./Toasts";

export interface CropResult {
  zoom: number;
  x: number;
  y: number;
}

interface BackgroundCropDialogProps {
  imageUrl: string;
  initial: CropResult;
  onClose: () => void;
  onConfirm: (result: CropResult) => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Avatar-style cropper for the player background. The frame has the aspect
 * ratio of the webview, so what is framed here is what fills the player.
 */
export function BackgroundCropDialog({
  imageUrl,
  initial,
  onClose,
  onConfirm,
}: BackgroundCropDialogProps) {
  const [zoom, setZoom] = useState(clamp(initial.zoom, 1, 4));
  const [x, setX] = useState(clamp(initial.x, 0, 100));
  const [y, setY] = useState(clamp(initial.y, 0, 100));
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);
  const ratio = window.innerWidth / Math.max(1, window.innerHeight);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setZoom((value) => clamp(value - event.deltaY * 0.002, 1, 4));
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <Modal
      title="调整背景图片"
      onClose={onClose}
      wide
      footer={
        <div className="modal-footer-row">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setZoom(1);
              setX(50);
              setY(50);
            }}
          >
            重置
          </button>
          <span className="footer-spacer" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onConfirm({ zoom, x, y })}
          >
            确定
          </button>
        </div>
      }
    >
      <div
        ref={frameRef}
        className="crop-frame"
        style={{ aspectRatio: String(ratio), maxWidth: `calc(52vh * ${ratio})` }}
        onPointerDown={(event) => {
          dragRef.current = { startX: event.clientX, startY: event.clientY, x, y };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          const frame = frameRef.current;
          if (!drag || !frame) return;
          const rect = frame.getBoundingClientRect();
          setX(clamp(drag.x - ((event.clientX - drag.startX) / rect.width) * 100, 0, 100));
          setY(clamp(drag.y - ((event.clientY - drag.startY) / rect.height) * 100, 0, 100));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      >
        <div
          className="crop-layer"
          style={{
            backgroundImage: `url("${imageUrl}")`,
            backgroundPosition: `${x}% ${y}%`,
            transform: `scale(${zoom})`,
          }}
        />
        <span className="crop-frame-label">播放器可视区域</span>
      </div>

      <label className="field crop-zoom">
        <span>缩放：{zoom.toFixed(2)}×</span>
        <input
          type="range"
          className="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          onChange={(event) => setZoom(Number(event.target.value))}
        />
      </label>
      <div className="dialog-hint">
        拖动图片选择想要的位置,滚轮或滑杆缩放;方框代表播放器整个界面。
      </div>
    </Modal>
  );
}
