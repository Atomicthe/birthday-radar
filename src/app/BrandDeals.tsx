"use client";

import { byUrgency, isLive, type Deal } from "@/lib/deals";
import { dowOf, useDay } from "@/lib/use-day";
import DealLine from "./DealLine";

/** 一個品牌目前不用生日也能用的優惠（品牌頁、聚餐頁）；過期的在讀者的瀏覽器直接拿掉，不用重新產生頁面 */
export default function BrandDeals({ deals, day: serverDay, title, box = "", empty = null, link = true }: { deals: Deal[]; day: string; title: string; /** 外框樣式 */ box?: string; empty?: React.ReactNode; link?: boolean }) {
  const day = useDay(serverDay);
  const live = deals.filter((d) => isLive(d, day)).sort(byUrgency(day));
  if (!live.length) return empty;
  return (
    <section className={`space-y-2 ${box}`}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="space-y-1.5">
        {live.map((d) => (
          <DealLine key={d.id} d={d} day={day} dow={dowOf(day)} link={link} />
        ))}
      </ul>
    </section>
  );
}
