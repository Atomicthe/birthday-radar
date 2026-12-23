import type { Metadata } from "next";
import Link from "next/link";
import { getOffers, sortOffers } from "@/lib/data";
import { costOf, isZeroBar } from "@/lib/offers";
import OfferBrowser from "../OfferBrowser";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "免消費壽星優惠：生日不用花錢就能拿的贈品、免費餐點",
  description: "整理生日不用消費就能領的壽星優惠：免費餐點、飲料、甜點、贈品。標出要不要先加入會員、要不要預約、生日當天或整個月能用。",
  alternates: { canonical: "/free" },
};

export default async function FreePage() {
  const all = sortOffers(await getOffers());
  const offers = all.filter((o) => !o.expired && costOf(o) === "free");
  const zero = offers.filter(isZeroBar).length;
  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <JsonLd data={[itemListLd("免消費壽星優惠", offers), crumbsLd([["免消費", "/free"]])]} />
        <h1 className="text-2xl font-bold">🆓 免消費壽星優惠</h1>
        <p className="text-sm text-mute">
          生日不用花錢就拿得到的：共 {offers.length} 家，其中 {zero} 家是「零門檻」（不用先加會員、不用預約，帶證件去就能拿）。
          其餘的要先加入會員或預約，點卡片看怎麼領。
        </p>
        <p className="text-xs text-mute">「免消費」是依領取條件判斷；條件沒寫清楚的不列入。實際以店家公告為準，出發前看一下官網或 App。</p>
      </header>
      {offers.length ? (
        <OfferBrowser offers={offers} initial={{ sort: "free" }} />
      ) : (
        <p className="text-sm text-mute">還在整理中，每天自動更新。也可以到<Link href="/" className="text-accent underline">找優惠</Link>看全部。</p>
      )}
    </div>
  );
}
