import { createHash } from "node:crypto";
import { coverText } from "./cover";
import { CATEGORIES, perkLine, type Category, type Offer } from "./offers";
import { SITE_NAME } from "./site";

/**
 * 分享縮圖上要寫什麼、網址是什麼。網址帶內容的代碼：內容變了網址才變，
 * 圖就能一直存在 CDN（不佔 ISR 寫入額度，也不用每次重畫）。
 */
export type OgSpec = { tone: [string, string]; emoji: string; kicker: string; title: string; sub: string; /** 標題整句顯示，不要照標點拆成兩行 */ whole?: boolean };
type Card = { slug: string; title: string; cover: { kicker: string; headline: string; sub: string; emoji: string } };

const GROUP_TONE: Record<string, [string, string]> = { food: ["#c4603a", "#e0a03a"], sweet: ["#b8456b", "#e58a5e"], life: ["#3a6ea5", "#6fb1c9"] };

export function brandOg(o: Pick<Offer, "brand" | "category" | "perks">): OgSpec {
  const cat = CATEGORIES[o.category] ?? CATEGORIES.restaurant;
  const p = o.perks[0];
  return { tone: GROUP_TONE[cat.group], emoji: cat.emoji, kicker: "🎂 壽星優惠", title: o.brand, sub: p ? perkLine(p) : cat.seo, whole: true };
}
export function categoryOg(c: Category, count: number): OgSpec {
  const cat = CATEGORIES[c];
  return { tone: GROUP_TONE[cat.group], emoji: cat.emoji, kicker: "🎂 壽星優惠", title: `${cat.label}${count ? ` ${count} 家` : ""}`, sub: "低消、人數、要不要會員，一次看清楚", whole: true };
}
export function monthOg(m: number): OgSpec {
  return { tone: ["#8a5a9e", "#c4603a"], emoji: "🎂", kicker: "📅 壽星月攻略", title: `${m} 月壽星優惠`, sub: `${m === 1 ? 12 : m - 1} 月就要先加入哪些會員，一次列給你`, whole: true };
}
export const festivalOg = (f: { name: string; emoji: string; tone: [string, string]; blurb: string }): OgSpec => ({ tone: f.tone, emoji: f.emoji, kicker: "🎊 節慶專區", title: `${f.name}優惠`, sub: f.blurb, whole: true });
export const newsOg = (a: Card, tone: [string, string]): OgSpec => ({ tone, emoji: a.cover.emoji, kicker: a.cover.kicker, title: coverText(a.cover.headline, a.title), sub: a.cover.sub });

export const ogHash = (s: OgSpec) => createHash("sha1").update(JSON.stringify(["v1", s])).digest("hex").slice(0, 8);
export type OgKind = "brand" | "category" | "month" | "news" | "festival";
export const ogPath = (kind: OgKind, id: string, s: OgSpec) => `/og/${kind}/${encodeURIComponent(id)}?v=${ogHash(s)}`;
/** 給 generateMetadata 用的 openGraph：標題、摘要沿用該頁的 */
export const ogMeta = (kind: OgKind, id: string, s: OgSpec, meta: { title: string; description: string }) => ({
  type: "website" as const,
  siteName: SITE_NAME,
  locale: "zh_TW",
  ...meta,
  images: [{ url: ogPath(kind, id, s), width: 1200, height: 630, type: "image/png", alt: `${s.title}：${s.sub}` }],
});
