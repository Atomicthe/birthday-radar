"use client";

import Link from "next/link";
import { useState } from "react";
import { useWhere } from "@/lib/prefs";
import RadiusBar from "./RadiusBar";
import WhereBar, { Sheet } from "./WhereSheet";

/** 首頁「有壽星」和「沒有壽星」共用的版面零件：兩邊用同一份，改一處兩邊一起變 */

export const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card text-ink hover:bg-oat-200"}`;

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-mute">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export type Quick = { key: string; label: string; on: boolean; toggle: () => void };

/**
 * 篩選條件：常用的直接放出來（手機兩欄、每格一樣寬），其他的收在「更多條件」面板，
 * 從下方滑出來、不推動頁面。同一個條件只會出現在一個地方。
 * 面板裡選了什麼，會列在常用條件下面，點一下就取消。
 */
export function QuickFilters({ items, picked = [], n, loading, children }: { items: Quick[]; /** 面板裡目前選了哪些 */ picked?: { label: string; off: () => void }[]; n: number; loading?: boolean; /** 面板內容；沒有就不放「更多條件」 */ children?: React.ReactNode }) {
  const [sheet, setSheet] = useState(false);
  const close = () => setSheet(false);
  const show = () => {
    close();
    setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
  };
  return (
    <div className="space-y-2.5">
      <div data-tour="quick" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>:last-child:nth-child(odd)]:col-span-2">
        {items.map((x) => (
          <button key={x.key} type="button" aria-pressed={x.on} className={chip(x.on)} onClick={x.toggle}>
            {x.label}
          </button>
        ))}
        {children && (
          <button type="button" aria-haspopup="dialog" onClick={() => setSheet(true)} className={`rounded-full border border-dashed px-3 py-1.5 text-sm font-medium transition hover:border-accent ${picked.length ? "border-accent text-accent" : "border-oat-300 text-ink"}`}>
            ＋ 更多條件{picked.length ? `（已選 ${picked.length}）` : ""}
          </button>
        )}
      </div>
      {picked.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-mute">
          已選
          {picked.map((x) => (
            <button key={x.label} type="button" onClick={x.off} aria-label={`${x.label} 取消`} className="rounded-full bg-accent-50 px-2.5 py-1 font-medium text-accent">
              {x.label} <span aria-hidden>✕</span>
            </button>
          ))}
        </p>
      )}
      {children && (
        <Sheet open={sheet} onClose={close} title="更多條件">
          <div className="space-y-5">
            {children}
            <div className="sticky bottom-0 -mx-5 flex gap-2 border-t border-oat-300/70 bg-oat px-5 py-3 text-sm">
              {picked.length > 0 && (
                <button type="button" onClick={() => picked.forEach((x) => x.off())} className="rounded-full border border-oat-300 px-4 py-2.5 text-mute">
                  清除
                </button>
              )}
              <button type="button" onClick={show} className="flex-1 rounded-full bg-accent px-4 py-2.5 font-semibold text-on-accent">
                {loading ? "看結果" : `看 ${n} 個品牌`}
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** 地點＋距離 */
export function WhereBlock({ radius, onRadius, hint, note }: { radius: number; onRadius: (r: number) => void; hint?: string; note?: string }) {
  const w = useWhere();
  return (
    <>
      <WhereBar {...(hint && { hint })} />
      {w.pos && (
        <RadiusBar value={radius} onChange={onRadius} note={note} />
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
  /** 家數少但大家常找（超市）：手機也一定放外面 */
  pin?: boolean;
};

/** 類別格子。手機：最熱門的 7 類＋「全部類別」（打開下方面板，不用左右滑）；電腦：全部列出 */
export function CatTiles({ items, selected, onPick }: { items: CatItem[]; selected: string; onPick: (key: string) => void }) {
  const [sheet, setSheet] = useState(false);
  const top = new Set([...items].sort((a, b) => Number(b.pin ?? false) - Number(a.pin ?? false) || b.total - a.total).slice(0, 7).map((c) => c.key));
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
      <span className={`tilt-emoji text-2xl ${c.n ? "" : "opacity-40 grayscale"}`}>{c.emoji}</span>
      <span className={`font-medium leading-tight ${c.n ? "" : "text-mute"}`}>{c.label}</span>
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
