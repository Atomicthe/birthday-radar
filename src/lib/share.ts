import { CATEGORIES, periodLabel, reqOf, type Offer } from "./offers";
import type { CardSpec } from "@/app/ShareCard";

/** 優惠字卡：送什麼、什麼時候、要先做什麼 */
export function offerCardSpec(o: Offer): CardSpec {
  const cat = CATEGORIES[o.category] ?? CATEGORIES.restaurant;
  const lines: CardSpec["lines"] = o.perks.slice(0, 3).map((p) => ({ icon: "🎁", text: `${periodLabel(p)}：${p.text}` }));
  const r = reqOf(o);
  if (r && !r.spend && !r.member && !r.booking) lines.push({ icon: "🙌", text: "零門檻：免消費、免會員、免預約" });
  for (const c of o.conditions.slice(0, 2)) lines.push({ icon: "📌", text: c });
  if (o.advance?.length) lines.push({ icon: "⏰", text: `要先做：${o.advance[0].what}` });
  return { tone: ["#c4603a", "#e0a03a"], emoji: cat.emoji, kicker: "壽星優惠", title: o.brand, lines, path: `/brand/${o.slug}` };
}

/** 文章字卡：每段挑一個重點 */
export function articleCardSpec(
  a: { slug: string; title: string; desc: string; cover: { emoji: string; kicker: string }; sections: { h: string; p: string[]; items: string[] }[]; layout?: { t: string; items?: string[] }[] },
  tone: [string, string],
): CardSpec {
  const lines: CardSpec["lines"] = [];
  // 編輯排好的「30 秒看重點」最適合放字卡
  const tldr = a.layout?.find((b) => b.t === "tldr")?.items;
  if (tldr?.length) {
    for (const x of tldr.slice(0, 4)) {
      const { icon, text } = splitEmoji(x);
      lines.push({ icon: icon ?? "👉", text });
    }
    return { tone, emoji: a.cover.emoji, kicker: a.cover.kicker, title: a.title, lines, path: `/news/${a.slug}` };
  }
  for (const s of a.sections) {
    const t = s.items[0] ?? s.p[0];
    if (!t) continue;
    const { icon, text } = splitEmoji(t);
    lines.push({ icon: icon ?? splitEmoji(s.h).icon ?? "✨", text });
    if (lines.length >= 4) break;
  }
  if (!lines.length) lines.push({ icon: "💡", text: a.desc });
  return { tone, emoji: a.cover.emoji, kicker: a.cover.kicker, title: a.title, lines, path: `/news/${a.slug}` };
}

/** 開頭的 emoji 拆出來（字卡上當作項目符號） */
export function splitEmoji(s: string): { icon?: string; text: string } {
  const m = s.match(/^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u200D(?:\p{Extended_Pictographic})|\p{Emoji_Modifier})*)\s*/u);
  return m ? { icon: m[1], text: s.slice(m[0].length) } : { text: s.trim() };
}
