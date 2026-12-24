import type { Metadata } from "next";
import { getOffers, getReach } from "@/lib/data";
import { trustOf } from "@/lib/offers";
import { REPORT_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "資料來源與回報",
  description: "壽星優惠資料的整理方式、查證狀態與回報管道。",
  alternates: { canonical: "/about" },
};

export const revalidate = 86400;

export default async function AboutPage() {
  const [OFFERS, REACH] = await Promise.all([getOffers(), getReach()]);
  const verified = OFFERS.filter((o) => trustOf(o) === "official").length;
  const multi = OFFERS.filter((o) => trustOf(o) === "multi").length;
  return (
    <div className="max-w-2xl space-y-5 text-sm leading-relaxed">
      <h1 className="text-xl font-bold">資料來源與回報</h1>
      <p>
        目前收錄 {OFFERS.length} 個品牌：<b>{verified}</b> 個已和品牌官方公告核對過（✓ 官方查證），<b>{multi}</b> 個有兩個以上的網站寫法一致，
        其餘標示「待查證」的只有一個媒體來源，內容可能已經變動。
      </p>
      <h2 className="pt-2 font-semibold">資料怎麼來的</h2>
      <p>
        系統每小時自動讀取各媒體公開的 RSS 與新聞網站地圖，找出壽星優惠和餐飲優惠相關的文章，由 AI 整理成品牌、優惠、條件等欄位，
        再用規則檢查：品牌名稱和每一個數字都必須在原文找得到，對不上的就不收。同一個品牌會合併所有來源，
        超過一年沒有任何來源再提到、或活動期限已過的，會標示「可能已過期」。
        系統也會到品牌官網讀取壽星／會員頁（讀到的標示「官方查證」）和門市頁（整理成分店地址）；分店的約略座標由地址的路段推算（© OpenStreetMap 貢獻者），
        你所在的行政區由內政部國土測繪中心的公開服務在你的瀏覽器裡查詢。銀行、信用卡的持卡人生日優惠不收錄。
        本站只記錄事實欄位並附上原文連結，不轉載文章內容，也遵守各網站的 robots.txt。
      </p>
      <p>每一筆都附上來源連結與最後查證日期。優惠、期間與門市規定一律以品牌官方公告為準，出發前請先向店家確認。</p>
      <h2 id="sources" className="scroll-mt-24 pt-2 font-semibold">查了哪些網站（{REACH.media.length + REACH.official.length} 個）</h2>
      <p>
        <b>新聞與美食媒體 {REACH.media.length} 個</b>，每小時看一次有沒有新文章：{REACH.media.join("、")}。
      </p>
      {REACH.official.length > 0 && (
        <p>
          <b>品牌官網 {REACH.official.length} 個</b>，已經拿來對照優惠內容：{REACH.official.join("、")}。
        </p>
      )}
      <p className="text-xs text-mute">讀不到或停止更新的網站不算在內，數量會隨時變動。本站與這些媒體、品牌沒有合作關係。</p>
      <h2 className="pt-2 font-semibold">隱私</h2>
      <p>本站不需要註冊。你輸入的生日只存在這台裝置的瀏覽器（localStorage）裡，不會傳到任何伺服器；清除瀏覽器資料就會刪除。超市頁追蹤、收藏的商品也一樣。使用「附近」時，你的位置只在手機上計算距離，不會傳到本站。</p>
      <h2 className="pt-2 font-semibold">發現過期或錯誤？</h2>
      {REPORT_URL ? (
        <a href={REPORT_URL} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full bg-accent px-4 py-2 text-on-accent">回報給我們</a>
      ) : (
        <p className="text-mute">回報表單準備中。</p>
      )}
    </div>
  );
}
