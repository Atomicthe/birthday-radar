"use client";

import Link from "next/link";
import { useCallback } from "react";
import { useWhere } from "@/lib/prefs";
import { listCardSpec, splitEmoji } from "@/lib/share";
import RadiusBar from "./RadiusBar";
import ShareCard from "./ShareCard";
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

/** 捲到結果（等面板關好再捲） */
export const toResults = () => setTimeout(() => document.getElementById("results")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }), 30);

/**
 * 篩選條件：常用的直接放出來（手機兩欄、每格一樣寬），其他的收在「更多條件」面板，
 * 從下方滑出來、不推動頁面。面板裡每一組都可以多選，下面的按鈕馬上顯示會有幾家。
 * 面板裡選了什麼，會列在常用條件下面，點一下就取消（類別已經列在格子下面，不重複列）。
 */
export function QuickFilters({ items, picked = [], n, loading, open, onOpen, title = "更多條件", dirty = picked.length > 0, onClear, children }: { items: Quick[]; /** 面板裡目前選了哪些 */ picked?: { label: string; off: () => void }[]; n: number; loading?: boolean; open: boolean; onOpen: (on: boolean) => void; title?: string; /** 面板裡有沒有東西可以清 */ dirty?: boolean; onClear: () => void; /** 面板內容；沒有就不放「更多條件」 */ children?: React.ReactNode }) {
  const close = useCallback(() => onOpen(false), [onOpen]);
  return (
    <div className="space-y-2.5">
      <div data-tour="quick" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>:last-child:nth-child(odd)]:col-span-2">
        {items.map((x) => (
          <button key={x.key} type="button" aria-pressed={x.on} className={chip(x.on)} onClick={x.toggle}>
            {x.label}
          </button>
        ))}
        {children && (
          <button type="button" aria-haspopup="dialog" onClick={() => onOpen(true)} className={`rounded-full border border-dashed px-3 py-1.5 text-sm font-medium transition hover:border-accent ${picked.length ? "border-accent text-accent" : "border-oat-300 text-ink"}`}>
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
        <Sheet open={open} onClose={close} title={title}>
          <div className="space-y-5">
            <p className="-mt-2 text-xs text-mute">同一組可以選好幾個，符合其中一個就會列出來。</p>
            {children}
            <div className="sticky -bottom-5 -mx-5 flex gap-2 border-t border-oat-300/70 bg-oat px-5 pb-5 pt-3 text-sm">
              {dirty && (
                <button type="button" onClick={onClear} className="rounded-full border border-oat-300 px-4 py-2.5 text-mute">
                  清除
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  close();
                  toResults();
                }}
                className="flex-1 rounded-full bg-accent px-4 py-2.5 font-semibold text-on-accent"
              >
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

/** 把篩選後的清單傳給朋友（有挑條件才出現，放在清單最後面）；打開連結就是同一組條件 */
export function ShareList(p: Omit<Parameters<typeof listCardSpec>[0], "labels"> & { labels: (string | false)[] }) {
  return (
    <div className="flex justify-center pt-1">
      <ShareCard spec={listCardSpec({ ...p, labels: [...new Set(p.labels.filter((x): x is string => Boolean(x)).map((x) => splitEmoji(x).text))] })} label="📤 把這份清單傳給朋友" mode="text" className="rounded-full border border-oat-300 bg-card px-4 py-2.5 text-sm font-medium transition hover:border-accent" />
    </div>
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

/**
 * 類別格子，可以多選（火鍋＋日式）。手機：最熱門的 7 類＋「全部類別」（打開條件面板）；電腦：全部列出。
 * 點了不會自動捲走，才能接著選下一類；選了什麼、有幾家固定顯示在格子下面。
 */
export function CatTiles({ items, selected, onToggle, onClear, onAll, n, loading }: { items: CatItem[]; selected: string[]; onToggle: (key: string) => void; onClear: () => void; onAll: () => void; /** 目前全部條件下有幾家 */ n: number; loading?: boolean }) {
  const top = new Set([...items].sort((a, b) => Number(b.pin ?? false) - Number(a.pin ?? false) || b.total - a.total).slice(0, 7).map((c) => c.key));
  const picked = selected.flatMap((k) => items.filter((c) => c.key === k));
  return (
    <section aria-label="依類別找" className="space-y-2">
      <div data-tour="cats" className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
        {items.map((c) => {
          const on = selected.includes(c.key);
          return (
            // 是連結（搜尋引擎與沒有 JavaScript 時也能用），點了在這頁直接篩選
            <Link
              key={c.key}
              href={c.href}
              prefetch={false}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return; // 另開分頁
                e.preventDefault();
                onToggle(c.key);
              }}
              aria-current={on || undefined}
              className={`tilt relative flex-col items-center gap-1 rounded-2xl border px-1 py-3 text-center text-[13px] transition hover:-translate-y-0.5 ${top.has(c.key) ? "flex" : "hidden sm:flex"} ${on ? "border-accent bg-accent-50 ring-1 ring-accent" : "border-oat-300/70 bg-card hover:border-accent"}`}
            >
              {on && (
                <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[10px] font-bold text-on-accent">
                  <span aria-hidden>✓</span>
                  <span className="sr-only">已選</span>
                </span>
              )}
              <span className={`tilt-emoji text-2xl ${c.n ? "" : "opacity-40 grayscale"}`}>{c.emoji}</span>
              <span className={`font-medium leading-tight ${c.n ? "" : "text-mute"}`}>{c.label}</span>
              <span className="text-[11px] text-mute">{c.n} 家</span>
            </Link>
          );
        })}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onAll}
          className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-oat-300 bg-card px-1 py-3 text-center text-[13px] transition hover:border-accent sm:hidden"
        >
          <span className="text-2xl">🗂️</span>
          <span className="font-medium leading-tight">全部類別</span>
          <span className="text-[11px] text-mute">{items.length} 類</span>
        </button>
      </div>
      {/* 固定一行高：選了類別，下面的東西不會被推來推去。選 1～2 類列名稱，再多就寫「已選 N 類」（格子上都有打勾） */}
      <div data-cat-bar className="flex h-9 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-mute">
        {picked.length ? (
          <>
            {picked.length < 3 ? (
              picked.map((c) => (
                <button key={c.key} type="button" onClick={() => onToggle(c.key)} aria-label={`${c.label} 取消`} className="flex min-w-0 items-center gap-1 rounded-full bg-accent-50 px-2.5 py-1.5 font-medium text-accent">
                  <span className="truncate">{c.emoji} {c.label}</span> <span aria-hidden>✕</span>
                </button>
              ))
            ) : (
              <button type="button" aria-haspopup="dialog" onClick={onAll} aria-label={`已選 ${picked.length} 類：${picked.map((c) => c.label).join("、")}，點開修改`} className="min-w-0 truncate rounded-full bg-accent-50 px-2.5 py-1.5 font-medium text-accent">
                已選 {picked.length} 類 <span aria-hidden>{picked.map((c) => c.emoji).join("")}</span>
              </button>
            )}
            {picked.length > 1 && (
              <button type="button" onClick={onClear} className="shrink-0 px-1 py-1.5 underline">
                全部取消
              </button>
            )}
            <button type="button" onClick={toResults} className="ml-auto shrink-0 rounded-full bg-accent px-3 py-1.5 font-semibold text-on-accent">
              {loading ? "看結果 ↓" : `看 ${n} 家 ↓`}
            </button>
          </>
        ) : (
          <p className="truncate">☝️ 可以一次選好幾類，例如火鍋＋日式</p>
        )}
      </div>
    </section>
  );
}

/** 條件面板裡的類別（可多選）：跟格子是同一份選擇 */
export function CatChips({ items, selected, onToggle }: { items: CatItem[]; selected: string[]; onToggle: (key: string) => void }) {
  return (
    <>
      {[...new Set(items.map((c) => c.group))].map((g) => (
        <Row key={g} label={g}>
          {items
            .filter((c) => c.group === g)
            .map((c) => {
              const on = selected.includes(c.key);
              return (
                <button key={c.key} type="button" aria-pressed={on} onClick={() => onToggle(c.key)} className={`${chip(on)} ${c.n || on ? "" : "border-dashed [&]:text-mute"}`}>
                  {c.emoji} {c.label} <span className={on ? "" : "text-mute"}>{c.n}</span>
                </button>
              );
            })}
        </Row>
      ))}
    </>
  );
}
