import { useEffect, useMemo } from "react";
import type { SubtitleCue } from "../subtitles";
import { findActiveCue } from "../subtitles";
import { usePlaybackPosition } from "../playbackStore";
import { rpc } from "../vscode";

/**
 * Mirrors the active subtitle line into the editor status bar. It subscribes to
 * the playback position itself so the rest of the app does not re-render.
 */
export function SubtitleStatusBridge({
  cues,
  enabled,
}: {
  cues: SubtitleCue[];
  enabled: boolean;
}) {
  const position = usePlaybackPosition();
  const activeIndex = useMemo(() => findActiveCue(cues, position), [cues, position]);
  const text = enabled && activeIndex >= 0 ? cues[activeIndex]?.text || "" : "";

  useEffect(() => {
    void rpc("subtitle/active", { text }).catch(() => {});
  }, [text]);

  return null;
}
