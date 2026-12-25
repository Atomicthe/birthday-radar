"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { showConditions } from "@/lib/conditions";
import { daysBetween, fmt, TODO_KIND, type TodoItem } from "@/lib/birthday";
import { periodLabel, type Offer } from "@/lib/offers";
import { mapsUrl } from "./OfferCard";

const SHOWN = 4; // 每類先列幾件
const BRANDS = 5; // 每件先列幾個品牌

/** 點品牌名稱在原地展開：送什麼、要怎麼準備、條件；要看分店才另外去品牌頁 */
export function BrandPeek({ o, id }: { o: Offer; id: string }) {
  const link = "rounded-full border border-oat-300 bg-card px-3 py-1.5";
  return (
    <div id={id} className="space-y-2.5 rounded-2xl bg-oat-200/60 p-3 text-[13px] leading-relaxed">
      <p className="font-bold">{o.brand}</p>
      <ul className="space-y-1">
        {o.perks.map((p, i) => (
          <li key={`p${i}`} className="flex gap-1.5"><span aria-hidden>🎁</span><span className="min-w-0 [overflow-wrap:anywhere]"><b>{periodLabel(p)}</b>：{p.text}</span></li>
        ))}
        {(o.advance ?? []).map((a, i) => (
          <li key={`a${i}`} className="flex gap-1.5"><span aria-hidden>⏰</span><span className="min-w-0 [overflow-wrap:anywhere]"><b>先做</b>：{a.what}</span></li>
        ))}
        {showConditions(o.conditions).map((c, i) => (
          <li key={`c${i}`} className="flex gap-1.5 text-mute"><span aria-hidden>📌</span><span className="min-w-0 [overflow-wrap:anywhere]">{c}</span></li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {o.join && <a href={o.join.url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-accent px-3 py-1.5 font-medium text-on-accent">{o.join.label} ↗</a>}
        <a href={mapsUrl(o)} target="_blank" rel="noopener noreferrer" className={link}>📍 找電話・地圖 ↗</a>
        {o.website && <a href={o.website} target="_blank" rel="noopener noreferrer" className={link}>官網 ↗</a>}
        <Link href={`/brand/${o.slug}`} prefetch={false} className={link}>品牌頁・分店 →</Link>
      </div>
    </div>
  );
}

/** 一件要先做的事：打勾（會員、App 類）、名稱、期限、適用品牌 */
export function TodoRow({ t, today, onDone, done = false }: { t: TodoItem; today: Date; onDone: (t: TodoItem, on: boolean) => void; done?: boolean }) {
  const [all, setAll] = useState(false);
  const [peek, setPeek] = useState(""); // 展開中的品牌
  const uid = useId();
  const left = daysBetween(today, t.date);
  const single = t.offers.length === 1 ? t.offers[0] : null;
  const own = single && t.title === single.brand; // 標題就是品牌：下面不用再列一次
  const chips = own ? [] : all ? t.offers : t.offers.slice(0, BRANDS);
  const title = t.title || "先訂位";
  const toggle = (slug: string) => setPeek(peek === slug ? "" : slug);
  const opened = t.offers.find((o) => o.slug === peek);
  const brands = chips.length > 0 && (
    <span className="flex min-w-0 flex-wrap gap-1 text-xs font-normal">
      {chips.map((o) => (
        <button
          key={o.slug}
          type="button"
          onClick={() => toggle(o.slug)}
          aria-expanded={peek === o.slug}
          aria-controls={peek === o.slug ? uid : undefined}
          className={`rounded-full border px-2.5 py-1 text-left leading-4 transition ${peek === o.slug ? "border-accent bg-accent-50 font-medium text-accent" : "border-oat-300/70 hover:border-accent hover:text-accent"}`}
        >
          {o.brand} <span aria-hidden className={`inline-block text-[10px] transition-transform ${peek === o.slug ? "rotate-180" : ""}`}>▾</span>
        </button>
      ))}
      {!all && t.offers.length > BRANDS && (
        <button type="button" onClick={() => setAll(true)} aria-label={`+${t.offers.length - BRANDS} 個，看${title}全部 ${t.offers.length} 個品牌`} className="rounded-full px-2 py-0.5 leading-6 text-accent">
          +{t.offers.length - BRANDS} 個
        </button>
      )}
    </span>
  );
  return (
    <li className="flex items-start gap-2.5 py-2.5">
      {t.join && (
        <button
          type="button"
          onClick={() => onDone(t, !done)}
          aria-pressed={done}
          aria-label={`${title} ${done ? "取消已完成" : "標記為已完成"}`}
          className={`mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs transition ${done ? "border-leaf bg-leaf text-on-accent" : "border-oat-300 text-transparent hover:border-leaf"}`}
        >
          ✓
        </button>
      )}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          {/* 訂位類沒有標題，直接列餐廳 */}
          {t.title ? (
            <p className={`min-w-0 text-sm font-medium leading-6 ${done ? "text-mute line-through" : ""}`}>
              {own ? (
                <button type="button" onClick={() => toggle(single.slug)} aria-expanded={Boolean(opened)} aria-controls={opened ? uid : undefined} className={`text-left hover:text-accent ${opened ? "text-accent" : ""}`}>
                  {t.title} <span aria-hidden className={`inline-block text-[10px] text-mute transition-transform ${opened ? "rotate-180" : ""}`}>▾</span>
                </button>
              ) : (
                t.title
              )}
              {t.note && <span className="block text-[11px] font-normal leading-tight text-mute">{t.note}</span>}
            </p>
          ) : (
            brands
          )}
          <span className="flex shrink-0 items-center gap-1.5 text-[11px]">
            {!done && own && single.join && (
              <a href={single.join.url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-oat-300 px-2 py-0.5 text-accent">
                入會 ↗
              </a>
            )}
            {!done && (
              <span className={`rounded-lg px-2 py-0.5 font-medium tabular-nums ${left <= 3 ? "bg-warn-bg text-warn" : "bg-oat-200 text-mute"}`}>
                {left === 0 ? "今天" : left === 1 ? "明天" : `${fmt(t.date)} 前`}
              </span>
            )}
          </span>
        </div>
        {t.title && brands}
        {opened && <BrandPeek o={opened} id={uid} />}
      </div>
    </li>
  );
}

/** 要先做的事，依「要做什麼」分類：下載 App、加入會員、先訂位、有門檻的 */
export default function TodoGroups({ items, today, onDone }: { items: TodoItem[]; today: Date; onDone: (t: TodoItem, on: boolean) => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const kinds = (Object.keys(TODO_KIND) as (keyof typeof TODO_KIND)[]).filter((k) => items.some((t) => t.kind === k));
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {kinds.map((k) => {
        const list = items.filter((t) => t.kind === k);
        const shown = open.has(k) || list.length <= SHOWN + 1 ? list : list.slice(0, SHOWN); // 只多一件就直接列出來
        return (
          <section key={k} aria-label={TODO_KIND[k].label} className="rounded-2xl border border-oat-300/70 bg-card px-4 pb-1.5 pt-4">
            <header className="flex items-center gap-3 pb-2">
              <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-xl">{TODO_KIND[k].emoji}</span>
              <div className="min-w-0 flex-1">
                <h3 className="font-bold leading-tight">
                  {TODO_KIND[k].label}
                  <span className="ml-1.5 text-xs font-normal text-mute">{list.length} 件</span>
                </h3>
                <p className="text-xs text-mute">{TODO_KIND[k].hint}</p>
              </div>
            </header>
            <ul className="divide-y divide-oat-300/50 border-t border-oat-300/50">
              {shown.map((t) => (
                <TodoRow key={t.key} t={t} today={today} onDone={onDone} />
              ))}
            </ul>
            {list.length > shown.length && (
              <button type="button" onClick={() => setOpen((o) => new Set([...o, k]))} className="w-full border-t border-oat-300/50 py-2.5 text-xs font-medium text-accent">
                看其他 {list.length - shown.length} 件 ▾
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
