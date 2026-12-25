"use client";

import { useEffect, useRef } from "react";

type Watcher = { onclose: (() => void) | null; destroy: () => void };
/**
 * 面板、教學打開時：按 Esc，或 Android 的「返回」，都是關掉它，不會離開這一頁。
 * 返回鍵靠瀏覽器的 CloseWatcher（Android Chrome），沒有的瀏覽器就只有 Esc。
 */
export function useClose(open: boolean, onClose: () => void) {
  const run = useRef(onClose);
  useEffect(() => {
    run.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const W = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (W) {
      const w = new W();
      w.onclose = () => run.current();
      return () => w.destroy();
    }
    const k = (e: KeyboardEvent) => e.key === "Escape" && run.current();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
}
