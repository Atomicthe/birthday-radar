/** 買菜清單裡「自己加的」：蔥、垃圾袋這種沒有特價、網站沒有的東西。純函式 */
export type Extra = { t: string; got?: 1 };
export const MAX_EXTRA = 40;
export const MAX_LEN = 20;

/** 一次可以打好幾樣：「蔥、蛋、垃圾袋」；網址、奇怪的符號拿掉 */
export function splitWords(text: string): string[] {
  const seen = new Set<string>();
  return text
    .normalize("NFC")
    .split(/[、，,;；\n\r\t。]+/)
    .map((x) => x.replace(/https?:\S*/gi, "").replace(/[<>{}[\]\\|^`~]/g, "").replace(/\s+/g, " ").trim())
    .map((x) => [...x].slice(0, MAX_LEN).join("").trim())
    .filter((x) => x && !seen.has(x) && seen.add(x));
}
/** 已經有的不重複；買過的再加一次＝又要買了 */
export function addWords(list: Extra[], text: string): { list: Extra[]; added: string[] } {
  const words = splitWords(text);
  const next = list.map((x) => (x.got && words.includes(x.t) ? { t: x.t } : x));
  const have = new Set(list.map((x) => x.t));
  const fresh = words.filter((w) => !have.has(w)).slice(0, Math.max(0, MAX_EXTRA - list.length));
  return { list: [...next, ...fresh.map((t) => ({ t }))], added: [...fresh, ...list.filter((x) => x.got && words.includes(x.t)).map((x) => x.t)] };
}
export function parseExtras(raw: string | null): Extra[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    return v.flatMap((x) => {
      const t = typeof x?.t === "string" ? splitWords(x.t)[0] : undefined;
      return t && !seen.has(t) && seen.add(t) ? [{ t, ...(x.got && { got: 1 as const }) }] : [];
    }).slice(0, MAX_EXTRA);
  } catch {
    return [];
  }
}
/** 放進分享網址：太長的網址 LINE 會斷掉，放得下的才放（文字裡還是整份） */
export function packWords(words: string[]): string {
  let n = 0;
  return encodeURIComponent(words.filter((w) => (n += w.length + 1) <= 160).join("、"));
}
