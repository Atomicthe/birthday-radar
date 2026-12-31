"use client";

import { useContext, useEffect, useMemo, useState } from "react";
import { unitNote } from "@/lib/compare";
import { hotItem } from "@/lib/hot";
import { itemEmoji } from "@/lib/item-emoji";
import { findItems, GROUPS, historyNote, ITEM_KIND, ITEM_SORT, itemLive, offPercent, orderItems, periodText, priceText, sortItems, type GroupKey, type ItemKind, type ItemSort, type MarketBook, type MarketItem } from "@/lib/market";
import { loadMarket } from "@/lib/market-client";
import { subOf } from "@/lib/shelf";
import { chip } from "../FilterParts";
import SearchBox from "../SearchBox";
import { CompareSlot, ItemButtons } from "./ItemButtons";
import SubShelf from "./SubShelf";

export type ItemPick = { k: ItemKind; m: boolean };
const FIRST = 12;
const STEP = 40;
const plusDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 一項商品：點開看另一家賣多少、同類裡便宜的有哪些 */
function ItemRow({ i, shop, day }: { i: MarketItem; shop: string; day: string }) {
  const [open, setOpen] = useState(false);
  const slot = useContext(CompareSlot);
  const off = offPercent(i);
  const soon = i.e && i.e <= plusDays(day, 1);
  const hot = hotItem(i.n);
  const tag = "whitespace-nowrap rounded-md px-1.5 py-0.5 font-medium";
  return (
    <li className="border-b border-oat-300/50 last:border-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start justify-between gap-2 py-2 text-left">
        <span aria-hidden className="w-6 shrink-0 text-center text-lg leading-6">{itemEmoji(i)}</span>
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block break-words text-sm leading-snug [overflow-wrap:anywhere]">
            {i.n}
            {i.z && <span className="text-[11px] text-mute">（{i.z}）</span>}
          </span>
        </span>
        <span className="flex shrink-0 items-start gap-1.5">
          <span className="text-right text-sm font-bold tabular-nums">
            {i.t || priceText(i)}
            {i.t && <span className="block text-[11px] font-normal text-mute">{priceText(i)}</span>}
            {i.o && !i.t && <span className="block text-[11px] font-normal text-mute line-through">{i.o.toLocaleString()} 元</span>}
            <span className="block text-[11px] font-medium text-leaf">{unitNote(i)}</span>
          </span>
          <span aria-hidden className={`pt-0.5 text-xs text-mute transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-1.5 pb-2 pl-8">
          <span className="flex min-w-0 flex-wrap gap-1 text-[11px]">
            {hot && <span className={`${tag} bg-accent-50 font-semibold text-accent`}>👑 {hot.list}熱銷第 {hot.no}</span>}
            {i.k !== "off" && <span className={`${tag} bg-accent-50 font-semibold text-accent`}>{ITEM_KIND[i.k].emoji} {ITEM_KIND[i.k].label}</span>}
            {off > 0 && <span className={`${tag} ${off >= 30 ? "bg-accent-50 font-semibold text-accent" : "bg-oat-200 text-mute"}`}>{off >= 30 ? "🔥" : "💸"} 省 {off}%</span>}
            {historyNote(i) && <span className={`${tag} bg-accent-50 font-semibold text-accent`}>{historyNote(i)}</span>}
            {i.s && <span className={`${tag} bg-sky/12 text-sky`}>⚖️ 兩家都有</span>}
            {i.m && <span className={`${tag} bg-oat-200 text-mute`}>💳 要會員卡</span>}
            {i.e && <span className={`${tag} ${soon ? "bg-warn-bg text-warn" : "bg-oat-200 text-mute"}`}>⏰ {i.e === day ? "今天最後一天" : `只到 ${md(i.e)}`}</span>}
          </span>
        <ItemButtons i={{ ...i, shop }} open={open} onOpen={() => setOpen(!open)} />
      </div>
      {open && <div className="pb-3">{slot?.({ ...i, shop })}</div>}
    </li>
  );
}

/** 超市卡片展開後：本檔特價的商品。先挑分類或打字找，不用一頁一頁翻 DM */
export default function MarketItems({ bookKey, name, q: q0, day, pick: from }: { bookKey: string; name: string; q: string; day: string; /** 從卡片上「本檔買一送一 154 項」點進來：先只列那些；m＝會員價 */ pick?: ItemPick }) {
  const [book, setBook] = useState<MarketBook | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState(q0);
  const [g, setG] = useState<GroupKey | "">("");
  /** 大分類裡的小分類（冷凍 → 水餃） */
  const [sub, setSub] = useState("");
  const [k, setK] = useState<ItemKind | "">(from?.k ?? "");
  const [card, setCard] = useState<"" | "no" | "yes">(from ? (from.m ? "yes" : "no") : "");
  const [by, setBy] = useState<ItemSort>("");
  /** 只看今天、明天就結束的 */
  const [soon, setSoon] = useState(false);
  const [n, setN] = useState(FIRST);
  useEffect(() => {
    let on = true;
    loadMarket()
      .then((l) => on && setBook(l.find((b) => b.key === bookKey) ?? null))
      .catch(() => on && setFailed(true));
    return () => {
      on = false;
    };
  }, [bookKey]);

  const live = useMemo(() => (book && (!book.until || book.until >= day) ? (book.items ?? []).filter((i) => itemLive(i, day)) : []), [book, day]);
  const last = plusDays(day, 1);
  /** 比整檔早結束的才標：整檔都快結束時，每一項都標就沒有意義 */
  const ending = useMemo(() => live.filter((i) => i.e && i.e <= last).length, [live, last]);
  /** 搜尋＋優惠種類，還沒套分類：分類上的數字＝點下去會看到幾項 */
  const pool = useMemo(() => (q.trim() ? findItems(live, q, day) : sortItems(live)).filter((i) => (!k || i.k === k) && (!card || Boolean(i.m) === (card === "yes")) && (!soon || Boolean(i.e && i.e <= last))), [live, q, k, card, day, soon, last]);
  /** 這一檔完全沒有的分類不列；只是被條件篩掉的留著（數字變 0），格子才不會跳來跳去 */
  const groups = useMemo(() => (Object.keys(GROUPS) as GroupKey[]).filter((x) => live.some((i) => i.c === x)), [live]);
  const count = useMemo(() => pool.reduce((m, i) => m.set(i.c, (m.get(i.c) ?? 0) + 1), new Map<GroupKey, number>()), [pool]);
  const list = useMemo(() => orderItems(g ? pool.filter((i) => i.c === g && (!sub || subOf(i) === sub)) : pool, by), [pool, g, sub, by]);
  const pick = (f: () => void) => {
    f();
    setN(FIRST);
  };

  if (failed) return <p className="rounded-2xl bg-warn-bg p-3 text-xs text-warn">商品清單暫時載不到，重新整理可以再試一次。</p>;
  if (!book) return <div role="status" aria-label="載入商品清單" className="h-24 animate-pulse rounded-2xl bg-oat-200/70" />;
  return (
    <section data-items aria-label={`${name}特價商品`} className="space-y-3 rounded-2xl bg-oat-200/50 p-3">
      <p className="text-xs font-semibold text-mute">
        🛒 {book.online ? "線上購物特價" : `本檔特價 ${periodText(book)}`}・{live.length.toLocaleString()} 項・按「比價」看別家賣多少
      </p>
      <SearchBox value={q} onChange={(x) => pick(() => setQ(x))} label={`在${name}找商品`} placeholder="找商品，例如：衛生紙、鮮奶" />
      <div role="group" aria-label="商品分類" className="grid grid-cols-5 gap-1.5">
        {groups.map((x) => (
          <button key={x} type="button" aria-pressed={g === x} onClick={() => pick(() => { setG(g === x ? "" : x); setSub(""); })} className={`flex flex-col items-center rounded-xl border px-0.5 py-1.5 text-[11px] leading-tight transition ${g === x ? "border-accent bg-accent-50 font-semibold text-accent" : "border-transparent bg-card"} ${count.get(x) ? "" : "text-mute"}`}>
            <span aria-hidden className={`text-lg leading-6 ${count.get(x) ? "" : "opacity-40 grayscale"}`}>{GROUPS[x].emoji}</span>
            {/* 窄手機放不下四個字：兩個字一組換行（生鮮／蔬果），不會拆成「生鮮蔬／果」 */}
            <span className="text-center">{GROUPS[x].label.match(/../g)!.map((w) => <span key={w} className="inline-block">{w}</span>)}</span>
            <span className={`text-[10px] font-normal ${g === x ? "" : "text-mute"}`}>{count.get(x) ?? 0}</span>
          </button>
        ))}
      </div>
      {g && <SubShelf all={live} pool={pool} g={g} sub={sub} onPick={(x) => pick(() => setSub(x))} />}
      <div className="flex flex-wrap gap-1.5">
        {(["bogo", "second", "off"] as ItemKind[]).filter((x) => live.some((i) => i.k === x)).map((x) => (
          <button key={x} type="button" aria-pressed={k === x} onClick={() => pick(() => setK(k === x ? "" : x))} className={chip(k === x)}>
            {ITEM_KIND[x].emoji} {ITEM_KIND[x].label}
          </button>
        ))}
        {live.some((i) => i.m) && (
          <>
            {([["no", "🙌 不用會員卡"], ["yes", "💳 會員價"]] as const).map(([x, l]) => (
              <button key={x} type="button" aria-pressed={card === x} onClick={() => pick(() => setCard(card === x ? "" : x))} className={chip(card === x)}>
                {l}
              </button>
            ))}
          </>
        )}
        {(ending > 0 && ending < live.length) && (
          <button type="button" aria-pressed={soon} onClick={() => pick(() => setSoon(!soon))} className={chip(soon)}>⏰ 今明天結束 {ending}</button>
        )}
      </div>
      {list.length ? (
        <>
          <div className="flex items-center justify-between gap-2 text-xs text-mute">
            <p role="status">{list.length.toLocaleString()} 項</p>
            <label className="flex items-center gap-1">
              排序
              <select value={by} onChange={(e) => pick(() => setBy(e.target.value as ItemSort))} className="rounded-lg border border-oat-300 bg-card px-1.5 py-1 text-xs text-ink">
                {(Object.keys(ITEM_SORT) as ItemSort[]).filter((x) => x !== "soon" || live.some((i) => i.e)).map((x) => <option key={x} value={x}>{ITEM_SORT[x]}</option>)}
              </select>
            </label>
          </div>
          <ul className="rounded-xl bg-card px-3">
            {list.slice(0, n).map((i, x) => (
              <ItemRow key={`${i.id ?? i.n}${x}`} i={i} shop={bookKey} day={day} />
            ))}
          </ul>
          {list.length > n && (
            <button type="button" onClick={() => setN(n + STEP)} className="w-full rounded-full border border-oat-300 bg-card py-2 text-xs font-medium">
              再看 {Math.min(STEP, list.length - n)} 項
            </button>
          )}
        </>
      ) : (
        <p role="status" className="py-2 text-center text-xs text-mute">
          本檔沒有符合的商品。
          <button type="button" onClick={() => pick(() => { setQ(""); setG(""); setSub(""); setK(""); setCard(""); setSoon(false); })} className="ml-1 text-accent underline">看全部</button>
        </p>
      )}
      <p className="text-[11px] leading-relaxed text-mute">
        價格抄自<a href={book.page} target="_blank" rel="noopener noreferrer" className="underline">{name}{book.online ? "線上購物" : "官網"}</a>（{md(book.at)} 讀取），{book.online ? "只列比原價便宜 15% 以上和買一送一這類的，門市價格可能不同" : "各門市販售品項可能不同，以現場標示為準"}。不列酒類。
      </p>
    </section>
  );
}
