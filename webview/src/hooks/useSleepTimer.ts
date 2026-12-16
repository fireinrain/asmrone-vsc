import { useEffect, useState } from "react";
import type { PlayerState } from "../../../shared/protocol";
import { rpc } from "../vscode";

type Toast = (message: string, kind?: "info" | "success" | "error") => void;

/** Sleep timer: counts down and pauses the player when it reaches zero. */
export function useSleepTimer(
  pushToast: Toast,
  setPlayer: (state: PlayerState) => void,
): {
  sleepRemaining: number | null;
  setSleepTimer: (milliseconds: number | null, label?: string) => void;
} {
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);

  useEffect(() => {
    if (!sleepEndsAt) return;
    const tick = () => {
      const remaining = Math.max(0, Math.round((sleepEndsAt - Date.now()) / 1000));
      if (remaining <= 0) {
        setSleepEndsAt(null);
        setSleepRemaining(null);
        rpc<PlayerState>("player/pause")
          .then(setPlayer)
          .catch(() => {});
        pushToast("定时停止：已暂停播放。", "info");
        return;
      }
      setSleepRemaining(remaining);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepEndsAt, pushToast, setPlayer]);

  const setSleepTimer = (milliseconds: number | null, label?: string) => {
    if (!milliseconds || milliseconds <= 0) {
      setSleepEndsAt(null);
      setSleepRemaining(null);
      return;
    }
    setSleepEndsAt(Date.now() + milliseconds);
    setSleepRemaining(Math.round(milliseconds / 1000));
    pushToast(label ? `已设置定时停止：${label}。` : "已设置定时停止。", "success");
  };

  return { sleepRemaining, setSleepTimer };
}
