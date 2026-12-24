// 蛋糕品牌的招牌、口味、價格：前後端共用（資料由每日流程從各品牌官網抄下來，見 agents/cakes.ts）

/** n 品名、s [尺寸, 價格]（尺寸空字串＝官網沒寫）、f 口味、t 蛋糕體與內餡、hot 官網銷量前幾名、w 取貨方式 */
export type CakeItem = { n: string; s: [string, number][]; f: string[]; t?: string; hot?: 1; w?: string };
/** /api/cakes 的一個品牌 */
export type CakeBrand = { key: string; name: string; slug?: string; page: string; at: string; /** 熱賣依官網銷量排；沒有就是官網的排列順序 */ ranked?: boolean; items: CakeItem[]; perk?: string };

/** sweet：有壽星優惠的甜點品牌 [slug, 品牌, 優惠] */
export type CakeData = { brands: CakeBrand[]; sweet: [string, string, string][] };

/** 認得的蛋糕品牌：地圖上的店名對得上才會顯示官網的品項和價格 */
export const CAKE_BRANDS: { key: string; name: string; re: RegExp; slug?: string }[] = [
  { key: "85c", name: "85度C", re: /85\s*(度|°|℃|º)\s*c?|85\s*cafe/i },
  { key: "sunmerry", name: "聖瑪莉", re: /聖瑪莉|sun\s?merry/i, slug: "sunmerry" },
  { key: "ijysheng", name: "一之軒", re: /一之軒|ijysheng/i, slug: "ijysheng" },
  { key: "hongyeh", name: "紅葉蛋糕", re: /紅葉\s*(蛋糕|西點|食品)|red\s?leaf bakery/i },
  { key: "shuncheng", name: "順成蛋糕", re: /順成\s*(蛋糕|西點|麵包|烘焙)/, slug: "shun-cheng" },
  { key: "florida", name: "福利麵包", re: /福利(麵包|西點)|florida bakery/i },
  { key: "sugar", name: "糖村", re: /^糖村|sugar\s*(&|and)\s*spice/i },
  { key: "tartine", name: "唐緹", re: /唐緹|^tartine\b/i },
  { key: "cheeseduke", name: "起士公爵", re: /起[士司]公爵|cheese\s?duke/i },
  { key: "ladym", name: "Lady M", re: /^lady\s?m\b/i, slug: "ladym" },
  { key: "scake", name: "香帥蛋糕", re: /香帥/ },
];
export const cakeBrandOf = (shopName: string) => CAKE_BRANDS.find((b) => b.re.test(shopName.trim()))?.key;
export const cakeBrandBySlug = (slug: string) => CAKE_BRANDS.find((b) => b.slug === slug)?.key;

/** 口味：只看品名和「蛋糕體・內餡」那一行裡真的寫到的 */
const FLAVORS: [string, RegExp][] = [
  ["芋泥", /芋(?!圓)/],
  ["草莓", /草莓/],
  ["巧克力", /巧克|可可|朱古力|黑森林|布朗尼|oreo|choco/i],
  ["乳酪起司", /乳酪|起[司士](?!公爵)|巴斯克|cheese/i],
  ["提拉米蘇", /提拉米蘇/],
  ["布丁", /布丁/],
  ["水果", /水果|綜合果|葡萄|鳳梨|奇異果|香蕉|哈密瓜|青提/],
  ["水蜜桃", /蜜桃|白桃/],
  ["芒果", /芒果/],
  ["莓果櫻桃", /藍莓|覆盆|莓果|蔓越莓|黑醋栗|櫻桃|雙莓/],
  ["檸檬柑橘", /檸檬|柚|柳橙|柑橘/],
  ["抹茶", /抹茶/],
  ["茶香", /伯爵|茉莉|紅茶|烏龍|奶茶|焙茶/],
  ["咖啡", /咖啡|摩卡|拿鐵|瑪奇朵/],
  ["焦糖", /焦糖|太妃/],
  ["栗子", /栗子|蒙布朗(?!.*芋)/],
  ["堅果", /核桃|榛果|杏仁|開心果|花生|果仁|夏威夷豆|胡桃/],
  ["紅豆", /紅豆/],
  ["黑糖珍珠", /黑糖|珍珠/],
  ["椰奶", /椰/],
  ["蜂蜜楓糖", /楓糖|蜂蜜/],
  ["冰淇淋", /冰淇淋/],
  ["香草", /香草/],
];
export function flavorsIn(...texts: (string | undefined)[]): string[] {
  const t = texts.filter(Boolean).join(" ");
  const hit = FLAVORS.filter(([, re]) => re.test(t)).map(([f]) => f);
  // 香草多半只是蛋糕體；有別的口味就不特別列
  return hit.length > 1 ? hit.filter((f) => f !== "香草").slice(0, 4) : hit;
}

const inch = (s: string) => Number(s.match(/^(\d+)\s*吋/)?.[1] ?? 0);
/** 尺寸歸類：吋數、切片（單人）、長條；官網沒寫尺寸的另外一類 */
export function sizeGroup(s: string): string {
  if (inch(s)) return inch(s) >= 10 ? "10 吋以上" : `${inch(s)} 吋`;
  if (/片|小蛋糕|杯|個|盒/.test(s)) return "單片・小蛋糕";
  if (/條|捲/.test(s)) return "長條";
  if (/造型/.test(s)) return "造型";
  return "";
}
const ORDER = ["單片・小蛋糕", "長條", "4 吋", "5 吋", "6 吋", "7 吋", "8 吋", "9 吋", "10 吋以上", "造型", ""];
/** 各尺寸的價格區間（從小到大） */
export function priceRanges(items: CakeItem[]): { size: string; lo: number; hi: number; n: number }[] {
  const g = new Map<string, number[]>();
  for (const i of items) for (const [s, p] of i.s) g.set(sizeGroup(s), [...(g.get(sizeGroup(s)) ?? []), p]);
  return [...g].map(([size, ps]) => ({ size, lo: Math.min(...ps), hi: Math.max(...ps), n: ps.length })).sort((a, b) => ORDER.indexOf(a.size) - ORDER.indexOf(b.size));
}
export const money = (n: number) => n.toLocaleString("en-US");
export const rangeText = (lo: number, hi: number) => (lo === hi ? `${money(lo)} 元` : `${money(lo)}–${money(hi)} 元`);
/** 有寫尺寸就逐一列；沒寫尺寸只列價格 */
export function sizesText(i: CakeItem): string {
  const named = i.s.filter(([s]) => s);
  if (named.length) return named.map(([s, p]) => `${s.replace(/^(\d+)\s*吋/, "$1 吋")} ${money(p)}`).join("・") + " 元";
  return rangeText(Math.min(...i.s.map((x) => x[1])), Math.max(...i.s.map((x) => x[1])));
}
/** 口味與款數，多的在前 */
export function flavorCount(items: CakeItem[]): [string, number][] {
  const g = new Map<string, number>();
  for (const i of items) for (const f of i.f) g.set(f, (g.get(f) ?? 0) + 1);
  return [...g].sort((a, b) => b[1] - a[1]);
}
/** 收錄品牌的 6 吋行情（中間八成），給沒有價格資料的店當預算參考 */
export function sixInch(brands: CakeBrand[]): { lo: number; hi: number; brands: number } | null {
  const ps: number[] = [];
  let n = 0;
  for (const b of brands) {
    const own = b.items.flatMap((i) => i.s.filter(([s]) => inch(s) === 6).map(([, p]) => p));
    if (own.length) n++;
    ps.push(...own);
  }
  if (n < 3) return null;
  ps.sort((a, b) => a - b);
  const at = (q: number) => Math.round(ps[Math.min(ps.length - 1, Math.floor(ps.length * q))] / 10) * 10;
  return { lo: at(0.1), hi: at(0.9), brands: n };
}
