"use client";

import Link from "next/link";
import { between, isOpen, type Festival } from "@/lib/festivals";
import { dowOf, useDay } from "@/lib/use-day";

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 接下來的節慶：開著的可以點進去，還沒開的寫哪天開 */
export default function FestivalList({ list, open, day: serverDay, skip }: { list: Festival[]; /** 優惠夠多、可以點進去的 */ open: string[]; day: string; skip?: string }) {
  const day = useDay(serverDay);
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {list
        .filter((f) => f.to >= day && f.id !== skip)
        .map((f) => {
          const on = isOpen(f, day) && open.includes(f.id);
          const left = between(day, f.day);
          const body = (
            <>
              <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-2xl" style={{ backgroundImage: `linear-gradient(135deg, ${f.tone[0]}, ${f.tone[1]})` }}>{f.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{f.name}</span>
                <span className="block text-xs leading-relaxed text-mute">
                  {f.day.slice(0, 4)}/{md(f.day)}（{"日一二三四五六"[dowOf(f.day)]}）{f.off ? `・連放 ${f.off.days} 天` : ""}
                </span>
              </span>
              <span className={`shrink-0 text-right text-xs ${on ? "font-semibold text-accent" : "text-mute"}`}>{on ? "看優惠 →" : left > 0 ? <>還有 {left} 天<br />{f.open > day ? `${md(f.open)} 開張` : "整理中"}</> : "整理中"}</span>
            </>
          );
          const box = "flex items-center gap-3 rounded-3xl border border-oat-300/70 bg-card p-3";
          return <li key={f.id}>{on ? <Link href={`/festival/${f.id}`} className={`${box} transition hover:border-accent`}>{body}</Link> : <div className={box}>{body}</div>}</li>;
        })}
    </ul>
  );
}
