import type { Metadata } from "next";
import { taipeiToday } from "@/lib/article-dates";
import { getDeals, getHolidays } from "@/lib/data";
import { festivals, zoneCards } from "@/lib/festivals";
import { crumbsLd, JsonLd } from "@/lib/seo";
import FestivalBanner from "../FestivalBanner";
import FestivalList from "./FestivalList";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "節慶優惠專區：跨年、春節、母親節、中秋、連假吃什麼",
  description: "跨年元旦、春節年菜、情人節、母親節、端午、中秋、聖誕節，每個節慶快到時自動整理餐廳、手搖、超商、超市的限定優惠。",
  alternates: { canonical: "/festival" },
};

export default async function FestivalIndex() {
  const [data, h] = await Promise.all([getDeals(), getHolidays()]);
  const day = taipeiToday();
  const cards = zoneCards(data, day, h);
  return (
    <div className="space-y-6">
      <JsonLd data={crumbsLd([["節慶專區", "/festival"]])} />
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">🎊 節慶專區</h1>
        <p className="text-sm leading-relaxed text-mute">節慶快到時專區會自己開張，把限定優惠照日期排好；過完就收起來。</p>
      </header>
      <FestivalBanner cards={cards} day={day} />
      <section className="space-y-2">
        <h2 className="text-lg font-bold">接下來一整年</h2>
        <FestivalList list={festivals(h, day)} open={cards.map((c) => c.f.id)} day={day} />
      </section>
    </div>
  );
}
