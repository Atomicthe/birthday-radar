"use client";

import { useState } from "react";
import { photoSite } from "@/lib/article-photo";
import type { FestPhoto } from "@/lib/festival-photos";
import Photo, { EmojiTile } from "../news/Photo";

const WEEK = "日一二三四五六";
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** 電腦版先放幾張（手機是左右滑，全部都在） */
const FIRST = 6;

function when(p: FestPhoto, day: string): string {
  if (p.days?.length) return `每週${p.days.map((x) => WEEK[x]).join("、")}${p.until ? `，到 ${md(p.until)}` : ""}`;
  if (!p.until) return "期間看官網";
  return p.from && p.from > day ? (p.from === p.until ? `只有 ${md(p.from)}` : `${md(p.from)}～${md(p.until)}`) : `到 ${md(p.until)}`;
}

function Poster({ p, day, tone, emoji, eager, hide }: { p: FestPhoto; day: string; tone: [string, string]; emoji: string; eager: boolean; hide: boolean }) {
  const [ok, setOk] = useState(true);
  return (
    <li className={`w-[78%] max-w-[300px] shrink-0 snap-start overflow-hidden rounded-3xl border border-oat-300/70 bg-card sm:w-auto sm:max-w-none ${hide ? "sm:hidden" : ""}`}>
      <a href={p.page} target="_blank" rel="noopener noreferrer" className="flex h-full flex-col transition hover:opacity-95" aria-label={`${p.brand}：${p.say ?? "節慶活動"}（開啟官網）`}>
        <Photo img={p} box={1.6} eager={eager} onBad={() => setOk(false)}>
          <EmojiTile emoji={emoji} tone={tone} />
        </Photo>
        <span className="flex flex-1 flex-col gap-1 p-3">
          <span className="text-xs font-semibold text-accent">{p.brand}</span>
          <span className="text-pretty text-sm font-bold leading-snug">{p.say ?? "官網的節慶活動"}</span>
          <span className="mt-auto pt-0.5 text-[11px] leading-relaxed text-mute">
            <span className="inline-block">📅 {when(p, day)}・</span>
            <span className="inline-block">
              {ok ? `${p.dish ? "商品示意圖，" : ""}圖片來源：` : "活動頁："}
              <span className="underline">{photoSite(p)}官網</span>
            </span>
          </span>
        </span>
      </a>
    </li>
  );
}

/** 官網海報：手機左右滑、電腦排三欄。整張可以點，連回官網的活動頁；圖壞了就是節慶色的 emoji */
export default function Posters({ list, day, tone, emoji }: { list: FestPhoto[]; day: string; tone: [string, string]; emoji: string }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return (
    <section className="space-y-2.5" data-posters>
      <h2 className="text-lg font-bold">
        📸 官網海報 <span className="text-sm font-normal text-mute">{list.length} 張</span>
      </h2>
      <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        {list.map((p, i) => (
          <Poster key={p.url} p={p} day={day} tone={tone} emoji={emoji} eager={i < 2} hide={i >= FIRST && !all} />
        ))}
      </ul>
      {list.length > FIRST && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="hidden w-full rounded-full border border-oat-300 bg-card px-4 py-2 text-sm transition hover:border-accent sm:block">
          {all ? "收起來" : `看全部 ${list.length} 張`}
        </button>
      )}
    </section>
  );
}
