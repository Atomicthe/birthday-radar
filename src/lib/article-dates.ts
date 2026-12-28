import type { Article, Block } from "./agents/writer";

/**
 * 文章裡的日期（不花 AI，純規則）：
 * - 「今天、明天、昨天」換成實際日期：文章隔天還在，寫「今天」就錯了。
 * - 從「到 12/28」「只有 12/22」讀出結束日，活動過了頁面自動標「已結束」。
 */

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);
export const md = (iso: string) => iso.replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, _y, m, d) => `${Number(m)}/${Number(d)}`);
export const taipeiToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

/** 「今日」只換後面接優惠用語的（「今日蜜麻花之家」這種店名不能動） */
const REL: [RegExp, number][] = [
  [/今天|今日(?=限定|限時|起|買|優惠|有|只要|最後)/g, 0],
  [/明天|明日(?=限定|限時|起|買|優惠|有|只要|開)/g, 1],
  [/昨天/g, -1],
];

/** 相對日期 → 實際日期（date＝文章日期）；重複跑結果一樣 */
export function absoluteDays(text: string, date: string): string {
  let s = text;
  for (const [re, n] of REL) {
    if (!s.match(re)) continue;
    const d = md(addDays(date, n));
    const word = re.source.split("|")[0];
    // 「今天（12/22）」「12/22（今天）」本來就寫了日期：留日期就好
    s = s.replace(new RegExp(`${word}\\s*[（(]\\s*(\\d{1,2}/\\d{1,2})\\s*[）)]`, "g"), "$1").replace(new RegExp(`(\\d{1,2}/\\d{1,2})\\s*[（(]\\s*${word}\\s*[）)]`, "g"), "$1");
    s = s.replace(re, d);
  }
  if (s === text) return text;
  // 日期跟中文字之間空一格
  return s.replace(/(\p{Script=Han})(\d{1,2}\/\d{1,2})(?!\d)/gu, "$1 $2").replace(/(\d{1,2}\/\d{1,2})(?=\p{Script=Han})/gu, "$1 ");
}

/** 整篇文章換掉相對日期 */
export function fixArticleDays(a: Article): Article {
  const f = (s: string) => absoluteDays(s, a.date);
  const block = (b: Block): Block => {
    if ("items" in b) return { ...b, items: b.items.map(f) };
    if ("deals" in b) return { ...b, deals: b.deals.map((d) => ({ name: f(d.name), offer: f(d.offer), until: f(d.until), tags: d.tags.map(f), note: f(d.note) })) };
    return { ...b, text: f(b.text) };
  };
  // 封面大字最多 16 字，換成日期放不下就直接拿掉「今天」
  const big = f(a.cover.headline);
  const headline = [...big].length <= 30 ? big : a.cover.headline.replace(/今天|明天|昨天/g, "");
  return {
    ...a,
    title: f(a.title),
    desc: f(a.desc),
    cover: { ...a.cover, headline, sub: f(a.cover.sub) },
    sections: a.sections.map((s) => ({ h: f(s.h), p: s.p.map(f), items: s.items.map(f) })),
    ...(a.layout && { layout: a.layout.map(block) }),
  };
}

/** 期限文字整理：「2027/1/6 至 2027/」後半被截掉了，只剩開始日 → 「2027/1/6 起」；「12/25 到 12/30」→「12/25～12/30」（前面不會再多一個「到」） */
export function tidyUntil(until: string): string {
  const D = String.raw`(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}`;
  const cut = until.match(new RegExp(String.raw`^(${D})\s*(?:至|到|~|～|-|–)\s*(?:\d{4}[-/]?(?:\d{1,2}[-/]?)?)?$`));
  if (cut) return `${cut[1]} 起`;
  const both = until.match(new RegExp(String.raw`^(${D})\s*(?:至|到|~|～|–)\s*(${D})$`));
  return both ? `${both[1]}～${both[2]}` : until;
}

/** 期限文字 → 結束日（YYYY-MM-DD）；沒有寫結束日（每週二、12/25 起）回傳 undefined */
export function endOf(until: string, date: string): string | undefined {
  const all = [...until.matchAll(/(?:(\d{4})\s*[-/年]\s*)?(\d{1,2})\s*[-/月]\s*(\d{1,2})(?!\d)\s*日?\s*(起|開始|開賣|後)?/g)];
  const m = all.at(-1);
  if (!m || m[4]) return undefined;
  const make = (y: number) => {
    const iso = `${y}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    const t = Date.parse(iso);
    return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso ? undefined : iso;
  };
  if (m[1]) return make(Number(m[1]));
  // 沒寫年份：比文章早超過兩個月就是明年（12 月寫的「到 1/30」）
  const y = Number(date.slice(0, 4));
  const iso = make(y);
  return iso && iso < addDays(date, -60) ? make(y + 1) : iso;
}

/** 還沒編排的條列：「標籤：內容（活動至 2026-12-28，限門市）」→ 內容＋小標籤 */
export function rawParts(text: string): { text: string; tags: string[] } {
  const paren = text.match(/[（(]([^（()）]+)[）)]\s*$/);
  if (!paren) return { text, tags: [] };
  const tags = paren[1].split(/[，,、]/).map((s) => s.trim()).filter(Boolean);
  return { text: text.slice(0, paren.index).trim(), tags: tags.map((p) => md(p.replace(/^活動至\s*/, "到 ").replace(/^活動限\s*/, "只有 "))) };
}
export const isUntil = (tag: string) => /^到 |^只有 /.test(tag);

export type DealEnd = { name: string; end?: string };
/** 文章裡每個優惠的結束日 */
export function dealEnds(a: Pick<Article, "date" | "sections" | "layout">): DealEnd[] {
  if (a.layout?.length) return a.layout.flatMap((b) => (b.t === "deals" ? b.deals.map((d) => ({ name: [d.name, d.offer].filter(Boolean).join(" "), end: endOf(d.until, a.date) })) : []));
  return a.sections.flatMap((s) =>
    s.items.flatMap((x) => {
      const r = rawParts(x);
      const until = r.tags.find(isUntil);
      return until ? [{ name: r.text, end: endOf(until, a.date) }] : [];
    }),
  );
}
/** 全部優惠都有結束日時，最後結束的那一天（有一個沒寫就不算） */
export function lastEnd(ends: DealEnd[]): string | undefined {
  return ends.length && ends.every((e) => e.end) ? ends.map((e) => e.end!).sort().at(-1) : undefined;
}
