"use client";

import { useEffect, useRef, useState } from "react";
import { askPos, fmtDist, loadPos, loadRows, nearest, type Pos, type Row } from "@/lib/where";

/** 卡片展開後：離你最近的 3 間分店與距離（有定位才顯示；位置只在你的手機上計算） */
export default function NearestBranches({ slug, brand }: { slug: string; brand: string }) {
  const [pos, setPos] = useState<Pos | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState("");

  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setPos(loadPos());
    sync();
    window.addEventListener("br:pos", sync);
    // 卡片第一次展開時才下載分店資料（整頁共用一份），沒展開就不花流量
    const box = ref.current?.closest("details");
    const load = () => box?.open && loadRows().then(setRows).catch(() => setRows([]));
    load();
    box?.addEventListener("toggle", load);
    return () => {
      window.removeEventListener("br:pos", sync);
      box?.removeEventListener("toggle", load);
    };
  }, []);

  if (!rows) return <div ref={ref} hidden />;
  const mine = rows.filter((r) => r[0] === slug);
  if (!mine.some((r) => r[4] != null)) return <div ref={ref} hidden />; // 這個品牌還沒有分店座標

  if (!pos)
    return (
      <button
        ref={ref as unknown as React.RefObject<HTMLButtonElement>}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          setMsg("定位中…");
          askPos().then(() => setMsg("")).catch((err: Error) => setMsg(err.message));
        }}
        className="w-full rounded-2xl border border-dashed border-oat-300 px-3 py-2 text-left text-xs text-mute transition hover:border-accent"
      >
        📍 {msg || `用我的位置，看最近的${brand.split("／")[0]}分店`}
      </button>
    );

  const list = nearest(rows, slug, pos);
  return (
    <div ref={ref} className="rounded-2xl bg-oat-200/70 p-3">
      <p className="mb-1.5 text-xs font-semibold text-mute">📍 離你最近的分店</p>
      <ol className="space-y-1.5">
        {list.map(({ row, m }) => (
          <li key={row[7]} className="flex items-baseline justify-between gap-2 text-sm">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${brand.split("／")[0]} ${row[7]}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate underline decoration-oat-300 underline-offset-2"
            >
              {row[1]}
              <span className="text-xs text-mute">・{row[3]}</span>
            </a>
            <span className="shrink-0 font-semibold tabular-nums text-accent">
              {row[6] === 2 ? "約 " : ""}
              {fmtDist(m)}
            </span>
          </li>
        ))}
      </ol>
      {list.some(({ row }) => row[6] === 2) && <p className="mt-1.5 text-[11px] text-mute">「約」是依地址路段推算（© OpenStreetMap 貢獻者），以實際位置為準。</p>}
    </div>
  );
}
