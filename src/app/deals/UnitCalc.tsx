"use client";

import { useState } from "react";
import { calcUnit, type Pack } from "@/lib/unit-calc";
import { chip } from "../FilterParts";

const UNITS = ["ml", "g", "抽", "片", "入"] as const;
const EMPTY = { price: "", size: "", count: "" };
type Row = typeof EMPTY;
const num = (s: string) => Number(s.replace(/,/g, "")) || 0;
const toPack = (r: Row): Pack => ({ price: num(r.price), size: num(r.size), count: num(r.count) || 1 });

/** 單價計算機：在店裡看到兩種包裝，打價錢和容量就知道哪個划算。全部在手機上算，不用網路 */
export default function UnitCalc() {
  const [unit, setUnit] = useState<(typeof UNITS)[number]>("ml");
  const [rows, setRows] = useState<Row[]>([EMPTY, EMPTY]);
  const put = (x: number, p: Partial<Row>) => setRows(rows.map((r, i) => (i === x ? { ...r, ...p } : r)));
  const r = calcUnit(rows.map(toPack), unit);
  const field = (x: number, k: keyof Row, label: string, ph: string) => (
    <label className="min-w-0 text-[11px] text-mute">
      {label}
      <input value={rows[x][k]} onChange={(e) => put(x, { [k]: e.target.value.replace(/[^\d.,]/g, "").slice(0, 8) })} inputMode="decimal" autoComplete="off" placeholder={ph} className="mt-0.5 w-full min-w-0 rounded-xl border border-oat-300 bg-card px-2.5 py-2 text-base text-ink outline-none focus:border-accent" />
    </label>
  );
  return (
    <details className="expand group rounded-3xl border border-oat-300/70 bg-card">
      <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-semibold">
        <span>🧮 單價計算機<span className="ml-2 text-xs font-normal text-mute">在店裡比兩種包裝</span></span>
        <span className="chev text-xs text-mute transition-transform duration-300">▾</span>
      </summary>
      <div className="space-y-3 border-t border-oat-300/60 p-4">
        <div role="group" aria-label="單位" className="flex flex-wrap gap-1.5">
          {UNITS.map((u) => <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)} className={chip(unit === u)}>{u === "ml" ? "毫升" : u === "g" ? "公克" : u}</button>)}
        </div>
        {rows.map((_, x) => {
          const best = r?.best === x;
          return (
            <fieldset key={x} className={`rounded-2xl border p-3 transition ${best ? "border-accent bg-accent-50" : "border-oat-300/70"}`}>
              <legend className="px-1 text-xs font-semibold">{"ABC"[x]}{best && <span className="ml-1 text-accent">🏆 比較划算</span>}</legend>
              <div className="grid grid-cols-3 gap-2">
                {field(x, "price", "總價（元）", x ? "例 169" : "例 99")}
                {field(x, "size", `每份多少${unit === "ml" ? "毫升" : unit === "g" ? "公克" : unit}`, x ? "1857" : "936")}
                {field(x, "count", "幾份", "1")}
              </div>
              <p className="mt-2 min-h-4 text-xs tabular-nums">{r?.text[x] ?? <span className="text-mute">填價錢和容量</span>}</p>
            </fieldset>
          );
        })}
        <p role="status" className="min-h-5 text-sm font-semibold">{r?.say}</p>
        <div className="flex flex-wrap gap-2 text-xs">
          {rows.length < 3 && <button type="button" onClick={() => setRows([...rows, EMPTY])} className="rounded-full border border-oat-300 bg-card px-3 py-1.5">＋ 再比一個</button>}
          <button type="button" onClick={() => setRows([EMPTY, EMPTY])} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-mute">重新填</button>
        </div>
      </div>
    </details>
  );
}
