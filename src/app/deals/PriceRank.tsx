"use client";

import { useMemo, useState } from "react";
import { unitNote } from "@/lib/compare";
import { itemEmoji } from "@/lib/item-emoji";
import { findItems, GROUPS, itemUrl, offPercent, priceText, type GroupKey } from "@/lib/market";
import type { PriceBook } from "@/lib/market-client";
import { foldSame, priceLive, type Priced } from "@/lib/my-items";
import { subOf } from "@/lib/shelf";
import { chip } from "../FilterParts";
import SearchBox from "../SearchBox";
import { Failed, Fresh, Hot, Loading, md, Name, Note, Rank, Shop, usePrices, yuan } from "./Compare";
import { ItemButtons } from "./ItemButtons";
import SubShelf from "./SubShelf";

/** 價差排行：跟原價比（線上標的原價）、跟別家比（兩家都有的同款） */
type By = "off" | "yuan";
type Side = "" | "pxmart" | "plaza";
const FIRST = 15;
const STEP = 25;
const SIDES: [Side, string][] = [["", "全部"], ["pxmart", "全聯便宜"], ["plaza", "萬家福便宜"]];
/** a＝便宜的那一邊；b＝另一家的同款；was＝拿來比的價錢 */
type Gap = { i: Priced; b?: Priced; was: number; off: number; save: number };

function fromList(data: PriceBook, day: string): Gap[] {
  return data.all.flatMap((i) => (!i.r && offPercent(i) > 0 && priceLive(i, day) ? [{ i, was: i.o!, off: 1 - i.p / i.o!, save: i.o! - i.p }] : []));
}
function fromOther(data: PriceBook, day: string): Gap[] {
  return data.all.flatMap((a) => {
    const b = a.s && priceLive(a, day) ? data.byId.get(a.s) : undefined;
    if (!b) return [];
    const [i, o] = a.p <= b.p ? [a, b] : [b, a];
    const off = 1 - i.p / o.p;
    return off < 0.01 ? [] : [{ i, b: o, was: o.p, off, save: o.p - i.p }];
  });
}

function GapRow({ x, more, n }: { x: Gap; more: Gap[]; n: number }) {
  const { i, b } = x;
  const unit = unitNote(i);
  return (
    <li className="space-y-1.5 border-b border-oat-300/50 py-2.5 last:border-0">
      <span className="flex items-start gap-2">
        <Rank n={n} />
        <span className="min-w-0 flex-1 break-words text-[13px] leading-snug [overflow-wrap:anywhere]"><span aria-hidden>{itemEmoji(i)} </span><Name i={i} /></span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-bold tabular-nums text-accent">省 {Math.round(x.off * 100)}%</span>
          <span className="block text-[11px] tabular-nums text-mute">差 {yuan(Math.round(x.save))}</span>
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5 pl-7">
        <span className="min-w-0 space-y-0.5 text-xs tabular-nums">
          <span className="flex flex-wrap items-center gap-x-1.5">
            <Shop k={i.shop} />
            <b>{priceText(i)}</b>
            {!b && <span className="text-[11px] text-mute line-through">{yuan(x.was)}</span>}
            {(i.t || i.m || i.e) && <span className="text-[11px] text-mute">{[i.t, i.m && "💳 要會員卡", i.e && `⏰ 只到 ${md(i.e)}`].filter(Boolean).join("・")}</span>}
          </span>
          {b && (
            <span className="flex flex-wrap items-center gap-x-1.5 text-mute">
              <Shop k={b.shop} />
              {b.id ? <a href={itemUrl(b)} target="_blank" rel="noopener noreferrer" className="underline decoration-oat-300 underline-offset-2">{priceText(b)}</a> : priceText(b)}
              <span className="text-[11px]">{[b.r && "平常價", b.t].filter(Boolean).join("・")}</span>
            </span>
          )}
          {!b && unit && <span className="block text-[11px] font-medium text-leaf">{unit}</span>}
          <span className="flex text-[11px] empty:hidden"><Hot n={i.n} /></span>
        </span>
        <ItemButtons i={i} />
      </span>
      {more.length > 0 && (
        <details className="pl-7 text-xs">
          <summary className="cursor-pointer text-mute underline decoration-oat-300 underline-offset-2">同系列同價的還有 {more.length} 款</summary>
          <ul className="mt-1 space-y-1.5">
            {more.map((m) => (
              <li key={m.i.id ?? m.i.n} className="flex flex-wrap items-center gap-1.5">
                <span className="min-w-0 break-words leading-snug [overflow-wrap:anywhere]"><Name i={m.i} /></span>
                <ItemButtons i={m.i} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export default function PriceRank({ day, start = "was" }: { day: string; /** 一開始跟什麼比 */ start?: "was" | "other" }) {
  const { data, failed, retry } = usePrices(true);
  const [mode, setMode] = useState<"was" | "other">(start);
  const [by, setBy] = useState<By>("off");
  const [side, setSide] = useState<Side>("");
  const [g, setG] = useState<GroupKey | "">("");
  const [sub, setSub] = useState("");
  const [q, setQ] = useState("");
  const [n, setN] = useState(FIRST);
  const all = useMemo(() => (!data ? [] : mode === "was" ? fromList(data, day) : fromOther(data, day)), [data, day, mode]);
  const found = useMemo(() => {
    const hit = q.trim() ? new Set(findItems(all.map((x) => x.i), q, day)) : null;
    return hit ? all.filter((x) => hit.has(x.i)) : all;
  }, [all, q, day]);
  const mine = useMemo(() => found.filter((x) => !g || (x.i.c === g && (!sub || subOf(x.i) === sub))), [found, g, sub]);
  /** 小分類的數字：跟下面列出來的同一批（選了哪一家便宜也算進去） */
  const items = useMemo(() => all.map((x) => x.i), [all]);
  const left = useMemo(() => found.filter((x) => mode === "was" || !side || x.i.shop === side).map((x) => x.i), [found, mode, side]);
  const rows = useMemo(() => {
    const key = (x: Gap) => (by === "off" ? x.off : x.save);
    const list = mine.filter((x) => mode === "was" || !side || x.i.shop === side).sort((x, y) => key(y) - key(x) || y.save - x.save);
    return foldSame(list, (x) => ({ n: x.i.n, p: x.i.p, o: x.was }));
  }, [mine, mode, side, by]);
  const pick = (f: () => void) => (f(), setN(FIRST));
  return (
    <div data-tour="mk-rank" className="space-y-3">
      <div role="group" aria-label="跟什麼比" className="grid grid-cols-2 gap-1.5">
        {([["was", "🏷️ 跟原價比", "萬家福線上"], ["other", "⚖️ 跟別家比", "全聯和萬家福的同款"]] as const).map(([k, l, sub]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => pick(() => setMode(k))} className={`rounded-2xl border px-2 py-2 text-sm transition ${mode === k ? "border-accent bg-accent-50 font-semibold text-accent" : "border-oat-300/70 hover:border-accent"}`}>
            {l}
            <span className={`block text-[11px] font-normal ${mode === k ? "" : "text-mute"}`}>{sub}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="怎麼排" value={by} onChange={(e) => pick(() => setBy(e.target.value as By))} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm">
          <option value="off">省最多 %</option>
          <option value="yuan">差最多元</option>
        </select>
        <select aria-label="商品分類" value={g} onChange={(e) => pick(() => { setG(e.target.value as GroupKey | ""); setSub(""); })} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm">
          <option value="">全部分類</option>
          {(Object.keys(GROUPS) as GroupKey[]).filter((x) => x === g || all.some((p) => p.i.c === x)).map((x) => (
            <option key={x} value={x}>{GROUPS[x].emoji} {GROUPS[x].label}</option>
          ))}
        </select>
        {mode === "other" && SIDES.map(([s, l]) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => pick(() => setSide(s))} className={chip(side === s)}>
            {l} {mine.filter((x) => !s || x.i.shop === s).length}
          </button>
        ))}
      </div>
      {g && <SubShelf all={items} pool={left} g={g} sub={sub} onPick={(x) => pick(() => setSub(x))} />}
      <SearchBox value={q} onChange={(x) => pick(() => setQ(x))} label="在價差排行裡找商品" placeholder="在排行裡找，例如：洗衣精、咖啡" />
      <div role="region" aria-label="價差排行" className="min-h-[26rem] space-y-2 rounded-2xl border border-accent/40 p-3">
        {failed ? <Failed retry={retry} /> : !data ? <Loading /> : !rows.length ? (
          <p role="status" className="py-2 text-center text-xs text-mute">{q.trim() ? `排行裡沒有「${q.trim()}」${g ? "，試試看全部分類" : mode === "other" ? "：兩家都有的同款才會列在這裡" : ""}。` : "這個分類目前沒有。"}</p>
        ) : (
          <>
            <p className="text-[11px] leading-relaxed text-mute">
              {mode === "was"
                ? "原價是萬家福線上自己標的，不代表平常都賣那個價錢。全聯的本檔特價沒有標原價，所以這邊沒有全聯。"
                : "拿全聯的本檔特價，去找萬家福線上的同款。萬家福那邊可能是平常價（有標），所以全聯便宜的本來就會比較多。"}
            </p>
            <ol>{rows.slice(0, n).map(({ x, more }, k) => <GapRow key={`${mode}${x.i.id ?? x.i.n}`} x={x} more={more} n={k + 1} />)}</ol>
            {rows.length > n && (
              <button type="button" onClick={() => setN(n + STEP)} className="w-full rounded-full border border-oat-300 bg-card py-2 text-xs font-medium">再看 {Math.min(STEP, rows.length - n)} 項</button>
            )}
            {mode === "other" ? <Note data={data} /> : <p className="text-[11px] text-mute"><Fresh data={data} /></p>}
          </>
        )}
      </div>
    </div>
  );
}
