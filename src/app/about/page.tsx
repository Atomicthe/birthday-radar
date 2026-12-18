import type { Metadata } from "next";
import { OFFERS } from "@/lib/offers";
import { REPORT_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "資料來源與回報",
  description: "壽星優惠資料的整理方式、查證狀態與回報管道。",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  const verified = OFFERS.filter((o) => o.verifiedAt).length;
  return (
    <div className="max-w-2xl space-y-5 text-sm leading-relaxed">
      <h1 className="text-xl font-bold">資料來源與回報</h1>
      <p>
        目前收錄 {OFFERS.length} 個品牌，其中 <b>{verified}</b> 個已和品牌官方公告核對過（標示「✓ 官方查證」），
        其餘標示「待查證」的資料整理自公開的媒體報導，內容可能已經變動。
      </p>
      <p>每一筆都附上來源連結與最後查證日期。優惠、期間與門市規定一律以品牌官方公告為準，出發前請先向店家確認。</p>
      <h2 className="pt-2 font-semibold">隱私</h2>
      <p>本站不需要註冊。你輸入的生日只存在這台裝置的瀏覽器（localStorage）裡，不會傳到任何伺服器；清除瀏覽器資料就會刪除。</p>
      <h2 className="pt-2 font-semibold">發現過期或錯誤？</h2>
      {REPORT_URL ? (
        <a href={REPORT_URL} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full bg-accent px-4 py-2 text-white">回報給我們</a>
      ) : (
        <p className="text-mute">回報表單準備中。</p>
      )}
    </div>
  );
}
