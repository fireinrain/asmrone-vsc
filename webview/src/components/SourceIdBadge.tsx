import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

interface SourceIdBadgeProps {
  id?: string;
  className?: string;
}

/** RJ / VJ / BJ code; clicking copies it to the clipboard. */
export function SourceIdBadge({ id, className }: SourceIdBadgeProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>();

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  if (!id) return null;

  const copy = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    try {
      await navigator.clipboard.writeText(id);
    } catch {
      const area = document.createElement("textarea");
      area.value = id;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        // Clipboard is best-effort.
      }
      area.remove();
    }
    setCopied(true);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <button
      type="button"
      className={`source-id${copied ? " copied" : ""}${className ? ` ${className}` : ""}`}
      title={`复制 ${id}`}
      onClick={(event) => void copy(event)}
      aria-label={`复制 ${id}`}
    >
      {copied ? <Check size={9} /> : <Copy size={9} />}
      <span>{copied ? "已复制" : id}</span>
    </button>
  );
}
