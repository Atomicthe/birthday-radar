"use client";

import { useId, useState } from "react";
import { daysBetween, fmt } from "@/lib/birthday";
import { CATEGORIES, type Offer } from "@/lib/offers";
import type { NowItem } from "@/lib/usable-now";
import { BrandPeek } from "./TodoGroups";

const STEP = 6;

function Row({ x, today }: { x: NowItem; today: Date }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const left = daysBetween(today, x.end);
  return (
    <li className="space-y-2 py-2.5">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={open ? id : undefined} className="flex w-full items-start gap-2.5 text-left">
        <span aria-hidden className="text-lg leading-6">{CATEGORIES[(x.o as Offer).category]?.emoji ?? "🎁"}</span>
        <span className="min-w-0 flex-1">
          <span className={`block text-sm font-medium leading-6 ${open ? "text-accent" : ""}`}>
            {x.o.brand} <span aria-hidden className={`inline-block text-[10px] text-mute transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
          </span>
          <span className="block text-xs leading-relaxed text-mute [overflow-wrap:anywhere]">{x.perk.text}</span>
        </span>
        <span className={`mt-0.5 shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-medium tabular-nums ${left <= 1 ? "bg-warn-bg text-warn" : "bg-oat-200 text-mute"}`}>
          {left === 0 ? "只到今天" : left === 1 ? "只到明天" : `到 ${fmt(x.end)}`}
        </span>
      </button>
      {open && <BrandPeek o={x.o} id={id} />}
    </li>
  );
}
function List({ list, today, label }: { list: NowItem[]; today: Date; label: string }) {
  const [n, setN] = useState(STEP);
  const shown = list.length <= n + 1 ? list : list.slice(0, n);
  return (
    <>
      <ul aria-label={label} className="divide-y divide-oat-300/50 border-t border-oat-300/50">
        {shown.map((x) => (
          <Row key={x.o.slug} x={x} today={today} />
        ))}
      </ul>
      {list.length > shown.length && (
        <button type="button" onClick={() => setN(n + 15)} className="w-full border-t border-oat-300/50 py-2.5 text-xs font-medium text-accent">
          再看 {Math.min(15, list.length - shown.length)} 家（還有 {list.length - shown.length} 家）▾
        </button>
      )}
    </>
  );
}

/** 生日前後、生日月：今天出門就能用的。快到期的排前面 */
export default function UsableNow({ direct, join, today }: { direct: NowItem[]; join: NowItem[]; today: Date }) {
  return (
    <section id="now" aria-label="現在就能用" className="scroll-mt-20 rounded-2xl border border-oat-300/70 bg-card px-4 pb-1.5 pt-4">
      <header className="flex items-center gap-3 pb-2">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-xl">🎉</span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold leading-tight">現在就能用<span className="ml-1.5 text-xs font-normal text-mute">{direct.length} 家</span></h2>
          <p className="text-xs text-mute">不用先加入會員，或你已經是會員。記得帶證件</p>
        </div>
      </header>
      {direct.length ? <List list={direct} today={today} label="現在就能用的優惠" /> : <p className="border-t border-oat-300/50 py-3 text-sm text-mute">今天沒有不用會員就能用的，下面這些加入會員就可以。</p>}
      {join.length > 0 && (
        <details className="border-t border-oat-300/50">
          <summary className="cursor-pointer py-3 text-sm">🪪 加入會員就能用的 {join.length} 家<span className="ml-1.5 text-xs text-mute">有些要隔天才發券</span></summary>
          <List list={join} today={today} label="加入會員就能用的優惠" />
        </details>
      )}
    </section>
  );
}
