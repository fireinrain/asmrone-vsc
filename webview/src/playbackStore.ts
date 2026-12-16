import { useSyncExternalStore } from "react";

let position = 0;
const listeners = new Set<() => void>();

/** Updates the playback position without re-rendering the whole app. */
export function setPlaybackPosition(next: number): void {
  if (next === position) return;
  position = next;
  for (const listener of listeners) listener();
}

export function getPlaybackPosition(): number {
  return position;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Only components that display the position subscribe to it. */
export function usePlaybackPosition(): number {
  return useSyncExternalStore(subscribe, getPlaybackPosition);
}
