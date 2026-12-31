import { mentionsMember } from "./offers";
import { priceOf, type MenuRow } from "./menu";

/** 手搖頁的規則（純函式：頁面和 agent 共用，不花 AI） */

type DealText = { text: string; conditions?: string; channel?: string };
/** 本週優惠要不要會員／App：限 App 通路，或條件寫到會員、註冊、綁定（「非會員也可以」「不用加入」不算） */
export const dealNeedsMember = (d: DealText) => d.channel === "app" || mentionsMember(`${d.conditions ?? ""}；${d.text}`);

export const searchKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/台/g, "臺").replace(/[\s.．・·'’‘"「」_-]+/g, "");

/**
 * 菜單符不符合「想喝哪一杯＋預算」：要同一杯同時符合（有鮮奶茶、也有別的 40 元飲料，不算「40 元以下的鮮奶茶」）。
 * 搜的是品牌名就只看預算。
 */
export function menuHits(rows: MenuRow[], query: string, cap: number, brandHit = false): MenuRow[] {
  const q = brandHit ? "" : searchKey(query);
  return rows.filter((r) => (!q || searchKey(r[2]).includes(q)) && (!cap || priceOf(r) <= cap));
}

/** 在這麼多縣市都有店就算全台連鎖 */
export const NATIONWIDE = 8;
/**
 * 確定「只在少數縣市有店」的品牌：收錄得夠完整（10 間以上、有已知店數的七成）又只在少數縣市。
 * 這種品牌在這裡查不到＝真的沒有；其他品牌查不到，多半是還沒收錄，不能說沒有。
 */
export function regionalKeys(rows: readonly (readonly [string, string, string, ...unknown[]])[], count: ReadonlyMap<string, number>): Set<string> {
  const by = new Map<string, { n: number; cities: Set<string> }>();
  for (const r of rows) {
    const x = by.get(r[0]) ?? by.set(r[0], { n: 0, cities: new Set() }).get(r[0])!;
    x.n++;
    x.cities.add(r[2]);
  }
  return new Set([...by].filter(([k, x]) => x.n >= 10 && x.cities.size < NATIONWIDE && Boolean(count.get(k)) && x.n >= count.get(k)! * 0.7).map(([k]) => k));
}

/**
 * 標題寫明是國外門市的（「日本星巴克…東京烘焙工坊元旦開賣」）：台灣買不到，不當成這裡的新品。
 * 2026-12-30 的文章就把東京限定的達摩組寫成台灣開賣。
 */
const ABROAD = "日本|東京|大阪|京都|福岡|沖繩|韓國|首爾|釜山|中國|港澳|香港|澳門|泰國|曼谷|新加坡|美國|海外";
export const isAbroad = (title: string, brand: string) =>
  !/台灣|臺灣|全台|全臺|登台|來台/.test(title) && new RegExp(`(?:${ABROAD})\\s*${brand.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(title);

/** 不是品牌：通路、平台、統稱 */
const NOT_BRAND = /業者$|郵輪|榮耀號|^(?:各大)?(?:超商|四大超商|便利商店|超市|量販店?|手搖飲?|咖啡|飲料店)$|^line|foodpanda|熊貓|uber|電商|外送平台|momo|蝦皮/i;
export const isDrinkBrand = (name: string) => !NOT_BRAND.test(name.replace(/\s+/g, ""));
/** 主要不是賣飲料的店：優惠要跟飲料有關才放進手搖頁 */
const MIXED_SHOP = /7-?eleven|全家|萊爾富|ok ?mart|全聯|美廉社|家樂福|萬家福|樂家康|大潤發|楓康|lopia|唐吉[訶軻]德|donki|好市多|costco|愛買|超市|麥當勞|肯德基|摩斯|漢堡王|必勝客|達美樂|拿坡里|cold ?stone|mister ?donut|火鍋|鍋物|燒肉/i;
/** 主要不是賣飲料、但也有飲料優惠的店（超商、速食、火鍋） */
export const isMixedShop = (brand: string) => MIXED_SHOP.test(brand);
const DRINK_TEXT = /茶|咖啡|拿鐵|拿堤|那堤|美式|摩卡|卡布|可可|奶昔|鮮奶|鮮乳|歐蕾|飲|果汁|冰沙|思樂冰|多多|冬瓜|檸檬|啤酒|豆漿|杯|tea|coffee|latte/i;
const NOT_DRINK_TEXT = /濃湯|冰淇淋|霜淇淋|泡麵|關東煮|茶葉蛋|茶碗蒸/;
/** 超商、速食店的「漢堡＋紅茶」是餐點優惠，不是飲料優惠 */
const MEAL_TEXT = /堡|雞|薯|套餐|[人享樂早午晚]餐|比薩|披薩|蛋撻|三明治|飯糰|便當|鍋|肉盤|牛排/;
export const isDrinkDeal = (brand: string, text: string) => isDrinkBrand(brand) && (!MIXED_SHOP.test(brand) || (!MEAL_TEXT.test(text) && DRINK_TEXT.test(text.replace(new RegExp(NOT_DRINK_TEXT, "g"), "").replace(NOT_DRINK_TEXT.test(text) ? /單?杯/g : /$^/, ""))));

const pairs = (s: string) => {
  const t = searchKey(s).replace(/[一1]/g, "1").replace(/[二兩2]/g, "2").replace(/[^\p{L}\p{N}]/gu, "");
  return new Set([...t].slice(1).map((c, i) => t[i] + c));
};
/** 兩則優惠講的是不是同一件事（不同媒體寫法不同）；「珍奶買一送一」和「拿鐵買一送一」是兩則 */
export function sameDealText(a: string, b: string): boolean {
  const strip = (s: string) => s.replace(/買\s?[一1]\s?送\s?[一1]|第\s?[二2]\s?[杯件]|半價|優惠|限定|單杯|大杯|中杯/g, "");
  const [x, y] = [pairs(strip(a)), pairs(strip(b))];
  if (!x.size || !y.size) return pairs(a).size === pairs(b).size && searchKey(a) === searchKey(b);
  const both = [...x].filter((p) => y.has(p)).length;
  return both / Math.min(x.size, y.size) >= 0.5;
}
