"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

/** 距離可以停的位置（公里）：近的分得細、遠的分得粗；0＝不限距離，放在最右邊 */
export const RADII = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, 0];
export const kmLabel = (r: number) => (r ? `${r} 公里內` : "不限距離");

/** 拉桿目前的位置（0～1），給 .rng 畫已選的那一段 */
export const rangeFill = (p: number) => ({ "--p": Math.min(1, Math.max(0, p)) }) as CSSProperties;

/**
 * 距離拉桿：拉的時候數字馬上變，停下來才真的篩選（wait 毫秒）。
 * 下面的刻度也可以直接點；鍵盤左右鍵一次一格。
 */
export default function RadiusBar({ value, onChange, stops = RADII, ticks = [1, 5, 10, 20, 0], note, wait = 120 }: { value: number; onChange: (r: number) => void; stops?: number[]; ticks?: number[]; /** 右邊的補充，例如目前有幾家 */ note?: string; wait?: number }) {
  const [drag, setDrag] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 等待期間別的條件可能也改了，送出時用最新的 onChange
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  // 網址帶進來的距離不一定剛好有這一格：用最接近的
  const far = (r: number) => r || Infinity;
  const exact = stops.indexOf(value);
  const at = exact >= 0 ? exact : Math.max(0, stops.findIndex((r) => far(r) >= far(value)));
  const i = drag ?? at;
  const last = stops.length - 1;
  const move = (n: number) => {
    setDrag(n);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      latest.current(stops[n]);
      setDrag(null);
    }, wait);
  };

  return (
    <div className="rounded-2xl border border-oat-300/70 bg-card px-4 pb-2 pt-3">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-mute">距離</span>
        <span>
          <b className="text-base tabular-nums text-accent">{kmLabel(stops[i])}</b>
          {note && <span className="ml-1.5 text-xs text-mute">{note}</span>}
        </span>
      </div>
      <input type="range" min={0} max={last} step={1} value={i} onChange={(e) => move(Number(e.target.value))} aria-label="距離" aria-valuetext={kmLabel(stops[i])} className="rng" style={rangeFill(i / last)} />
      <div className="relative h-7 text-[11px]">
        {ticks
          .filter((r) => stops.includes(r))
          .map((r) => (
            <button key={r} type="button" onClick={() => move(stops.indexOf(r))} aria-label={r ? `${r} 公里內` : "不限距離"} className={`rng-tick ${stops[i] === r ? "font-bold text-accent" : "text-mute"}`} style={rangeFill(stops.indexOf(r) / last)}>
              {r || "不限"}
            </button>
          ))}
      </div>
    </div>
  );
}
