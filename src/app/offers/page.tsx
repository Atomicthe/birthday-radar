import type { Metadata } from "next";
import { getOffers, sortOffers } from "@/lib/data";
import OfferBrowser from "../OfferBrowser";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;


export const metadata: Metadata = {
  title: "壽星優惠查詢：依類別、期間、條件篩選",
  description: "依火鍋、燒肉、吃到飽等類別，以及生日當天／當月、是否要先加入會員，快速篩選全台壽星優惠。",
  alternates: { canonical: "/offers" },
};

export default async function OffersPage() {
  const offers = sortOffers(await getOffers());
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">找壽星優惠</h1>
      <OfferBrowser offers={offers} />
    </div>
  );
}
