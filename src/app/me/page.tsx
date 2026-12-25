import type { Metadata } from "next";
import { getOffers } from "@/lib/data";
import CalendarSubscribe from "../CalendarSubscribe";
import MoveData from "../MoveData";
import MyBirthday from "../MyBirthday";
import MyMembers from "../MyMembers";
import MyPlan from "../MyPlan";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;


export const metadata: Metadata = {
  title: "我的生日：會員提前註冊提醒、生日月攻略",
  description: "輸入生日，自動列出哪些品牌要在生日前先加入會員、先下載 App 或先訂位，一鍵加到手機行事曆。",
  alternates: { canonical: "/me" },
};

export default async function MePage() {
  const offers = await getOffers();
  const live = offers.filter((o) => !o.expired); // 攻略要看得到之前挑過的，所以給全部
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">🎂 我的生日</h1>
      <MyBirthday offers={live} />
      <MyPlan offers={offers} />
      <MyMembers offers={live} />
      <CalendarSubscribe />
      <MoveData />
      <div className="space-y-2 rounded-xl bg-oat-200/60 p-4 text-sm text-mute">
        <p className="font-semibold text-ink">為什麼要提前？</p>
        <p>很多品牌的壽星券是在生日的「前一個月」就發到會員帳戶，例如每月 15 日或 20 日發下個月的券，月底才加入會員就可能錯過。</p>
        <p>「加到行事曆」會下載一個 .ics 檔，iPhone 點開即可加入；Google 日曆可在電腦版「設定 → 匯入」。</p>
        <p>「訂閱日曆」不用下載：日曆 App 會自己定期回來抓，新品牌的提前註冊提醒會自動出現。</p>
      </div>
    </div>
  );
}
