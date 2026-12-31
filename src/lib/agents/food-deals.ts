import "server-only";
import { createHash } from "node:crypto";
import { isDrinkBrand, isDrinkDeal, isMixedShop, sameDealText } from "../drink-rules";
import { isAlcohol, marketOf } from "../market";
import type { Deal, DealCat } from "../deals";
import type { Offer } from "../offers";
import { isVague, sweepDeals, type Ended } from "./deal-sense";
import { addDays, daysSince, findBrand, guessUntil, isDay, keyOf, type DealItem, type DrinkBrand } from "./drinks";
import type { GeminiSession, Question } from "./gemini";
import { CARD, dateInText, normalize, numbersIn, numbersNear, soloNames } from "./guard";
import { findSame } from "./merge";
import { untilQuestion } from "./review";

/**
 * 一般優惠 agent：餐廳平常的優惠（不用生日），給「沒有壽星」頁、聚餐頁、品牌頁用。
 * - 不另外爬網站：跟壽星優惠讀同一批新聞來源，同一次 AI 閱讀整理出飲料和餐廳兩種
 * - 規則查核（品牌、數字、日期原文都要有）＋ Decision 2 對照原文，跟壽星優惠同樣標準
 * - 期限過了就移除；原文沒寫期限的只留 10 天，並標明「沒寫期限」
 * 資料：kv "food-deals"（品牌＋優惠）、kv "food-branches"（沒有壽星優惠的品牌分店）
 */

export type FoodBrand = DrinkBrand & { cat: DealCat; /** 最近一次有優惠的日期 */ at?: string };
export type FoodDealState = { brands: Record<string, FoodBrand>; deals: Deal[]; /** 最近 30 天結束的（見 deal-sense.ts） */ ended?: Ended[] };
export const emptyFoodDeals = (): FoodDealState => ({ brands: {}, deals: [] });

/* ───────── 標題 ───────── */

const FOOD =
  "火鍋|鍋物|麻辣鍋|涮涮鍋|燒肉|烤肉|燒烤|牛排|鐵板燒|壽司|拉麵|丼|日料|居酒屋|吃到飽|自助餐|buffet|百匯|餐廳|餐飲|美食|小吃|早餐|早午餐|下午茶|便當|速食|漢堡|炸雞|披薩|比薩|義大利麵|韓式|泰式|港式|飲茶|甜點|蛋糕|甜甜圈|麵包|冰淇淋|霜淇淋|冰品|大餐|超商|麥當勞|肯德基|摩斯|漢堡王|必勝客|達美樂|頂呱呱|丹丹|subway|胖老爹|拿坡里|王品|饗賓|瓦城|鼎泰豐|壽司郎|藏壽司|爭鮮|石二鍋|築間|乾杯|肉多多|八方雲集|四海遊龍|吉野家|すき家|sukiya|mister donut|cold stone|哈根達斯|超市|量販|全聯(?!會|社)|家樂福|萬家福|樂家康|美廉社|楓康|lopia|唐吉[訶軻]德|donki|好市多|costco|(?<![最喜])愛買(?![的了])|7-?eleven|7-11|小七|全家便利|萊爾富|ok ?mart";
const DEAL =
  "買一送一|買1送1|買.{1,3}送.{1,3}|第[二2][件份客]|半價|\\d{1,2}\\s?折|[一二三四五六七八九]{1,2}折|優惠|特價|銅板價|免費吃|免費送|免費領|請客|折價券|折扣|加價購|[週周]年慶|同行.{0,4}免費|下殺|\\d+元(?:吃|起|有找)";
const FOOD_DEAL = new RegExp(`(?:${FOOD}).{0,30}(?:${DEAL})|(?:${DEAL}).{0,30}(?:${FOOD})`, "i");
/** 有「餐廳、優惠」字樣但不是在講優惠：社會新聞、股市、國外旅遊、信用卡 */
const NOT_FOOD_DEAL = /信用卡|刷卡|股[市價票]|營收|投資|房[價市]|保險|詐騙|食安|中毒|稽查|裁罰|警[方察]|死亡|酒駕|肇事|撞死|判刑|起訴|傷者|選舉|補助|津貼|機票|手機|家電|演唱會|星座|減肥|香港|(?:日本|韓國|東京|大阪|首爾|泰國).{0,6}(?:旅|遊|自由行)/;
/** 標題像不像餐廳優惠文章（2026-12-23 用 23 個來源、1.1 萬個標題試過：一天約 15 篇，幾乎都是真的優惠） */
/** 超市、量販的「尾牙家電祭」也是大家會用到的檔期 */
const MARKET_APPLIANCE = /(?:全聯|萬家福|家樂福|樂家康|愛買|好市多|costco).{0,20}家電/i;
/** 節慶吃什麼（年菜預購、母親節套餐、過年營業時間）：標題常常沒寫折數，但文章裡就是節慶專區要的 */
const FEAST =
  /(?:年菜|圍爐|除夕|春節|過年|母親節|父親節|情人節|七夕|中秋|端午|聖誕|耶誕|跨年|冬至|元宵|尾牙).{0,24}(?:套餐|餐廳|大餐|預購|早鳥|禮盒|福袋|吃什麼|營業時間|有營業|不打烊)|(?:年菜|月餅|粽子|福袋).{0,24}(?:預購|預訂|開賣|開搶|早鳥|懶人包|一次看|抽\s?\d+\s?萬|\d\s?折|\d\s?元)|圍爐.{0,24}(?:預訂|\d\s?元)/;
const NOT_FEAST = /食譜|作法|做法|怎麼做|怎麼煮|熱量|卡路里|營養師|醫師|減重|禁忌|習俗|拜拜|祭祖|票房|特別節目|紅白|交通|管制|車票|疏運|天氣|寒流|衣|鞋|包包|彩妝|保養|刮刮樂|彩券|捷運|高鐵|台鐵|煙火|皮克敏/;
export const isFoodDealTitle = (t: string) => (FOOD_DEAL.test(t) || (FEAST.test(t) && !NOT_FEAST.test(t))) && !NOT_FOOD_DEAL.test(MARKET_APPLIANCE.test(t) ? t.replace(/家電/g, "") : t);
/** 一般優惠文章裡也常順便寫壽星優惠（「生日吃到飽免費、姓名對中送牛排」）：兩種都整理 */
export const hasBirthdayToo = (title: string, text: string) => /壽星|生日/.test(title) || (text.match(/壽星/g)?.length ?? 0) >= 2;

/* ───────── 查核 ───────── */

/** 超商、速食店的飲料優惠歸手搖頁（跟以前一樣），其他吃的歸這裡；同一則只放一邊 */
export function splitDeals(items: DealItem[]): { drinks: DealItem[]; food: DealItem[] } {
  // 超市的杯麵、茶包、冬瓜不是手搖飲
  const isDrink = (e: DealItem) => isDrinkDeal(e.brand, e.text) && !(marketOf(e.brand) && GROCERY.test(e.text)) && (e.cat === "drinks" || e.cat === "cafe" || isMixedShop(e.brand));
  return { drinks: items.filter(isDrink), food: items.filter((e) => !isDrink(e)) };
}

/** 「雙人餐 448 元」只是定價；要有折、送、特價這類字眼，或是「2 套 158 元」這種組合價才算優惠 */
const REAL_DEAL = /折|送|贈|免費|優惠|特價|特惠|加購|加價|升級|半價|省|抵|招待|兌換|只要|限時|第[二2]|買.{1,3}[送大]|同行|點數|券|組合價|\d\s?\+\s?\d|(?:[2-9]|[1-9]\d|兩|二|三|四)\s*[套杯個件盒組客]\D{0,8}[\d,]+\s*元/;
/** 「12 月 19 日前訂位享 9 折」：那天過了就沒有了。回傳這個日期（年份依文章日期推算） */
export function beforeDay(text: string, day: string): string {
  const m = text.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})\s*[日號]?\s*(?:\([^)]*\))?\s*(?:以?前|止|截止)/);
  if (!m || Number(m[1]) > 12 || Number(m[2]) > 31) return "";
  const y = Number(day.slice(0, 4));
  const at = (n: number) => `${n}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  // 12 月的文章寫「1/5 前」是明年；差不到半年的過去日期就是真的過了
  return Date.parse(day) - Date.parse(at(y)) > 180 * 86400_000 ? at(y + 1) : at(y);
}

/** 超商超市的別稱：文章寫「7-11」「小七」、AI 寫「7-ELEVEN」，是同一家 */
const STORE_ALIAS = [/7-?eleven|7-?11|小七|統一超商/i, /全家/, /萊爾富|hi-?life/i, /ok ?(?:mart|超商)|okmart/i, /全聯|px ?mart/i, /好市多|costco/i, /萬家福|家樂福|carrefour/i, /大全聯|大潤發/, /唐吉[訶軻]德|donki/i, /lopia|樂比亞/i];
/** 包裝商品、食材、日用品：超市、超商的可以收（放「超市・量販」「超商」），但不是手搖飲、也不是餐廳優惠 */
const GROCERY = /餅乾|零食|洋芋片|果乾|地瓜片|海苔|堅果|[泡杯碗桶]麵|湯底|冷凍|生鮮|白米|雞蛋[^糕捲]|衛生紙|洗[衣髮碗潔]|沐浴|魚(?:片|乾)|調味.{0,3}魚|糖果|巧克力(?:磚|棒|片)|香料|調味料|[果辣]醬|茶包|茶葉[^蛋]|三合一|即溶|禮盒|火鍋料|冬瓜(?!茶|檸|鮮|拿)/;

/** 全形數字換半形；「買 1 送 1」「第 2 杯 5 折」：中文和數字之間的空白拿掉，寫法一致、也比較短 */
const tight = (s: string) => s.replace(/[０-９％＋]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/(?<=\p{Script=Han})\s+(?=\d)|(?<=\d)\s+(?=\p{Script=Han})/gu, "").trim();

/** 規則查核：品牌、數字原文要有；信用卡、壽星專屬、不是品牌的不收；期限原文找不到就當沒寫 */
export function guardDeal(raw: DealItem, articleText: string, day: string, today: string): { item?: DealItem; why?: string } {
  const e = { ...raw, text: tight(raw.text), conditions: tight(raw.conditions) };
  const brand = e.brand.trim().slice(0, 30);
  const flat = normalize(articleText);
  const names = [...[brand, ...brand.split(/[／/、]/)].map(normalize).filter((n) => n.length >= 2), ...soloNames(brand, articleText)];
  if (!/[\p{L}\p{N}]/u.test(brand) || !isDrinkBrand(brand)) return { why: `「${brand}」不是品牌` };
  // 「飯店名＋餐廳名」原文常常分開寫：前四個字有就算
  if (!names.some((n) => flat.includes(n) || (n.length > 4 && flat.includes(n.slice(0, 4)))) && !STORE_ALIAS.some((r) => r.test(brand) && r.test(articleText))) return { why: `品牌「${brand}」原文找不到` };
  const all = `${e.text}；${e.conditions}`;
  if (e.text.trim().length < 4) return { why: `${brand}：沒有內容` };
  if (isVague(e.text)) return { why: `${brand}：「${e.text}」是總結句，沒有具體優惠` };
  if (CARD.test(all)) return { why: `${brand}：信用卡優惠` };
  if (/壽星|生日/.test(all)) return { why: `${brand}：壽星優惠，不放一般優惠` };
  // 飲料、超商的「29 元」「組合價 99 元」本來就是活動價，只查餐廳
  if ((e.kind === "other" || e.kind === "off") && !["drinks", "cafe", "store"].includes(e.cat) && !REAL_DEAL.test(all)) return { why: `${brand}：「${e.text}」只是定價` };
  const shop = marketOf(brand);
  if (shop && (isAlcohol(all) || /嬰兒奶粉|香菸/.test(all))) return { why: `${brand}：「${e.text}」是酒類、菸或嬰兒奶粉，不列` };
  const due = beforeDay(all, day);
  if (due && due < today) return { why: `${brand}：${due} 已截止` };
  const nums = new Set(numbersIn(articleText));
  if (!numbersIn(e.text).every((n) => nums.has(n))) return { why: `${brand}：「${e.text}」的數字原文沒有` };
  const ok = (d: string) => isDay(d) && dateInText(d, articleText);
  const until = ok(e.until) && e.until <= addDays(day, 400) ? e.until : isDay(due) ? due : "";
  if (until && until < today) return { why: `${brand}：${until} 已結束` };
  const from = ok(e.from) && (!until || e.from <= until) ? e.from : "";
  return { item: { ...e, brand, from, until, cat: shop ? "store" : e.cat, conditions: numbersIn(e.conditions).every((n) => nums.has(n)) ? e.conditions : "" } };
}

/** 一句優惠的結尾：「…第2杯5元」「…買1送1」「…12杯480元」「…75折」 */
const TAIL = /^(.+?[^、，,；;。\s])((?:任選|各|皆|均)?(?:買\S{1,3}送\S{1,3}|第[2二][杯件份個](?:半價|[\d一二三四五六七八九]{1,3}[元折])|(?:[2-9]|[1-9]\d|兩)[杯套件個份](?:優惠價|特價|只要)?[\d,]+元|(?:單[杯件份])?(?:優惠價|特價|只要)?[\d,]+元(?:多一[杯件份])?|[\d一二三四五六七八九]{1,2}折))$/u;
/** 同品牌、同期間、同條件、同一種優惠的品項合成一則（「美式、拿鐵、奶茶第2杯10元」），不然超商一家就十幾則 */
export function foldDeals(items: DealItem[]): DealItem[] {
  const groups = new Map<string, { e: DealItem; heads: string[]; tail: string }>();
  for (const e of items) {
    const m = e.text.match(TAIL);
    const key = m ? [normalize(e.brand), e.cat, e.kind, e.from, e.until, e.days?.join(), e.channel, e.conditions, m[2]].join("|") : `#${groups.size}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { e, heads: m ? [m[1]] : [], tail: m?.[2] ?? "" });
    else if (!g.heads.includes(m![1])) g.heads.push(m![1]);
  }
  return [...groups.values()].map(({ e, heads, tail }) => {
    if (heads.length < 2) return e;
    // 太長就先列幾項，後面寫「等 N 款」
    const show = [...heads];
    while (show.length > 1 && show.join("、").length > 50) show.pop();
    return { ...e, text: `${show.join("、")}${show.length < heads.length ? `等${heads.length}款` : ""}${tail}` };
  });
}

/** 對照原文再確認一次（Decision 2，額度另計）；判斷服務不能用時維持規則查核的結果 */
export async function reviewDeals(ai: Pick<GeminiSession, "decide">, items: DealItem[], articleText: string): Promise<{ kept: DealItem[]; dropped: string[] }> {
  const dropped: string[] = [];
  const kept: DealItem[] = [];
  for (let i = 0; i < items.length; i += 30) {
    const part = items.slice(i, i + 30);
    const q: Record<string, Question> = {};
    part.forEach((e, k) => {
      q[`d${k}`] = {
        type: "noul",
        instructions: `原文有沒有寫到「${e.brand}」的這個優惠：「${e.text}」，而且一般客人就能用（不用是壽星、不用刷指定的信用卡或聯名卡）？字句不用一模一樣，意思相同、只寫出其中一部分都算有；但數字（折數、人數、金額、份數）不同，或其實是別家的優惠，就算沒有。`,
      };
      if (e.until) q[`u${k}`] = { type: "noul", instructions: untilQuestion(e.brand, [e], e.until) };
    });
    const a = await ai.decide(articleText.slice(0, 60_000), q);
    part.forEach((e, k) => {
      const v = a?.[`d${k}`]?.noul ?? 1;
      if (v < (numbersNear([e.brand], e.text, articleText) ? 0.35 : 0.65)) return void dropped.push(`${e.brand}：對不上「${e.text}」（${v.toFixed(2)}）`);
      kept.push((a?.[`u${k}`]?.noul ?? 1) < 0.35 ? { ...e, until: "" } : e);
    });
  }
  return { kept, dropped };
}

/** 整篇文章的查核（規則＋對照原文） */
export async function checkDeals(ai: Pick<GeminiSession, "decide">, items: DealItem[], articleText: string, day: string, today: string) {
  const ok: DealItem[] = [];
  const dropped: string[] = [];
  for (const e of items) {
    const g = guardDeal(e, articleText, day, today);
    if (g.item) ok.push(g.item);
    else dropped.push(g.why!);
  }
  if (!ok.length) return { kept: ok, dropped };
  const r = await reviewDeals(ai, foldDeals(ok), articleText);
  return { kept: r.kept, dropped: [...dropped, ...r.dropped] };
}

/* ───────── 合併 ───────── */

/** 「Pizza Hut必勝客」「必勝客 Pizza Hut」＝「必勝客」：中文部分一樣就是同一家（飯店除外：同一間飯店有好幾個餐廳） */
const hanName = (n: string) => (/[a-z]/i.test(n) ? n.replace(/[^\p{Script=Han}]/gu, "") : n.replace(/\s/g, ""));
function brandKey(state: FoodDealState, e: DealItem): string {
  const known = findBrand(state, e.brand);
  if (known || e.cat === "hotel") return known ?? keyOf(e.brand);
  const han = hanName(e.brand);
  if (han.length < 3) return keyOf(e.brand);
  const same = Object.entries(state.brands).find(([, b]) => b.cat !== "hotel" && hanName(b.name) === han);
  return same?.[0] ?? keyOf(han);
}

/** 同品牌、同一件事只留一則：有寫期限的優先，再來是比較新的報導。回傳有變動的品牌 key */
export function mergeFoodDeals(state: FoodDealState, items: DealItem[], src: Deal["src"], today: string): { n: number; keys: Set<string> } {
  const keys = new Set<string>();
  let n = 0;
  for (const e of items) {
    const until = e.until || guessUntil(src.date, e.from);
    if (until < today) continue;
    const key = brandKey(state, e);
    const b = (state.brands[key] ??= { name: e.brand, cat: e.cat });
    if (e.cat !== "hotel" && e.brand.length < b.name.length && hanName(b.name) === e.brand) b.name = e.brand; // 「Pizza Hut必勝客」→「必勝客」
    b.at = today;
    const deal: Deal = {
      id: createHash("sha1").update(`${key}|${e.text}|${until}`).digest("hex").slice(0, 12),
      brand: b.name,
      key,
      text: e.text.trim().slice(0, 80),
      kind: e.kind,
      ...(e.from && { from: e.from }),
      until,
      ...(!e.until && { guess: true as const }),
      ...(e.days?.length && e.days.length < 7 && { days: [...new Set(e.days.filter((d) => d >= 0 && d <= 6))] }),
      channel: e.channel,
      ...(e.conditions && { conditions: e.conditions.slice(0, 60) }),
      src,
      at: today,
    };
    n++;
    // 兩邊都寫了期限而且不同：是不同檔期，不合併
    const same = state.deals.findIndex((d) => d.key === key && (d.id === deal.id || (d.kind === deal.kind && (d.until === deal.until || d.guess || deal.guess) && sameDealText(d.text, deal.text))));
    if (same < 0) state.deals.push(deal);
    else {
      const old = state.deals[same];
      if (old.src.url !== src.url && ((deal.guess && !old.guess) || (Boolean(deal.guess) === Boolean(old.guess) && old.src.date > src.date))) continue;
      state.deals[same] = { ...deal, at: old.at };
      if (JSON.stringify({ ...old, src: 0, at: 0, id: 0 }) === JSON.stringify({ ...deal, src: 0, at: 0, id: 0 })) continue;
    }
    keys.add(key);
  }
  return { n, keys };
}

/** 連到有壽星優惠的品牌頁 */
export function linkFood(state: FoodDealState, offers: Offer[], keys: Iterable<string>): string[] {
  const slugs: string[] = [];
  for (const k of keys) {
    const b = state.brands[k];
    const slug = b && findSame(offers, { brand: b.name, aliases: b.aliases })?.slug;
    if (!slug) {
      delete b?.slug;
      continue;
    }
    b.slug = slug;
    slugs.push(slug);
  }
  return slugs;
}

/** 每輪整理：過期移除、連到壽星品牌、很久沒優惠的品牌清掉（連同分店） */
export function tidyFoodDeals(state: FoodDealState, offers: Offer[], branches: Record<string, unknown>, today: string): number {
  const before = state.deals.length;
  sweepDeals(state, today);
  state.deals = state.deals
    .filter((d) => (d.until ?? today) >= today)
    .sort((a, b) => b.at.localeCompare(a.at) || b.src.date.localeCompare(a.src.date))
    .slice(0, 600);
  const live = new Set(state.deals.map((d) => d.key));
  for (const [k, b] of Object.entries(state.brands)) {
    if (live.has(k) || daysSince(b.at) <= 60) continue;
    delete state.brands[k];
    delete branches[k];
  }
  linkFood(state, offers, Object.keys(state.brands));
  // 有壽星優惠的品牌用原本的分店資料，不存兩份
  for (const [k, b] of Object.entries(state.brands)) if (b.slug) delete branches[k];
  return before - state.deals.length;
}
