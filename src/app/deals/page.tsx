import type { Metadata } from "next";
import { taipeiToday } from "@/lib/article-dates";
import { getDeals, getOffers } from "@/lib/data";
import { dealsFaq } from "@/lib/faq";
import { crumbsLd, JsonLd } from "@/lib/seo";
import HomeShell from "../HomeShell";
import DealFinder from "./DealFinder";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;

export const metadata: Metadata = {
  title: "全台餐廳優惠整理：買一送一、半價、吃到飽折扣，今天能用的一次看",
  description: "不用生日也能用的餐廳優惠：火鍋、燒肉、速食、吃到飽、甜點、手搖飲的買一送一、第二件半價、折扣與免費送，標明到哪天、要不要會員，還能找附近的店。",
  alternates: { canonical: "/deals" },
};

export default async function DealsPage() {
  const [data, offers] = await Promise.all([getDeals(), getOffers()]);
  const day = taipeiToday();
  return (
    <HomeShell birthday={false} faq={dealsFaq(data, day)}>
      <JsonLd data={[crumbsLd([["餐廳優惠", "/deals"]])]} />
      <DealFinder data={data} day={day} birthday={offers.filter((o) => !o.expired).length} others={offers.filter((o) => !o.expired).map((o) => o.brand)} />
    </HomeShell>
  );
}
