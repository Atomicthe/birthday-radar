"use client";

import { useState, type ReactNode } from "react";
import type { Offer } from "@/lib/offers";
import OfferCard from "./OfferCard";

export type CardItem = { o: Offer; near?: string; extra?: ReactNode };

/**
 * 一長串優惠卡片：先畫前面幾張，按「看全部」再畫其他的。
 * 每張卡的內容都不少，兩三百張一次畫好的話一頁會有 3 MB，手機開很慢、也很吃流量額度。
 */
export default function CardList({ items, first = 30, className = "sm:grid-cols-2 lg:grid-cols-3" }: { items: CardItem[]; first?: number; className?: string }) {
  const [all, setAll] = useState(false);
  const list = all || items.length <= first + 6 ? items : items.slice(0, first);
  return (
    <div className="space-y-3">
      <div className={`grid gap-3 ${className}`}>
        {list.map(({ o, near, extra }) =>
          extra ? (
            <div key={o.slug} className="space-y-2">
              <OfferCard o={o} near={near} />
              {extra}
            </div>
          ) : (
            <OfferCard key={o.slug} o={o} near={near} />
          ),
        )}
      </div>
      {list.length < items.length && (
        <button type="button" onClick={() => setAll(true)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {items.length} 個</button>
      )}
    </div>
  );
}
