"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { itemUnitText, kindOf, unitNote } from "@/lib/compare";
import { itemEmoji } from "@/lib/item-emoji";
import { itemUrl, priceText, shopName } from "@/lib/market";
import type { PriceBook } from "@/lib/market-client";
import { acked, newsOf, nowOf, settle, type News, type Priced, type Saved } from "@/lib/my-items";
import { useDay } from "@/lib/use-day";
import { dropItem, hasBell, updateItems, useItems } from "@/lib/use-items";
import { Failed, Line, Loading, md, Shop, usePrices, yuan } from "./Compare";
import { ItemButtons } from "./ItemButtons";

type Now = { x: Saved; own?: Priced; mate?: Priced; news: News | null };
/** 存起來的每一項配上現在的價錢 */
function useNow(list: Saved[], data: PriceBook | null, day: string): Now[] {
  return useMemo(() => (data ? list.map((x) => {
    const { own, mate } = nowOf(x, data, day);
    return { x, own, mate, news: newsOf(x, own, mate) };
  }) : []), [list, data, day]);
}
const newsText = ({ kind, i, save }: News, x: Saved) =>
  kind === "back" ? `又有特價了：${priceText(i)}` : `${kind === "other" ? "另一家更便宜：" : ""}${x.p.toLocaleString()} → ${i.a ? "平均 " : ""}${i.p.toLocaleString()} 元，省 ${yuan(Math.round(save))}`;

/**
 * 追蹤的商品降價了：寫在頁面最上面。有追蹤才下載價格；沒追蹤的人什麼都看不到、也不花流量。
 * link＝放在首頁：有消息才出現，點了到超市頁看。
 */
export function PriceAlert({ day: serverDay, link = false, onOpen }: { day: string; link?: boolean; onOpen?: () => void }) {
  const day = useDay(serverDay);
  const items = useItems();
  const list = useMemo(() => items.filter((x) => x.bell), [items]);
  const { data, failed } = usePrices(list.length > 0);
  useEffect(() => {
    if (data) updateItems((x) => settle(x, data, day));
  }, [data, day, items]);
  const hits = useNow(list, data, day).filter((n): n is Now & { news: News } => Boolean(n.news)).sort((a, b) => b.news.save / b.x.p - a.news.save / a.x.p);
  // 這次才開始追蹤的先不放這一條：按一下整頁往下掉，會按錯
  const [had, setHad] = useState(false);
  useEffect(() => {
    // localStorage 只能在瀏覽器端讀
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHad(hasBell());
  }, []);
  if (!list.length || (!hits.length && (link || !had))) return null;
  const open = "shrink-0 rounded-full border border-oat-300 bg-card px-3 py-1.5 text-xs font-medium text-ink";
  const all = link ? <Link href="/market?my=bell" prefetch={false} className={open}>看追蹤清單</Link> : <button type="button" onClick={onOpen} className={open}>看追蹤清單</button>;
  if (!hits.length)
    return (
      <section aria-label="降價提醒" className="flex items-center justify-between gap-2 rounded-2xl border border-oat-300/70 bg-card px-4 py-2.5 text-xs text-mute">
        <span>🔔 追蹤 {list.length} 項・{failed ? "價格暫時載不到" : data ? "目前沒有降價" : "看價格中…"}</span>
        {all}
      </section>
    );
  const ack = (k?: string) => updateItems((x) => {
    const h = hits.find((n) => n.x.k === x.k && (!k || k === x.k));
    return h ? acked(x, h.news) : x;
  });
  return (
    <section aria-label="降價提醒" className="space-y-2 rounded-3xl border border-accent/50 bg-accent-50 p-4">
      <h2 className="text-sm font-bold text-accent">🔔 你追蹤的 {hits.length} 項{hits.every((n) => n.news.kind === "drop") ? "降價了" : "有好價錢"}</h2>
      <ul className="space-y-2">
        {hits.slice(0, 3).map(({ x, news }) => (
          <li key={x.k} className="flex items-start gap-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[13px] leading-snug [overflow-wrap:anywhere]"><span aria-hidden>{itemEmoji(news.i)} </span>{x.n}</span>
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs"><Shop k={news.i.shop} /><b className="tabular-nums">{newsText(news, x)}</b>{news.i.t && <span className="text-[11px]">{news.i.t}</span>}</span>
            </span>
            <button type="button" aria-label={`知道了：${x.n}`} onClick={() => ack(x.k)} className="shrink-0 rounded-full border border-accent/40 px-2.5 py-1 text-[11px] font-medium text-accent">知道了</button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs">{hits.length > 3 ? `還有 ${hits.length - 3} 項` : ""}</span>
        <span className="flex gap-2">
          {hits.length > 1 && <button type="button" onClick={() => ack()} className={open}>全部知道了</button>}
          {all}
        </span>
      </div>
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p role="status" className="px-2 py-10 text-center text-sm leading-relaxed text-mute">{children}</p>;

/** 目前沒有特價的：留著名字和上次的價錢，可以拿掉 */
function Gone({ x, what }: { x: Saved; what: "fav" | "bell" }) {
  const url = itemUrl(x);
  return (
    <li className="flex items-start gap-2 border-b border-oat-300/50 py-2 text-mute last:border-0">
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="block break-words text-[13px] leading-snug [overflow-wrap:anywhere]"><span aria-hidden className="opacity-50 grayscale">{itemEmoji(x)} </span>{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="underline decoration-oat-300 underline-offset-2">{x.n}</a> : x.n}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-[11px]"><Shop k={x.shop} />目前沒有特價・{md(x.on)} 是 {x.p.toLocaleString()} 元</span>
      </span>
      <button type="button" aria-label={`拿掉：${x.n}`} onClick={() => dropItem(x.k, what)} className="shrink-0 rounded-full border border-oat-300 bg-card px-2.5 py-1 text-[11px] font-medium">拿掉</button>
    </li>
  );
}

/** 收藏拿出來比：同一種東西換算單價排好；另一家有同款也寫出來 */
function Favs({ list }: { list: Now[] }) {
  const here = list.filter((n) => n.own);
  const groups = new Map<string, Now[]>();
  for (const n of here) {
    const k = n.own!.x && n.own!.v !== undefined ? n.own!.x : "";
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  // 兩項以上才比得起來；落單的放一起，只列單價和另一家的同款
  const sets = [...groups].filter(([k, l]) => k && l.length > 1).sort((a, b) => b[1].length - a[1].length);
  const rest = [...groups].filter(([k, l]) => !k || l.length < 2).flatMap(([, l]) => l).sort((a, b) => a.x.c.localeCompare(b.x.c));
  const gone = list.filter((n) => !n.own);
  const other = ({ own, mate }: Now) => {
    if (!own || !mate) return null;
    const d = Math.round(mate.p - own.p);
    return (
      <p className="pb-2 text-[11px] text-mute">
        ⚖️ {shopName(mate.shop)}同款 {priceText(mate)}{mate.r ? "（平常價）" : ""}：{d === 0 ? "一樣價" : d > 0 ? `貴 ${yuan(d)}` : <b className="text-accent">便宜 {yuan(-d)}</b>}
      </p>
    );
  };
  return (
    <div className="space-y-4">
      {sets.map(([k, l]) => {
        const kind = kindOf(k)!;
        const rank = [...l].sort((a, b) => a.own!.v! - b.own!.v!);
        const tie = rank[1].own!.v! - rank[0].own!.v! < rank[0].own!.v! * 0.01;
        return (
          <div key={k}>
            <h3 className="text-sm font-semibold">{kind.emoji} {kind.label}・{l.length} 項比單價</h3>
            <ol>
              {rank.map((n, x) => (
                <li key={n.x.k} className="border-b border-oat-300/50 last:border-0">
                  <ul><Line i={n.own!} rank={x + 1} best={x === 0 && !tie} unit={itemUnitText(kind, n.own!)} /></ul>
                  <div className="pl-7">{other(n)}</div>
                </li>
              ))}
            </ol>
          </div>
        );
      })}
      {rest.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">{sets.length ? "🧺 其他收藏" : "🧺 你的收藏"}</h3>
          {!sets.length && <p className="text-xs text-mute">同一種東西收藏兩項以上（例如兩款衛生紙），這裡會自動換算單價排名次。</p>}
          <ul>
            {rest.map((n) => (
              <li key={n.x.k} className="border-b border-oat-300/50 last:border-0">
                <ul><Line i={n.own!} {...(unitNote(n.own!) && { unit: unitNote(n.own!) })} /></ul>
                {other(n)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {gone.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">💤 目前沒有特價</h3>
          <ul>{gone.map((n) => <Gone key={n.x.k} x={n.x} what="fav" />)}</ul>
        </div>
      )}
    </div>
  );
}

/** 追蹤中：追蹤那天 → 現在，便宜的在前面 */
function Bells({ list }: { list: Now[] }) {
  const diff = ({ x, own }: Now) => (own && own.u === x.u ? Math.round(own.p - x.p) : 0);
  const here = list.filter((n) => n.own).sort((a, b) => Number(Boolean(b.news)) - Number(Boolean(a.news)) || diff(a) / a.x.p - diff(b) / b.x.p);
  const gone = list.filter((n) => !n.own);
  return (
    <div className="space-y-4">
      {here.length > 0 && (
        <ul>
          {here.map((n) => {
            const { x, own, mate } = n;
            const d = diff(n);
            return (
              <li key={x.k} className="space-y-1.5 border-b border-oat-300/50 py-2.5 last:border-0">
                <span className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 break-words text-[13px] leading-snug [overflow-wrap:anywhere]"><span aria-hidden>{itemEmoji(own!)} </span>{itemUrl(own!) ? <a href={itemUrl(own!)} target="_blank" rel="noopener noreferrer" className="underline decoration-oat-300 underline-offset-2">{x.n}</a> : x.n}</span>
                  <span className={`shrink-0 text-right text-sm font-bold tabular-nums ${d < 0 ? "text-accent" : d > 0 ? "text-mute" : ""}`}>
                    {d < 0 ? `⬇️ 省 ${yuan(-d)}` : d > 0 ? `⬆️ 貴 ${yuan(d)}` : "＝ 沒變"}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="min-w-0 space-y-0.5 text-[11px] text-mute">
                    <span className="flex flex-wrap items-center gap-x-1.5"><Shop k={x.shop} /><b className="text-ink">現在 {priceText(own!)}</b>{own!.t}</span>
                    <span className="block tabular-nums">{md(x.on)} 開始追蹤時 {x.p.toLocaleString()} 元{mate ? `・${shopName(mate.shop)}同款 ${mate.p.toLocaleString()} 元` : ""}</span>
                  </span>
                  <ItemButtons i={own!} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {gone.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">💤 目前沒有特價</h3>
          <p className="text-xs text-mute">又開始特價時會寫在這一頁最上面。</p>
          <ul>{gone.map((n) => <Gone key={n.x.k} x={n.x} what="bell" />)}</ul>
        </div>
      )}
    </div>
  );
}

/** 我的清單：收藏比價、追蹤中 */
export default function MyItems({ day, tab, onTab, onFind }: { day: string; tab: "fav" | "bell"; onTab: (t: "fav" | "bell") => void; onFind: () => void }) {
  const items = useItems();
  const { data, failed } = usePrices(items.length > 0);
  const now = useNow(items, data, day);
  const [favs, bells] = [now.filter((n) => n.x.fav), now.filter((n) => n.x.bell)];
  const n = { fav: items.filter((x) => x.fav).length, bell: items.filter((x) => x.bell).length };
  const find = <button type="button" onClick={onFind} className="mt-3 block w-full rounded-full bg-accent px-4 py-2 font-medium text-on-accent">去價差排行挑商品</button>;
  return (
    <div className="space-y-3">
      <div role="group" aria-label="看哪一份" className="grid grid-cols-2 gap-1.5">
        {([["fav", "❤️ 收藏比價"], ["bell", "🔔 追蹤中"]] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => onTab(k)} className={`rounded-2xl border px-2 py-2.5 text-sm transition ${tab === k ? "border-accent bg-accent-50 font-semibold text-accent" : "border-oat-300/70 hover:border-accent"}`}>
            {l} {n[k]}
          </button>
        ))}
      </div>
      <div role="region" aria-label="我的清單" className="min-h-[26rem] rounded-2xl border border-accent/40 p-3">
        {!n[tab] ? (
          tab === "fav" ? <Empty>還沒有收藏。<br />在商品右下角按「❤️ 收藏」，就能拿到這裡一起比單價。{find}</Empty> : <Empty>還沒有追蹤。<br />在商品右下角按「🔔 追蹤」，降價時會寫在這一頁最上面。{find}</Empty>
        ) : failed ? <Failed /> : !data ? <Loading /> : tab === "fav" ? <Favs list={favs} /> : <Bells list={bells} />}
      </div>
      <p className="text-[11px] leading-relaxed text-mute">清單只存在這台裝置，換手機或清除瀏覽器資料就會不見。價格大約每 3 天重新讀一次，打開網站時才會檢查，不會傳通知到手機。</p>
    </div>
  );
}
