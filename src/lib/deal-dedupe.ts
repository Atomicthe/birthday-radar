import type { Deal } from "./deals";

/**
 * 同一個品牌、同一件事，好幾家媒體各寫一次：卡片上只留一則。
 * 要「數字都對得上」而且「講的是同一樣東西」才算，拿不準就兩則都留。
 */
const DIGIT: Record<string, string> = { 一: "1", 二: "2", 兩: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9" };
const norm = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/([買送第滿享打任選開])([一二兩三四五六七八九])/g, (_, a: string, b: string) => a + DIGIT[b])
    .replace(/([一二兩三四五六七八九])(?=[件杯折份個送款副])/g, (_, a: string) => DIGIT[a])
    .replace(/半價/g, "5折");
const numbers = (s: string) => new Set(norm(s).match(/\d+(?:\.\d+)?/g) ?? []);
/** 拿掉價錢、折數和到處都有的字，剩下的就是「什麼東西」 */
const product = (s: string) =>
  norm(s)
    .replace(/openpoint|city\s?(?:cafe|tea|prima)|line\s?禮物/g, "")
    .replace(/買\d+送\d+|第\d+[件杯份]|\d+(?:\.\d+)?|加購價?|優惠價?|特價|只要|即可|享有?|加贈|贈送|免費|指定|任選|商品|飲品|品項|活動|限時|內用|購買|大杯|中杯|特大杯|[元折件杯份點起等的與和及或、，。；：:（）()+＋/\s-]/g, "");
const pairs = (s: string) => new Set([...s].slice(1).map((c, i) => [...s][i] + c));

/** 「每週一、二」「平日」「限會員」這種限制：兩則說法不一樣就不併，免得限制不見 */
const limits = (s: string) => [...new Set(s.match(/週[一二三四五六日]|平日|假日|週末|生日|學生/g) ?? [])].sort().join();
/** a 講到的東西，b 也講到了多少 */
const covered = (a: Deal, b: Deal) => {
  const [s, t] = [pairs(product(a.text)), pairs(product(b.text))];
  return s.size ? [...s].filter((c) => t.has(c)).length / s.size : 1;
};

export function sameDeal(a: Deal, b: Deal): boolean {
  if (a.key !== b.key || a.sum || b.sum || a.item || b.item) return false;
  // 期限都寫清楚而且不一樣：當成兩檔
  if (a.until !== b.until && !a.guess && !b.guess) return false;
  if ((a.days ?? []).join() !== (b.days ?? []).join()) return false;
  if (limits(a.text) !== limits(b.text)) return false;
  const [x, y] = [numbers(a.text), numbers(b.text)];
  const [few, many] = x.size <= y.size ? [x, y] : [y, x];
  if ([...few].some((n) => !many.has(n))) return false;
  if (!few.size && many.size) return false;
  const [p, q] = [product(a.text), product(b.text)];
  if (p === q && p.length > 1) return few.size === many.size;
  const [s, t] = [pairs(p), pairs(q)];
  const [small, big] = s.size <= t.size ? [s, t] : [t, s];
  if (small.size < 3) return false;
  const hit = [...small].filter((c) => big.has(c)).length / small.size;
  // 一邊多講了別的東西（「A 第 2 杯 10 元、B 2 杯 99 元」）就不能把另一則吃掉，除非幾乎整句包在裡面
  return hit >= (few.size === many.size ? 0.7 : 0.9);
}
const from = (d: Deal) => /\d元起/.test(d.text);
/** 留哪一則：有寫明期限的 > 沒寫的；寫「849元起」的 > 寫「849元」的；再來留講得比較完整的 */
const better = (a: Deal, b: Deal) => (Boolean(a.guess) !== Boolean(b.guess) ? !a.guess : from(a) !== from(b) ? from(a) : a.text.length >= b.text.length);
/** 併成一則：條件、「買一送一／第二件」的種類從另一則補過來 */
function merge(a: Deal, b: Deal): Deal | undefined {
  const [keep, drop] = better(a, b) ? [a, b] : [b, a];
  // 要拿掉的那則如果多講了別的品項，就不能拿掉
  if (covered(drop, keep) < 0.7) return undefined;
  const kind = [keep, drop].find((d) => d.kind === "bogo" || d.kind === "second")?.kind ?? keep.kind;
  const conditions = keep.conditions ?? drop.conditions;
  return { ...keep, kind, ...(conditions && { conditions }) };
}

export function dedupeDeals(list: Deal[]): Deal[] {
  const out: Deal[] = [];
  for (const d of list) {
    let at = -1;
    let one: Deal | undefined;
    for (let i = 0; i < out.length && !one; i++) {
      one = sameDeal(out[i], d) ? merge(out[i], d) : undefined;
      at = i;
    }
    if (one) out[at] = one;
    else out.push(d);
  }
  return out;
}
