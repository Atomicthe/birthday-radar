import type { Metadata } from "next";
import Link from "next/link";
import { getOffers, sortOffers } from "@/lib/data";
import OfferCard from "../OfferCard";

export const revalidate = 21600;

export const metadata: Metadata = {
  title: "素食壽星優惠：蔬食餐廳、有素食選項的生日優惠整理",
  description: "整理有壽星優惠的素食、蔬食餐廳，以及有素食餐點可選的餐廳品牌，標出生日當天或當月、低消與領取條件。",
  alternates: { canonical: "/veg" },
};

export default async function VegPage() {
  const offers = sortOffers(await getOffers());
  const veg = offers.filter((o) => o.diet === "veg");
  const option = offers.filter((o) => o.diet === "veg-option");
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">🥬 素食壽星優惠</h1>
        <p className="text-sm text-mute">素食種類（全素、蛋奶素、五辛）各店不同，請出發前向店家確認。也可以到<Link href="/offers" className="text-accent underline">找優惠</Link>用「素食可」篩選。</p>
      </header>
      <section className="space-y-3">
        <h2 className="font-bold">純素／蔬食品牌（{veg.length}）</h2>
        {veg.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{veg.map((o) => <OfferCard key={o.slug} o={o} />)}</div>
        ) : (
          <p className="text-sm text-mute">還在整理中，每天自動更新。</p>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-bold">有素食選項的餐廳（{option.length}）</h2>
        {option.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{option.map((o) => <OfferCard key={o.slug} o={o} />)}</div>
        ) : (
          <p className="text-sm text-mute">還在整理中，每天自動更新。</p>
        )}
      </section>
    </div>
  );
}
