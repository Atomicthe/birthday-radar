/** 單價計算機的規則（純函式）。size＝每一份多少、count＝幾份 */
export type Pack = { price: number; size: number; count: number };
const PER: Record<string, { n: number; label: string }> = { ml: { n: 100, label: "每 100 毫升" }, g: { n: 100, label: "每 100 公克" }, 抽: { n: 100, label: "每 100 抽" }, 片: { n: 1, label: "每片" }, 入: { n: 1, label: "每入" } };
const show = (v: number) => (v >= 100 ? String(Math.round(v)) : v >= 10 ? v.toFixed(1).replace(/\.0$/, "") : v.toFixed(2).replace(/\.?0+$/, ""));

/** 填好兩個以上才比；差不到 1% 當作一樣 */
export function calcUnit(list: Pack[], unit: string): { text: (string | undefined)[]; best?: number; say?: string } | null {
  const per = PER[unit];
  if (!per) return null;
  const v = list.map((p) => (p.price > 0 && p.size > 0 && p.count > 0 ? (p.price / (p.size * p.count)) * per.n : undefined));
  const text = v.map((x) => (x === undefined ? undefined : `${per.label} ${show(x)} 元`));
  const ok = v.flatMap((x, i) => (x === undefined ? [] : [{ x, i }])).sort((a, b) => a.x - b.x);
  if (ok.length < 2) return { text };
  const [a, b] = ok;
  const off = Math.round((1 - a.x / b.x) * 100);
  if (off < 1) return { text, say: "單價差不多，買剛好用得完的" };
  // 買到一樣多的量，便宜的那包省多少
  const same = list[a.i].size * list[a.i].count;
  const save = Math.round((b.x / per.n) * same - list[a.i].price);
  return { text, best: a.i, say: `${"ABC"[a.i]} 便宜 ${off}%${save > 0 ? `，同樣的量省 ${save.toLocaleString()} 元` : ""}` };
}
