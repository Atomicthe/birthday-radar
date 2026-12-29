import type { Article, Block, Deal } from "./agents/writer";
import { endOf, isUntil, rawParts, tidyUntil } from "./article-dates";
import { marketOf } from "./market";
import { splitEmoji } from "./share";
import pack from "@/data/articles.json";

/**
 * 文章有沒有內容（不花 AI，純規則）。
 * 2026-12-25 出過事：排版 AI 交回「優惠卡片」積木卻沒放卡片，空積木被默默丟掉，
 * 上線的文章每個小標底下只剩一句口號。所以排完版要檢查、讀出來時也再檢查一次。
 */

const FACT = /\d|買.送|半價|免費|[一二三四五六七八九]折/;
type Section = { h: string; body: Block[] };
/** 版面依小標切段（第一個小標之前的不算） */
export function sectionsOf(layout: Block[]): Section[] {
  const out: Section[] = [];
  for (const b of layout) {
    if (b.t === "h") out.push({ h: b.text, body: [] });
    else out.at(-1)?.body.push(b);
  }
  return out;
}
const listed = (b: Block) => ("items" in b ? b.items.length > 0 : "deals" in b && b.deals.length > 0);
/** 小標底下沒有清單或卡片，文字裡也沒有任何具體的東西（價錢、日期、優惠）＝空段落 */
const thin = (s: Section) => !s.body.some(listed) && !FACT.test(s.body.map((b) => ("text" in b ? b.text : "")).join(""));
export const thinHeads = (layout: Block[]) => sectionsOf(layout).filter(thin).map((s) => s.h);
/** 整篇是空殼：沒有小標，或一半以上的小標底下是空的 */
export function hollow(layout: Block[]): boolean {
  const s = sectionsOf(layout);
  return !s.length || s.filter(thin).length * 2 >= s.length;
}
/** 草稿裡具體的句子有幾句 */
export const factCount = (sections: Article["sections"]) => sections.flatMap((s) => [...s.p, ...s.items]).filter((x) => FACT.test(x)).length;

/** 「標籤：內容（活動至 12/28，限門市）」→ 優惠卡片；看不出是優惠的回傳 undefined */
function toDeal(x: string): Deal | undefined {
  const { text, tags } = rawParts(splitEmoji(x).text);
  const m = text.match(/^([^：:]{2,24})[：:]\s*(.{2,60})$/);
  if (!m || !FACT.test(m[2])) return undefined;
  return { name: m[1].trim(), offer: m[2].trim(), until: tags.find(isUntil) ?? "", tags: tags.filter((t) => !isUntil(t)).slice(0, 4), note: "" };
}
/** 草稿段落 → 版面積木（排版 AI 沒排好時的替代，內容一字不改） */
export function sectionBlocks(s: Article["sections"][number]): Block[] {
  const deals = s.items.map(toDeal);
  const all = deals.length > 1 && deals.every(Boolean);
  return [...s.p.map((text): Block => ({ t: "p", text })), ...(s.items.length ? [all ? { t: "deals" as const, deals: deals as Deal[] } : { t: "list" as const, items: s.items }] : [])];
}
export function rebuild(a: Pick<Article, "sections" | "layout" | "desc">): Block[] {
  const tldr = a.layout?.find((b) => b.t === "tldr") ?? { t: "tldr" as const, items: [a.desc] };
  return [tldr, ...a.sections.flatMap((s) => [{ t: "h" as const, text: s.h }, ...sectionBlocks(s)])];
}

const pairs = (s: string) => {
  const t = [...s.replace(/[^\p{L}\p{N}]/gu, "")];
  return new Set(t.slice(1).map((c, i) => t[i] + c));
};
/** a 的內容有多少出現在 b 裡（0～1） */
export function overlap(a: string, b: string): number {
  const x = pairs(a.toLowerCase());
  if (!x.size) return 0;
  const y = pairs(b.toLowerCase());
  return [...x].filter((p) => y.has(p)).length / x.size;
}
/** 只有幾個小標是空的：找草稿裡最像、還沒用到的段落補上去；找不到就把那個小標拿掉 */
export function fillThin(layout: Block[], sections: Article["sections"]): Block[] {
  const out: Block[] = [];
  const all = sectionsOf(layout);
  const rest = sections.filter((s) => s.items.length);
  const head = layout.findIndex((b) => b.t === "h");
  out.push(...layout.slice(0, head < 0 ? layout.length : head));
  for (const s of all) {
    if (!thin(s)) {
      out.push({ t: "h", text: s.h }, ...s.body);
      continue;
    }
    const text = s.h + s.body.map((b) => ("text" in b ? b.text : "")).join("");
    const best = rest.map((d) => ({ d, n: Math.max(overlap(splitEmoji(s.h).text, splitEmoji(d.h).text), overlap(text, d.h + d.p.join("") + d.items.join(""))) })).sort((x, y) => y.n - x.n)[0];
    if (!best || best.n < 0.25) continue;
    rest.splice(rest.indexOf(best.d), 1);
    out.push({ t: "h", text: s.h }, ...s.body, ...sectionBlocks({ ...best.d, p: [] }));
  }
  return out;
}

/** 整篇看得到的文字 */
export function textOf(a: Pick<Article, "title" | "desc" | "sections" | "layout">): string {
  const body = a.layout?.length
    ? a.layout.flatMap((b) => ("items" in b ? b.items : "deals" in b ? b.deals.flatMap((d) => [d.name, d.offer, d.note]) : [b.text]))
    : a.sections.flatMap((s) => [s.h, ...s.p, ...s.items]);
  return [a.title, a.desc, ...body].join("\n");
}
const flat = (s: string) => s.toLowerCase().replace(/[\s\-・．.]/g, "");
/** 「文中品牌」只留文章真的寫到的；超市、超商用正式名稱 */
export function brandsIn(brands: Article["brands"], text: string): Article["brands"] {
  const t = flat(text);
  const seen = new Set<string>();
  const used = brands.filter((b) => b.name.split(/[／/（(）)]/).some((n) => flat(n).length > 1 && t.includes(flat(n))));
  return (used.length ? used : brands.slice(0, 1))
    .map((b) => ({ ...b, name: marketOf(b.name)?.name ?? b.name }))
    .filter((b) => !seen.has(b.name) && seen.add(b.name));
}
/** 「1/5 前」「12/20 前完成註冊」：文章發出時已經過了的截止日，不能當成還來得及 */
export function pastDeadline(text: string, date: string): boolean {
  return [...text.matchAll(/((?:\d{4}\s*[-/年]\s*)?\d{1,2}\s*[-/月]\s*\d{1,2}\s*日?)\s*(?:以?前|之前)/g)].some((m) => {
    const end = endOf(m[1], date);
    return Boolean(end && end < date);
  });
}

/** 「活動已於 12/29 結束」：文章就是 12/29（或更早）發的，那天還能用，不能說已經結束 */
export function endedTooSoon(text: string, date: string): boolean {
  const D = String.raw`((?:\d{4}\s*[-/年]\s*)?\d{1,2}\s*[-/月]\s*\d{1,2}\s*日?)`;
  return [...text.matchAll(new RegExp(String.raw`已經?[於在]?\s*${D}\s*(?:結束|截止|到期)|${D}\s*(?:就|都)?已經?(?:結束|截止|到期)`, "g"))].some((m) => {
    const end = endOf(m[1] ?? m[2], date);
    return Boolean(end && end >= date);
  });
}

/** 拿掉「某日前要做」但那天早就過了、或「已經結束」但其實還沒的句子（以發文那天為準） */
const wrongDay = (s: string, date: string) => pastDeadline(s, date) || endedTooSoon(s, date);
const dropPast = (text: string, date: string) => (wrongDay(text, date) ? (text.match(/[^。！？]+[。！？]?/g) ?? []).filter((s) => !wrongDay(s, date)).join("") : text);
function noPast(layout: Block[], date: string): Block[] {
  return layout.flatMap((b): Block[] => {
    if ("items" in b) {
      const items = b.items.map((x) => dropPast(x, date)).filter(Boolean);
      return items.length ? [{ ...b, items }] : [];
    }
    if ("deals" in b) return [b];
    const text = dropPast(b.text, date);
    return text ? [{ ...b, text }] : [];
  });
}

type Fix = Partial<Article> & { /** 只改幾句話：原文 → 新的 */ replace?: Record<string, string> };
/** 整篇版面都人工改寫過 */
export const hasFix = (slug: string) => Boolean((pack as unknown as Record<string, Fix>)[slug]?.layout);
/** 照片由人工選好的，agent 不用再找 */
export const hasPhoto = (slug: string) => Boolean((pack as unknown as Record<string, Fix>)[slug]?.image);
/** 人工改寫過的文章（src/data/articles.json）：以改寫的為準，資料庫不動 */
export function withFixes(a: Article, fixes = pack as unknown as Record<string, Fix>): Article {
  const fix = Object.hasOwn(fixes, a.slug) ? fixes[a.slug] : undefined;
  if (!fix) return a;
  const { replace, ...rest } = fix;
  let out = { ...a, ...rest };
  if (replace) {
    let s = JSON.stringify(out);
    for (const [from, to] of Object.entries(replace)) s = s.split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(to).slice(1, -1));
    out = JSON.parse(s) as Article;
  }
  return out;
}
/** 讀出來給頁面用：套用人工改寫、空殼版面換成草稿內容、文中品牌只留寫到的。整篇都沒有內容就不顯示 */
export function readable(raw: Article): Article | undefined {
  if (raw.hold) return undefined; // 驗證員擋下的不顯示
  const a = withFixes(raw);
  let layout = a.layout;
  if (layout?.length && hollow(layout)) layout = rebuild(a);
  else if (layout?.length && thinHeads(layout).length) layout = fillThin(layout, a.sections);
  if (layout) layout = noPast(layout, a.date).map((b) => ("deals" in b ? { ...b, deals: b.deals.map((d) => ({ ...d, until: tidyUntil(d.until) })) } : b));
  if (layout?.length ? hollow(layout) : !factCount(a.sections)) return undefined;
  return { ...a, ...(layout && { layout }), brands: brandsIn(a.brands, textOf({ ...a, layout })) };
}
