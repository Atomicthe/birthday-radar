import type { Metadata } from "next";
import { taipeiToday } from "@/lib/article-dates";
import { getDrinks, getOffers, sortOffers } from "@/lib/data";
import { DRINKS_FAQ } from "@/lib/faq";
import Faq from "../Faq";
import DrinkFinder from "./DrinkFinder";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;

export const metadata: Metadata = {
  title: "手搖飲優惠雷達：本週買一送一、第二杯半價、附近手搖、壽星優惠",
  description: "手搖飲本週優惠一次看：買一送一、第二杯半價、今天能用的優惠；依口味（奶茶、鮮奶茶、水果茶、咖啡）和距離找附近的手搖店，也有手搖飲壽星優惠。",
  alternates: { canonical: "/drinks" },
};

export default async function DrinksPage() {
  const [all, raw] = await Promise.all([getOffers(), getDrinks()]);
  const offers = sortOffers(all).filter((o) => o.category === "drinks");
  // 手搖 agent 還沒整理到的壽星優惠品牌也列進來（key 用品牌頁的 slug，分店資料同一個 key）
  const linked = new Set(raw.brands.map((b) => b.slug).filter(Boolean));
  const data = { ...raw, brands: [...raw.brands, ...offers.filter((o) => !linked.has(o.slug)).map((o) => ({ key: o.slug, name: o.brand, slug: o.slug, ...(o.styles?.length && { styles: o.styles }) }))] };
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <JsonLd data={[crumbsLd([["手搖雷達", "/drinks"]]), itemListLd("手搖飲壽星優惠", offers)]} />
        <h1 className="text-2xl font-bold">🧋 手搖雷達</h1>
        <p className="text-sm text-mute">今天哪家買一送一、附近有什麼手搖、生日能免費喝哪杯，一頁看完。</p>
      </header>
      <DrinkFinder offers={offers} data={data} day={taipeiToday()} />
      <Faq list={DRINKS_FAQ} />
    </div>
  );
}
