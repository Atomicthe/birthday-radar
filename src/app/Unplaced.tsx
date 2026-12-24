"use client";

import { useState, type ReactNode } from "react";

const FIRST = 30;

/** 條件符合、但不知道這一帶有沒有分店的品牌：直接列出來，不用點開。有壽星、沒有壽星兩邊共用 */
export default function Unplaced<T>({ items, card }: { items: T[]; card: (x: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const list = all ? items : items.slice(0, FIRST);
  return (
    <section aria-labelledby="unplaced" className="space-y-3 pt-2">
      <div>
        <h2 id="unplaced" className="scroll-mt-20 text-sm font-semibold">📍 條件符合、但分店位置還沒收錄的（{items.length}）</h2>
        <p className="mt-1 text-xs text-mute">你附近可能也有店，網站還不知道位置。點卡片裡的「Google 地圖」就能查。</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">{list.map(card)}</div>
      {items.length > list.length && (
        <button type="button" onClick={() => setAll(true)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {items.length} 個</button>
      )}
    </section>
  );
}

/** 「共 N 個品牌」後面：還有幾家不知道位置，按了捲過去 */
export const UnplacedHint = ({ n }: { n: number }) =>
  n > 0 ? <>，<a href="#unplaced" className="whitespace-nowrap underline decoration-oat-300 underline-offset-2">另有 {n} 家位置未收錄 ↓</a></> : null;
