"use client";

import { useEffect, useRef, useState } from "react";
import { askPos, fmtDist, loadPos, loadRows, nearest, type Pos, type Row } from "@/lib/where";

/** 卡片展開後：離你最近的 3 間分店與距離（有定位才顯示；位置只在你的手機上計算） */
export default function NearestBranches({ slug, brand, sweet = false, onCake, cakeAt }: { slug: string; brand: string; /** 甜點蛋糕店：改成找附近餐廳 */ sweet?: boolean; /** 餐廳：在卡片裡展開這間分店附近的蛋糕 */ onCake?: (r: Row) => void; cakeAt?: Row | null }) {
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
    const load = () => box?.open && loadRows().then(setRows).catch(() => {}); // 載不到就先不顯示，下次展開再試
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
          <li key={`${row[4]},${row[5]}`} className="flex items-baseline justify-between gap-2 text-sm">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${brand.split("／")[0]} ${row[7]}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate underline decoration-oat-300 underline-offset-2"
            >
              {row[1]}
              <span className="text-xs text-mute">・{row[3]}</span>
            </a>
            <span className="flex shrink-0 items-baseline gap-2">
              {onCake ? (
                <button type="button" onClick={() => onCake(row)} aria-pressed={cakeAt === row} aria-label={`${row[1]}附近蛋糕`} className={`rounded-full px-2 py-0.5 text-[11px] transition ${cakeAt === row ? "bg-accent text-on-accent" : "bg-card text-mute hover:text-accent"}`}>
                  🎂 附近蛋糕
                </button>
              ) : sweet ? (
                <a href={`/near?lat=${row[4]}&lon=${row[5]}&from=${encodeURIComponent(row[1])}`} className="rounded-full bg-card px-2 py-0.5 text-[11px] text-mute hover:text-accent">
                  🍽️ 附近餐廳
                </a>
              ) : null}
              <span className="font-semibold tabular-nums text-accent">
                {row[6] >= 2 ? "約 " : ""}
                {fmtDist(m)}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {list.some(({ row }) => row[6] >= 2) && <p className="mt-1.5 text-[11px] text-mute">「約」是依地址推算或取自開放地圖（© OpenStreetMap 貢獻者），以實際位置為準。</p>}
    </div>
  );
}
