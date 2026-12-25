import type { Deal, DealKind } from "./deals";
import { unitNote } from "./compare";
import { searchKey } from "./drink-rules";
import { GROUP_EMOJI, itemEmoji } from "./item-emoji";

/**
 * 超市・量販、超商：頁面和 agent 共用的品牌清單、商品分類、純規則（不花 AI）。
 * 資料兩種：官網逐項列出的特價（items，全聯本檔和萬家福線上購物）、官網公布的檔期活動（events，只有名稱、日期、連結）。
 */

export type MarketCat = "market" | "store";
export type Market = {
  key: string;
  name: string;
  cat: MarketCat;
  re: RegExp;
  /** 分店多到不用特別找（不下載分店位置） */
  everywhere?: true;
  /** 地圖上的其他寫法（查分店用） */
  aliases?: string[];
  /** 官網（目前沒有本檔資料時給人自己去看） */
  site?: string;
};
/** 順序有意義：「大全聯」要在「全聯」前面比 */
export const MARKETS: Market[] = [
  { key: "bigpx", name: "大全聯", cat: "market", re: /大全聯|大潤發|rt-?mart/i, aliases: ["大潤發"] },
  { key: "pxmart", name: "全聯", cat: "market", re: /全聯(?!會|社|結盟)|px ?mart/i, everywhere: true },
  { key: "unipro", name: "樂家康", cat: "market", re: /樂家康|家樂福超市/, aliases: ["家樂福超市", "家樂福便利購"] },
  { key: "plaza", name: "萬家福（原家樂福）", cat: "market", re: /萬家福|家樂福|carrefour/i, aliases: ["萬家福", "家樂福"] },
  { key: "fengkang", name: "楓康超市", cat: "market", re: /楓康|興農超市/, aliases: ["楓康", "興農超市"] },
  { key: "simplemart", name: "美廉社", cat: "market", re: /美廉社|simple ?mart/i, site: "https://www.simplemart.com.tw/" },
  { key: "lopia", name: "LOPIA", cat: "market", re: /lopia|樂比亞|洛比亞/i },
  { key: "donki", name: "唐吉訶德 DON DON DONKI", cat: "market", re: /唐吉[訶軻柯軋]德|donki/i, aliases: ["DON DON DONKI", "唐吉訶德"], site: "https://www.dondondonki.com/tw/" },
  { key: "costco", name: "好市多", cat: "market", re: /好市多|costco/i, aliases: ["Costco"], site: "https://www.costco.com.tw/" },
  { key: "amart", name: "愛買", cat: "market", re: /^愛買|愛買(?:量販|超市|線上)|a\.?mart/i, aliases: ["愛買"], site: "https://www.fe-amart.com.tw/" },
  { key: "citysuper", name: "city'super", cat: "market", re: /city'?\s?super/i, aliases: ["citysuper"] },
  { key: "miacbon", name: "Mia C'bon", cat: "market", re: /mia\s?c['’]?\s?bon|jasons? market/i, aliases: ["Jasons Market Place"], site: "https://www.miacbon.com.tw/" },
  { key: "santacruz", name: "聖德科斯", cat: "market", re: /聖德科斯|santa ?cruz/i, site: "https://www.santacruz.com.tw/" },
  { key: "sunorganic", name: "棉花田", cat: "market", re: /^棉花田(?:$|有機|門市)|棉花田生機/, aliases: ["棉花田生機園地"], site: "https://www.sun-organism.com.tw/" },
  { key: "yumaowu", name: "裕毛屋", cat: "market", re: /裕毛屋/, site: "https://www.yumaowu.com.tw/" },
  // 網站條款要書面同意才能引用：不自動讀，有新聞報導才列
  { key: "leezen", name: "里仁", cat: "market", re: /^里仁$|里仁(?:門市|商店|超市|有機|蔬食)/, site: "https://www.leezen.com.tw/" },
  { key: "savesafe", name: "大買家", cat: "market", re: /大買家/, site: "https://www.savesafe.com.tw/" },
  { key: "sihuhui", name: "喜互惠", cat: "market", re: /喜互惠/ },
  { key: "seven", name: "7-ELEVEN", cat: "store", re: /7-?eleven|7-?11|小七|統一超商/i, everywhere: true },
  { key: "family", name: "全家", cat: "store", re: /全家(?:便利|超商|$)|^全家|family ?mart/i, everywhere: true, site: "https://www.family.com.tw/" },
  { key: "hilife", name: "萊爾富", cat: "store", re: /萊爾富|hi-?life/i, everywhere: true },
  { key: "okmart", name: "OK超商", cat: "store", re: /ok ?mart|ok ?超商/i, everywhere: true },
];
const byKey = new Map(MARKETS.map((m) => [m.key, m]));
export const marketByKey = (key: string) => byKey.get(key);
/** 品牌名 → 是哪一家超市、超商（「全家福鍋物」這種餐廳不算） */
export const marketOf = (name: string): Market | undefined => (/全家(?:福|人|餐)|全聯(?:會|社)/.test(name) ? undefined : MARKETS.find((m) => m.re.test(name.trim())));

/** 酒類的促銷廣告有法規限制（要警語、不能鼓勵多買），超市、超商的一律不列 */
export const isAlcohol = (s: string) => /酒類|啤酒|高粱|威士忌|白蘭地|葡萄酒|[紅白清]酒|燒酎|氣泡酒|調酒|水果酒|梅酒|紹興酒|米酒|香檳/.test(s.replace(/[紅白清]酒醋|料理米酒|啤酒酵母|黑麥汁/g, ""));

/* ───────── 商品 ───────── */

export type ItemKind = "bogo" | "second" | "off";
/** n 品名、k 優惠種類、t 怎麼買（任 2 包 99 元）、p 價格、u 單位、a 平均價、c 分類、m 要會員卡、e 跟整檔不同的結束日 */
export type MarketItem = {
  n: string; k: ItemKind; t?: string; p: number; u: string; a?: 1; c: GroupKey; m?: 1; e?: string;
  /** 線上購物才有：商品編號、原價、規格、平常價（不是特價，只拿來比價） */
  id?: string; o?: number; z?: string; r?: 1;
  /** 比價用：哪一種常買的東西、單位價格、另一家的同款（s）或同款不同容量（l）的商品編號 */
  x?: string; v?: number; s?: string; l?: string;
  /** 價格記錄（agents/price-log.ts）：上次看到的價錢、是不是記錄以來最低 */
  w?: number; b?: 1;
};
export type MarketEvent = { t: string; from?: string; until?: string; days?: number[]; url: string };
/** 一家店的本檔資料。online＝價格來自線上購物（門市可能不同），沒有檔期 */
export type MarketBook = { key: string; page: string; at: string; from?: string; until?: string; items?: MarketItem[]; events?: MarketEvent[]; online?: 1 };
/** 線上購物的商品頁、搜尋頁（給人點的） */
export const PLAZA = "https://online.uni-prosperity.com.tw";
export const itemUrl = (i: Pick<MarketItem, "id">) => (i.id ? `${PLAZA}/zh/p/${i.id}.html` : undefined);
/** 比價畫面用的短店名 */
export const shopName = (key: string) => (key === "plaza" ? "萬家福線上" : (marketByKey(key)?.name ?? key));

export const GROUPS = {
  fresh: { label: "生鮮蔬果", emoji: GROUP_EMOJI.fresh, re: /蔬菜|水果|精肉|鮮魚|蛋品|水產/ },
  chill: { label: "鮮奶冷藏", emoji: GROUP_EMOJI.chill, re: /冷藏/ },
  frozen: { label: "冷凍", emoji: GROUP_EMOJI.frozen, re: /冷凍|冰品/ },
  ready: { label: "熟食麵包", emoji: GROUP_EMOJI.ready, re: /烘焙|熟食|麵包/ },
  snack: { label: "零食", emoji: GROUP_EMOJI.snack, re: /點心|零食|餅乾|糖果|巧克力/ },
  pantry: { label: "米麵調味", emoji: GROUP_EMOJI.pantry, re: /麵製品|調味|食用油|南北貨|罐頭|泡麵|米/ },
  drink: { label: "飲料沖泡", emoji: GROUP_EMOJI.drink, re: /飲料|沖調|飲品/ },
  home: { label: "紙品清潔", emoji: GROUP_EMOJI.home, re: /紙製品|清潔劑|五金/ },
  care: { label: "洗沐保養", emoji: GROUP_EMOJI.care, re: /個人清潔|美容|保養|保健|棉製品/ },
  other: { label: "其他日用", emoji: GROUP_EMOJI.other, re: /./ },
} as const;
export type GroupKey = keyof typeof GROUPS;
/** 官網的分類名稱 → 我們的十類。「個人清潔用品」要先於「清潔」、「保健營養」先於「營養」 */
export function groupOfCategory(category: string): GroupKey {
  if (GROUPS.care.re.test(category)) return "care";
  return (Object.keys(GROUPS) as GroupKey[]).find((g) => GROUPS[g].re.test(category)) ?? "other";
}

/** 圖示跟篩選按鈕（DEAL_KIND）用同一套 */
export const ITEM_KIND: Record<ItemKind, { label: string; emoji: string; deal: DealKind }> = {
  bogo: { label: "買一送一", emoji: "2️⃣", deal: "bogo" },
  second: { label: "第二件五折", emoji: "🥢", deal: "second" },
  off: { label: "特價", emoji: "💸", deal: "off" },
};
const ORDER: ItemKind[] = ["bogo", "second", "off"];
export const itemLive = (i: MarketItem, day: string) => !i.e || i.e >= day;

/** 同樣的東西官網寫法不同：搜「鮮奶」也要找「鮮乳」（單向，搜「鮮乳」不會跑出牛奶糖） */
const ALSO: Record<string, string[]> = {
  衛生紙: ["抽取式", "捲筒"],
  面紙: ["抽取式"],
  鮮奶: ["鮮乳"],
  牛奶: ["鮮乳", "牛乳"],
  洗髮精: ["洗髮乳", "髮浴"],
  洗髮乳: ["洗髮精", "髮浴"],
  沐浴乳: ["沐浴露", "沐浴精"],
  優格: ["優酪"],
  起司: ["乳酪", "起士"],
  泡麵: ["速食麵", "杯麵", "碗麵", "桶麵", "包麵"],
  雞蛋: ["殼蛋", "鮮蛋", "洗選蛋"],
  蛋: ["殼蛋"],
  洗衣精: ["洗衣膠囊", "洗衣球"],
  肉: ["豬", "雞胸", "牛排"],
  可樂: ["可口可樂"],
  廁紙: ["衛生紙", "抽取式", "捲筒"],
  擦手紙: ["廚房紙", "紙巾"],
  拭手紙: ["廚房紙", "紙巾"],
  沙拉油: ["大豆油", "葵花油", "調合油", "調和油", "芥花油"],
  番茄醬: ["蕃茄醬"],
  番茄: ["蕃茄"],
  罐頭: ["鮪魚", "玉米粒", "易開罐"],
  鮪魚罐頭: ["鮪魚"],
  薯片: ["洋芋片"],
  青菜: ["蔬菜", "高麗", "花椰", "菠菜", "青江", "娃娃菜"],
  蔬菜: ["高麗", "花椰", "菠菜", "青江", "娃娃菜"],
  狗糧: ["犬"],
  狗飼料: ["犬"],
  貓糧: ["貓"],
  貓飼料: ["貓"],
  寵物: ["犬", "貓"],
  尿布: ["紙尿褲", "黏貼", "看護墊"],
  紙尿褲: ["內褲型", "復健褲", "黏貼"],
  肥皂: ["香皂", "皂"],
  香皂: ["肥皂"],
  柔軟精: ["柔軟", "護衣精"],
  芳香劑: ["芳香", "香氛"],
  除濕劑: ["除濕", "除溼", "克潮"],
  保健食品: ["膠囊", "錠", "維他命", "益生菌", "葉黃素"],
  維他命: ["維生素", "B群"],
  火鍋料: ["貢丸", "魚丸", "魚餃", "蛋餃", "燕餃", "甜不辣"],
  火鍋肉: ["肉片", "火鍋片"],
  冰棒: ["雪糕", "冰棍"],
  吐司: ["土司"],
  麵包: ["吐司", "土司", "餐包"],
  起士: ["起司", "乳酪"],
  乳酪: ["起司", "起士"],
  即溶咖啡: ["二合一", "三合一"],
  水: ["礦泉水", "純水", "鹼性水"],
};
/** 品名主體：「可樂果豌豆酥-古早味(315g)」→「可樂果豌豆酥」；中文把東西是什麼放在最後 */
const head = (n: string) => searchKey(n.replace(/[(（].*$/, "").replace(/-[^-]*$/, ""));
/** 搜尋商品：品名對得上就算；常見的同義詞也找。分類名（「零食」）列整類 */
export function findItems(items: MarketItem[], q: string, day: string): MarketItem[] {
  const k = searchKey(q);
  if (!k) return [];
  // 「舒潔 抽取式」：中間有空白的，每一段都要有
  const parts = q.trim().split(/\s+/).map(searchKey).filter(Boolean);
  if (parts.length > 1) {
    const all = items.filter((i) => itemLive(i, day) && parts.every((p) => searchKey(i.n).includes(p)));
    if (all.length) return sortItems(all);
  }
  const words = [k, ...(ALSO[q.trim()] ?? []).map(searchKey)];
  // 名字最後就是那樣東西的排前面：搜「可樂」先列百事可樂，再列可樂果
  const rank = (i: MarketItem) => (words.some((w) => head(i.n).endsWith(w)) ? 0 : words.some((w) => searchKey(i.n).includes(w)) ? 1 : 2);
  const hit = sortItems(items.filter((i) => itemLive(i, day) && (rank(i) < 2 || (k.length >= 2 && searchKey(GROUPS[i.c].label).includes(k))))).sort((a, b) => rank(a) - rank(b));
  return hit.length || k.length < 4 ? hit : looseItems(items, k, day);
}
/** 前後順序寫得不一樣（「衛生紙抽取式」）：兩個字兩個字看，七成五以上有出現就算 */
function looseItems(items: MarketItem[], k: string, day: string): MarketItem[] {
  const two = [...new Set(Array.from({ length: k.length - 1 }, (_, x) => k.slice(x, x + 2)))];
  return sortItems(items.filter((i) => {
    const n = searchKey(i.n);
    return itemLive(i, day) && two.filter((t) => n.includes(t)).length >= two.length * 0.75;
  }));
}
export const sortItems = (items: MarketItem[]) => [...items].sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
export const priceText = (i: Pick<MarketItem, "p" | "u" | "a">) => `${i.a ? "平均 " : ""}${i.p.toLocaleString()} 元／${i.u}`;
/** 一個商品的一句話（搜尋結果、分享用） */
export const itemLine = (i: MarketItem) => `${itemEmoji(i)} ${i.n}${i.k !== "off" ? ITEM_KIND[i.k].label : ""}${i.t ? `${i.k !== "off" ? "，" : " "}${i.t}` : ""}${i.t && !i.a ? "" : `（${priceText(i)}）`}${unitNote(i) && `・${unitNote(i)}`}`;
/** 大約省幾 %：買一送一算 50、第二件五折算 25，其他看原價（全聯沒標原價的是 0） */
export const saveOf = (i: MarketItem) => (i.k === "bogo" ? 50 : i.k === "second" ? 25 : offPercent(i));
export type ItemSort = "" | "save" | "cheap" | "soon";
export const ITEM_SORT: Record<ItemSort, string> = { "": "推薦", save: "省最多", cheap: "價格低到高", soon: "快結束" };
/** 換排法。同分的維持原本的順序 */
export function orderItems(items: MarketItem[], by: ItemSort): MarketItem[] {
  if (!by) return items;
  const v = (i: MarketItem) => (by === "save" ? -saveOf(i) : by === "cheap" ? i.p : i.e ? Date.parse(i.e) : Infinity);
  return [...items].sort((a, b) => (v(a) === v(b) ? 0 : v(a) - v(b)));
}
/** 跟我們自己記錄的價錢比：最低最重要，其次比上次便宜；漲價不寫（特價清單裡看到「變貴」只會讓人困惑） */
export const historyNote = (i: Pick<MarketItem, "p" | "w" | "b">) => (i.b ? "📉 記錄以來最低" : i.w && i.w > i.p ? `📉 比上次便宜 ${Math.round(i.w - i.p).toLocaleString()} 元` : "");
/** 比原價便宜幾成（線上購物才有原價） */
export const offPercent = (i: Pick<MarketItem, "o" | "p">) => (i.o && i.o > i.p ? Math.round((1 - i.p / i.o) * 100) : 0);

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const periodText = (b: Pick<MarketBook, "from" | "until">) => (b.until ? `${b.from ? md(b.from) : ""}–${md(b.until)}` : "");

/** 各分類挑一個當例子，生鮮、冷藏、日用優先（大家最常買的） */
function samples(items: MarketItem[], n: number): string[] {
  const out: string[] = [];
  for (const g of Object.keys(GROUPS) as GroupKey[]) {
    const hit = items.find((i) => i.c === g && [...i.n].length <= 24);
    if (hit) out.push(`${itemEmoji(hit)}${hit.n.replace(/[(（].*$/, "")}`);
    if (out.length >= n) break;
  }
  return out;
}

const KIND_OF: [RegExp, DealKind][] = [
  [/買一送一|買1送1/, "bogo"],
  [/第[二2]件/, "second"],
  [/滿件贈|滿.{0,6}送|贈|抽/, "free"],
  [/點數|集點|加價購|換購|回饋|帶回家/, "points"],
  [/折|特價|特惠|優惠|省|DM|元|好康|狂歡|歡樂|組合|目錄|型錄|主題/i, "off"],
];
const kindOfEvent = (t: string): DealKind => KIND_OF.find(([r]) => r.test(t))?.[1] ?? "other";

/** 官網本檔資料 → 一則一則的優惠，跟新聞來的優惠用同一套篩選、排序、卡片 */
export function bookDeals(b: MarketBook, day: string): Deal[] {
  const m = marketByKey(b.key);
  if (!m) return [];
  const src = (url: string) => ({ title: `${m.name}官網`, url, date: b.at, site: new URL(url).hostname.replace(/^www\./, "") });
  const out: Deal[] = [];
  const live = b.until && b.until < day ? [] : (b.items ?? []).filter((i) => itemLive(i, day));
  for (const member of [false, true])
    for (const k of ORDER) {
      const list = live.filter((i) => i.k === k && Boolean(i.m) === member);
      if (!list.length) continue;
      const eg = samples(list, 2);
      out.push({
        id: `${b.key}-${k}${member ? "-m" : ""}`,
        brand: m.name,
        key: b.key,
        text: `${b.online ? "線上" : "本檔"}${member ? "會員" : ""}${ITEM_KIND[k].label} ${list.length.toLocaleString()} 項：${eg.join("、")}${list.length > eg.length ? "等" : ""}`,
        kind: ITEM_KIND[k].deal,
        ...(b.from && { from: b.from }),
        ...(b.until && { until: b.until }),
        channel: "any",
        ...(member && { conditions: "要出示會員卡" }),
        src: src(b.page),
        at: b.at,
        sum: true,
      });
    }
  for (const e of b.events ?? []) {
    if (e.until && e.until < day) continue;
    out.push({ id: `${b.key}-${e.t}-${e.until ?? ""}`, brand: m.name, key: b.key, text: kindOfEvent(e.t) === "other" && !e.t.includes("：") ? `活動：${e.t}` : e.t, kind: kindOfEvent(e.t), ...(e.from && { from: e.from }), ...(e.until && { until: e.until }), ...(e.days && { days: e.days }), channel: "any", src: src(e.url), at: b.at });
  }
  return out;
}

/** 到處都有的店：不用等分店資料，也算「附近有」 */
export const isEverywhere = (key: string) => Boolean(byKey.get(key)?.everywhere);

/** 搜尋到的商品 → 優惠（卡片列前幾項，完整清單點開看） */
export function itemDeals(b: MarketBook, q: string, day: string): Deal[] {
  const m = marketByKey(b.key);
  if (!m || !b.items?.length || (b.until && b.until < day)) return [];
  return findItems(b.items, q, day).map((i) => ({
    id: `${b.key}#${i.n}`,
    brand: m.name,
    key: b.key,
    text: itemLine(i),
    kind: ITEM_KIND[i.k].deal,
    ...(b.from && { from: b.from }),
    ...((i.e ?? b.until) && { until: i.e ?? b.until }),
    channel: "any" as const,
    ...(i.m && { conditions: "要出示會員卡" }),
    src: { title: `${m.name}官網`, url: b.page, date: b.at, site: new URL(b.page).hostname.replace(/^www\./, "") },
    at: b.at,
    item: true as const,
  }));
}
