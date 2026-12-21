import type { Metadata } from "next";
import { getOffers, sortOffers } from "@/lib/data";
import DrinkFinder from "./DrinkFinder";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;

export const metadata: Metadata = {
  title: "手搖飲壽星優惠：依口味找附近的飲料店（奶茶、鮮奶茶、水果茶、咖啡）",
  description: "生日喝飲料：依口味（純茶、奶茶、鮮奶茶、水果茶、果汁、咖啡）和優惠方式（免費一杯、買一送一、折扣）找你附近有壽星優惠的手搖飲。",
  alternates: { canonical: "/drinks" },
};

export default async function DrinksPage() {
  const offers = sortOffers(await getOffers()).filter((o) => o.category === "drinks");
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">🧋 生日喝手搖</h1>
        <p className="text-sm text-mute">先選想喝的口味，再看附近哪幾家有壽星優惠、怎麼領。</p>
      </header>
      <DrinkFinder offers={offers} />
    </div>
  );
}
