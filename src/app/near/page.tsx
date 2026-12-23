import type { Metadata } from "next";
import { getOffers, sortOffers } from "@/lib/data";
import NearFinder from "./NearFinder";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "我附近的壽星優惠：方圓 1 公里內的餐廳生日優惠",
  description: "打開定位，找你附近 1～50 公里內有壽星優惠的餐廳分店；也可以直接選縣市、行政區。位置只在你的手機上計算，不會上傳。",
  alternates: { canonical: "/near" },
};

export default async function NearPage() {
  const offers = sortOffers(await getOffers()).filter((o) => !o.expired);
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">📍 我附近的壽星優惠</h1>
        <p className="text-sm text-mute">位置只在你的手機上計算，不會上傳到本站。</p>
      </header>
      <NearFinder offers={offers} />
    </div>
  );
}
