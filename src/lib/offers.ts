// 壽星優惠的資料型別與共用常數（前後端都能用；實際資料在資料庫，見 data.ts）
// 規則：只記錄事實欄位並用自己的話寫，不整段轉抄媒體文字；每筆都留來源。

export type Category =
  | "hotpot" | "bbq" | "buffet" | "steak" | "japanese" | "korean" | "chinese" | "thai" | "western" | "bar"
  | "cafe" | "dessert" | "drinks" | "bakery" | "fastfood" | "restaurant"
  | "hotel" | "fun" | "beauty" | "shopping";
export type Tag = "free-meal" | "age-count" | "gift" | "discount" | "points";
/** 葷素：veg = 純素／蔬食品牌；veg-option = 有素食可選；normal（或沒標）= 一般（葷食） */
export type Diet = "veg" | "veg-option" | "normal";
export const DIET_LABEL: Record<Diet, string> = { veg: "🥬 純素／蔬食", "veg-option": "🥬 有素食選項", normal: "一般" };
/** 葷素篩選只對吃的類別有意義 */
export const isFood = (o: { category: Category }) => CATEGORIES[o.category]?.group !== "life";

/** 優惠可以用的期間：當天、生日前後幾天（window，用 before／after 天數）、當週、當月、看不出來 */
export type Period = "day" | "window" | "week" | "month" | "unknown";

/** 需要「事先」做的事，用來算出提醒日期 */
export type Advance =
  | { what: string; kind: "beforeMonth" } // 生日月開始前要完成（例：註冊會員）
  | { what: string; kind: "prevMonthDay"; day: number } // 生日前一個月的某日發券，之前要是會員
  | { what: string; kind: "daysBefore"; days: number }; // 用餐日前 N 天要預約

/** before／after：生日前幾天、後幾天可以用（只有 window 才有；0 = 當天） */
export type Perk = { period: Period; text: string; before?: number; after?: number };

export type Source = { title: string; url: string; date: string; type: "media" | "official"; site?: string; /** 網頁沒寫日期：date 是讀到的那天，不能當成最新 */ undated?: true };

/** 來源排序：有日期的新的在前，日期不明的排最後 */
export const bySourceDate = (a: Source, b: Source) => Number(Boolean(a.undated)) - Number(Boolean(b.undated)) || b.date.localeCompare(a.date);

export type Offer = {
  slug: string;
  /** 合併進來的重複品牌用過的網址代稱：舊網址轉到這裡，使用者存的清單也認得 */
  oldSlugs?: string[];
  brand: string;
  group?: string;
  category: Category;
  tags: Tag[];
  perks: Perk[];
  conditions: string[];
  advance?: Advance[];
  validUntil?: string; // YYYY-MM-DD
  diet?: Diet; // 葷素（沒標 = 一般）
  dietV?: number; // 素食判斷做過了沒
  periodV?: number; // 期間天數補過了沒
  expired?: boolean; // 活動期限已過（過期巡查標記；有新文章或官網再提到會清掉）
  /** 提到這個優惠的所有來源，新的在前 */
  sources: Source[];
  /** 送到瀏覽器時來源只留要用的幾個，這是原本有幾個（見 slimSources） */
  srcN?: number;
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
  /** 類型（例如火鍋的個人鍋／共鍋、麻辣），AI 從類別的固定選項裡挑；styleV＝做過了沒 */
  styles?: string[];
  styleV?: number;
  /** 包廂查過了沒（官網找「包廂」字樣；日期） */
  roomAt?: string;
  /** OpenStreetMap 分店補齊查過了沒（日期） */
  osmAt?: string;
  osmV?: number;
  /** 門檻（AI 對照條件判斷；true＝需要）：要不要消費、要不要先當會員、要不要預約。reqV＝判斷過了沒 */
  req?: Req;
  reqV?: number;
  untilV?: number; // 期限已經對照過原文
  /** 網友回報「好像沒有了」且還沒重新查證（日期）；重新查證或有新來源時清掉 */
  doubtAt?: string;
  /** 內容來自日期判斷錯誤的舊文章，等著重讀：記下已經試過的來源；下一篇讀到的直接取代，不沿用舊條件 */
  rewrite?: string[];
  /** 官方這一檔快結束時，媒體先報的下一檔（期限更晚）：這一檔到期那天自動換上 */
  next?: Pick<Offer, "tags" | "perks" | "conditions" | "advance" | "details"> & { validUntil: string; source: Source };
  /** 平常就有的優惠：被限時活動（週年慶、某月限定）蓋掉時先記著，活動結束自動換回來 */
  base?: Pick<Offer, "tags" | "perks" | "conditions" | "advance" | "details"> & { source: Source };
  /** 網友回報、站長確認過的補充（例如「App 內另有壽星券」），標示為未查證 */
  tips?: { at: string; text: string }[];
  /** 官網上的「加入會員」入口（官網 agent 從官網連結找到的，不是猜的；at＝找到的日期） */
  join?: { url: string; label: string; at: string };
};

/** 門檻：spend＝要消費；member＝要先成為會員／下載 App／加 LINE；booking＝要先訂位 */
/** 事先要做的事是「加會員、領券」（不是訂位）。「生日前 7 天完成註冊」也算 */
export const isJoinStep = (a: Advance) => a.kind !== "daysBefore" || /註冊|會員|下載|加入/.test(a.what);
export type Req = { spend: boolean; member: boolean; booking: boolean; /** 要達到某個會員等級（金卡、VIP、累積消費）才有：新加入的一般會員拿不到 */ tier?: boolean };
/** 門檻判斷版本：2＝多了「原文真的有寫嗎」的第二次確認 */
export const REQ_V = 2;
/** 期限對照原文的版本（agents/recheck.ts） */
export const UNTIL_V = 1;
// 打折、特價、加價購、升級、購票……都要先花錢
const SPEND_RE = /消費|低消|滿\s?\d+(?![\d\s]*[天日歲個])|購物(?!金|車|袋|網)|點(?:購|套餐|主餐|任一|餐|一)|點.{0,4}(?:杯|份|客|套)|購買|加購|用餐|內用|同行|陪同|付費|原價|結帳|入住|訂房|單筆|\d+(?:\.\d)?\s?折|折扣|打折|優惠價|特價|\d+\s?元|購票|升級|半價|加價|換購|製作|帳單|全單|專案|\d+\s?人以上|開場/;
const MEMBER_RE = /會員|卡友|\bapp\b|\bline\b|註冊|加入|綁定|官方帳號|點數卡|集點卡/i;
// 「限金卡／紅卡會員」「依會員等級」「限 VIP 會員」「過去一年消費滿…」：新會員拿不到（飯店「視房況升等」不算）
// 「年度消費門檻」「期間內消費門檻」「限黑鑽會員」也是
export const TIER_RE = /(?:年度|期間).{0,4}消費門檻|(?:黑鑽|鑽石|白金|尊榮|黑卡|紅卡|金卡)會員主?卡?|(?:金|紅|黑|銀|白金|鑽石|鑽|尊爵|頂級)卡(?:會員|以上|等級|友)|會員等級|依.{0,4}等級|(?:限|需為?|需是)\s?vip|vip會員|(?:累積|累計|年度|前一年|去年|過去.{0,6}(?:個月|年)).{0,6}消費(?:滿|達|金額)|等級(?:以上|會員)/i;
// 「免預約」「不用加會員」「無低消」不能因為有那幾個字就算要
const NOT_NEEDED_RE = /(?:免|無需|無須|毋須|不需要?|不須|不用|不必|不限|無)(?:要)?(?:先|事先|提前)?(?:加入?)?(?:會員|消費|低消|預約|訂位|註冊|下載\s?app)|非會員(?:也|亦|皆|都)?(?:可以?|適用|享有?)/gi;
// 店家寫明白是白送的（免費、兌換、招待）才算不用消費；餐廳只寫「送○○」多半要先用餐
const FREE_RE = /免費|免消費|兌換|招待|免低消/;
// 火鍋、燒肉店送的生肉片、肉盤：一定是用餐時才拿得到
const DINE_GIFT_RE = /肉盤|肉片|肉品|火鍋料|海鮮|蛤蜊|蝦/;
const DINE_CATS: Category[] = ["hotpot", "bbq", "buffet"];
/** 文字裡有沒有要求會員／App（「非會員也可以」不算） */
export const mentionsMember = (text: string) => MEMBER_RE.test(text.replace(NOT_NEEDED_RE, ""));
const BOOK_RE = /訂位|預約|預訂|事先告知|提前.{0,4}(?:告知|通知)/;
/** 條件文字一看就知道需要的（AI 判斷「不用」也以這個為準：寧可說要，不要讓人白跑） */
export function reqByText(o: Pick<Offer, "conditions" | "perks" | "advance" | "tags" | "category">): Req {
  const raw = [...o.conditions, ...o.perks.map((p) => p.text), ...(o.advance ?? []).map((a) => a.what)].join("；");
  const text = raw.replace(NOT_NEEDED_RE, "");
  const freeStuff = /(?:不需|不用|免|無).{0,2}(?:消費|低消)/.test(raw);
  const perks = o.perks.map((p) => p.text).join("；");
  // 吃到飽、火鍋、燒肉寫「壽星免費」：是跟大家一起用餐時免費，不是走進去就白吃
  const dineIn = !freeStuff && isFood(o) && (!FREE_RE.test(perks) || (DINE_CATS.includes(o.category) && (DINE_GIFT_RE.test(perks) || /壽星(?:本人)?免費/.test(perks))));
  return {
    // 住宿一定要訂房、付房錢
    spend: SPEND_RE.test(text) || dineIn || o.tags.some((t) => t === "discount" || t === "points") || o.category === "hotel",
    // 點數一定記在會員帳號裡
    member: MEMBER_RE.test(text) || TIER_RE.test(text) || o.tags.includes("points") || (o.advance ?? []).some(isJoinStep),
    booking: BOOK_RE.test(text) || (o.advance ?? []).some((a) => !isJoinStep(a)) || o.category === "hotel",
    tier: TIER_RE.test(text),
  };
}
/** 門檻；條件一條都沒寫、優惠文字也看不出要什麼 → null（不算零門檻） */
export function reqOf(o: Offer): Req | null {
  const t = reqByText(o);
  if (!o.conditions.length && !o.advance?.length) return t.spend || t.member || t.booking ? t : null;
  if (!o.req) return t;
  return { spend: o.req.spend || t.spend, member: o.req.member || t.member || Boolean(t.tier), booking: o.req.booking || t.booking, tier: t.tier };
}
/** 零門檻：不用消費、不用先當會員、不用預約 */
export const isZeroBar = (o: Offer) => {
  const r = reqOf(o);
  return Boolean(r && !r.spend && !r.member && !r.booking);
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
  precision: "exact" | "road" | "osm" | "none"; // osm＝OpenStreetMap 地圖資料（位置通常準，但可能已歇業）
  phone?: string;
  source: string; // 來源網址
  at: string; // 收錄日期
  tried?: string; // 上次嘗試換算座標的日期
  tries?: number; // 換算失敗幾次（3 次以後 30 天才再試）
};

export type Party = {
  minSpend?: number; // 壽星優惠的低消（元）
  minPeople?: number; // 優惠至少要幾人同行
  maxPeople?: number; // 優惠／訂位人數上限
  serviceFee?: number; // 服務費 %
  room?: "yes" | "some" | "no"; // 包廂：全部分店有／部分分店有／沒有
  roomMinSpend?: string; // 包廂低消（常依分店、時段不同，用文字記）
  roomPeople?: string; // 包廂可坐人數，例「8–12 人」
  roomSrc?: string; // 包廂資訊的出處（官網或聚餐文章）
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
  window: "生日前後",
  week: "生日當週",
  month: "生日當月",
  unknown: "期間未載明",
};

/** 篩選、排序用的順序（越短越嚴格） */
export const PERIOD_ORDER: Period[] = ["day", "window", "week", "month", "unknown"];

/** 顯示用：「生日前後 3 天」「生日起 7 天內」「生日前 3 天～後 7 天」 */
export function periodLabel(p: Pick<Perk, "period" | "before" | "after">) {
  if (p.period !== "window") return PERIOD_LABEL[p.period];
  const b = p.before ?? 0;
  const a = p.after ?? 0;
  if (!b && !a) return PERIOD_LABEL.window;
  if (b === a) return `生日前後 ${b} 天`;
  if (!b) return `生日起 ${a} 天內`;
  if (!a) return `生日前 ${b} 天內`;
  return `生日前 ${b} 天～後 ${a} 天`;
}
/** 寫成一句話（標題、分享、搜尋摘要）：「生日當月：打 9 折」；期間不明的只寫優惠，不要變成「期間未載明打 9 折」 */
export const perkLine = (p: Perk) => (p.period === "unknown" ? p.text : `${periodLabel(p)}：${p.text}`);

/** 從文字判斷期間（舊資料不花 AI 補上天數；也用來檢查 AI 的結果） */
export function periodFromText(text: string): Pick<Perk, "period" | "before" | "after"> | null {
  const t = text.replace(/[\s　]/g, "").replace(/[一二三四五六七八九十]+/g, (m) => String(zhNum(m)));
  let m = t.match(/前後各?(\d)(?:週|周|個?星期)/);
  if (m) return { period: "window", before: +m[1] * 7, after: +m[1] * 7 };
  m = t.match(/(?:生日)?前後各?(\d{1,2})[天日]/);
  if (m) return { period: "window", before: +m[1], after: +m[1] };
  m = t.match(/前後各?(\d)個月/);
  if (m) return { period: "window", before: +m[1] * 30, after: +m[1] * 30 };
  m = t.match(/生日(?:當天|當日)?(?:起|後)(\d)(?:週|周|個?星期)內/);
  if (m) return { period: "window", before: 0, after: +m[1] * 7 };
  m = t.match(/生日前(\d{1,2})[天日].{0,4}?後(\d{1,2})[天日]/);
  if (m) return { period: "window", before: +m[1], after: +m[2] };
  m = t.match(/生日(?:當天|當日)?(?:起|後)(\d{1,2})[天日]內/);
  if (m) return { period: "window", before: 0, after: +m[1] };
  m = t.match(/生日前(\d{1,2})[天日]內/);
  if (m) return { period: "window", before: +m[1], after: 0 };
  if (/生日當週|生日那週|生日週(?!年)/.test(t)) return { period: "week" };
  if (/生日當天|生日當日|生日那天|當[天日]壽星|當[天日]生日/.test(t)) return { period: "day" };
  if (/生日當月|生日月|當月壽星|壽星[當]?月/.test(t)) return { period: "month" };
  return null;
}

function zhNum(s: string) {
  const d: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (s === "十") return 10;
  if (s.startsWith("十")) return 10 + (d[s[1]] ?? 0);
  if (s.includes("十")) return (d[s[0]] ?? 0) * 10 + (d[s[2]] ?? 0);
  return Number([...s].map((c) => d[c] ?? 0).join(""));
}

export const usedCategories = (offers: Offer[]) => [...new Set(offers.map((o) => o.category))];
export const usedTags = (offers: Offer[]) => [...new Set(offers.flatMap((o) => o.tags))];

/** 活動已經過了公布的截止日（跟「太久沒人提到」不同：這是確定結束） */
export const ended = (o: Pick<Offer, "validUntil">, today = new Date()) => Boolean(o.validUntil && o.validUntil < new Date(today.getTime() + 8 * 3600_000).toISOString().slice(0, 10));

/** 可信度：官方查證 > 多個網站都這樣寫 > 只有一個來源 ；太久沒人提到 → 可能過期 */
export type Trust = "official" | "multi" | "single" | "stale";
export const STALE_DAYS = 400;
/**
 * 官網每個月會重看一次；連續 4 個月都沒再看到（頁面拿掉、改版）就不能再說「官方查證」，也不能擋住新的媒體報導。
 */
export const OFFICIAL_DAYS = 120;
export const officialFresh = (o: Pick<Offer, "verifiedAt">, today = new Date()) => Boolean(o.verifiedAt && (today.getTime() - Date.parse(o.verifiedAt)) / 86400000 <= OFFICIAL_DAYS);

/** 一共有幾個來源（瘦身過的也算得出原本的數量） */
export const srcCount = (o: Pick<Offer, "sources" | "srcN">) => o.srcN ?? o.sources.length;
const siteOf = (s: Source) => s.site ?? new URL(s.url).hostname;
/**
 * 送到瀏覽器的來源：畫面只列前兩個，其他的只拿來算可信度。
 * 可信度看「最近有沒有兩個不同的網站提到」，所以每個網站留最新的一筆、最多兩個網站就夠，不管哪一天打開結果都一樣。
 */
export function slimSources(list: Source[]): Pick<Offer, "sources" | "srcN"> {
  const newest = new Map<string, Source>();
  for (const s of list.filter((x) => !x.undated).sort((a, b) => b.date.localeCompare(a.date))) if (!newest.has(siteOf(s))) newest.set(siteOf(s), s);
  const keep = new Set([...list.slice(0, 2), ...[...newest.values()].slice(0, 2)]);
  const sources = list.filter((s) => keep.has(s)).map((s) => ({ title: "", url: list.indexOf(s) < 2 ? s.url : "", date: s.date, type: s.type, site: siteOf(s), ...(s.undated && { undated: s.undated }) }));
  return { sources, ...(sources.length < list.length && { srcN: list.length }) };
}

export function trustOf(o: Pick<Offer, "lastSeen" | "sources" | "verifiedAt" | "validUntil" | "expired">, today = new Date()): Trust {
  const age = (today.getTime() - new Date(o.lastSeen).getTime()) / 86400000;
  if (o.expired || ended(o, today)) return "stale";
  if (officialFresh(o, today)) return "official";
  if (age > STALE_DAYS) return "stale";
  const sites = new Set(o.sources.filter((s) => !s.undated && (today.getTime() - new Date(s.date).getTime()) / 86400000 <= STALE_DAYS).map((s) => s.site ?? new URL(s.url).hostname));
  return sites.size >= 2 ? "multi" : "single";
}

/** 要先加入會員、下載 App 才拿得到（「不用先加入會員」篩選用）：事先準備的步驟或條件裡任一處寫到都算 */
export const needsJoin = (o: Offer) => needsAdvance(o) || Boolean(reqOf(o)?.member);
export const needsAdvance = (o: Offer) => (o.advance ?? []).some(isJoinStep);

/** 各類別的「類型」選項（給幫我選與篩選用；AI 只能從這裡挑） */
/** 類型選項改版時，那個類別的品牌要重新標一次（手搖飲 2026-12-21 改成口味分類） */
export const styleVersion = (c: Category) => (c === "drinks" ? 2 : 1);
export const STYLES: Partial<Record<Category, string[]>> = {
  hotpot: ["個人鍋", "共鍋", "麻辣鍋", "壽喜燒", "涮涮鍋", "吃到飽", "海鮮鍋", "養生鍋"],
  bbq: ["吃到飽", "單點", "日式燒肉", "韓式烤肉", "桌邊代烤"],
  buffet: ["飯店自助餐", "火鍋吃到飽", "燒肉吃到飽", "海鮮", "甜點吃到飽"],
  steak: ["平價牛排", "高級牛排館", "套餐"],
  japanese: ["壽司", "迴轉壽司", "拉麵", "丼飯", "定食", "日式燒鳥", "割烹・無菜單"],
  korean: ["韓式烤肉", "部隊鍋", "韓式炸雞", "韓式家常"],
  chinese: ["台菜", "港式飲茶", "川湘菜", "江浙菜", "合菜・桌菜", "小吃"],
  thai: ["泰式", "越南", "南洋", "印度"],
  western: ["義大利麵", "披薩", "美式漢堡", "法式", "早午餐"],
  bar: ["居酒屋", "酒吧", "啤酒餐廳", "熱炒"],
  cafe: ["咖啡廳", "早午餐", "下午茶"],
  dessert: ["生日蛋糕", "冰品", "甜點店", "巧克力"],
  drinks: ["純茶", "奶茶", "鮮奶茶", "水果茶", "果汁・冰沙", "咖啡", "黑糖・珍珠", "多多・檸檬", "芋頭・穀物", "氣泡・特調"],
  fun: ["樂園", "電影", "KTV", "密室・桌遊", "運動"],
};

/** 贈品種類（從優惠文字判斷，不用 AI） */
export type GiftKind = "cake" | "dessert" | "drink" | "dish" | "meat" | "voucher" | "goods" | "photo";
export const GIFTS: Record<GiftKind, { label: string; emoji: string; re: RegExp }> = {
  cake: { label: "蛋糕", emoji: "🎂", re: /(?<!肉)蛋糕|cake/i },
  dessert: { label: "甜點・冰品", emoji: "🍨", re: /甜點|冰淇淋|米淇淋|霜淇淋|布丁|布蕾|鬆餅|冰品|雪冰|甜湯|麻糬|聖代|蛋塔|提拉米蘇|馬卡龍|瑪德蓮|司康|貝果|比司吉|巧克力|生乳捲|吐司|餅乾|核桃|摩摩喳喳/ },
  drink: { label: "飲料・酒", emoji: "🥤", re: /飲料|飲品|咖啡|紅茶|奶茶|果汁|啤酒|調酒|紅酒|香檳|氣泡|梅酒|茶飲|多多君/ },
  dish: { label: "招待菜", emoji: "🍽️", re: /小菜|前菜|主餐|主食|套餐|義大利麵|披薩|壽司|拉麵|麵線|炸物|炸雞|雞翅|鴨翅|雞柳|薯條|脆薯|烘蛋|壽桃|點心|湯品|鮮湯|辣湯|味噌湯|料理|贈菜|小.拼/ },
  meat: { label: "肉盤・海鮮", emoji: "🥩", re: /肉盤|肉片|肉品|肉丸|肉蛋糕|肉肉山|牛肉|牛肋|和牛|豬肉|松阪豚|羊肉|雞肉|牛排|海鮮|龍蝦|蝦|干貝|鮑魚|蛤蜊(?!鮮?湯)|帝王蟹|生魚片/ },
  voucher: { label: "折價券・點數", emoji: "🎟️", re: /折價券|折券|優惠券|抵用券|禮券|好禮券|禮物券|兌換券|禮金|點數|POINTS|購物金|回饋金/i },
  goods: { label: "禮品・周邊", emoji: "🎁", re: /禮物|禮品|贈品|禮盒|生日禮(?!金|券|遇)|周邊|公仔|馬克杯|保溫杯|隨行杯|杯子|提袋|禮袋|購物袋|卡片|貼紙|相框|帽|徽章|玩偶|頸枕|小禮/ },
  photo: { label: "慶生服務", emoji: "📸", re: /拍照|拍立得|慶生照|合照|唱生日歌|慶生服務|生日歌|布置|氣球/ },
};
// 「送、贈、招待、兌換」後面的才是贈品；「套餐 9 折」「蛋糕優惠價」是打折，不是送
const GIVE_RE = /送|贈|招待|免費|兌換|領取|獲得?/;
const PRICE_CUT_RE = /折|半價|優惠價|特價|換購|體驗優惠/;
/** 優惠文字裡「真的會拿到的東西」 */
export function giftText(perk: string): string {
  return perk
    .replace(/禮物券/g, "券")
    .split(/[，；。！!;,]|(?<=\S)或(?=.{0,12}(?:升級|折|換購))/)
    .map((c) => {
      const m = c.match(GIVE_RE);
      // 「享 9 折及專屬甜點」：折扣後面用「及、並」接的才是贈品
      if (!m) return PRICE_CUT_RE.test(c) ? (c.match(/(?:折|半價)(?!價?券)\s*(?:及|並|和|與|加)(.+)/)?.[1] ?? "") : c;
      const after = c.slice(m.index! + m[0].length);
      // 「A 或 B 二選一免費兌換」「馬卡龍買 12 送 6」：東西寫在前面
      return after.replace(/免費|兌換|送|贈|招待|領取|[\d\s一二兩三四五六七八九十份個張杯隻顆次乙入]/g, "").length < 1 ? c.slice(0, m.index) : after;
    })
    .join("；");
}
export function giftKinds(o: Pick<Offer, "perks">): GiftKind[] {
  const got = o.perks.map((p) => giftText(p.text)).join("；");
  const all = o.perks.map((p) => p.text).join("；");
  return (Object.keys(GIFTS) as GiftKind[]).filter((k) => GIFTS[k].re.test(k === "voucher" ? all : got)); // 券和點數常寫成「96 折券一張」「點數 2 倍送」，看整句
}

/** 怎麼領：從條件文字判斷（不用 AI）；看不出來就不標 */
export type ClaimWay = "app" | "line" | "store" | "online" | "msg";
export const CLAIM_WAYS: Record<ClaimWay, { label: string; re: RegExp }> = {
  app: { label: "📱 App 領券", re: /\bapp\b|應用程式/i },
  line: { label: "💬 LINE 領取", re: /\bline\b|官方帳號/i },
  store: { label: "🏪 門市出示證件", re: /證件|身分證|身份證|證明文件|健保卡|駕照|臨櫃/ },
  online: { label: "🌐 線上使用", re: /線上(?!.{0,2}(?:訂位|預約|登記|預訂|填))|官網購物|網購|電商|網路商店|online|折扣碼|優惠碼/i },
  msg: { label: "✉️ 簡訊／Email 發券", re: /簡訊|email|e-mail|電子郵件|信箱/i },
};
export function claimWays(o: Pick<Offer, "conditions" | "perks" | "advance">): ClaimWay[] {
  const text = [...o.conditions, ...o.perks.map((p) => p.text), ...(o.advance ?? []).map((a) => a.what)].join("；");
  return (Object.keys(CLAIM_WAYS) as ClaimWay[]).filter((k) => CLAIM_WAYS[k].re.test(text));
}

/** 要花多少：free＝不用消費就拿得到；discount＝打折、點數；spend＝要先消費（例如滿額、同行） */
export type Cost = "free" | "discount" | "spend";
export const COST_LABEL: Record<Cost, string> = { free: "🆓 免消費", discount: "💸 折扣", spend: "🛒 需消費" };
export function costOf(o: Offer): Cost | null {
  const r = reqOf(o);
  if (o.tags.includes("discount") || o.tags.includes("points")) return "discount";
  if (!r) return null;
  return r.spend ? "spend" : "free";
}

/** 推薦排序的分數：免消費、零門檻、官方查證、多來源在前；可能過期的放最後 */
export function scoreOf(o: Offer, today = new Date()): number {
  const t = trustOf(o, today);
  if (t === "stale") return -10;
  let s = 0;
  if (t === "official") s += 3;
  else if (t === "multi") s += 2;
  if (isZeroBar(o)) s += 3;
  else if (costOf(o) === "free") s += 2;
  if (o.tags.includes("free-meal")) s += 1;
  if (o.doubtAt) s -= 3;
  if (reqOf(o)?.tier) s -= 2;
  return s;
}

/** 距今幾天（給「3 天前確認」用） */
export function daysAgo(ymd: string, today = new Date()) {
  return Math.max(0, Math.floor((today.getTime() - new Date(`${ymd}T00:00:00+08:00`).getTime()) / 86400000));
}
export const agoLabel = (n: number) => (n === 0 ? "今天" : n === 1 ? "昨天" : n < 31 ? `${n} 天前` : n < 365 ? `${Math.floor(n / 30)} 個月前` : `${Math.floor(n / 365)} 年前`);

/** 只給某幾個月生日的人（「10 月壽星」「生日為 8/8～8/10」）；沒限制回傳空陣列。2 月 29 日這種只限某天的也算那個月 */
export function birthMonths(o: Pick<Offer, "perks" | "conditions">): number[] {
  const find = (t: string) => {
    const out: number[] = [];
    // 12月及1月壽星、10月10日當天生日者、10月份壽星；「10 月生日」後面不能是「前」（預約期限）
    for (const m of t.matchAll(/((?:\d{1,2}\s*月份?\s*[及、和與,~～-]\s*)*)(\d{1,2})\s*月(?:份|\s*\d{1,2}\s*[日號])?(?:當[天日])?(?:出生|生日者?|之?壽星)/g)) out.push(...(m[1].match(/\d{1,2}(?=\s*月)/g) ?? []).map(Number), Number(m[2]));
    for (const m of t.matchAll(/生日為?\s*(\d{1,2})\/\d{1,2}(?:\s*[-~～至]\s*(\d{1,2})\/\d{1,2})?/g)) out.push(Number(m[1]), ...(m[2] ? [Number(m[2])] : []));
    return out.filter((n) => n >= 1 && n <= 12);
  };
  const cond = o.conditions.flatMap(find);
  const perks = o.perks.map((p) => find(p.text));
  // 寫在條件裡＝整個優惠都限；寫在優惠裡要每一則都限才算（只有加碼那則限定的不算）
  return [...new Set(cond.length ? cond : perks.length && perks.every((x) => x.length) ? perks.flat() : [])].sort((a, b) => a - b);
}

/** 這個月（YYYY-MM）生日的人用得到：活動到那個月還沒結束，也不是只限別的月份的壽星 */
export function usableIn(o: Pick<Offer, "perks" | "conditions" | "validUntil">, ym: string): boolean {
  const only = birthMonths(o);
  return (!o.validUntil || o.validUntil >= `${ym}-01`) && (!only.length || only.includes(Number(ym.slice(5, 7))));
}
/** 下一個「m 月」是哪一年的（這個月還沒過完就算今年；台灣時間） */
export function nextYm(m: number, now = new Date()): string {
  const d = new Date(now.getTime() + 8 * 3600_000);
  return `${m >= d.getUTCMonth() + 1 ? d.getUTCFullYear() : d.getUTCFullYear() + 1}-${String(m).padStart(2, "0")}`;
}

/**
 * 文章或官網說這個縣市有店，但分店資料裡沒有：連鎖店可能只是還沒收齊，先算進來；
 * 飯店只有一個地點，已經知道在哪就以分店資料為準（「福容福隆」不會在花蓮）。
 */
export const mayBeIn = (o: Pick<Offer, "cities" | "category">, city: string, hasBranches: boolean) =>
  !(hasBranches && o.category === "hotel") && Boolean(o.cities?.some((c) => c.replace(/台/g, "臺") === city));
