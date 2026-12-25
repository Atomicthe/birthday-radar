/**
 * 文章封面上的兩行大字、列表上的摘要。純函式。
 * 原本固定切 8 個字一行、最多 16 字，會切成「7-ELEVEN／新品！G」；改成照標點和詞斷行，放不下才縮小字、最後才用「…」。
 */
const wide = (c: string) => (/[\x20]/.test(c) ? 0.3 : /[\x21-\x7e]/.test(c) ? 0.58 : 1);
/** 寬度（一個中文字＝1） */
export const widthOf = (s: string) => [...s].reduce((n, c) => n + wide(c), 0);
/** 一行最多這麼寬（字會跟著縮小），正常大小是 8 */
export const LINE = 8;
const MOST = 11;

const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("zh-Hant", { granularity: "word" }) : null;
/** 這幾個詞斷詞器常常拆錯 */
const KEEP = /買一送一|買\s?\d\s?送\s?\d|第[二2]件|壽星|必[喝吃買看]|加入會員|[\d/.,]+(?:\s?[元折月日號%杯份])?|[A-Za-z][\w'’&.-]*/g;
function words(s: string): string[] {
  const out: string[] = [];
  let at = 0;
  const cut = (t: string) => (t ? (seg ? [...seg.segment(t)].map((x) => x.segment) : [...t]) : []);
  for (const m of s.matchAll(KEEP)) {
    out.push(...cut(s.slice(at, m.index)), m[0]);
    at = m.index + m[0].length;
  }
  return [...out, ...cut(s.slice(at))];
}
/** 塞進一行：先看有沒有「、與」可以停，沒有就停在詞的邊界加「…」 */
function fit(s: string): string {
  if (widthOf(s) <= MOST) return s;
  const stop = [...s.matchAll(/[、與及]/g)].map((m) => s.slice(0, m.index)).filter((x) => widthOf(x) >= 4 && widthOf(x) <= MOST).at(-1);
  if (stop) return stop;
  let line = "";
  for (const w of words(s)) {
    if (widthOf(line + w) > MOST - 1) break;
    line += w;
  }
  return `${line.trimEnd()}…`;
}
export function coverLines(text: string): string[] {
  const parts = text.trim().split(/(?<=[！!？?｜|：:，,])\s*/).map((x) => x.replace(/[｜|：:，,]$/, "").trim()).filter(Boolean);
  if (parts.length > 1 && widthOf(parts[0]) <= MOST && widthOf(parts[0]) >= 2) return [parts[0], fit(parts[1])];
  const s = parts[0] ?? "";
  if (widthOf(s) <= LINE) return s ? [s] : [];
  // 一整句：找最平均、又不會拆開詞的地方斷
  const w = words(s);
  let best: [string, string] | undefined;
  for (let i = 1; i < w.length; i++) {
    const [a, b] = [w.slice(0, i).join("").trim(), w.slice(i).join("").trim()];
    if (!a || !b || /^[、。！!？?」）)%]/.test(b)) continue;
    if (!best || Math.max(widthOf(a), widthOf(b)) < Math.max(widthOf(best[0]), widthOf(best[1])) - 0.01) best = [a, b];
  }
  return best ? [fit(best[0]), fit(best[1])] : [fit(s)];
}
/** 封面用的字：編輯另外寫的標語優先；只是把標題切一半的，改用標題 */
export function coverText(headline: string, title: string): string {
  const h = headline.trim();
  return !h || (title.startsWith(h) && h.length < title.length) ? title : h;
}

/** 八成以上的字都一樣：換句話說而已 */
const same = (a: string, b: string) => {
  const x = [...a].filter((c) => /[\p{L}\p{N}]/u.test(c));
  return x.length > 0 && x.filter((c) => b.includes(c)).length / x.length > 0.8;
};
/** 摘要太短（「1 月壽星注意！」）等於沒說：把文章裡的重點接上去 */
export function fullDesc(desc: string, points: string[] = [], title = ""): string {
  const d = desc.trim();
  if ([...d].length >= 18) return d;
  const more: string[] = [];
  for (const p of points) {
    const t = p.replace(/^[^\p{L}\p{N}「『$]+/u, "").trim();
    if (t && !d.includes(t) && !same(t, title) && !same(t, d) && [...more.join("；"), ...t].length <= 60) more.push(t);
  }
  return more.length ? `${d.replace(/[。.！!：:]$/, "")}：${more.join("；")}` : d;
}
