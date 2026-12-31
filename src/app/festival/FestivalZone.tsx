"use client";

import Link from "next/link";
import { useState } from "react";
import { photoSite } from "@/lib/article-photo";
import { DEAL_KIND, isLive } from "@/lib/deals";
import { GROUPS, isOpen, onlyThatDay, phaseOf, rowsOf, tooLate, type BrandRow, type Group, type Zone, type ZoneDeal } from "@/lib/festivals";
import { photoOfBrand, photoOn, postersOf, QUICK, type FestHero, type FestPhoto, type Quick } from "@/lib/festival-photos";
import { festivalCardSpec } from "@/lib/share";
import { dowOf, useDay } from "@/lib/use-day";
import { chip } from "../FilterParts";
import Photo, { EmojiTile } from "../news/Photo";
import ShareCard from "../ShareCard";
import Posters from "./Posters";

const WEEK = "日一二三四五六";
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** 一類先放幾家、一家先放幾則 */
const BRANDS = 6;
const LINES = 3;

function when(d: ZoneDeal, day: string): string {
  if (onlyThatDay(d)) return `只有 ${md(d.from!)}`;
  if (d.guess || !d.until) return d.from && d.from > day ? `${md(d.from)} 開始` : `原文沒寫到哪天（${md(d.src.date)} 的報導）`;
  return d.from && d.from > day ? `${md(d.from)}～${md(d.until)}` : `到 ${md(d.until)}`;
}

function Line({ d, on, day }: { d: ZoneDeal; on?: string; day: string }) {
  const late = tooLate(d, on, day);
  return (
    <li className={`min-w-0 break-words rounded-2xl px-3 py-2 [overflow-wrap:anywhere] ${late ? "bg-oat-200/60 opacity-80" : "bg-accent-50"}`}>
      <p className="text-sm">
        {DEAL_KIND[d.kind].emoji} <b>{d.text}</b>
      </p>
      <p className="text-[11px] leading-relaxed text-mute">
        <span className={onlyThatDay(d) ? "font-semibold text-accent" : ""}>📅 {when(d, day)}</span>
        {d.days?.length ? `・限星期${d.days.map((x) => WEEK[x]).join("、")}` : ""}
        {late ? <b className="text-warn">・要提前 {d.ahead} 天訂，已經來不及</b> : d.book ? <b className="text-warn">・☎️ 要先訂{d.ahead ? `（提前 ${d.ahead} 天）` : ""}</b> : ""}
        {d.conditions && !d.text.includes(d.conditions) ? `・${d.conditions}` : ""}・
        <a href={d.src.url} target="_blank" rel="noopener noreferrer" className="underline">
          {d.src.site.replace(/^www\./, "")}
        </a>
      </p>
    </li>
  );
}

function Brand({ r, on, day, photo, emoji }: { r: BrandRow; on?: string; day: string; /** 官網活動圖；沒有就用類別的 emoji */ photo?: FestPhoto; emoji: string }) {
  const [all, setAll] = useState(false);
  const [pic, setPic] = useState(true);
  const rest = r.deals.length - LINES;
  return (
    <li className="min-w-0 space-y-2 rounded-3xl border border-oat-300/70 bg-card p-3">
      <div className="flex items-center gap-3">
        <Photo img={photo} box={1} crop onBad={() => setPic(false)} className="w-14 shrink-0 rounded-2xl">
          <EmojiTile emoji={emoji} small />
        </Photo>
        <div className="min-w-0 flex-1 space-y-0.5">
          <h3 className="font-bold leading-snug">{r.slug ? <Link href={`/brand/${r.slug}`} prefetch={false} className="hover:text-accent">{r.name}</Link> : r.name}</h3>
          <p className="flex flex-wrap gap-x-2 text-[11px] leading-relaxed text-mute">
            <span>{r.deals.length} 則優惠</span>
            {photo && pic && (
              <a href={photo.page} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap underline">
                {photo.dish ? "示意圖" : "圖"}：{photoSite(photo)}官網
              </a>
            )}
          </p>
        </div>
        {r.slug && (
          <Link href={`/brand/${r.slug}`} prefetch={false} className="shrink-0 self-start whitespace-nowrap pt-0.5 text-[11px] text-accent">
            🎂 壽星優惠
          </Link>
        )}
      </div>
      <ul className="space-y-1.5">
        {(all ? r.deals : r.deals.slice(0, LINES)).map((d) => (
          <Line key={d.id} d={d} on={on} day={day} />
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="w-full rounded-full px-3 py-1.5 text-xs font-medium text-accent">
          {all ? "收起來" : `還有 ${rest} 則`}
        </button>
      )}
    </li>
  );
}

function Section({ g, rows, on, day, photos, emoji, all, onAll }: { g: Group; rows: BrandRow[]; on?: string; day: string; photos: FestPhoto[]; emoji: (key: string) => string; /** 只看這一類：全部列出 */ all: boolean; onAll: () => void }) {
  const show = all ? rows : rows.slice(0, BRANDS);
  return (
    <section className="space-y-2.5">
      <h2 className="text-lg font-bold">
        {GROUPS[g].emoji} {GROUPS[g].label} <span className="text-sm font-normal text-mute">{rows.length} 家</span>
      </h2>
      <ul className="grid grid-cols-1 items-start gap-2.5 sm:grid-cols-2">
        {show.map((r) => (
          <Brand key={`${r.key}-${on ?? ""}`} r={r} on={on} day={day} photo={photoOfBrand(photos, r.name, r.deals)} emoji={emoji(r.key)} />
        ))}
      </ul>
      {rows.length > show.length && (
        <button type="button" onClick={onAll} className="w-full rounded-full border border-oat-300 bg-card px-4 py-2 text-sm transition hover:border-accent">
          看全部 {rows.length} 家{GROUPS[g].label}
        </button>
      )}
    </section>
  );
}

/** 節慶專區：先選哪一天，再選類別。日期用讀者的今天算，頁面不用一直重新產生 */
export default function FestivalZone({ z, day: serverDay, photos, hero }: { z: Zone; day: string; photos: FestPhoto[]; hero?: FestHero }) {
  const day = useDay(serverDay);
  const { f } = z;
  const days = z.days.filter((x) => x.day >= day);
  const [picked, setPicked] = useState<string | null>(null);
  const [g, setG] = useState<Group | undefined>();
  const [quick, setQuick] = useState<Quick | undefined>();
  const [heroOk, setHeroOk] = useState(true);
  // 沒選過：節慶當中先看今天，還沒到就看全部；選的那天過了也回到預設
  const auto = days.some((x) => x.day === day) ? day : "all";
  const sel = picked && (picked === "all" || days.some((x) => x.day === picked)) ? picked : auto;
  const on = sel === "all" ? undefined : sel;
  // 這一天沒有這種優惠（例如「只有一天」）：篩選自動不算，不會變成空的
  const count = (q: Quick) => z.deals.filter((d) => QUICK[q].test(d) && (on ? d.on.includes(on) : isLive(d, day))).length;
  const only = quick && count(quick) ? quick : undefined;
  const groups = rowsOf(only ? { ...z, deals: z.deals.filter(QUICK[only].test) } : z, day, on);
  const shown = g && groups.some((x) => x.g === g) ? g : undefined;
  // 還沒開、已經過完：不列優惠
  const total = isOpen(f, day) ? z.deals.filter((d) => isLive(d, day)).length : 0;
  const live = photos.filter((p) => photoOn(p, z.deals, day, on));
  const posters = postersOf(photos, z, day, on, shown);
  const top = groups.flatMap((x) => x.rows.slice(0, 2)).slice(0, 4);

  return (
    <div className="space-y-5">
      <header className="relative overflow-hidden rounded-[28px] px-5 py-6 text-white sm:px-8 sm:py-9" style={{ backgroundImage: `linear-gradient(135deg, ${f.tone[0]}, ${f.tone[1]})` }}>
        {hero && heroOk && (
          <div aria-hidden className="absolute inset-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- 維基共享資源的照片，直接引用原網址；載不到就只剩漸層 */}
            <img src={hero.url} alt="" fetchPriority="high" decoding="async" referrerPolicy="no-referrer" onError={() => setHeroOk(false)} className="h-full w-full object-cover" style={{ objectPosition: hero.pos }} />
            {/* 左邊放字的地方要夠暗，右邊露出照片 */}
            <div className="absolute inset-0" style={{ backgroundImage: `linear-gradient(100deg, ${f.tone[0]}f2 0%, ${f.tone[0]}cc 45%, ${f.tone[0]}40 100%)` }} />
          </div>
        )}
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {f.deco.slice(0, 6).map((e, i) => (
            <span key={i} className={`fest-float absolute ${hero && heroOk ? "opacity-0 sm:opacity-20" : "opacity-30"}`} style={{ right: `${[4, 20, 9, 34, 2, 26][i]}%`, top: `${[8, 4, 46, 20, 74, 66][i]}%`, fontSize: [54, 30, 40, 24, 30, 34][i], animationDelay: `${i * -1.3}s` }}>
              {e}
            </span>
          ))}
        </div>
        <div className="relative space-y-2">
          <p className="inline-block rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">{phaseOf(f, day)}</p>
          <h1 className="text-[28px] font-extrabold leading-tight tracking-tight sm:text-4xl">
            {f.name}優惠專區
          </h1>
          <p className="text-sm leading-relaxed text-white/90">
            {f.from === f.to ? `${md(f.day)}（${WEEK[dowOf(f.day)]}）` : `${md(f.from)}（${WEEK[dowOf(f.from)]}）～${md(f.to)}（${WEEK[dowOf(f.to)]}）`}
            {f.off && (
              <>
                ・<span className="inline-block">{md(f.off.from)} 起連放 {f.off.days} 天</span>
              </>
            )}
          </p>
          <p className="max-w-md text-pretty text-sm leading-relaxed text-white/90">{f.blurb.split("、").map((x, i, a) => <span key={x} className="inline-block">{x}{i < a.length - 1 ? "、" : "，"}</span>)}<span className="inline-block">照日期一次看。</span></p>
          {total > 0 && (
            <div className="pt-1">
              <ShareCard spec={festivalCardSpec(f, total, top, on && md(on))} label="📤 傳給要一起過節的人" className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#23211d]" />
            </div>
          )}
          {hero && heroOk && (
            <p className="pt-1 text-[11px] leading-relaxed text-white/85">
              📷 {hero.alt}：
              <a href={hero.page} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                {hero.by}／{hero.lic}
              </a>
            </p>
          )}
        </div>
      </header>

      {total === 0 ? (
        <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">
          {day > f.to ? "這次的節慶已經過完了。" : day < f.open ? `專區 ${md(f.open)} 開張，那時候各家的優惠才會陸續公布。` : "各家的優惠還沒公布，有新的會自動放上來。"}
          <Link href="/deals" className="ml-1 text-accent underline underline-offset-2">先看現在的餐廳優惠</Link>
        </p>
      ) : (
        <>
          <div className="space-y-3">
            {days.length > 0 && (
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="group" aria-label="選哪一天">
                {[{ day: "all", name: "", off: false }, ...days].map((x) => {
                  const act = sel === x.day;
                  const n = x.day === "all" ? total : z.deals.filter((d) => d.on.includes(x.day)).length;
                  return (
                    <button key={x.day} type="button" aria-pressed={act} onClick={() => setPicked(x.day)} className={`flex min-w-[74px] shrink-0 flex-col items-center rounded-2xl border px-3 py-2 text-center transition ${act ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card hover:border-accent"}`}>
                      <span className="whitespace-nowrap text-sm font-bold leading-tight">{x.day === "all" ? "全部" : `${md(x.day)}（${WEEK[dowOf(x.day)]}）`}</span>
                      <span className={`whitespace-nowrap text-[11px] leading-snug ${act ? "" : "text-mute"}`}>{x.day === "all" ? "整個節慶" : x.day === day ? "今天" : x.name || (x.off ? "放假" : "上班日")}</span>
                      <span className={`text-[11px] tabular-nums leading-snug ${act ? "" : "text-mute"}`}>{n} 則</span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="只看哪一種優惠">
              {(Object.keys(QUICK) as Quick[]).map((k) => {
                const n = count(k);
                const act = only === k;
                return (
                  <button key={k} type="button" aria-pressed={act} disabled={!n} onClick={() => setQuick(act ? undefined : k)} className={`rounded-2xl border px-2 py-2.5 text-center transition disabled:opacity-45 ${act ? "border-accent bg-accent-50 text-accent" : "border-oat-300/70 bg-card enabled:hover:border-accent"}`}>
                    <span className="block whitespace-nowrap text-xs">{QUICK[k].emoji} {QUICK[k].label}</span>
                    <span className="block text-xl font-extrabold tabular-nums leading-tight">{n}<span className="text-xs font-normal"> 則</span></span>
                  </button>
                );
              })}
            </div>
            {groups.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="選類別">
                <button type="button" aria-pressed={!shown} className={chip(!shown)} onClick={() => setG(undefined)}>
                  全部
                </button>
                {groups.map((x) => (
                  <button key={x.g} type="button" aria-pressed={shown === x.g} className={chip(shown === x.g)} onClick={() => setG(shown === x.g ? undefined : x.g)}>
                    {GROUPS[x.g].emoji} {GROUPS[x.g].label} {x.rows.length}
                  </button>
                ))}
              </div>
            )}
          </div>
          {!only && <Posters key={shown ?? ""} list={posters} day={day} tone={f.tone} emoji={f.emoji} />}
          {!groups.length && <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">這一天還沒有節慶限定的優惠，換一天看看。</p>}
          {groups
            .filter((x) => !shown || x.g === shown)
            .map((x) => (
              <Section key={x.g} g={x.g} rows={x.rows} on={on} day={day} photos={live} emoji={(k) => z.brands[k]?.emoji ?? GROUPS[x.g].emoji} all={shown === x.g || x.rows.length <= BRANDS + 1} onAll={() => setG(x.g)} />
            ))}
        </>
      )}
    </div>
  );
}
