"use client";

import { useMemo, useState } from "react";
import { kindOf } from "@/lib/compare";
import { clearRecent, useRecent } from "@/lib/recent";

/** 搜尋框下面一排：最近找過的、大家常找的（萬家福線上的熱門搜尋）。固定一行高，點了不會把下面推來推去 */
export default function QuickWords({ hot = [], q, onPick }: { hot?: string[]; q: string; onPick: (q: string) => void }) {
  const recent = useRecent();
  // 打開頁面那時的順序：邊點邊換位置會按錯
  const [first, setFirst] = useState(recent);
  if (!first.length && recent.length && !q) setFirst(recent);
  const mine = recent.length ? first.slice(0, 3) : [];
  const words = useMemo(() => [...new Set(hot.flatMap((k) => kindOf(k)?.label ?? []))].filter((w) => !w.includes("・")), [hot]);
  const now = q.trim();
  const btn = (w: string, own: boolean) => (
    <button key={w} type="button" aria-pressed={now === w} onClick={() => onPick(now === w ? "" : w)} className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition ${now === w ? "border-accent bg-accent-50 font-medium text-accent" : "border-oat-300 hover:border-accent"}`}>
      {own && <span aria-hidden>🕘 </span>}{w}
    </button>
  );
  return (
    <div role="group" aria-label="常找的商品" className="-mt-1 flex h-[27px] flex-wrap items-center gap-1.5 overflow-hidden">
      <span className="shrink-0 text-xs text-mute">{mine.length ? "最近・常找" : "大家常找"}</span>
      {mine.map((w) => btn(w, true))}
      {mine.length > 0 && <button type="button" onClick={clearRecent} aria-label="清掉最近找過的" className="shrink-0 px-1 text-xs text-mute">✕</button>}
      {words.filter((w) => !mine.includes(w)).slice(0, 10).map((w) => btn(w, false))}
    </div>
  );
}
