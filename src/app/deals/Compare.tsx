"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { brandKeys, itemUnitText, kindOf, plainUnit, unitText, type Kind } from "@/lib/compare";
import { DEAL_KIND, type Deal } from "@/lib/deals";
import { HOT_SOURCES, hotItem } from "@/lib/hot";
import { itemEmoji } from "@/lib/item-emoji";
import { GROUPS, historyNote, ITEM_KIND, itemUrl, PLAZA, priceText, shopName, type GroupKey } from "@/lib/market";
import { loadPrices, type PriceBook } from "@/lib/market-client";
import { itemKey, packCodes, priceLive, type Priced } from "@/lib/my-items";
import { compareCardSpec } from "@/lib/share-market";
import type { Topic } from "@/lib/topics";
import { chip } from "../FilterParts";
import { Sheet } from "../WhereSheet";
import ShareCard from "../ShareCard";
import { CompareSlot, ItemButtons } from "./ItemButtons";

const STEP = 20;
export const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const yuan = (n: number) => `${n.toLocaleString()} 元`;

export function usePrices(on: boolean) {
  const [data, setData] = useState<PriceBook | null>(null);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  const retry = useCallback(() => {
    setFailed(false);
    setN((x) => x + 1);
  }, []);
  // 沒訊號時載不到，連上了就自己再試一次
  useEffect(() => {
    if (!failed) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed, retry]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    loadPrices()
      .then((d) => live && (setData(d), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [on, n]);
  return { data, failed, retry };
}
export const Loading = () => <div role="status" aria-label="載入比價資料" className="h-20 animate-pulse rounded-2xl bg-oat-200/70" />;
export const Failed = ({ retry }: { retry?: () => void }) => (
  <p role="status" className="flex items-center justify-between gap-2 rounded-2xl bg-warn-bg p-3 text-xs text-warn">
    <span>比價資料暫時載不到{retry ? "，可能是沒有網路。" : "，重新整理可以再試一次。"}</span>
    {retry && <button type="button" onClick={retry} className="shrink-0 rounded-full border border-oat-300 bg-card px-3 py-1.5 font-medium text-ink">再試一次</button>}
  </p>
);

export const Shop = ({ k, name }: { k: string; name?: string }) => <span className={`shrink-0 rounded-md border bg-card px-1.5 py-0.5 text-[11px] font-semibold ${k === "pxmart" ? "border-sky/30 text-sky" : k === "plaza" ? "border-leaf/30 text-leaf" : "border-oat-300 text-ink"}`}>{name ?? shopName(k)}</span>;
/** 品名＋（規格） */
const full = (i: Priced) => `${i.n}${i.z ? `（${i.z}）` : ""}`;
/** 買這個價錢的條件 */
const terms = (i: Priced) => [i.k !== "off" && `${ITEM_KIND[i.k].emoji} ${i.t}`, i.k === "off" && i.t, i.m && "💳 要會員卡", i.e && `⏰ 只到 ${md(i.e)}`, i.r && "平常價", historyNote(i)].filter(Boolean).join("・");
export function Name({ i }: { i: Priced }) {
  const url = itemUrl(i);
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className="underline decoration-oat-300 underline-offset-2">{full(i)}</a>
  ) : (
    <>{full(i)}</>
  );
}

/** 上過熱銷榜的（出處寫在最下面） */
export function Hot({ n }: { n: string }) {
  const h = hotItem(n);
  return h ? <span className="rounded-md bg-accent-50 px-1.5 py-0.5 font-semibold text-accent">👑 {h.list}熱銷第 {h.no}</span> : null;
}

/** 名次：前三名標色 */
export const Rank = ({ n }: { n: number }) => <span className={`w-5 shrink-0 pt-0.5 text-center text-xs font-bold tabular-nums ${n <= 3 ? "text-accent" : "text-mute"}`}>{n}</span>;
/** 一排：哪一家、品名、條件、價錢（大）、單位價格（小） */
export function Line({ i, unit, rank, best, note }: { i: Priced; unit?: string; rank?: number; best?: boolean; /** 跟哪一項比的結果 */ note?: string }) {
  // 「每 100 毫升 12.6 元」拆成兩行，手機上品名才不會被擠窄
  const per = unit?.match(/^(每.+?)\s?([\d.]+ 元)$/);
  return (
    <li className="space-y-1 border-b border-oat-300/50 py-2 last:border-0">
      <span className="flex items-start gap-2">
        {rank !== undefined && <Rank n={rank} />}
        <span className="min-w-0 flex-1 break-words text-[13px] leading-snug [overflow-wrap:anywhere]"><span aria-hidden>{itemEmoji(i)} </span><Name i={i} /></span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block text-sm font-bold">{per ? per[2] : priceText(i)}</span>
          {per && <span className="block text-[11px] text-mute">{per[1]}</span>}
          {note && <span className={`block text-[11px] font-semibold ${note.startsWith("便宜") ? "text-accent" : "text-mute"}`}>{note}</span>}
        </span>
      </span>
      <span className={`flex flex-wrap items-center gap-1.5 ${rank !== undefined ? "pl-7" : ""}`}>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-mute">
          <Shop k={i.shop} />
          <Hot n={i.n} />
          {best && <span className="rounded-md bg-accent-50 px-1.5 py-0.5 font-semibold text-accent">🏆 比較便宜</span>}
          {per && <span className="tabular-nums">{priceText(i)}</span>}
          {terms(i)}
        </span>
        <ItemButtons i={i} />
      </span>
    </li>
  );
}

/** 一種常買的東西：全部換算成單位價格，便宜的在前面。含萬家福的平常價（r），要不要一起比由畫面決定 */
function useKind(data: PriceBook | null, k: Kind | undefined, day: string) {
  return useMemo(() => (data && k ? data.all.filter((i) => i.x === k.key && i.v !== undefined && priceLive(i, day)).sort((a, b) => a.v! - b.v!) : []), [data, k, day]);
}

/** 拿這一項當基準：便宜或貴幾 % */
const versus = (v: number, base: number) => {
  const d = Math.round((v / base - 1) * 100);
  return d === 0 ? "單價一樣" : d < 0 ? `便宜 ${-d}%` : `貴 ${d}%`;
};

/**
 * 比價：都用單位價格比。先列別家的同款，再列別家的同品牌，最後是同一種東西裡便宜的；
 * acts＝其他超市檔期活動裡也有這種東西的（沒有單價，只列內容）。
 */
export function ItemCompare({ item, day, acts = [] }: { item: Priced; day: string; acts?: Deal[] }) {
  const { data, failed, retry } = usePrices(true);
  const k = item.x ? kindOf(item.x) : undefined;
  const all = useKind(data, k, day);
  const list = useMemo(() => all.filter((i) => !i.r), [all]); // 特價比特價
  const own = plainUnit(item);
  /** 這一項的單位價格；同一種東西用那一種的算法（洗衣精、衛生紙），其他用規格算 */
  const base = k && item.v !== undefined ? item.v : own?.v;
  const mate = !data ? undefined : item.id ? data.px.get(item.id)?.find((i) => priceLive(i, day)) : [data.byId.get(item.s ?? item.l ?? "")].find((i) => i && priceLive(i, day));
  const brand = useMemo(() => {
    const keys = brandKeys(item.n);
    if (!data || !keys.length || base === undefined) return [];
    return data.all
      .flatMap((i) => {
        if (i.shop === item.shop || i === mate || !priceLive(i, day) || (k ? i.x !== k.key || i.v === undefined : i.c !== item.c || i.x)) return [];
        const u = k ? undefined : plainUnit(i);
        if (!k && u?.d !== own?.d) return [];
        return brandKeys(i.n).some((b) => keys.includes(b)) ? [{ i, v: k ? i.v! : u!.v, unit: k ? itemUnitText(k, i) : unitText(u!, u!.v) }] : [];
      })
      .sort((x, y) => x.v - y.v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, item, k, base, mate, day]);
  const [n, setN] = useState(3);
  const [nb, setNb] = useState(3);
  if (failed) return <Failed retry={retry} />;
  if (!data) return <Loading />;
  const exact = mate && (item.id ? mate.s === item.id : Boolean(item.s));
  const mu = mate && plainUnit(mate);
  // 同款同規格：價錢的比例就是單價的比例；容量不同就比單位價格
  const cmp = !mate ? null : exact ? { a: item.p, b: mate.p } : own && mu && own.d === mu.d ? { a: own.v, b: mu.v } : null;
  const gap = cmp ? Math.round((1 - Math.min(cmp.a, cmp.b) / Math.max(cmp.a, cmp.b)) * 100) : 0;
  const cheap = cmp && gap >= 1 ? (cmp.a < cmp.b ? item : mate!) : null;
  /** 別家的同一種東西；上面已經列過的不再列 */
  const rivals = list.filter((i) => i.shop !== item.shop && i !== mate && !brand.some((b) => b.i === i));
  const at = k ? list.findIndex((i) => i.n === item.n && i.shop === item.shop) : -1;
  const other = item.shop === "pxmart" ? "萬家福線上" : "全聯本檔";
  const mine = k && item.v !== undefined ? itemUnitText(k, item) : own && unitText(own, own.v);
  const others = acts.filter((d) => d.key !== item.shop);
  const more = (left: number, f: () => void) => left > 0 && <button type="button" onClick={f} className="mt-1 w-full rounded-full border border-oat-300 bg-card py-1.5 text-xs font-medium">再看 {Math.min(STEP, left)} 項</button>;
  return (
    <CompareSlot.Provider value={null}>
      <div role="group" data-compare aria-label={`比價：${item.n}`} className="space-y-3 rounded-2xl bg-oat-200/60 p-3 text-left">
        {mine && <p className="text-xs">這一項：<b>{mine}</b>{at >= 0 && list.length > 1 && <span className="text-mute">，兩家 {list.length} 項{k!.label}特價裡第 {at + 1} 便宜</span>}</p>}
        {mate ? (
          <div>
            <p className="text-xs font-semibold">
              ⚖️ {exact ? "兩家都有的同款" : "同款、容量不同"}：
              {cheap ? <span className="text-accent">{shopName(cheap.shop)}便宜{exact ? ` ${yuan(Math.abs(item.p - mate.p))}（省 ${gap}%）` : ` ${gap}%`}</span> : cmp ? "兩邊一樣價" : "單位不同，看價錢比較"}
            </p>
            <ul>
              {[item, mate].map((i, x) => {
                // 同款的規格一樣，只有一邊寫清楚也能換算
                const u = x ? (mu ?? (exact && own ? { ...own, v: (own.v / item.p) * i.p } : undefined)) : (own ?? (exact && mu ? { ...mu, v: (mu.v / mate.p) * i.p } : undefined));
                return <Line key={i.shop} i={i} best={i === cheap} {...(u && { unit: unitText(u, u.v) })} />;
              })}
            </ul>
            {cheap && (
              <p className="pt-1 text-right">
                <ShareCard
                  mode="text"
                  label="📤 傳給家人"
                  className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-xs font-medium"
                  spec={compareCardSpec({ title: item.n, emoji: itemEmoji(item), rows: [item, mate].map((i) => ({ shop: i.shop, text: `${i.t ?? priceText(i)}${i.r ? "（平常價）" : ""}`, ...(i === cheap && { best: true }) })), note: exact ? `差 ${yuan(Math.abs(Math.round((item.p - mate.p) * 10) / 10))}，省 ${gap}%` : `換算單價，${shopName(cheap.shop)}便宜 ${gap}%`, path: `/market?list=${packCodes([{ k: itemKey(item) }])}` })}
                />
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-mute">
            {other}沒有找到一樣的商品。
            {item.shop === "pxmart" && (
              <a href={`${PLAZA}/zh/search/?q=${encodeURIComponent(item.n.replace(/[(（].*$/, "").replace(/-.*$/, "").slice(0, 16))}`} target="_blank" rel="noopener noreferrer" className="ml-1 whitespace-nowrap text-accent underline underline-offset-2">到萬家福線上找找看</a>
            )}
          </p>
        )}
        {brand.length > 0 && (
          <div>
            <p className="text-xs font-semibold">🏷️ {other}的同品牌{k ? k.label : "商品"}<span className="font-normal text-mute">：跟這一項比單價</span></p>
            <ul>
              {brand.slice(0, nb).map(({ i, v, unit }) => <Line key={i.id ?? i.n} i={i} unit={unit} note={versus(v, base!)} />)}
            </ul>
            {more(brand.length - nb, () => setNb(nb + STEP))}
          </div>
        )}
        {k && rivals.length > 0 && item.v !== undefined && (
          <div>
            <p className="text-xs font-semibold">
              {k.emoji} {other}{brand.length ? "其他" : ""}的{k.label}
              <span className="font-normal text-mute">：跟這一項比單價</span>
            </p>
            <ul>
              {rivals.slice(0, n).map((i) => (
                <Line key={`${i.shop}${i.id ?? i.n}`} i={i} unit={itemUnitText(k, i)} note={versus(i.v!, item.v!)} />
              ))}
            </ul>
            {more(rivals.length - n, () => setN(n + STEP))}
          </div>
        )}
        {others.length > 0 && <Acts list={others} day={day} title={`📣 其他超市的${k?.label ?? ""}活動（沒有單價）`} />}
      </div>
    </CompareSlot.Provider>
  );
}

/** 價格是哪一天讀的：每家不一樣，照實寫 */
export function Fresh({ data }: { data: PriceBook | null }) {
  const l = (data?.books ?? []).filter((b) => b.items?.length);
  return l.length ? <span>🗓️ 價格讀取日：{l.map((b) => `${shopName(b.key)} ${md(b.at)}${b.until ? `（本檔到 ${md(b.until)}）` : ""}`).join("、")}。</span> : null;
}

export const Note = ({ data }: { data: PriceBook | null }) => (
  <p className="text-[11px] leading-relaxed text-mute">
    <Fresh data={data} />
    全聯是本檔特價（門市），萬家福是線上購物的價格，門市可能不同，也還沒算運費。全聯沒有公開平常價，所以預設只拿特價比特價。品牌、品質不一樣，單價只是參考。
    <br />
    👑 熱銷名次是全聯、萬家福的銷售排行，由媒體刊出：
    {HOT_SOURCES.map((s, x) => (
      <span key={s.url}>
        {x > 0 && "、"}
        <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{s.t}</a>
      </span>
    ))}
    。
  </p>
);

/** 官網檔期、新聞報導裡提到同一種東西的活動：沒有單價，並排看內容 */
function Acts({ list, day, title }: { list: Deal[]; day: string; title: string }) {
  const [all, setAll] = useState(false);
  const show = all ? list : list.slice(0, 8);
  return (
    <div>
      <p className="text-xs font-semibold">{title}</p>
      <ul>
        {show.map((d) => (
          <li key={d.id} className="space-y-1 border-b border-oat-300/50 py-2 last:border-0">
            <span className="block break-words text-[13px] leading-snug [overflow-wrap:anywhere]"><span aria-hidden>{DEAL_KIND[d.kind].emoji} </span>{d.text}</span>
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-mute">
              <Shop k={d.key} name={shortName(d.brand)} />
              {[d.from && d.from > day ? `⏰ ${md(d.from)} 開始` : "", d.until && !d.guess ? `到 ${md(d.until)}` : "", d.days?.length ? `限星期${d.days.map((x) => "日一二三四五六"[x]).join("、")}` : "", d.conditions].filter(Boolean).join("・")}
              <a href={d.src.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">出處</a>
            </span>
          </li>
        ))}
      </ul>
      {list.length > show.length && (
        <button type="button" onClick={() => setAll(true)} className="mt-1 w-full rounded-full border border-oat-300 bg-card py-1.5 text-xs font-medium">再看 {list.length - show.length} 則</button>
      )}
    </div>
  );
}
/** 「萬家福（原家樂福）」「唐吉訶德 DON DON DONKI」→ 短店名 */
export const shortName = (n: string) => n.replace(/[（(].*$/, "").replace(/\s+DON DON.*$/, "").trim();

/** 某一種東西：能換算單價的排行，加上其他家的活動 */
export function KindRank({ kind, day, acts = [] }: { kind: Kind; day: string; acts?: Deal[] }) {
  const { data, failed, retry } = usePrices(true);
  const every = useKind(data, kind, day);
  const [shop, setShop] = useState("");
  const [more, setMore] = useState(false);
  const [top, setTop] = useState(false);
  const [n, setN] = useState(10);
  if (failed) return <Failed retry={retry} />;
  if (!data) return <Loading />;
  const list = more ? every : every.filter((i) => !i.r);
  const tops = list.filter((i) => hotItem(i.n));
  const extra = every.filter((i) => i.r).length;
  const shops = ["pxmart", "plaza"].filter((s) => every.some((i) => i.shop === s));
  /** 每一家各自最便宜的：並排看，不會只看到其中一家 */
  const best = shops.flatMap((s) => list.find((i) => i.shop === s) ?? []);
  const win = best.length > 1 && Math.abs(best[0].v! - best[1].v!) > Math.min(best[0].v!, best[1].v!) * 0.01 ? (best[0].v! < best[1].v! ? best[0] : best[1]) : undefined;
  const show = (top && tops.length ? tops : list).filter((i) => !shop || i.shop === shop);
  if (!every.length) return acts.length ? <Acts list={acts} day={day} title={`${kind.emoji} 各家的${kind.label}活動`} /> : <p role="status" className="py-2 text-center text-xs text-mute">這一檔沒有{kind.label}的價格。</p>;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{kind.emoji} {kind.label}・{best.length > 1 ? "兩家最便宜的" : "最便宜的"}{more ? "" : "特價"}</p>
        {best.length > 1 && (
          <ShareCard mode="text" label="📤 分享" className="shrink-0 rounded-full border border-oat-300 px-3 py-1 text-xs" spec={compareCardSpec({ title: `${kind.label}哪一家便宜`, emoji: kind.emoji, rows: best.map((i) => ({ shop: i.shop, text: `${i.n}，${itemUnitText(kind, i)}`, ...(i === win && { best: true }) })), path: `/market?view=same&item=${kind.key}` })} />
        )}
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {best.map((i) => {
          const [, per, price] = itemUnitText(kind, i).match(/^(每.+?)\s?([\d.]+ 元)$/) ?? [];
          return (
            <li key={i.shop} className={`space-y-1 rounded-2xl border p-3 ${i === win ? "border-accent bg-accent-50" : "border-oat-300/70"}`}>
              <span className="flex flex-wrap items-center gap-1"><Shop k={i.shop} />{i === win && <span className="text-[11px] font-semibold text-accent">🏆 比較便宜</span>}</span>
              <span className="block text-lg font-bold leading-tight tabular-nums">{price}</span>
              <span className={`block text-[11px] ${i === win ? "text-ink" : "text-mute"}`}>{per}{i.r ? "・平常價" : ""}</span>
              <span className="block break-words text-xs leading-snug [overflow-wrap:anywhere]"><Name i={i} /></span>
            </li>
          );
        })}
      </ul>
      {shops.length > 1 && (
        <div role="group" aria-label="看哪一家" className="flex flex-wrap gap-1.5">
          {["", ...shops].map((s) => (
            <button key={s} type="button" aria-pressed={shop === s} onClick={() => (setShop(s), setN(10))} className={chip(shop === s)}>
              {s ? shopName(s) : "全部"} {s ? list.filter((i) => i.shop === s).length : list.length}
            </button>
          ))}
          {tops.length > 0 && (
            <button type="button" aria-pressed={top} onClick={() => (setTop(!top), setShop(""), setN(10))} className={chip(top)}>
              👑 熱銷榜 {tops.length}
            </button>
          )}
          {extra > 0 && (
            <button type="button" aria-pressed={more} onClick={() => (setMore(!more), setN(10))} className={chip(more)}>
              {more ? "✓" : "＋"} 萬家福平常價 {extra}
            </button>
          )}
        </div>
      )}
      <ol>
        {show.slice(0, n).map((i, x) => (
          <Line key={`${i.shop}${i.id ?? i.n}`} i={i} rank={x + 1} unit={itemUnitText(kind, i)} />
        ))}
      </ol>
      {show.length > n && (
        <button type="button" onClick={() => setN(n + STEP)} className="w-full rounded-full border border-oat-300 bg-card py-2 text-xs font-medium">再看 {Math.min(STEP, show.length - n)} 項</button>
      )}
      {acts.length > 0 && <Acts list={acts} day={day} title={`📣 活動裡也有${kind.label}的`} />}
      <Note data={data} />
    </div>
  );
}

const tile = (on: boolean) => `flex-col items-center gap-0.5 rounded-xl border px-0.5 py-2 text-center text-xs leading-tight break-keep transition ${on ? "border-accent bg-accent-50 font-semibold text-accent" : "border-oat-300/70 hover:border-accent"}`;
/** 面板裡的分區：照東西放在哪一區，活動另外一區 */
const areaOf = (t: Topic) => {
  if (t.act) return "📣 同樣的活動";
  const g = GROUPS[kindOf(t.key)?.in[0] as GroupKey];
  return t.hot || !g ? "🔥 熱門" : `${g.emoji} ${g.label}`;
};

/**
 * 同類一起比：格子固定兩三排，可能暢銷的在前面；內容永遠出現在格子正下方同一個位置，換一種只換內容。
 * 其他種類從「全部」面板挑，不會把頁面撐開。只列兩家以上都有的。
 */
export default function ComparePanel({ day, topics, pick: chosen, onPick }: { day: string; topics: Topic[]; /** 選了哪一種（空的＝還沒選） */ pick: string; onPick: (k: string) => void }) {
  // 一進來先放最熱門的那一種，這個位置不會是空的
  const pick = chosen || (topics.find((t) => t.hot)?.key ?? "");
  const [sheet, setSheet] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const on = topics.find((t) => t.key === pick) ?? topics[0];
  const kind = on && kindOf(on.key);
  const choose = (k: string) => {
    onPick(k);
    setSheet(false);
    // 看得到結果就完全不動；在畫面外才補捲，只捲到看得見最上面那一段（下方選單約 90px）
    setTimeout(() => {
      const top = box.current?.getBoundingClientRect().top ?? 0;
      const need = top < 70 ? top - 80 : Math.max(0, top - (window.innerHeight - 270));
      if (need) window.scrollBy({ top: need, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }, 60);
  };
  // 手機、平板放 11 個，電腦放 19 個，最後一格是「全部」
  const cls = (x: number) => (x < 11 ? "flex" : x < 19 ? "hidden lg:flex" : "hidden");
  const at = topics.indexOf(on);
  const button = (t: Topic, c: string) => (
    <button key={t.key} type="button" aria-pressed={on === t} onClick={() => choose(t.key)} className={`${c} ${tile(on === t)}`}>
      <span aria-hidden className="text-lg leading-6">{t.emoji}</span>
      <span>{t.label.length > 5 && !t.label.includes("・") ? <>{t.label.slice(0, -3)}<wbr />{t.label.slice(-3)}</> : t.label}</span>
      {t.shops.length > 2 && <span className="text-[11px] font-normal">{t.shops.length} 家</span>}
    </button>
  );
  if (!on) return null;
  return (
    <div data-tour="mk-same" className="space-y-3">
      <p className="text-xs leading-relaxed text-mute">兩家以上都有的才列，可能暢銷的排前面。全聯、萬家福換算單價，其他家列活動內容。</p>
      <div role="group" aria-label="比哪一種" className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-10">
        {topics.slice(0, 19).map((t, x) => button(t, cls(x)))}
        {topics.length > 11 && (
          <button type="button" aria-haspopup="dialog" onClick={() => setSheet(true)} className={`flex flex-col items-center gap-0.5 rounded-xl border border-dashed px-0.5 py-2 text-center text-xs leading-tight transition hover:border-accent ${topics.length > 19 ? "" : "lg:hidden"} ${at >= 19 ? "border-accent bg-accent-50 text-accent" : at >= 11 ? "border-accent bg-accent-50 text-accent lg:border-oat-300 lg:bg-transparent lg:text-ink" : "border-oat-300"}`}>
            <span aria-hidden className="text-lg leading-6">🗂️</span>
            全部
            <span className="text-[11px] font-normal">{topics.length} 種</span>
          </button>
        )}
      </div>
      <div ref={box} role="region" aria-label={`${on.label}一起比`} className="min-h-[26rem] scroll-mt-20 rounded-2xl border border-accent/40 p-3">
        {kind && <KindRank key={kind.key} kind={kind} day={day} acts={on.deals} />}
        {on.act && <Acts key={on.key} list={on.deals} day={day} title={`${on.emoji} ${on.label}・${on.shops.length} 家在辦`} />}
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={`全部 ${topics.length} 種`}>
        <div className="space-y-4">
          {["🔥 熱門", "📣 同樣的活動", ...Object.values(GROUPS).map((g) => `${g.emoji} ${g.label}`)].map((area) => {
            const list = topics.filter((t) => areaOf(t) === area);
            return list.length ? (
              <div key={area} className="space-y-2">
                <p className="text-xs font-semibold text-mute">{area}</p>
                <div className="grid grid-cols-4 gap-1.5">{list.map((t) => button(t, "flex"))}</div>
              </div>
            ) : null;
          })}
        </div>
      </Sheet>
    </div>
  );
}
/** 搜尋「鮮奶」「衛生紙」時，結果上面多一條：換算單價比較 */
export function CompareHint({ kind, day, acts }: { kind: Kind; day: string; acts: Deal[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="expand group rounded-3xl border border-oat-300/70 bg-card">
      <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-semibold">
        <span>🏷️ {kind.label}一起比，看哪個便宜</span>
        <span className="chev text-xs text-mute transition-transform duration-300">▾</span>
      </summary>
      <div className="border-t border-oat-300/60 p-4">{open && <KindRank kind={kind} day={day} acts={acts} />}</div>
    </details>
  );
}
