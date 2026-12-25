import { getDeals, getOffers, sortOffers } from "@/lib/data";
import { birthdayFaq } from "@/lib/faq";
import { JsonLd, websiteLd } from "@/lib/seo";
import HomeShell from "./HomeShell";
import OfferBrowser from "./OfferBrowser";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;

export const metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  const [offers, general] = await Promise.all([getOffers(), getDeals()]);
  return (
    <HomeShell birthday faq={birthdayFaq(offers)}>
      <JsonLd data={websiteLd()} />
      {/* 找優惠＋附近：類別格子、地點（可略過）、條件與結果都在首頁 */}
      <OfferBrowser offers={sortOffers(offers)} home general={general.brands.length} others={general.brands.map((b) => b.name)} />
    </HomeShell>
  );
}
