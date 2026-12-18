// 壽星優惠的資料型別與共用常數（前後端都能用；實際資料在資料庫，見 data.ts）
// 規則：只記錄事實欄位並用自己的話寫，不整段轉抄媒體文字；每筆都留來源。

export type Category =
  | "hotpot" | "bbq" | "buffet" | "steak" | "japanese" | "korean" | "chinese" | "thai" | "western" | "bar"
  | "cafe" | "dessert" | "drinks" | "bakery" | "fastfood" | "restaurant"
  | "hotel" | "fun" | "beauty" | "shopping";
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
  expired?: boolean; // 活動期限已過（過期巡查標記；有新文章或官網再提到會清掉）
  /** 提到這個優惠的所有來源，新的在前 */
  sources: Source[];
  /** 最近一次有來源提到它的日期（文章日期），用來判斷是否過期 */
  lastSeen: string;
  verifiedAt: string | null; // 最後一次對照官方資料的日期
  aliases?: string[]; // 其他寫法，例如英文名、分店名，用來合併同一品牌
  createdAt?: string; // 第一次被收錄的日期
  /** 聚餐資訊（給「聚餐找餐廳」篩選用）；沒查到就不要填，頁面會顯示「未確認」 */
  party?: Party;
  /** 其他細節，例如「需出示證件」「可外帶」「不可併用」「限內用」 */
  details?: { k: string; v: string }[];
  /** 品牌官網（從文章連結或維基數據取得） */
  website?: string;
  /** 文章或官網提到有分店的縣市（地圖用；有分店資料後以分店為準） */
  cities?: string[];
  /** 分類版本：舊資料重新分類用 */
  catV?: number;
};

/** 分店（官網門市頁整理而來） */
export type Branch = {
  slug: string; // 品牌
  name: string; // 分店名
  address: string;
  city: string; // 例：臺北市
  district: string; // 例：大同區
  lat?: number;
  lon?: number;
  /** exact＝官網座標；road＝依路名估算（約略）；none＝只知道行政區 */
  precision: "exact" | "road" | "none";
  phone?: string;
  source: string; // 來源網址
  at: string; // 收錄日期
  tried?: string; // 上次嘗試換算座標的日期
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

export const CATEGORIES: Record<Category, { label: string; emoji: string; seo: string; group: "food" | "sweet" | "life" }> = {
  hotpot: { label: "火鍋", emoji: "🍲", seo: "火鍋壽星優惠", group: "food" },
  bbq: { label: "燒肉", emoji: "🥩", seo: "燒肉壽星優惠", group: "food" },
  buffet: { label: "吃到飽", emoji: "🍽️", seo: "吃到飽壽星優惠", group: "food" },
  steak: { label: "牛排", emoji: "🥩", seo: "牛排館壽星優惠", group: "food" },
  japanese: { label: "日式・壽司", emoji: "🍣", seo: "日式料理、壽司壽星優惠", group: "food" },
  korean: { label: "韓式", emoji: "🥘", seo: "韓式料理壽星優惠", group: "food" },
  chinese: { label: "中式・台菜", emoji: "🥟", seo: "中式、台菜、港式餐廳壽星優惠", group: "food" },
  thai: { label: "泰式・南洋", emoji: "🍛", seo: "泰式、東南亞料理壽星優惠", group: "food" },
  western: { label: "西式・義式", emoji: "🍝", seo: "義大利麵、西式餐廳壽星優惠", group: "food" },
  bar: { label: "居酒屋・酒吧", emoji: "🍻", seo: "居酒屋、酒吧壽星優惠", group: "food" },
  restaurant: { label: "其他餐廳", emoji: "🍴", seo: "餐廳生日優惠", group: "food" },
  fastfood: { label: "速食", emoji: "🍔", seo: "速食店生日優惠", group: "food" },
  cafe: { label: "咖啡・早午餐", emoji: "☕", seo: "咖啡廳、早午餐壽星優惠", group: "sweet" },
  dessert: { label: "甜點蛋糕", emoji: "🍰", seo: "蛋糕甜點生日優惠", group: "sweet" },
  drinks: { label: "手搖飲", emoji: "🧋", seo: "手搖飲生日優惠", group: "sweet" },
  bakery: { label: "麵包烘焙", emoji: "🥐", seo: "麵包店生日優惠", group: "sweet" },
  hotel: { label: "住宿", emoji: "🏨", seo: "飯店住宿壽星優惠", group: "life" },
  fun: { label: "樂園・娛樂", emoji: "🎡", seo: "遊樂園、電影、KTV 壽星優惠", group: "life" },
  beauty: { label: "美妝保養", emoji: "💄", seo: "美妝保養生日禮", group: "life" },
  shopping: { label: "購物百貨", emoji: "🛍️", seo: "百貨、購物生日禮", group: "life" },
};

export const CATEGORY_GROUPS = { food: "吃飯", sweet: "甜點飲料", life: "玩樂生活" } as const;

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
  if (o.expired || (o.validUntil && o.validUntil < today.toISOString().slice(0, 10))) return "stale";
  if (o.verifiedAt && (today.getTime() - new Date(o.verifiedAt).getTime()) / 86400000 <= STALE_DAYS) return "official";
  if (age > STALE_DAYS) return "stale";
  const sites = new Set(o.sources.filter((s) => (today.getTime() - new Date(s.date).getTime()) / 86400000 <= STALE_DAYS).map((s) => s.site ?? new URL(s.url).hostname));
  return sites.size >= 2 ? "multi" : "single";
}

export const needsAdvance = (o: Offer) => (o.advance ?? []).some((a) => a.kind !== "daysBefore");
