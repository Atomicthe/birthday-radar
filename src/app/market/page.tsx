import type { Metadata } from "next";
import { taipeiToday } from "@/lib/article-dates";
import { getDeals } from "@/lib/data";
import { isShop } from "@/lib/deals";
import { crumbsLd, JsonLd } from "@/lib/seo";
import DealFinder from "../deals/DealFinder";
import type { QA } from "@/lib/faq";
import Faq from "../Faq";

// 自己一個分頁：只送超市、超商的資料。逐項特價另外由 /api/market 給，點開才下載
export const revalidate = 86400;

export const metadata: Metadata = {
  title: "超市優惠整理：全聯買一送一、萬家福、美廉社、愛買本檔特價比價",
  description: "日常買菜先看這裡：全聯、萬家福特價商品可以直接搜尋、換算單位價格一起比，還有美廉社、愛買、楓康、大全聯、好市多和四大超商這一檔的活動與日期，都附出處。",
  alternates: { canonical: "/market" },
};

const FAQ: QA[] = [
  { q: "價格多久更新一次？", a: "全聯每一檔換檔就重新讀官網的特價清單，萬家福線上購物大約每 3 天讀一次，其他超市和超商每天看官網有沒有新活動。每一區下面都寫了價格是哪一天讀的，實際價格以店家標示為準。" },
  { q: "單位價格怎麼算？", a: "把特價後要付的錢，除以總容量或總數量。例如任 2 包 99 元、每包 100 抽，就是 99 元除以 200 抽。飲料看每 100 毫升、衛生紙看每 100 抽，包裝大小不同也能直接比。" },
  { q: "為什麼只有全聯和萬家福有單價？", a: "目前只有這兩家在官網公開每一項的價格。美廉社、愛買、楓康、大全聯、好市多和超商只公布活動內容，所以列活動和日期，不列單價。" },
  { q: "追蹤降價會傳通知到手機嗎？", a: "不會。打開網站時才會檢查，降價會寫在超市頁最上面，首頁也看得到。清單只存在你的手機，不用註冊。" },
  { q: "地下室沒訊號，還看得到買菜清單嗎？", a: "看得到。收藏過商品之後，看過的頁面會在手機裡留一份，沒網路也能打開清單、打勾，畫面會註明是什麼時候存的。價格是上次連上網路時的。" },
  { q: "可以把買菜清單傳給家人嗎？", a: "可以。收藏商品後到「我的清單 → 買菜清單」按「傳給家人」，對方打開連結就看得到現在的價錢，也能整份加進自己的收藏。蔥、蛋這種沒有特價的東西，也可以自己打字加進清單。" },
];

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
      <Faq list={FAQ} />
    </div>
  );
}
