import { KINDS, TOPICS, topicsOf } from "./compare";
import { isLive, type Deal } from "./deals";
import { hotKinds, hotRank } from "./hot";

/**
 * 同類的優惠一起看：逐項特價（全聯、萬家福）加上官網檔期、新聞報導裡的活動，
 * 兩家以上同時有的才列（只有一家就沒得比）。可能暢銷的排前面（依據見 hot.ts）。純規則，在瀏覽器裡算。
 */
export type Topic = { key: string; label: string; emoji: string; /** 哪幾家有 */ shops: string[]; /** 提到這樣東西的活動 */ deals: Deal[]; /** 活動主題（年菜、集點），沒有單價 */ act?: true; /** 可能暢銷 */ hot?: true };

export function topicList(kinds: Record<string, string[]>, deals: Deal[], day: string, hot: string[] = hotKinds()): Topic[] {
  const by = new Map<string, Deal[]>();
  for (const d of deals) {
    if (d.sum || d.item || !isLive(d, day)) continue;
    for (const k of topicsOf(d.text)) (by.get(k) ?? by.set(k, []).get(k)!).push(d);
  }
  const make = (t: { key: string; label: string; emoji: string }, act?: true): Topic[] => {
    const list = by.get(t.key) ?? [];
    const shops = [...new Set([...(kinds[t.key] ?? []), ...list.map((d) => d.key)])];
    // 先開始的、快結束的在前面
    const sorted = [...list].sort((a, b) => Number((a.from ?? "") > day) - Number((b.from ?? "") > day) || (a.until ?? "9").localeCompare(b.until ?? "9"));
    return shops.length > 1 ? [{ key: t.key, label: t.label, emoji: t.emoji, shops, deals: sorted, ...(act && { act }) }] : [];
  };
  const rank = hotRank(hot);
  return [...KINDS.flatMap((k) => make(k)), ...TOPICS.flatMap((t) => make(t, true))]
    .map((t) => ({ t, r: rank(t.key) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || b.t.shops.length - a.t.shops.length)
    .map(({ t, r }) => (r[0] === 0 ? { ...t, hot: true as const } : t));
}
