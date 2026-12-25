/** 首頁「我們查了多少網站」的算法：只算現在真的讀得到的，同一家媒體的好幾個頻道算一個 */

import { siteName } from "./normalize";

type Feed = { id: string; name: string };
type Extra = Feed & { fails?: number };

/** 自動找到的來源有些只有網址：同一家的頻道寫成那一家的名字 */
const HOSTS: [RegExp, string][] = [[/(^|\.)udn\.com$/, "聯合新聞網"], [/(^|\.)gvm\.com\.tw$/, "遠見雜誌"], [/^ETtoday/i, "ETtoday"], [/^TVBS/i, "TVBS"], [/經理人學習社群/, "經理人"], [/^beauty321\.com$/, "BEAUTY美人圈"]];
/** 「ETtoday 消費」「ETtoday 旅遊雲」是同一家；「自由時報生活」→「自由時報」；網頁標題後面的標語拿掉 */
export function mediaName(name: string): string {
  const t = siteName(name);
  return HOSTS.find(([re]) => re.test(t))?.[1] ?? (t.replace(/\s*(?:新聞|消費|旅遊雲|生活|財經)$/u, "").trim() || t);
}

/** 目前有在讀的媒體名稱（不重複）。壞掉的不算：內建的看 down，自動找到的連續失敗 3 次以上 */
export function activeMedia(builtIn: Feed[], extra: Extra[], down: Record<string, unknown> = {}): string[] {
  const names = [...builtIn.filter((s) => !down[s.id]), ...extra.filter((s) => (s.fails ?? 0) < 3)].map((s) => mediaName(s.name));
  return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
}

/** 分店總數：同一個品牌在兩份資料都有，只算一次 */
export function countBranches(...groups: (Record<string, unknown[]> | null)[]): number {
  const seen = new Set<string>();
  let n = 0;
  for (const g of groups)
    for (const [k, list] of Object.entries(g ?? {})) {
      if (!list.length || seen.has(k)) continue;
      seen.add(k);
      n += list.length;
    }
  return n;
}
