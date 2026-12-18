import type { Metadata } from "next";
import OfferBrowser from "../OfferBrowser";

export const metadata: Metadata = {
  title: "壽星優惠查詢：依類別、期間、條件篩選",
  description: "依火鍋、燒肉、吃到飽等類別，以及生日當天／當月、是否要先加入會員，快速篩選全台壽星優惠。",
  alternates: { canonical: "/offers" },
};

export default function OffersPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">找壽星優惠</h1>
      <OfferBrowser />
    </div>
  );
}
