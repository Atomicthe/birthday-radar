import type { Metadata } from "next";
import { getOffers, sortOffers } from "@/lib/data";
import CakeFinder from "./CakeFinder";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "生日蛋糕安排：附近的蛋糕店、有壽星優惠的甜點品牌",
  description: "找你附近（或餐廳附近）的蛋糕店，以及有壽星優惠的甜點、烘焙品牌；也可以反過來從蛋糕店找附近的壽星優惠餐廳。",
  alternates: { canonical: "/cake" },
};

export default async function CakePage() {
  const offers = sortOffers(await getOffers()).filter((o) => !o.expired);
  const sweet = offers.filter((o) => o.category === "dessert" || o.category === "bakery" || (o.category === "cafe" && o.perks.some((p) => /蛋糕/.test(p.text))));
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">🎂 生日蛋糕安排</h1>
        <p className="text-sm text-mute">訂好餐廳，再找附近的蛋糕店；或先挑蛋糕，再找附近的壽星優惠餐廳。</p>
      </header>
      <CakeFinder sweet={sweet} />
    </div>
  );
}
