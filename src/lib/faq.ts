import { usableOn, type DealData } from "./deals";
import { needsJoin, type Offer } from "./offers";

/** 常見問題：數字都從資料算，資料變了答案跟著變；算不出來（0）的那一句就不寫 */
export type QA = { q: string; a: string };

export function birthdayFaq(offers: Offer[]): QA[] {
  const live = offers.filter((o) => !o.expired);
  const only = (p: string) => live.filter((o) => o.perks.length > 0 && o.perks.every((x) => x.period === p)).length;
  const [day, month] = [only("day"), live.filter((o) => o.perks.some((x) => x.period === "month")).length];
  const join = live.filter(needsJoin).length;
  const free = live.length - join;
  return [
    { q: "壽星優惠只有生日當天能用嗎？", a: `不一定，每張卡片都標了「生日當天」「生日當週」或「生日當月」。${month ? `目前有 ${month} 個品牌整個生日月都能用，` : ""}${day ? `${day} 個只有生日當天。` : ""}` },
    { q: "要提早多久加入會員？", a: `很多品牌是生日月開始前就要是會員，月初才發得到券。${join ? `目前有 ${join} 個品牌要先加入會員，` : ""}到「我的生日」輸入生日，會照期限排好，也能加到手機行事曆。` },
    { q: "不想加入會員，有哪些可以用？", a: `按「不用先加入會員」就只留下不用提早入會的${free ? `，目前有 ${free} 個品牌` : ""}。記得帶有生日的證件，各家規定寫在卡片的完整條件裡。` },
    { q: "一個人可以用嗎？", a: "卡片上有寫「幾人以上」的才有限制；原文沒提到的不會標，訂位時問一下比較保險。要照人數和低消挑，用「聚餐」那一頁最快。" },
    { q: "優惠會不會已經沒有了？", a: "每一筆都附來源連結和查證日期，跟官方核對過的標「✓ 官方查證」。卡片展開後可以按「👎 好像沒有了」，系統會優先重新讀那家的官網。" },
  ];
}

export function dealsFaq(data: Pick<DealData, "brands" | "deals">, day: string): QA[] {
  const now = data.deals.filter((d) => usableOn(d, day)).length;
  return [
    { q: "這些優惠不用生日也能用嗎？", a: `對，這一頁都是一般優惠：買一送一、第二件半價、折扣、免費送。${now ? `今天能用的有 ${now.toLocaleString()} 則，` : ""}有壽星的話，上面切到「有壽星」就會換成生日優惠。` },
    { q: "「沒寫期限」是什麼意思？", a: "原文沒有寫到哪一天結束，網站從報導那天起放 10 天就會自動拿掉。出發前建議先問一下店家。" },
    { q: "外送平台的優惠也有嗎？", a: "有。那一則會標「限外送平台」，只能用 App 或會員的標「限 App／會員」，只有門市的標「限門市」；沒標的就是原文沒特別限制。" },
    { q: "多久更新一次？", a: "系統每天看好幾次新聞和美食網站，新的優惠多半半天內就會出現，過期的自動移除。只有一天的快閃活動可能來不及收，出門前可以再看一下店家的公告。每一則下面都有原文連結。" },
  ];
}

export const DRINKS_FAQ: QA[] = [
  { q: "飲料價格準嗎？", a: "價格是從品牌官網的菜單整理的，每天檢查有沒有換新菜單。很多品牌北、中、南價格不同，看得出地區的會分開列。外送平台通常比較貴，實際以門市為準。" },
  { q: "看得到甜度、冰塊可以怎麼調嗎？", a: "可以。切到「價目表・糖冰」，點開品牌會列出官網寫的甜度、冰塊和加料價錢。官網沒寫的就不列。" },
  { q: "怎麼找附近今天有優惠的？", a: "先在最上面設定地點，再按「本週優惠」，就會由近到遠排，只留今天或這週能用的。" },
  { q: "生日可以免費喝哪一家？", a: "按「壽星優惠」就會列出有生日優惠的手搖品牌。有些要先加入會員或下載 App，點開卡片看得到。" },
];
