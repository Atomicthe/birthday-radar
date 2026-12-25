"use client";

import { useEffect, useState } from "react";
import { local } from "@/lib/local";

/** 存了這些的人才需要沒網路也打得開；第一次來逛的不裝 */
const KEYS = ["br:items", "br:extra", "br:birthday", "br:members", "br:picks"];
const worth = () => KEYS.some((k) => (local.getItem(k) ?? "[]").length > 2) || matchMedia("(display-mode: standalone)").matches;

function install() {
  if (!("serviceWorker" in navigator) || !worth()) return false;
  navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then(() => navigator.serviceWorker.ready)
    .then((r) => {
      const page = window.location.origin + window.location.pathname;
      const used = performance.getEntriesByType("resource").map((x) => x.name).filter((x) => x.startsWith(window.location.origin));
      r.active?.postMessage({ page, keep: [page, ...new Set(used)] });
    })
    .catch(() => {}); // 無痕視窗、舊瀏覽器裝不了：照平常用
  return true;
}
const when = (ms: number) => new Intl.DateTimeFormat("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(ms);

/** 沒網路也打得開（見 public/sw.js），並說明現在看到的是什麼時候的內容 */
export default function Offline() {
  const [note, setNote] = useState<{ text: string; /** 按鈕：重新整理 */ go?: string } | null>(null);
  useEffect(() => {
    // 等頁面忙完再裝，不搶第一次載入的流量
    let t: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(t);
      t = setTimeout(() => install() && KEYS.forEach((k) => window.removeEventListener(k, later)), 2500);
    };
    later();
    for (const k of KEYS) window.addEventListener(k, later);
    const saved = Number(document.documentElement.dataset.saved);
    const off = () => setNote({ text: saved ? `📴 沒有網路，這是 ${when(saved)} 存下來的內容` : "📴 沒有網路，看過的頁面還是打得開" });
    const on = () => setNote((n) => (n ? { text: "✅ 網路回來了", go: "更新內容" } : n));
    // 手機說有網路、但等太久：可能是訊號很弱。有沒有網路只有瀏覽器知道，打開後才能判斷
    if (!navigator.onLine) off();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else if (saved) setNote({ text: `📶 網路很慢，先看 ${when(saved)} 存下來的內容`, go: "再試一次" });
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => {
      clearTimeout(t);
      for (const k of KEYS) window.removeEventListener(k, later);
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
    };
  }, []);
  if (!note) return null;
  return (
    <div role="status" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+66px)] z-40 mx-auto flex w-fit max-w-md items-center gap-3 rounded-full border border-oat-300 bg-oat py-1.5 pl-4 pr-1.5 text-xs shadow-lg shadow-black/10">
      <span>{note.text}</span>
      <span className="flex shrink-0 items-center gap-1">
        {note.go && <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-accent px-3 py-1.5 font-medium text-on-accent">{note.go}</button>}
        <button type="button" aria-label="關掉提示" onClick={() => setNote(null)} className="flex h-7 w-7 items-center justify-center rounded-full bg-oat-200">✕</button>
      </span>
    </div>
  );
}
