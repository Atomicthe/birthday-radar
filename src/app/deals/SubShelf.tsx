"use client";

import { useMemo } from "react";
import { GROUPS, type GroupKey, type MarketItem } from "@/lib/market";
import { subOf, subsOf } from "@/lib/shelf";

type Item = Pick<MarketItem, "n" | "c">;
/**
 * 大分類點開後再細分：冷凍 → 水餃、火鍋料、冰淇淋…
 * 有哪些、怎麼排看整檔（all），數字看目前條件下剩幾項（pool），改條件時按鈕才不會跳位置。
 */
export default function SubShelf({ all, pool, g, sub, onPick }: { all: Item[]; pool: Item[]; g: GroupKey; sub: string; onPick: (k: string) => void }) {
  const subs = useMemo(() => subsOf(all, g), [all, g]);
  const left = useMemo(() => pool.filter((i) => i.c === g).reduce((m, i) => m.set(subOf(i), (m.get(subOf(i)) ?? 0) + 1), new Map<string, number>()), [pool, g]);
  if (subs.length < 2) return null;
  const total = [...left.values()].reduce((a, b) => a + b, 0);
  const cls = (on: boolean, n: number) =>
    `whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs transition ${on ? "border-accent bg-accent font-semibold text-on-accent" : `border-oat-300 bg-card hover:border-accent ${n ? "" : "opacity-45"}`}`;
  return (
    <div data-sub role="group" aria-label={`${GROUPS[g].label}再細分`} className="space-y-2 rounded-2xl border border-accent/40 bg-card p-2.5">
      <p className="text-xs font-semibold text-mute">
        {GROUPS[g].emoji} {GROUPS[g].label}裡有 {subs.length} 種，想找哪一種？
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={!sub} onClick={() => onPick("")} className={cls(!sub, total)}>
          全部 {total}
        </button>
        {subs.map((s) => {
          const n = left.get(s.key) ?? 0;
          return (
            <button key={s.key} type="button" aria-pressed={sub === s.key} onClick={() => onPick(sub === s.key ? "" : s.key)} className={cls(sub === s.key, n)}>
              <span aria-hidden>{s.emoji}</span> {s.label} <span className={sub === s.key ? "" : "text-mute"}>{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
