import { isDrinkBrand, isDrinkDeal, sameDealText } from "../drink-rules";
import "server-only";
import { createHash } from "node:crypto";
import type { Channel, Deal, DealCat, DealKind } from "../deals";
import type { Branch, Category, Offer } from "../offers";
import { CATEGORIES, STYLES } from "../offers";
import type { ChainState } from "./chains";
import type { GeminiSession } from "./gemini";
import { normalize } from "./guard";
import { OSM_BATCH, OSM_V, osmPlaces, syncBranches } from "./osm";

/**
 * 手搖 agent：手搖分頁的「所有優惠」和「附近手搖」（不限壽星）。
 * ① 品牌清單：連鎖品牌清單（OpenStreetMap／維基數據）裡的飲料品牌＋已收錄的手搖壽星優惠＋優惠文章提到的品牌
 * ② 優惠：讀「手搖飲優惠」文章（買一送一、第二杯半價……），每則記下期間；過期自動移除
 * ③ 分店：沒有壽星優惠的品牌，用 OpenStreetMap 補分店（每 30 天一次）
 * ④ 口味：依品牌主要賣的飲品標 0～5 種口味
 * 資料：kv "drinks"（品牌＋優惠）、kv "drink-branches"（沒有壽星優惠的品牌分店）
 */

export type { Channel, DealKind };
export type DrinkDeal = Deal;
export type DrinkBrand = {
  name: string;
  aliases?: string[];
  count?: number; // OpenStreetMap 分店數
  slug?: string; // 有壽星優惠的話，對應的品牌頁
  site?: string; // 官網（讀菜單價錢用）
  styles?: string[];
  styleV?: number;
  osmAt?: string;
  osmV?: number;
};
/** 品牌新品、聯名、限定、回歸（寫文章用；從同一篇文章一起讀出來，不多花 AI） */
export type BrandNews = {
  id: string;
  brand: string;
  what: string; // 一句話，例「草莓季新品：草莓鮮奶、草莓多多」
  kind: "new" | "collab" | "limited" | "return";
  from?: string;
  until?: string;
  price?: string; // 原文有寫才有，例「大杯 75 元」
  src: { title: string; url: string; date: string; site: string };
  at: string;
};
export type DrinkState = {
  brands: Record<string, DrinkBrand>;
  deals: DrinkDeal[];
  news?: BrandNews[];
  listAt?: string;
  judged?: Record<string, boolean>; // 連鎖品牌名 → 是不是手搖飲品牌（AI 判斷過）
};
export const emptyDrinks = (): DrinkState => ({ brands: {}, deals: [], judged: {} });

/** 手搖優惠文章：標題有飲料字樣＋優惠字樣 */
export const DEAL_KEYWORDS = /(手搖|飲料|飲品|茶飲|珍奶|奶茶|咖啡|50嵐|可不可|迷客夏|清心|CoCo|五桐號|得正|麻古|大苑子|茶湯會|鶴茶樓|萬波|龜記|再睡5分鐘|UG|COMEBUY|一沐日|珍煮丹|老賴|八曜|丸作|先喝道|日出茶太|星巴克|路易莎|cama).{0,30}(買一送一|買1送1|第二杯|第2杯|半價|優惠|折|特價|免費|送)|(買一送一|第二杯半價|第2杯半價).{0,20}(手搖|飲料|飲品|茶|咖啡)/i;

/** 同一個品牌的不同寫法（85℃／85°C／85度C、7-11／7-ELEVEN、全家便利商店…）→ 同一個 key */
const KEY_ALIAS: Record<string, string> = {
  "85": "85度c",
  "85c": "85度c",
  "85度": "85度c",
  "711": "7eleven",
  "統一超商": "7eleven",
  "seveneleven": "7eleven",
  "familymart": "全家",
  "pxmart": "全聯",
  "hilife": "萊爾富",
  "ok超商": "okmart",
  "ok": "okmart",
  "starbucks": "星巴克",
  "louisacoffee": "路易莎咖啡",
  "路易莎": "路易莎咖啡",
  "cama": "camacafé",
  "camacafe": "camacafé",
  "coco": "coco都可",
  "都可": "coco都可",
  "迷克夏": "迷客夏",
  "大茗": "大茗本位製茶堂",
  "手作功夫茶": "功夫茶",
  "kungfutea": "功夫茶",
  "cafereservetea不可思議茶bar": "不可思議茶bar",
};
/** 同一個品牌的其他寫法（查地圖用；太短的會抓到別家，不用） */
const otherNames = (key: string) => Object.entries(KEY_ALIAS).filter(([a, k]) => k === key && (/^\p{Script=Han}{2,}$/u.test(a) || (a.length >= 3 && !/^\d+$/.test(a)))).map(([a]) => a);
/** 顯示用的名稱（合併後用這個） */
const DISPLAY: Record<string, string> = { "85度c": "85度C", "7eleven": "7-ELEVEN", "coco都可": "CoCo都可", okmart: "OK mart", "camacafé": "cama café" };
/** 新品文章：標題有餐飲字樣＋新品字樣（跟手搖優惠文章走同一條路，一次讀出優惠和新品） */
export const NEWS_KEYWORDS = /(手搖|飲料|飲品|茶飲|奶茶|咖啡|甜點|蛋糕|麵包|冰品|速食|漢堡|炸雞|火鍋|拉麵|餐廳|超商|星巴克|路易莎|麥當勞|肯德基|摩斯|漢堡王|85度C|可不可|迷客夏|50嵐|清心|CoCo|五桐號|得正|麻古|大苑子|龜記|鶴茶樓|萬波|一沐日|珍煮丹).{0,30}(新品|新口味|新菜單|限定|聯名|開賣|上市|回歸|首賣|登場)|(新品|新口味|聯名|期間限定).{0,20}(手搖|飲料|飲品|茶|咖啡|甜點|蛋糕)/i;

export const keyOf = (s: string) => {
  const k = normalize(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const bare = k.replace(/(便利商店|福利中心|手搖飲|飲料店|茶飲專賣店)$/u, "");
  const base = bare.length >= 2 ? bare : k;
  return KEY_ALIAS[base] ?? base;
};

/**
 * 合併重複的品牌（舊資料用舊的 key 存）：品牌、優惠、菜單、分店都搬到新 key。
 * 每輪都跑一次，不花 AI；有搬動就回傳 true。
 */
export function canonDrinks(state: DrinkState, menus: Record<string, unknown>, branches: Record<string, Branch[]>): boolean {
  let moved = false;
  for (const [k, b] of Object.entries(state.brands)) {
    const nk = keyOf(k);
    if (nk === k) continue;
    moved = true;
    const t = state.brands[nk];
    if (!t) state.brands[nk] = { ...b, name: DISPLAY[nk] ?? b.name };
    else {
      t.count = Math.max(t.count ?? 0, b.count ?? 0) || undefined;
      t.slug ??= b.slug;
      t.site ??= b.site;
      t.styles = [...new Set([...(t.styles ?? []), ...(b.styles ?? [])])].slice(0, 5);
      t.aliases = [...new Set([...(t.aliases ?? []), ...(b.aliases ?? []), b.name])].filter((x) => x !== t.name);
      if (DISPLAY[nk]) t.name = DISPLAY[nk];
    }
    delete state.brands[k];
    for (const d of state.deals) if (d.key === k) d.key = nk;
    if (menus[k]) {
      if (!menus[nk]) menus[nk] = menus[k];
      delete menus[k];
    }
    if (branches[k]) {
      const have = new Set((branches[nk] ?? []).map((x) => `${x.name}|${x.lat}`));
      branches[nk] = [...(branches[nk] ?? []), ...branches[k].filter((x) => !have.has(`${x.name}|${x.lat}`))];
      delete branches[k];
    }
  }
  // 不是品牌的（超商、LINE 禮物）和跟飲料無關的優惠拿掉
  for (const [k, b] of Object.entries(state.brands))
    if (!b.slug && !isDrinkBrand(b.name)) {
      delete state.brands[k];
      delete menus[k];
      delete branches[k];
      moved = true;
    }
  const n = state.deals.length;
  state.deals = state.deals.filter((d) => state.brands[d.key] && isDrinkDeal(state.brands[d.key].name, d.text));
  // 合併後同一則優惠可能重複（寫法不同也算）
  if (moved) state.deals = state.deals.filter((d, i) => !state.deals.slice(0, i).some((x) => x.key === d.key && x.kind === d.kind && x.until === d.until && sameDealText(x.text, d.text)));
  moved ||= state.deals.length !== n;
  return moved;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const daysSince = (d?: string) => (d ? (Date.now() - Date.parse(d)) / 86400_000 : Infinity);
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);

/** ① 品牌清單：連鎖清單裡判斷過是飲料的＋手搖壽星優惠品牌（每天整理一次，不花 AI） */
export function refreshDrinkBrands(state: DrinkState, chains: ChainState, offers: Offer[], today: string) {
  if (state.listAt === today) return;
  state.listAt = today;
  state.judged ??= {};
  for (const c of Object.values(chains.items)) {
    if (!state.judged[c.name]) continue;
    const k = keyOf(c.name);
    const b = (state.brands[k] ??= { name: c.name });
    b.count = Math.max(b.count ?? 0, c.count);
    if (c.site) b.site = c.site;
    if (c.aliases?.length) b.aliases = [...new Set([...(b.aliases ?? []), ...c.aliases])];
  }
  for (const o of offers) {
    if (o.category !== "drinks") continue;
    const hit = findBrand(state, o.brand, o.aliases) ?? keyOf(o.brand);
    const b = (state.brands[hit] ??= { name: o.brand });
    b.slug = o.slug;
    if (o.website) b.site = o.website;
    if (o.styles?.length && !b.styles?.length) b.styles = o.styles;
  }
}

/** 名稱或別名相同；或一個是另一個的開頭（例：CoCo ↔ CoCo都可） */
export function findBrand(state: Pick<DrinkState, "brands">, name: string, aliases: string[] = []): string | undefined {
  const keys = [name, ...aliases].map(keyOf).filter((k) => k.length >= 2);
  for (const [k, b] of Object.entries(state.brands)) {
    const theirs = [k, ...(b.aliases ?? []).map(keyOf)];
    if (keys.some((x) => theirs.includes(x))) return k;
  }
  for (const [k] of Object.entries(state.brands)) if (keys.some((x) => (x.length >= 3 && k.startsWith(x)) || (k.length >= 3 && x.startsWith(k)))) return k;
  return undefined;
}

/** 連鎖品牌裡哪些是手搖飲（Flash Lite 一次 150 個名字；只判斷一次） */
export async function judgeDrinkChains(ai: GeminiSession, state: DrinkState, chains: ChainState): Promise<{ done: boolean; failed: boolean }> {
  state.judged ??= {};
  const todo = Object.values(chains.items)
    .filter((c) => c.food && state.judged![c.name] === undefined)
    .slice(0, 150);
  if (!todo.length) return { done: true, failed: false };
  const schema = { type: "OBJECT", properties: { drinks: { type: "ARRAY", items: { type: "STRING" } } }, required: ["drinks"] };
  const r = await ai.json<{ drinks: string[] }>(
    `下面是台灣的連鎖餐飲品牌名稱。列出其中「手搖飲、茶飲、果汁、外帶咖啡」品牌（主要賣外帶飲料的店，例如 50嵐、可不可熟成紅茶、路易莎）。餐廳、麵包店、甜點店不算。原樣抄名稱，不確定就不要列。\n${todo.map((c) => c.name).join("\n")}`,
    schema,
  );
  if (!r.data) return { done: false, failed: true };
  const yes = new Set(r.data.drinks.map(keyOf));
  for (const c of todo) state.judged[c.name] = yes.has(keyOf(c.name));
  return { done: todo.length < 150, failed: false };
}

export type DealItem = { brand: string; cat: DealCat; text: string; kind: DealKind; from: string; until: string; days: number[]; channel: Channel; conditions: string };

/** 一般優惠的類別：吃的喝的＋飯店（自助餐、下午茶）＋超商超市 */
const DEAL_CATS = [...(Object.keys(CATEGORIES) as Category[]).filter((c) => CATEGORIES[c].group !== "life"), "hotel", "store"];
/** ② 從文章整理餐飲優惠（不限壽星、不限飲料；手搖頁和「沒有壽星」頁共用，一次讀完） */
export async function extractDeals(ai: GeminiSession, a: { title: string; text: string; date: string }) {
  const S = (d: string) => ({ type: "STRING", description: d });
  const schema = {
    type: "OBJECT",
    properties: {
      items: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            brand: S("品牌名稱（連鎖品牌名，不要寫分店；飯店裡的餐廳寫「飯店名＋餐廳名」）"),
            cat: { type: "STRING", enum: DEAL_CATS, description: "品牌的類別" },
            text: S("優惠內容一句話，40 字內，例如「大杯珍珠奶茶買一送一」「平日午餐 4 人同行 1 人免費」"),
            kind: { type: "STRING", enum: ["bogo", "second", "off", "free", "points", "other"] },
            from: S("開始日 YYYY-MM-DD，原文沒寫就空字串"),
            until: S("結束日 YYYY-MM-DD，原文沒寫就空字串"),
            days: { type: "ARRAY", items: { type: "INTEGER" }, description: "只限星期幾（0＝星期日…6＝星期六），沒限制就空陣列" },
            channel: { type: "STRING", enum: ["store", "delivery", "app", "any"] },
            conditions: S("條件，例如「限門市」「需出示會員」，沒有就空字串"),
          },
          required: ["brand", "cat", "text", "kind", "from", "until", "days", "channel", "conditions"],
        },
      },
      news: {
        type: "ARRAY",
        description: "餐飲品牌的新品、聯名、期間限定、回歸商品（不限飲料）",
        items: {
          type: "OBJECT",
          properties: {
            brand: S("品牌名稱（連鎖品牌名）"),
            what: S("一句話寫推出什麼，例如「草莓季新品：草莓鮮奶、草莓多多」"),
            kind: { type: "STRING", enum: ["new", "collab", "limited", "return"] },
            from: S("開賣日 YYYY-MM-DD，原文沒寫就空字串"),
            until: S("結束日 YYYY-MM-DD，原文沒寫就空字串"),
            price: S("原文寫的價錢，例如「大杯 75 元」，沒寫就空字串"),
          },
          required: ["brand", "what", "kind", "from", "until", "price"],
        },
      },
    },
    required: ["items", "news"],
  };
  const prompt = `下面是一篇台灣的餐飲文章（文章日期 ${a.date}）。列出文中每個「吃的、喝的」品牌目前的優惠活動（一般人都能用的，不用生日）：
- 要收：餐廳、火鍋、燒肉、吃到飽、速食、早餐、甜點、咖啡、手搖飲、飯店的自助餐與下午茶，還有超商、超市、量販店（全聯、萬家福、樂家康、好市多、美廉社、楓康、LOPIA、唐吉訶德…）的商品特價：生鮮、零食、日用品都算，一則寫清楚是什麼商品。
- 不要收：只給壽星的優惠；要刷指定信用卡、聯名卡或指定銀行才有的；啤酒等酒類、菸、嬰兒奶粉、家電、3C；餐廳品牌的包裝零食和周邊商品；只在國外的店。
- cat：${DEAL_CATS.map((c) => `${c}=${c === "store" ? "超商・超市・量販店" : CATEGORIES[c as Category].label}`).join("、")}。
- 一則只寫一種優惠：買一送一、第二件折扣、特價、多件組合價要分開列，期間不同的也分開。同一種優惠、同一段期間適用好幾個品項時才合成一則（「大薯、薯餅、6 塊雞塊買一送一」是一則），品項很多就寫前 3 個加「等」。
- 只看文章本身：文末「推薦閱讀」「延伸閱讀」的其他文章標題不要收。
- kind：買一送一＝bogo；第二件（杯、份）半價或折扣＝second；打折、特價、折價券、幾人同行一人免費＝off；免費招待、贈送＝free；集點、加購＝points；其他＝other
- channel：只限門市＝store；只限外送平台（Uber Eats、foodpanda）＝delivery；只限品牌 App／會員＝app；沒限制或沒寫＝any
- 日期要換成 YYYY-MM-DD（年份依文章日期推算）；原文沒寫就空字串，不要猜。
- conditions：要是會員、要下載 App、要綁定 LINE、要先註冊的，一定要寫進去（例如「限會員」「需下載 App 領券」）。
- 只抄原文有寫的優惠，數字照抄；已經結束的活動、只是介紹新品或平常定價沒有優惠的，不要列在 items。
- news：文中提到的餐飲品牌新品、聯名、期間限定、回歸商品（new＝新品、collab＝聯名、limited＝期間限定、return＝回歸），一個品牌一則；沒有就空陣列。價錢、日期只抄原文。
標題：${a.title}
${a.text.slice(0, 20_000)}`;
  return ai.json<{ items: DealItem[]; news?: NewsItem[] }>(prompt, schema);
}

/** 原文沒寫結束日：從報導那天（還沒開始的從開始那天）起算 10 天 */
export const GUESS_DAYS = 10;
export const guessUntil = (reported: string, from: string) => addDays(isDay(from) && from > reported ? from : reported, GUESS_DAYS);
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** 合併優惠：品牌名稱要真的出現在原文；同品牌、同內容的只留最新一則 */
export function mergeDeals(
  state: DrinkState,
  items: DealItem[],
  src: DrinkDeal["src"],
  text: string,
  today: string,
): number {
  let n = 0;
  const flat = text.replace(/\s+/g, "");
  for (const e of items) {
    const brand = normalize(e.brand).slice(0, 30);
    if (brand.length < 2 || !flat.toLowerCase().includes(brand.replace(/\s+/g, "").toLowerCase().slice(0, 4))) continue;
    const until = isDay(e.until) ? e.until : guessUntil(src.date, e.from);
    if (until < today || !isDrinkDeal(brand, e.text)) continue;
    const key = findBrand(state, brand) ?? keyOf(brand);
    state.brands[key] ??= { name: brand };
    const deal: DrinkDeal = {
      id: createHash("sha1").update(`${key}|${e.text}|${until}`).digest("hex").slice(0, 12),
      brand: state.brands[key].name,
      key,
      text: e.text.slice(0, 80),
      kind: e.kind,
      ...(isDay(e.from) && { from: e.from }),
      until,
      ...(!isDay(e.until) && { guess: true as const }),
      ...(e.days?.length && e.days.length < 7 && { days: [...new Set(e.days.filter((d) => d >= 0 && d <= 6))] }),
      channel: e.channel,
      ...(e.conditions && { conditions: e.conditions.slice(0, 60) }),
      src,
      at: today,
    };
    const same = state.deals.findIndex((d) => d.id === deal.id || (d.key === key && d.kind === deal.kind && d.until === deal.until && sameDealText(d.text, deal.text)));
    if (same >= 0) state.deals[same] = { ...deal, at: state.deals[same].at };
    else state.deals.push(deal);
    n++;
  }
  return n;
}

export type NewsItem = { brand: string; what: string; kind: BrandNews["kind"]; from: string; until: string; price: string };
/** 新品：品牌名稱要真的出現在原文；同品牌同內容只留一則；留 60 天、最多 300 則 */
export function mergeNews(state: DrinkState, items: NewsItem[] = [], src: BrandNews["src"], text: string, today: string): number {
  let n = 0;
  const flat = text.replace(/\s+/g, "").toLowerCase();
  state.news ??= [];
  for (const e of items) {
    const brand = normalize(e.brand).slice(0, 30);
    if (brand.length < 2 || !flat.includes(brand.replace(/\s+/g, "").toLowerCase().slice(0, 4)) || e.what.trim().length < 4) continue;
    if (isDay(e.until) && e.until < today) continue;
    const id = createHash("sha1").update(`${keyOf(brand)}|${e.what.replace(/\s+/g, "")}`).digest("hex").slice(0, 12);
    const item: BrandNews = {
      id,
      brand,
      what: e.what.trim().slice(0, 80),
      kind: e.kind,
      ...(isDay(e.from) && { from: e.from }),
      ...(isDay(e.until) && { until: e.until }),
      ...(e.price?.trim() && { price: e.price.trim().slice(0, 30) }),
      src,
      at: today,
    };
    const same = state.news.findIndex((x) => x.id === id);
    if (same >= 0) state.news[same] = { ...item, at: state.news[same].at };
    else state.news.push(item);
    n++;
  }
  state.news = state.news.filter((x) => (x.until ?? addDays(x.at, 60)) >= today && addDays(x.at, 60) >= today).slice(-300);
  return n;
}

/** 過期的優惠移除；最多留 400 則 */
export function expireDeals(state: DrinkState, today: string): number {
  const before = state.deals.length;
  state.deals = state.deals
    .filter((d) => (d.until ?? addDays(d.src.date, 10)) >= today)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 400);
  return before - state.deals.length;
}

/** ③ 沒有壽星優惠的品牌：用 OpenStreetMap 補分店（一次查 50 個品牌；沒有分店的每週、其他 30 天一次） */
export async function drinkBranches(state: Pick<DrinkState, "brands">, branches: Record<string, Branch[]>, today: string, timeLeft: () => number, catOf: (key: string) => Category | null = () => "drinks", keep?: (key: string, name: string) => boolean): Promise<number> {
  const age = (b: DrinkBrand) => ((b.osmV ?? 1) >= OSM_V ? daysSince(b.osmAt) : Infinity);
  const due = Object.entries(state.brands)
    .filter(([k, b]) => !b.slug && catOf(k) && age(b) >= (branches[k]?.length ? 30 : 7))
    .sort((a, b) => (b[1].count ?? 0) - (a[1].count ?? 0));
  let n = 0;
  const budget = { roads: 30 };
  let failed = 0;
  for (let i = 0; i < due.length && timeLeft() > 70_000; i += OSM_BATCH) {
    const batch = due.slice(i, i + OSM_BATCH).map(([slug, b]) => ({ b, o: { slug, brand: b.name, aliases: [...(b.aliases ?? []), ...otherNames(slug)], category: catOf(slug)! } }));
    const { found, asked } = await osmPlaces(batch.map((x) => x.o));
    if (keep) for (const [k, l] of found) found.set(k, l.filter((e) => keep(k, e.tags?.name ?? e.tags?.brand ?? "")));
    const before = batch.reduce((c, x) => c + (branches[x.o.slug]?.length ?? 0), 0);
    const after = [...found.values()].reduce((c, l) => c + l.length, 0);
    if (before >= 30 && after < before * 0.3) throw new Error(`結果只有 ${after} 筆（原本 ${before} 筆），不採用`);
    for (const { b, o } of batch) {
      if (asked.has(o.slug)) {
        const r = await syncBranches(o, found.get(o.slug) ?? [], branches, today, timeLeft, budget);
        n += r.added;
        if (r.error) {
          if (++failed >= 3) throw new Error(r.error);
          continue; // 只跳過這個品牌，下一輪再補
        }
        if (!r.complete) return n; // 時間不夠：不記日期，下一輪接著做
      }
      b.osmAt = today;
      b.osmV = OSM_V;
    }
    await sleep(2_000);
  }
  return n;
}

/** ④ 口味：沒有壽星優惠的手搖品牌也要有（有壽星優惠的沿用壽星資料的口味） */
export function stylesTodo(state: DrinkState) {
  return Object.entries(state.brands)
    .filter(([, b]) => !b.slug && (b.styleV ?? 0) < 2)
    .slice(0, 25)
    .map(([k, b]) => ({ slug: k, brand: b.name, category: "drinks" as const, text: b.name }));
}
export function applyStyles(state: DrinkState, items: { slug: string; styles: string[] }[], asked: string[]) {
  const allowed = STYLES.drinks ?? [];
  for (const it of items) {
    const b = state.brands[it.slug];
    if (!b) continue;
    const s = [...new Set(it.styles.filter((x) => allowed.includes(x)))].slice(0, 5);
    if (s.length) b.styles = s;
  }
  for (const k of asked) if (state.brands[k]) state.brands[k].styleV = 2;
}
