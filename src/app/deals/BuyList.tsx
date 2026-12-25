"use client";

import { itemEmoji } from "@/lib/item-emoji";
import { priceText, shopName } from "@/lib/market";
import { costOfItem, endOf, packCost, qtyOf, samePairs, type Priced, type Saved } from "@/lib/my-items";
import { shoppingCardSpec } from "@/lib/share-market";
import type { Extra } from "@/lib/extras-list";
import { clearExtras } from "@/lib/use-extras";
import { clearGot, setGot, setQty } from "@/lib/use-items";
import ShareCard from "../ShareCard";
import { md, Name, Shop, yuan } from "./Compare";
import Extras from "./Extras";

export type Now = { x: Saved; own?: Priced; mate?: Priced };

/** 買幾份：− 1 ＋ */
function Qty({ x, n }: { x: Saved; n: number }) {
  const b = "flex h-7 w-7 items-center justify-center text-base leading-none disabled:opacity-30";
  return (
    <span role="group" aria-label={`買幾份：${x.n}`} className="flex shrink-0 items-center rounded-full border border-oat-300 bg-card text-ink">
      <button type="button" aria-label="少一份" disabled={n <= 1} onClick={() => setQty(x.k, n - 1)} className={b}>−</button>
      <span className="min-w-5 text-center text-xs font-semibold tabular-nums" aria-live="polite">{n}</span>
      <button type="button" aria-label="多一份" disabled={n >= 20} onClick={() => setQty(x.k, n + 1)} className={b}>＋</button>
    </span>
  );
}

/**
 * 買菜清單：收藏的商品照店家分好，帶去店裡一項一項打勾；算好每一家要付多少（「任 2 包 99 元」就算 99 元）。
 * 打勾後留在原位，不會跳走。
 */
export default function BuyList({ list, day, extra, kinds, onLook, children }: { list: Now[]; day: string; /** 自己加的 */ extra: Extra[]; kinds: Set<string>; onLook: (kind: string) => void; /** 價格還沒好、還沒有收藏時放的話 */ children?: React.ReactNode }) {
  const here = list.filter((n): n is Now & { own: Priced } => Boolean(n.own));
  const gone = list.length - here.length;
  const shops = [...new Set(here.map((n) => n.own.shop))].map((s) => ({ s, l: here.filter((n) => n.own.shop === s).sort((a, b) => a.own.c.localeCompare(b.own.c)) })).sort((a, b) => b.l.length - a.l.length);
  const todo = here.filter((n) => !n.x.got);
  const sum = (l: (Now & { own: Priced })[]) => l.reduce((t, n) => t + costOfItem(n.own, n.x), 0);
  const [need, done] = [extra.filter((x) => !x.got), extra.filter((x) => x.got).length];
  const got = here.length - todo.length + done;
  const pair = samePairs(todo);
  return (
    <div className="space-y-4">
      {children}
      {!here.length && gone > 0 && <p role="status" className="px-2 py-6 text-center text-sm leading-relaxed text-mute">收藏的 {gone} 項目前都沒有特價，等下一檔再來看。</p>}
      {(here.length > 0 || extra.length > 0) && !children && <p className="rounded-2xl bg-oat-200/60 px-3 py-2.5 text-sm">
        {todo.length + need.length ? <>還要買 <b>{todo.length + need.length}</b> 項{todo.length > 0 && <>，{need.length ? "特價的" : ""}約 <b className="tabular-nums text-accent">{yuan(sum(todo))}</b></>}</> : <>✅ {got} 項都買到了</>}
        {shops.length > 1 && todo.length > 0 && <span className="text-xs text-mute">（{shops.length} 家店）</span>}
        {pair && (
          <span className="mt-1 block text-xs text-mute">
            ⚖️ 其中 {pair.n} 項兩家都有同款：{pair.rows.map((r) => `${shopName(r.shop)}約 ${yuan(r.cost)}${r.r ? "（含平常價）" : ""}`).join("、")}
            {pair.save > 0 ? <b className="text-accent">，一起在{shopName(pair.rows[0].shop)}買省 {yuan(pair.save)}</b> : "，差不多"}
          </span>
        )}
      </p>}
      {shops.map(({ s, l }) => {
        const left = l.filter((n) => !n.x.got);
        return (
          <section key={s} aria-label={`在${shopName(s)}買`}>
            <h3 className="flex items-baseline justify-between gap-2 text-sm font-semibold">
              <span className="flex items-center gap-1.5"><Shop k={s} />{l.length} 項</span>
              <span className="text-xs font-normal tabular-nums text-mute">{left.length ? `還要 ${yuan(sum(left))}` : "買齊了 ✅"}</span>
            </h3>
            <ul>
              {l.map(({ x, own }) => {
                const pack = packCost(own);
                const n = qtyOf(x);
                const end = endOf(own);
                return (
                  <li key={x.k} className={`flex items-start gap-2.5 border-b border-oat-300/50 py-2.5 last:border-0 ${x.got ? "opacity-55" : ""}`}>
                    <input type="checkbox" checked={Boolean(x.got)} onChange={(e) => setGot(x.k, e.target.checked)} aria-label={`買到了：${x.n}`} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--c-accent)]" />
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className={`block break-words text-[13px] leading-snug [overflow-wrap:anywhere] ${x.got ? "line-through" : ""}`}><span aria-hidden>{itemEmoji(own)} </span><Name i={own} /></span>
                      <span className="block text-[11px] leading-relaxed text-mute">
                        {[own.t ?? priceText(own), own.m && "💳 要會員卡", end && end <= nextDay(day) && `⏰ ${end === day ? "今天" : "明天"}最後一天`, end && end > nextDay(day) && `到 ${md(end)}`].filter(Boolean).join("・")}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-bold tabular-nums">{yuan(costOfItem(own, x))}</span>
                      {pack.n > 1 && <span className="text-[11px] text-mute">{pack.n * n} {own.u}</span>}
                      <Qty x={x} n={n} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <Extras list={extra} kinds={kinds} onLook={onLook} />
      {gone > 0 && here.length > 0 && <p className="text-xs text-mute">另外 {gone} 項目前沒有特價，沒有算進來。</p>}
      <div className="flex flex-wrap justify-center gap-2 text-sm">
        {todo.length + need.length > 0 && !children && <ShareCard spec={shoppingCardSpec(todo.map((n) => ({ i: n.own, n: qtyOf(n.x) })), need.map((x) => x.t))} label="📤 傳給家人" mode="text" className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent" />}
        {got > 0 && <button type="button" onClick={() => clearGot(done ? { n: done, undo: clearExtras() } : undefined)} className="rounded-full border border-oat-300 bg-card px-4 py-2">🧹 拿掉買到的 {got} 項</button>}
      </div>
    </div>
  );
}
const nextDay = (d: string) => new Date(Date.parse(d) + 86400_000).toISOString().slice(0, 10);
