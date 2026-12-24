import type { Metadata } from "next";
import { taipeiToday } from "@/lib/article-dates";
import { getDeals } from "@/lib/data";
import { isShop } from "@/lib/deals";
import { crumbsLd, JsonLd } from "@/lib/seo";
import DealFinder from "../deals/DealFinder";

// 自己一個分頁：只送超市、超商的資料。逐項特價另外由 /api/market 給，點開才下載
export const revalidate = 86400;

export const metadata: Metadata = {
  title: "超市優惠整理：全聯買一送一、萬家福、美廉社、愛買本檔特價比價",
  description: "日常買菜先看這裡：全聯、萬家福特價商品可以直接搜尋、換算單位價格一起比，還有美廉社、愛買、楓康、大全聯、好市多和四大超商這一檔的活動與日期，都附出處。",
  alternates: { canonical: "/market" },
};

export default async function MarketPage() {
  const all = await getDeals();
  const brands = all.brands.filter((b) => isShop(b.cat));
  const keys = new Set(brands.map((b) => b.key));
  const data = { ...all, brands, deals: all.deals.filter((d) => keys.has(d.key)) };
  const items = brands.reduce((n, b) => n + (b.items ?? 0), 0);
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <JsonLd data={[crumbsLd([["超市優惠", "/market"]])]} />
        <h1 className="text-2xl font-bold">🛒 超市優惠</h1>
        <p className="text-sm text-mute">
          買菜前先看：{brands.length} 家超市、超商這一檔在辦什麼{items ? `，${items.toLocaleString()} 項特價換算成單位價格，一起比` : ""}。
        </p>
      </header>
      <DealFinder data={data} day={taipeiToday()} preset="market" solo />
    </div>
  );
}
