import type { Metadata } from "next";
import Link from "next/link";
import { getOffers, sortOffers } from "@/lib/data";
import OfferBrowser from "../OfferBrowser";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "素食壽星優惠：蔬食餐廳、有素食選項的生日優惠整理",
  description: "整理有壽星優惠的素食、蔬食餐廳，以及有素食餐點可選的餐廳品牌，標出生日當天或當月、低消與領取條件。",
  alternates: { canonical: "/veg" },
};

export default async function VegPage() {
  const offers = sortOffers(await getOffers()).filter((o) => !o.expired && (o.diet === "veg" || o.diet === "veg-option"));
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <JsonLd data={[itemListLd("素食壽星優惠", offers), crumbsLd([["素食", "/veg"]])]} />
        <h1 className="text-2xl font-bold">🥬 素食壽星優惠</h1>
        <p className="text-sm text-mute">純素／蔬食品牌，以及官網或報導寫到有素食餐點的餐廳。素食種類（全素、蛋奶素、五辛）各店不同，請出發前向店家確認。</p>
      </header>
      {offers.length ? <OfferBrowser offers={offers} /> : <p className="text-sm text-mute">還在整理中，每天自動更新。也可以到<Link href="/" className="text-accent underline">找優惠</Link>看全部。</p>}
    </div>
  );
}
