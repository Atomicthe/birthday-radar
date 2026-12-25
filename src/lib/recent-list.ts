export const MAX_RECENT = 6;
/** 最近找過的：讀出來的可能壞掉，不合的丟掉 */
export function parseRecent(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 20).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}
