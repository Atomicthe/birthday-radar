import type { Metadata } from "next";
import { getOffers, sortOffers } from "@/lib/data";
import { hasRoomData } from "@/lib/filter";
import OfferBrowser from "../OfferBrowser";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;


export const metadata: Metadata = {
  title: "公司聚餐、慶生聚餐找餐廳：人數、低消一次篩",
  description: "同事慶生、部門聚餐找餐廳：輸入人數、低消預算，找出有壽星優惠又坐得下的餐廳。",
  alternates: { canonical: "/party" },
};

export default async function PartyPage() {
  const offers = sortOffers(await getOffers());
  const room = hasRoomData(offers);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">🍻 聚餐找餐廳</h1>
        <p className="mt-1 text-sm text-mute">同事慶生、部門聚餐：先選這次有沒有壽星，再設定人數{room ? "、低消和包廂" : "和低消"}，找出坐得下的店。</p>
      </div>
      <OfferBrowser offers={offers} party />
      <p className="rounded-xl bg-oat-200/60 p-3 text-xs text-mute">
        人數、低消是「壽星優惠」本身的條件。{room ? "包廂與包廂低消通常每間分店都不同，" : "要包廂的話，"}訂位時請直接向分店確認。
      </p>
    </div>
  );
}
