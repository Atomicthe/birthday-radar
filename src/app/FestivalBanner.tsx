"use client";

import Link from "next/link";
import { between, isOpen, phaseOf, type ZoneCard } from "@/lib/festivals";
import { useDay } from "@/lib/use-day";

/** 首頁的節慶橫幅：專區開著才出現，過完自己消失（用讀者的日期判斷，不用重新產生頁面） */
export default function FestivalBanner({ cards, day: serverDay }: { cards: ZoneCard[]; day: string }) {
  const day = useDay(serverDay);
  // 快到的、正在過的先放；最多兩個，免得把首頁往下推
  const open = cards.filter((c) => isOpen(c.f, day)).sort((a, b) => Math.max(0, between(day, a.f.from)) - Math.max(0, between(day, b.f.from))).slice(0, 2);
  if (!open.length) return null;
  return (
    <section aria-label="節慶專區" className="grid gap-2 sm:auto-cols-fr sm:grid-flow-col">
      {open.map(({ f, n, byDay }) => {
        const now = byDay[day] ?? 0;
        return (
          <Link key={f.id} href={`/festival/${f.id}`} className="group relative flex items-center gap-3 overflow-hidden rounded-3xl px-4 py-3 text-white transition hover:shadow-lg" style={{ backgroundImage: `linear-gradient(120deg, ${f.tone[0]}, ${f.tone[1]})` }}>
            <span aria-hidden className="absolute right-12 -top-4 rotate-12 text-6xl opacity-20 transition group-hover:scale-110">{f.deco[1]}</span>
            <span aria-hidden className="text-3xl">{f.emoji}</span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-base font-bold leading-snug">
                {f.name}專區 <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">{phaseOf(f, day)}</span>
              </span>
              <span className="block text-xs leading-relaxed text-white/90">
                <span className="inline-block">{n} 則節慶優惠{now >= 5 && "，"}</span>
                {now >= 5 && <span className="inline-block">今天 {now} 則能用</span>}
              </span>
            </span>
            <span aria-hidden className="relative shrink-0 text-sm font-semibold">看 →</span>
          </Link>
        );
      })}
    </section>
  );
}
