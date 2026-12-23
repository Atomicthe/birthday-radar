"use client";

import Link from "next/link";
import { useState } from "react";
import { useWhere } from "@/lib/prefs";
import WhereBar, { Sheet } from "./WhereSheet";

/** 首頁「有壽星」和「沒有壽星」共用的版面零件：兩邊用同一份，改一處兩邊一起變 */

export const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card text-ink hover:bg-oat-200"}`;
export const RADII = [1, 3, 5, 10, 20, 50, 0];

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-mute">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** 較少用的條件收起來 */
export function MoreBox({ label, open, children }: { label: string; open: boolean; children: React.ReactNode }) {
  return (
    <details open={open || undefined} className="group space-y-4">
      <summary className="cursor-pointer list-none text-sm font-medium text-accent">
        <span className="group-open:hidden">＋ 更多條件（{label}）</span>
        <span className="hidden group-open:inline">－ 收起條件</span>
      </summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}

/** 地點＋距離 */
export function WhereBlock({ radius, onRadius, hint }: { radius: number; onRadius: (r: number) => void; hint?: string }) {
  const w = useWhere();
  return (
    <>
      <WhereBar {...(hint && { hint })} />
      {w.pos && (
        <Row label="距離">
          {RADII.map((r) => (
            <button key={r} type="button" className={chip(radius === r)} onClick={() => onRadius(r)}>
              {r ? `${r} 公里內` : "不限距離"}
            </button>
          ))}
        </Row>
      )}
    </>
  );
}

export type CatItem = {
  key: string;
  emoji: string;
  label: string;
  /** 目前條件下有幾家 */
  n: number;
  /** 不看條件總共幾家：手機先放最多的 7 類，換條件時格子才不會跳來跳去 */
  total: number;
  group: string;
  href: string;
};

/** 類別格子。手機：最熱門的 7 類＋「全部類別」（打開下方面板，不用左右滑）；電腦：全部列出 */
export function CatTiles({ items, selected, onPick }: { items: CatItem[]; selected: string; onPick: (key: string) => void }) {
  const [sheet, setSheet] = useState(false);
  const top = new Set([...items].sort((a, b) => b.total - a.total).slice(0, 7).map((c) => c.key));
  if (selected) top.add(selected);
  const pick = (key: string) => {
    onPick(key);
    setSheet(false);
    if (key) setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
  };
  const tile = (c: CatItem, mobileHidden: boolean) => (
    // 是連結（搜尋引擎與沒有 JavaScript 時也能用），點了在這頁直接篩選
    <Link
      key={c.key}
      href={c.href}
      prefetch={false}
      onClick={(e) => {
        e.preventDefault();
        pick(selected === c.key ? "" : c.key);
      }}
      aria-current={selected === c.key || undefined}
      className={`tilt flex-col items-center gap-1 rounded-2xl border px-1 py-3 text-center text-[13px] transition hover:-translate-y-0.5 ${mobileHidden ? "hidden sm:flex" : "flex"} ${selected === c.key ? "border-accent bg-accent-50" : "border-oat-300/70 bg-card hover:border-accent"}`}
    >
      <span className="tilt-emoji text-2xl">{c.emoji}</span>
      <span className="font-medium leading-tight">{c.label}</span>
      <span className="text-[11px] text-mute">{c.n} 家</span>
    </Link>
  );
  return (
    <section aria-label="依類別找" className="space-y-2">
      <div data-tour="cats" className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
        {items.map((c) => tile(c, !top.has(c.key)))}
        <button
          type="button"
          onClick={() => setSheet(true)}
          className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-oat-300 bg-card px-1 py-3 text-center text-[13px] transition hover:border-accent sm:hidden"
        >
          <span className="text-2xl">🗂️</span>
          <span className="font-medium leading-tight">全部類別</span>
          <span className="text-[11px] text-mute">{items.length} 類</span>
        </button>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="全部類別">
        <div className="space-y-4">
          {[...new Set(items.map((c) => c.group))].map((g) => (
            <div key={g} className="space-y-2">
              <p className="text-xs font-semibold text-mute">{g}</p>
              <div className="grid grid-cols-4 gap-2">{items.filter((c) => c.group === g).map((c) => tile(c, false))}</div>
            </div>
          ))}
          {selected && (
            <button type="button" onClick={() => pick("")} className="w-full rounded-2xl border border-oat-300 py-2.5 text-sm text-mute">
              不限類別
            </button>
          )}
        </div>
      </Sheet>
    </section>
  );
}
