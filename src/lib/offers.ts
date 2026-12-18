// 壽星優惠的資料型別與共用常數（前後端都能用；實際資料在資料庫，見 data.ts）
// 規則：只記錄事實欄位並用自己的話寫，不整段轉抄媒體文字；每筆都留來源。

export type Category = "hotpot" | "bbq" | "buffet" | "restaurant" | "dessert" | "hotel";
export type Tag = "free-meal" | "age-count" | "gift" | "discount" | "points";
export type Period = "day" | "month" | "window" | "unknown";

/** 需要「事先」做的事，用來算出提醒日期 */
export type Advance =
  | { what: string; kind: "beforeMonth" } // 生日月開始前要完成（例：註冊會員）
  | { what: string; kind: "prevMonthDay"; day: number } // 生日前一個月的某日發券，之前要是會員
  | { what: string; kind: "daysBefore"; days: number }; // 用餐日前 N 天要預約

export type Perk = { period: Period; text: string };

export type Source = { title: string; url: string; date: string; type: "media" | "official"; site?: string };

export type Offer = {
  slug: string;
  brand: string;
  group?: string;
  category: Category;
  tags: Tag[];
  perks: Perk[];
  conditions: string[];
  advance?: Advance[];
  validUntil?: string; // YYYY-MM-DD
  /** 提到這個優惠的所有來源，新的在前 */
  sources: Source[];
  /** 最近一次有來源提到它的日期（文章日期），用來判斷是否過期 */
  lastSeen: string;
  verifiedAt: string | null; // 最後一次對照官方資料的日期
  aliases?: string[]; // 其他寫法，例如英文名、分店名，用來合併同一品牌
  createdAt?: string; // 第一次被收錄的日期
  /** 聚餐資訊（給「聚餐找餐廳」篩選用）；沒查到就不要填，頁面會顯示「未確認」 */
  party?: Party;
};

export type Party = {
  minSpend?: number; // 壽星優惠的低消（元）
  minPeople?: number; // 優惠至少要幾人同行
  maxPeople?: number; // 優惠／訂位人數上限
  serviceFee?: number; // 服務費 %
  room?: "yes" | "some" | "no"; // 包廂：全部分店有／部分分店有／沒有
  roomMinSpend?: string; // 包廂低消（常依分店、時段不同，用文字記）
  roomPeople?: string; // 包廂可坐人數，例「8–12 人」
};

export const CATEGORIES: Record<Category, { label: string; emoji: string; seo: string }> = {
  hotpot: { label: "火鍋", emoji: "🍲", seo: "火鍋壽星優惠" },
  bbq: { label: "燒肉", emoji: "🥩", seo: "燒肉壽星優惠" },
  buffet: { label: "吃到飽", emoji: "🍽️", seo: "吃到飽壽星優惠" },
  restaurant: { label: "餐廳", emoji: "🍴", seo: "餐廳生日優惠" },
  dessert: { label: "甜點蛋糕", emoji: "🍰", seo: "蛋糕甜點生日優惠" },
  hotel: { label: "住宿", emoji: "🏨", seo: "飯店住宿壽星優惠" },
};

export const TAGS: Record<Tag, { label: string; emoji: string; seo: string }> = {
  "free-meal": { label: "壽星免費吃", emoji: "🆓", seo: "壽星免費吃、幾人同行一人免費" },
  "age-count": { label: "幾歲送幾個", emoji: "🔢", seo: "幾歲送幾隻、幾歲送幾片" },
  gift: { label: "送贈品", emoji: "🎁", seo: "壽星送蛋糕、送贈品" },
  discount: { label: "壽星折扣", emoji: "💸", seo: "壽星打折優惠" },
  points: { label: "點數加倍", emoji: "✨", seo: "生日點數加倍" },
};

export const PERIOD_LABEL: Record<Period, string> = {
  day: "生日當天",
  month: "生日當月",
  window: "生日前後",
  unknown: "期間未載明",
};

export const usedCategories = (offers: Offer[]) => [...new Set(offers.map((o) => o.category))];
export const usedTags = (offers: Offer[]) => [...new Set(offers.flatMap((o) => o.tags))];

/** 可信度：官方查證 > 多個網站都這樣寫 > 只有一個來源 ；太久沒人提到 → 可能過期 */
export type Trust = "official" | "multi" | "single" | "stale";
export const STALE_DAYS = 400;
export function trustOf(o: Offer, today = new Date()): Trust {
  const age = (today.getTime() - new Date(o.lastSeen).getTime()) / 86400000;
  if (o.verifiedAt) return "official";
  if (age > STALE_DAYS) return "stale";
  const sites = new Set(o.sources.filter((s) => (today.getTime() - new Date(s.date).getTime()) / 86400000 <= STALE_DAYS).map((s) => s.site ?? new URL(s.url).hostname));
  return sites.size >= 2 ? "multi" : "single";
}

export const needsAdvance = (o: Offer) => (o.advance ?? []).some((a) => a.kind !== "daysBefore");
