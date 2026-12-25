import { KEY_ALIAS, brandKey } from "./brand-names";
import { searchKey } from "./drink-rules";
import { SOURCES } from "./agents/sources";

/**
 * 文章底下的「資料來源」：
 * - 網址換成媒體名稱（www.setn.com → 三立新聞），標題後面的頻道、站名拿掉
 * - 標題就在講文中品牌的排前面；有些資訊是從別的主題的報導裡讀到的，收在「其他參考」
 */
type Src = { title: string; url: string; site: string };
export type ShownSource = { url: string; site: string; title: string };

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
// 同一個網站有好幾個頻道的，用第一個（「Yahoo 新聞」）
const NAMES = new Map([...SOURCES].reverse().map((s) => [bare(new URL(s.url).hostname), s.name.replace(/\s*(?:消費|旅遊雲|生活)$/u, "")] as const));
const MORE: [RegExp, string][] = [
  [/(^|\.)tvbs\.com\.tw$/, "TVBS"], [/(^|\.)yahoo\.com$/, "Yahoo 新聞"], [/^money\.udn\.com$/, "經濟日報"], [/(^|\.)udn\.com$/, "聯合新聞網"],
  [/(^|\.)ettoday\.net$/, "ETtoday"], [/(^|\.)life\.tw$/, "LIFE 生活網"], [/(^|\.)nextapple\.com$/, "壹蘋新聞網"], [/(^|\.)ltn\.com\.tw$/, "自由時報"], [/(^|\.)chinatimes\.com$/, "中時新聞網"],
];
export const siteLabel = (host: string) => NAMES.get(bare(host)) ?? MORE.find(([re]) => re.test(bare(host)))?.[1] ?? bare(host);

/** 「…開搶 | 生活 | 三立新聞網 SETN.COM」→ 只留標題；「風傳媒〈標題〉」→ 標題 */
export function cleanTitle(title: string): string {
  const inner = title.match(/^[^〈]{1,24}〈(.{6,})〉$/)?.[1];
  const t = (inner ?? title).replace(/\s+/g, " ").trim();
  const [head] = t.split(/\s+[|｜]\s*|[|｜](?=[^|｜]{0,14}(?:新聞|News|網|雲|日報|玩家)[^|｜]{0,12}$)/i);
  return head.trim().length >= 8 ? head.trim() : t;
}

const ALIASES = new Map<string, string[]>();
for (const [a, k] of Object.entries(KEY_ALIAS)) if (a.length >= 3 || /[\u4e00-\u9fff]{2}/.test(a) || a === "711") ALIASES.set(k, [...(ALIASES.get(k) ?? []), a]);
/** 標題有沒有講到這個品牌（「7-11」也算 7-ELEVEN） */
export function mentions(title: string, brand: string): boolean {
  const t = searchKey(title);
  const k = brandKey(brand);
  return [...brand.split(/[／/（(]/), ...(ALIASES.get(k) ?? [])].map(searchKey).some((x) => x.length >= 2 && t.includes(x));
}

export function articleSources(sources: Src[], brands: string[]): { main: ShownSource[]; other: ShownSource[] } {
  const main: ShownSource[] = [];
  const other: ShownSource[] = [];
  for (const s of sources) {
    const title = s.title && s.title !== "來源" ? cleanTitle(s.title) : "";
    // 整理很多家的報導（「50 家餐廳生日優惠」）標題不會寫出每個品牌，也算主要的
    const near = !title || brands.length > 3 || brands.some((b) => mentions(title, b));
    (near ? main : other).push({ url: s.url, site: siteLabel(s.site), title });
  }
  return main.length ? { main, other } : { main: other, other: [] };
}
