// 壽星優惠資料庫
// ⚠️ 目前的種子資料全部整理自 NOWNEWS 2026-01-02 的整理文（媒體來源，非官方），
// 所以 verifiedAt 都是 null，頁面會標示「待查證」。上線前請逐筆到品牌官網／官方 App 核對，
// 核對完把 source 換成官方網址、type 改 "official"、verifiedAt 填上日期。
// 不要從其他媒體或部落格整段轉抄文字，只記錄事實欄位並用自己的話寫。

export type Category = "hotpot" | "bbq" | "buffet" | "restaurant" | "dessert" | "hotel";
export type Tag = "free-meal" | "age-count" | "gift" | "discount" | "points";
export type Period = "day" | "month" | "window" | "unknown";

/** 需要「事先」做的事，用來算出提醒日期 */
export type Advance =
  | { what: string; kind: "beforeMonth" } // 生日月開始前要完成（例：註冊會員）
  | { what: string; kind: "prevMonthDay"; day: number } // 生日前一個月的某日發券，之前要是會員
  | { what: string; kind: "daysBefore"; days: number }; // 用餐日前 N 天要預約

export type Perk = { period: Period; text: string };

export type Source = { title: string; url: string; date: string; type: "media" | "official" };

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
  source: Source;
  verifiedAt: string | null; // 最後一次對照官方資料的日期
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

const NOWNEWS: Source = {
  title: "NOWNEWS〈2026全台55大餐飲生日優惠〉",
  url: "https://www.nownews.com/news/6771393",
  date: "2026-01-02",
  type: "media",
};

const base = { source: NOWNEWS, verifiedAt: null };

// ---------- 集團共用條件 ----------
const WOWPRIME_COND = [
  "下載「王品瘋美食」App 並註冊會員",
  "壽星券於生日前一個月底派送到 App 票匣",
  "用券時須出示身分證件",
];
const WOWPRIME_ADV: Advance[] = [{ what: "下載「王品瘋美食」App 並註冊會員", kind: "beforeMonth" }];

function wowprime(slug: string, brand: string, category: Category, tags: Tag[], perks: Perk[], party?: Party): Offer {
  return { ...base, slug, brand, group: "王品集團", category, tags, perks, conditions: WOWPRIME_COND, advance: WOWPRIME_ADV, party };
}

const SHIN_COND = [
  "註冊「iEAT饗愛吃」App 會員",
  "每月 20 日發 96 折券到會員帳戶（新會員註冊隔日發送）",
  "生日當月出示會員條碼點數兩倍",
  "不得與其他優惠併用",
];
const SHIN_ADV: Advance[] = [{ what: "註冊「iEAT饗愛吃」App 會員（每月 20 日發券）", kind: "prevMonthDay", day: 20 }];

function shin(slug: string, brand: string, category: Category, perks: Perk[], extra: string[] = [], party?: Party): Offer {
  return { ...base, slug, brand, group: "饗賓餐飲集團", category, tags: ["discount", "points"], perks, conditions: [...SHIN_COND, ...extra], advance: SHIN_ADV, party };
}

const SUSHIEXP_COND = ["下載爭鮮 App 並註冊會員", "生日當月享總價值 200 元品牌好禮券", "生日當天消費點數雙倍"];
const SUSHIEXP_ADV: Advance[] = [{ what: "下載爭鮮 App 並註冊會員", kind: "beforeMonth" }];

function sushiexp(slug: string, brand: string, gift: string): Offer {
  return {
    ...base, slug, brand, group: "爭鮮餐飲集團", category: "restaurant", tags: ["gift", "points"],
    perks: [{ period: "month", text: `生日當月消費送${gift}` }], conditions: SUSHIEXP_COND, advance: SUSHIEXP_ADV,
  };
}

export const OFFERS: Offer[] = [
  // ----- 火鍋 -----
  { ...base, slug: "thai-pot", party: { minSpend: 2000 }, brand: "泰滾泰式火鍋", category: "hotpot", tags: ["age-count"],
    perks: [{ period: "month", text: "幾歲就送幾隻蝦" }],
    conditions: ["單點消費滿 2,000 元", "每桌限 1 位壽星", "訂位時備註慶生"],
    advance: [{ what: "訂位並備註慶生", kind: "daysBefore", days: 1 }] },
  { ...base, slug: "chiba-hotpot", brand: "千葉火鍋／享千葉火鍋", category: "hotpot", tags: ["discount"],
    perks: [{ period: "month", text: "不限人數同行 9 折；黑卡壽星本人最低 5 折起" }],
    conditions: ["需為味來卡會員（普卡免費加入，享 88 折／9 折）"],
    advance: [{ what: "加入味來卡會員", kind: "beforeMonth" }] },
  { ...base, slug: "little-mongolian", party: { minSpend: 500 }, brand: "小蒙牛精緻鍋物", category: "hotpot", tags: ["gift"],
    perks: [{ period: "month", text: "消費滿 500 元送禮品一份" }, { period: "day", text: "消費滿 2,000 元送 30cm 牛牛玩偶" }],
    conditions: ["兩項優惠不得併用"] },
  { ...base, slug: "shabu-nonna", brand: "涮乃葉", category: "hotpot", tags: ["gift"],
    perks: [{ period: "month", text: "免費升級蛤蜊鮮湯或麻辣湯" }, { period: "day", text: "送鴨肉丸六顆或帶殼小鮑魚三顆" }],
    conditions: ["到店消費"] },
  { ...base, slug: "rou-duo-duo", brand: "肉多多火鍋", category: "hotpot", tags: ["gift"],
    perks: [{ period: "month", text: "送 200g 生日肉蛋糕" }],
    conditions: ["下載「樂多多」App 並加入會員", "到店消費"],
    advance: [{ what: "下載「樂多多」App 並加入會員", kind: "beforeMonth" }] },
  { ...base, slug: "sajiao", party: { minSpend: 1500 }, brand: "灑椒麻辣鴛鴦火鍋", category: "hotpot", tags: ["age-count", "gift"],
    perks: [{ period: "day", text: "幾歲送幾片肉（每日限 3 組）" }, { period: "month", text: "送白蝦 50 隻" }],
    conditions: ["單桌消費滿 1,500 元", "須提前一天電話預約並告知", "同桌當日與當月壽星擇一"],
    advance: [{ what: "電話預約並告知使用壽星活動", kind: "daysBefore", days: 1 }] },

  // ----- 燒肉 -----
  { ...base, slug: "gyu-kaku", brand: "牛角日本燒肉", category: "bbq", tags: ["discount"],
    perks: [{ period: "unknown", text: "依會員等級：200 元抵用券／4 人同行 85 折／4 人同行 8 折" }],
    conditions: ["需成為會員，優惠依等級不同"],
    advance: [{ what: "加入牛角會員", kind: "beforeMonth" }] },
  { ...base, slug: "yakiniku-zhong", party: { minSpend: 599, minPeople: 2 }, brand: "燒肉眾", category: "bbq", tags: ["discount"],
    perks: [{ period: "month", text: "兩人同行、壽星本人 8 折" }],
    conditions: ["消費滿 599 元", "到店內用"] },
  { ...base, slug: "yeyan", party: { minPeople: 2 }, brand: "野宴／極野宴", category: "bbq", tags: ["discount", "gift"],
    perks: [{ period: "unknown", text: "2 人以上點大滿足餐壽星 6 折；或 4 人以上點奢華餐送胸腹肉蛋糕（二選一）" }],
    conditions: ["加入野宴 LINE 官方帳號會員"],
    advance: [{ what: "加入野宴 LINE 官方帳號", kind: "beforeMonth" }] },
  { ...base, slug: "tong-hua", brand: "燒肉同話", group: "這一鍋餐飲集團", category: "bbq", tags: ["gift", "discount"],
    perks: [{ period: "month", text: "送壽星肉蛋糕" }, { period: "day", text: "當次用餐 9 折" }],
    conditions: ["下載「這一鍋餐飲集團」App 並註冊會員", "每月 15 日發送下個月的壽星券"],
    advance: [{ what: "下載「這一鍋」App 並註冊會員（每月 15 日發下月券）", kind: "prevMonthDay", day: 15 }] },
  { ...base, slug: "kanpai", brand: "乾杯燒肉居酒屋", group: "乾杯集團", category: "bbq", tags: ["gift", "points"],
    perks: [{ period: "day", text: "送燒肉蛋糕一份，KANPAI POINTS 3 倍（最高 1,000 點）" }],
    conditions: ["需事先訂位並主動告知"],
    advance: [{ what: "訂位並告知壽星", kind: "daysBefore", days: 1 }] },

  // ----- 吃到飽 -----
  { ...base, slug: "hilton-taipei-market", party: { minPeople: 4 }, brand: "台北新板希爾頓 悅．市集", category: "buffet", tags: ["free-meal"],
    perks: [{ period: "month", text: "四人同行、壽星一人免費（八人需兩位壽星，依此類推）" }],
    conditions: ["出示有效身分證件", "需提前一日訂位並告知"],
    advance: [{ what: "訂位並告知使用壽星方案", kind: "daysBefore", days: 1 }] },
  { ...base, slug: "united-paris", brand: "聯上大飯店 帕里巴黎自助餐廳", category: "buffet", tags: ["discount"],
    perks: [{ period: "day", text: "平日 6 折、假日 8 折" }],
    conditions: ["限壽星本人"] },
  { ...base, slug: "feng-food", party: { minPeople: 4 }, brand: "豐 FOOD 海陸百匯", category: "buffet", tags: ["free-meal"],
    perks: [{ period: "month", text: "平日四人同行一人免費；假日四人同行一人半價" }],
    conditions: ["以價低者為折扣"] },
  { ...base, slug: "garden-hotel-taipei", party: { minPeople: 4 }, brand: "台北花園大飯店 饗聚廚房／花園 thai thai", category: "buffet", tags: ["free-meal", "discount", "gift"],
    perks: [{ period: "day", text: "4 位成人同行，壽星本人免費" }, { period: "month", text: "壽星 7 折" }],
    conditions: ["4 位成人同行", "饗聚廚房另贈生日蛋糕"] },
  shin("eatogether", "饗食天堂", "buffet", [{ period: "month", text: "96 折券一張＋生日獻禮" }], ["人數上限 8 人"], { maxPeople: 8 }),
  shin("fruitful-food", "果然匯", "buffet", [{ period: "month", text: "96 折券一張" }], ["人數上限 8 人"], { maxPeople: 8 }),
  shin("xiang-xiang", "饗饗／旭集", "buffet", [{ period: "window", text: "生日前後三天憑 96 折券兌換生日獻禮" }]),

  // ----- 餐廳 -----
  { ...base, slug: "pizza-bodo", party: { minSpend: 500, minPeople: 4 }, brand: "薄多義", category: "restaurant", tags: ["age-count"],
    perks: [{ period: "month", text: "幾歲送幾隻雞翅" }],
    conditions: ["低消 500 元（含服務費）", "4 人以上訂位", "每桌限一次，每月名額有限"],
    advance: [{ what: "電話或門市預約", kind: "daysBefore", days: 3 }] },
  { ...base, slug: "golden-abv", brand: "金色三麥", category: "restaurant", tags: ["gift"],
    perks: [{ period: "month", text: "送甜點一份" }, { period: "day", text: "送 6 吋蛋糕" }],
    conditions: ["加入會員並使用線上訂位"],
    advance: [{ what: "加入金色三麥會員", kind: "beforeMonth" }, { what: "線上訂位", kind: "daysBefore", days: 1 }] },
  { ...base, slug: "harbour-buffet", brand: "漢來海港餐廳", category: "buffet", tags: ["discount", "gift"],
    perks: [{ period: "day", text: "平日 8 折＋原價 10%、假日 85 折＋原價 10%，另贈小禮" }],
    conditions: ["限壽星本人，同行者不適用", "春節連假、母親節不適用"] },
  { ...base, slug: "shangri-la-far-eastern", party: { maxPeople: 10 }, brand: "台北遠東香格里拉", category: "restaurant", tags: ["discount"],
    perks: [{ period: "day", text: "8 折" }, { period: "month", text: "85 折（午餐、下午茶、晚餐）" }],
    conditions: ["持證件", "10 人以內同桌同享"],
    advance: [{ what: "訂位", kind: "daysBefore", days: 3 }] },
  { ...base, slug: "intercontinental-kaohsiung", brand: "高雄洲際酒店", category: "restaurant", tags: ["discount", "gift"],
    perks: [{ period: "month", text: "同行賓客 8 折，送生日甜點" }],
    conditions: ["限指定餐廳"] },
  shin("kaifan", "開飯川食堂", "restaurant", [{ period: "month", text: "96 折券一張" }]),
  shin("siam-more", "饗泰多", "restaurant", [{ period: "month", text: "96 折券一張" }]),
  shin("pearl-shin", "真珠", "restaurant", [{ period: "month", text: "96 折券一張" }]),
  shin("cat-sushi", "貓將壽司", "restaurant", [{ period: "month", text: "96 折券一張" }]),
  shin("xiaofuli", "小福利麻辣鍋", "hotpot", [{ period: "month", text: "96 折券一張" }], ["人數上限 8 人"], { maxPeople: 8 }),
  sushiexp("sushi-express", "爭鮮迴轉壽司", "鮮魚味噌湯 2 碗＋鮭魚生魚片 1 份"),
  sushiexp("sushi-express-plus", "爭鮮PLUS", "鮮魚味噌湯 2 碗＋鮭魚生魚片 1 份"),
  sushiexp("magic-touch", "MAGiC TOUCH", "海帶鮮魚味噌湯 2 碗＋鮭魚生魚片 1 份"),
  sushiexp("sushi-express-gogo", "爭鮮gogo", "爭鮮多多君 1 瓶"),
  sushiexp("teishoku-8", "定食8", "黃金脆薯 1 份"),

  // ----- 王品集團 -----
  wowprime("yakiyan", "原燒", "bbq", ["gift", "discount"],
    [{ period: "month", text: "憑券內用多人套餐送松阪豬玫瑰花" }, { period: "day", text: "多人套餐 85 折" }]),
  wowprime("wangsteak", "王品牛排", "restaurant", ["discount"], [{ period: "month", text: "個人饗宴套餐 9 折（外帶自取亦可）" }]),
  wowprime("ju", "聚", "hotpot", ["discount", "gift"],
    [{ period: "month", text: "壽星本人單人套餐 88 折" }, { period: "day", text: "打卡送富士肉肉山一份" }]),
  wowprime("ikki", "藝奇", "restaurant", ["discount"], [{ period: "month", text: "單客套餐 9 折" }]),
  wowprime("chamonix", "夏慕尼", "restaurant", ["discount"], [{ period: "month", text: "單客套餐 88 折" }]),
  wowprime("tasty", "西堤牛排", "restaurant", ["discount"], [{ period: "month", text: "單客經典套餐 9 折" }]),
  wowprime("tokiya", "陶板屋", "restaurant", ["discount"], [{ period: "month", text: "單客經典套餐 9 折" }]),
  wowprime("pintian", "品田牧場", "restaurant", ["discount"], [{ period: "month", text: "單客套餐 88 折" }]),
  wowprime("putien", "莆田", "restaurant", ["gift"], [{ period: "month", text: "消費滿 500 元送手作瑪德蓮花束" }], { minSpend: 500 }),
  wowprime("qinghuajiao", "青花驕", "hotpot", ["gift"], [{ period: "month", text: "消費即送綠豆糕一份" }]),
  wowprime("xiangya", "享鴨", "restaurant", ["gift"], [{ period: "month", text: "消費即送醬香鴨翅一份" }]),
  wowprime("fenghe", "丰禾", "restaurant", ["gift"], [{ period: "month", text: "單筆滿 500 元送豬腳麵線" }], { minSpend: 500 }),
  wowprime("wagyu-shabu", "和牛涮", "hotpot", ["discount"], [{ period: "month", text: "指定和牛套餐單客 9 折" }]),
  wowprime("xiang-la", "向辣", "hotpot", ["discount"], [{ period: "month", text: "壽星單客套餐 9 折" }]),
  wowprime("ga-guo", "尬鍋", "hotpot", ["gift"], [{ period: "month", text: "不限金額消費送壽桃一份" }]),
  wowprime("rou-ci-fang", "肉次方", "bbq", ["discount"], [{ period: "month", text: "指定套餐單客 9 折" }]),
  wowprime("hanzen", "阪前", "restaurant", ["gift"], [{ period: "month", text: "1,880 元套餐送生乳捲一份" }]),
  wowprime("jiuxiang", "就饗", "restaurant", ["gift"], [{ period: "month", text: "套餐送松露起司烘蛋" }]),
  wowprime("jingu", "金咕", "hotpot", ["gift"], [{ period: "month", text: "壽星消費滿 500 元送米淇淋贈菜" }], { minSpend: 500 }),
];

export const bySlug = (slug: string) => OFFERS.find((o) => o.slug === slug);
export const usedCategories = () => [...new Set(OFFERS.map((o) => o.category))];
export const usedTags = () => [...new Set(OFFERS.flatMap((o) => o.tags))];
export const needsAdvance = (o: Offer) => (o.advance ?? []).some((a) => a.kind !== "daysBefore");
