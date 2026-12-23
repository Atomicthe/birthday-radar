"use client";

import { useEffect, useState } from "react";
import { local } from "@/lib/local";

const KEY = "br:reported";
const loadDone = (): Record<string, string> => {
  try {
    return JSON.parse(local.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
};

/** 「這則還有效嗎？」：👍／👎／📱 App 裡另有優惠。同一台裝置每個品牌回報一次 */
export default function ReportBox({ slug, brand }: { slug: string; brand: string }) {
  const [done, setDone] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    // 回報過的紀錄存在這台裝置
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDone(loadDone()[slug] ?? null);
  }, [slug]);

  const send = async (kind: "ok" | "gone" | "app", e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, kind, text: kind === "app" ? text : "", website: hp }) });
      if (!r.ok) throw new Error(r.status === 429 ? "回報太多次了，晚點再試" : "暫時送不出去，請稍後再試");
      const all = { ...loadDone(), [slug]: kind };
      try {
        local.setItem(KEY, JSON.stringify(all));
      } catch {}
      setDone(kind);
      setOpen(false);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return <p className="text-xs text-mute">謝謝回報！{done === "gone" ? "我們會盡快重新查證。" : done === "app" ? "站長確認後會補上。" : ""}</p>;
  const btn = "rounded-full border border-oat-300 px-2.5 py-1 text-xs disabled:opacity-50";
  return (
    <div className="space-y-2 rounded-2xl bg-oat-200/50 p-3" onClick={(e) => e.stopPropagation()}>
      <p className="text-xs font-semibold text-mute">去過了嗎？這則還有效嗎？</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={(e) => send("ok", e)} className={btn}>👍 還有</button>
        <button type="button" disabled={busy} onClick={(e) => send("gone", e)} className={btn}>👎 好像沒有了</button>
        <button type="button" disabled={busy} onClick={(e) => { e.preventDefault(); setOpen((x) => !x); }} className={btn}>📱 App／會員裡有別的優惠</button>
      </div>
      {open && (
        <div className="space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 200))} rows={2} placeholder={`例如：${brand} App 生日當月送 100 元折價券`} className="w-full rounded-xl border border-oat-300 bg-card px-3 py-2 text-sm" />
          {/* 蜜罐：真人看不到，機器人會填 */}
          <input value={hp} onChange={(e) => setHp(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" name="website" />
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-mute">站長確認後才會顯示，並標示「網友回報、未查證」。請不要留個資。</p>
            <button type="button" disabled={busy || text.trim().length < 4} onClick={(e) => send("app", e)} className="shrink-0 rounded-full bg-accent px-3 py-1 text-xs font-medium text-on-accent disabled:opacity-50">送出</button>
          </div>
        </div>
      )}
      {err && <p className="text-xs text-warn">{err}</p>}
    </div>
  );
}
