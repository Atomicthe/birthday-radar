import "server-only";
import { createHash } from "node:crypto";
import { CAKE_BRANDS, flavorsIn, type CakeBrand, type CakeItem } from "../cakes";
import { allowedByRobots, getText } from "./web";

/**
 * 蛋糕目錄：每個品牌每 3 天讀一次官網的蛋糕頁，照固定規則抄品名、尺寸、價格、內餡。
 * 不用 AI：數字都是從網頁的商品欄位直接取，取不到就不收，不會猜。
 * 突然少了一半以上（官網改版或只載到一半）先保留舊的，連續兩次都這樣才換。
 * 資料：kv "cakes"（品牌 → 目錄）。只記品名、尺寸、價格、口味，不轉貼照片和文案。
 */
export type CakeEntry = { checkAt?: string; at?: string; page?: string; ranked?: boolean; items?: CakeItem[]; miss?: number; note?: string };
export type CakeState = Record<string, CakeEntry>;

/** 抄下來的一筆：title 是原始品名（可能含尺寸、取貨方式），price 依官網順序 */
export type Raw = { title: string; sizes: [string, number][]; made?: string; sold?: number; /** 官網介紹文字：品名看不出口味時才用，不存 */ tags?: string };
type Kind = "cyberbiz" | "shopline" | "c85" | "shuncheng" | "florida" | "scake" | "sizeText";
const enc = encodeURI;
export const CAKE_SOURCES: { key: string; page: string; reads: [Kind, string, /** 這一頁沒寫尺寸時代表什麼 */ string?][] }[] = [
  {
    key: "85c",
    page: "https://www.85cafe.com/Product.php?datatid=8",
    reads: [
      ["c85", "https://www.85cafe.com/Product.php?datatid=8&datasid=16"],
      ["c85", "https://www.85cafe.com/Product.php?datatid=8"],
      ["c85", "https://www.85cafe.com/Product.php?datatid=8&datasid=17"],
    ],
  },
  { key: "sunmerry", page: enc("https://www.sunmerry.com.tw/collections/生日蛋糕"), reads: [["cyberbiz", enc("https://www.sunmerry.com.tw/collections/生日蛋糕/products.json")]] },
  { key: "ijysheng", page: "https://www.ijysheng.com/collections/store-birthdaycakes", reads: [["cyberbiz", "https://www.ijysheng.com/collections/store-birthdaycakes/products.json"]] },
  {
    key: "hongyeh",
    page: enc("https://www.hongyehcake.com.tw/pages/節慶蛋糕"),
    reads: [
      ["cyberbiz", enc("https://www.hongyehcake.com.tw/collections/門市自取/products.json")],
      ["sizeText", enc("https://www.hongyehcake.com.tw/pages/節慶蛋糕")],
    ],
  },
  { key: "shuncheng", page: enc("https://www.bestbakery.com.tw/products/蛋糕/1"), reads: [["shuncheng", enc("https://www.bestbakery.com.tw/products/蛋糕/1")]] },
  {
    key: "florida",
    page: "https://www.bread.com.tw/cake",
    reads: [
      ["florida", "https://www.bread.com.tw/cake/whipping-cream-cake"],
      ["florida", "https://www.bread.com.tw/cake/cheese-cake"],
      ["florida", "https://www.bread.com.tw/cake/sliced-cake", "切片"],
    ],
  },
  {
    key: "sugar",
    page: "https://www.sugar.com.tw/categories/cake-series",
    reads: ["round-cake", "long-bar-cake"].map((c) => ["shopline", `https://www.sugar.com.tw/categories/${c}`]),
  },
  { key: "tartine", page: "https://www.tartine.com.tw/categories/261008", reads: [["shopline", "https://www.tartine.com.tw/categories/261008"]] },
  { key: "cheeseduke", page: "https://shop.cheeseduke.com.tw/pages/cake-series", reads: [["shopline", "https://shop.cheeseduke.com.tw/pages/cake-series"], ["shopline", enc("https://shop.cheeseduke.com.tw/categories/6吋-蛋糕")]] },
  {
    key: "ladym",
    page: enc("https://www.ladym.com.tw/categories/台北旗艦店取貨"),
    reads: [["shopline", enc("https://www.ladym.com.tw/categories/台北旗艦店取貨")]],
  },
  {
    key: "scake",
    page: "https://www.scake.com.tw/product_list/82",
    reads: ["82_18", "82_77", "82_75"].map((c) => ["scake", `https://www.scake.com.tw/product_list/${c}`]),
  },
];

const num = (s: string) => Number(s.replace(/[^\d]/g, ""));
const ENT: Record<string, string> = { amp: "&", quot: '"', nbsp: " ", lt: "<", gt: ">", "#39": "'", "#34": '"' };
const plain = (h: string) =>
  h
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#?\w+);/g, (m, e: string) => ENT[e] ?? " ")
    .replace(/\s+/g, " ")
    .trim();

/** 品名裡的尺寸：「6吋/8吋」「5-8吋」「6"」 */
export function sizesIn(title: string): string[] {
  const t = title.replace(/(\d+)\s*["”″]/g, "$1吋").replace(/寸/g, "吋");
  const range = t.match(/(\d+)\s*吋?\s*[-~～–]\s*(\d+)\s*吋/);
  if (range) return [`${range[1]}吋`, `${range[2]}吋`];
  return [...new Set([...t.matchAll(/(\d+)\s*吋/g)].map((m) => `${m[1]}吋`))];
}
/** 一個或兩個價格配尺寸：對得起來才寫尺寸 */
function pair(title: string, prices: number[]): [string, number][] {
  const s = sizesIn(title);
  if (s.length === prices.length) return s.map((x, i) => [x, prices[i]]);
  return prices.map((p) => ["", p]);
}

const PARSE: Record<Kind, (body: string) => Raw[]> = {
  // CYBERBIZ 商店公開的 products.json
  cyberbiz: (body) => {
    const list = JSON.parse(body) as { title: string; brief?: string; price: number; total_sold?: number; variants?: { title?: string; option1?: string; price: number }[] }[];
    return list.map((p) => {
      const v = (p.variants ?? []).map((x) => [String(x.title ?? x.option1 ?? ""), Number(x.price)] as [string, number]);
      const named = v.filter(([s]) => sizesIn(s).length === 1).map(([s, x]) => [sizesIn(s)[0], x] as [string, number]);
      const prices = [...new Set(v.map(([, x]) => x))].sort((a, b) => a - b);
      // 內餡那一行：「★香草戚風蛋糕+大甲芋泥+滑嫩布丁」
      const lines = (p.brief ?? "").split(/<br\s*\/?>|★|\n/).map(plain);
      const made = lines.find((l) => /蛋糕|戚風|塔|慕斯/.test(l) && (/[+＋]/.test(l) || / [xX×] /.test(l)) && l.length <= 60 && !/附|蠟燭|刀|表面|取貨/.test(l));
      return { title: p.title, sizes: named.length ? named : pair(p.title, prices.length ? prices : [Number(p.price)]), made, sold: Number(p.total_sold ?? 0), tags: lines.filter((l) => l && !/表面|裝飾|附|注意|取貨|蠟燭|素/.test(l)).slice(0, 3).join(" ").slice(0, 200) };
    });
  },
  // SHOPLINE 商店的分類頁：每個商品一段，從品名開始
  shopline: (body) =>
    body
      .split(/<div class="title text-primary-color[^"]*">/)
      .slice(1)
      .map((part) => {
        const raw = part.slice(0, part.indexOf("<"));
        // 特價在前、原價在後：只取第一個價格（或第一組區間）
        const p = part.slice(0, 3000).match(/NT\$\s?([\d,]+)(?:\s*~\s*NT\$\s?([\d,]+))?/);
        return { title: plain(raw), sizes: p ? pair(raw, [num(p[1]), ...(p[2] ? [num(p[2])] : [])]) : [] };
      }),
  // 85度C：$550/6吋、特價$90/切片 原價$106/切片
  c85: (body) =>
    [...body.matchAll(/L8_PD_list_PDname">([^<]+)<\/div>\s*<div class="L8_PD_list_cost">([\s\S]{0,400}?)<\/div>\s*<\/div>(?:\s*<div class="L8_PD_list_content">([\s\S]{0,900}?)<\/div>)?/g)].map((m) => ({
      title: plain(m[1]),
      sizes: [...plain(m[2]).matchAll(/(原價)?\s*\$\s*([\d,]+)\s*\/\s*([^\s$]+)/g)].filter((x) => !x[1]).map((x) => [x[3].replace("寸", "吋").replace(/\(.*$/, ""), num(x[2])] as [string, number]),
      tags: plain(m[3] ?? ""),
    })),
  shuncheng: (body) => [...body.matchAll(/<div class="name">([^<]+)<\/div>[\s\S]{0,400}?<div class="offers">([^<]+)</g)].map((m) => ({ title: plain(m[1]), sizes: pair(m[1], [num(m[2])]) })),
  florida: (body) => [...body.matchAll(/<h3[^>]*>\s*<a[^>]*>([^<]+)<\/a>[\s\S]{0,700}?class="price"[^>]*>\s*(NT\$[\d,]+)/g)].map((m) => ({ title: plain(m[1]), sizes: pair(m[1], [num(m[2])]) })),
  scake: (body) =>
    [...body.matchAll(/<h3><a[^>]*>([^<]+)<\/a><\/h3>\s*<\/div>\s*<div class="product-price">([\s\S]{0,300}?)<\/div>\s*<\/div>/g)].map((m) => {
      const p = [...m[2].matchAll(/NT\$\s?([\d,]+)/g)].map((x) => num(x[1]));
      return { title: plain(m[1]), sizes: p.length ? pair(m[1], [Math.min(...p)]) : [] };
    }),
  // 紅葉的價目頁：「黑森林蛋糕 Black Forest Cake 8 吋 $1,100 10 吋 $1,450 …」
  sizeText: (body) => {
    const t = plain(body);
    const out: Raw[] = [];
    for (const m of t.matchAll(/([^$]{2,90}?)((?:\s*\d+\s*吋\s*\$[\d,]+)+)/g)) {
      const name = m[1].match(/([一-鿿][一-鿿・（）()\s]*)(?:[A-Za-z][^一-鿿]*)?$/)?.[1];
      if (name) out.push({ title: name.trim(), sizes: [...m[2].matchAll(/(\d+)\s*吋\s*\$([\d,]+)/g)].map((x) => [`${x[1]}吋`, num(x[2])] as [string, number]) });
    }
    return out;
  },
};

const NOT_CAKE = /禮盒|試吃|蛋捲|費雪|牛軋|蠟燭|配件|插牌|加購|拼盤|組合|餅乾|手工餅|果醬|提袋|紙袋|卡片|運費|\d\s*入|\d\s*盒/;
/** 原始品名 → 乾淨的品名（去掉尺寸、取貨方式、宣傳語、英文名） */
export function cakeName(title: string): string {
  let t = title
    .replace(/【[^】]*】|〔[^〕]*〕|\[[^\]]*\]|＊[^＊]*＊/g, " ")
    .replace(/[｜|].*$/, " ")
    .replace(/\s-\s.*$/, " ")
    .replace(/[（(][^（）()]*[）)]/g, " ")
    .replace(/\d+\s*(?:吋|寸|["”″])?\s*(?:[-~～–/、]\s*\d+\s*)?(?:吋|寸|["”″])(?:\s*[/、]\s*\d+\s*吋)*/g, " ")
    .replace(/^[\s\-－–・．.]+/, "")
    .replace(/^(全新|新品)\s*/, "")
    .replace(/\s*[-－]\s*[一-鿿]{2,4}限定$/, "")
    .replace(/\s+[A-Z]{1,3}\d{2,}$/, "")
    .replace(/\s*生日蛋糕$/, "")
    .replace(/\s+/g, " ")
    .trim();
  // 中英並列只留中文
  if (/[一-鿿]{2}/.test(t)) t = t.replace(/([一-鿿])\s*[A-Za-z][A-Za-z'’.\s-]*$/, "$1").trim();
  return t.slice(0, 24);
}

/** 整理成前台用的品項：不是蛋糕、價格怪的不收；同名的合併尺寸；有銷量就照銷量排 */
export function cleanCakes(raw: Raw[]): { items: CakeItem[]; ranked: boolean } {
  const by = new Map<string, CakeItem & { sold: number }>();
  for (const r of raw) {
    const bare = r.title.replace(/[（(][^（）()]*[）)]/g, " ").replace(/【[^】]*】/g, " ");
    if (NOT_CAKE.test(bare) || /[+＋]/.test(bare)) continue;
    const n = cakeName(r.title);
    // 同一個尺寸出現好幾次（不同取貨時段、夾層）只留最低的
    const s: [string, number][] = [];
    for (const [k, p] of r.sizes) {
      if (!(p >= 40 && p <= 20_000)) continue;
      const size = k || (/小小公爵|杯子|切片|單片|片裝/.test(r.title) ? "小蛋糕" : "");
      const same = size ? s.find((x) => x[0] === size) : undefined;
      if (same) same[1] = Math.min(same[1], p);
      else if (!s.some((x) => x[0] === size && x[1] === p)) s.push([size, p]);
    }
    if (n.length < 2 || !s.length) continue;
    const w = /宅配|含運/.test(r.title) ? (/含運/.test(r.title) ? "宅配含運" : "宅配") : /門市|限店|自取|店取/.test(r.title) ? "門市取貨" : undefined;
    // 「芋見香緹」和「芋見香緹蛋糕」（4 吋另外上架）是同一款
    const id = n.replace(/蛋糕$/, "");
    const old = by.get(id);
    if (old) {
      if (n.length > old.n.length) old.n = n;
      for (const x of s) if (!old.s.some((y) => y[0] === x[0])) old.s.push(x);
      old.sold += r.sold ?? 0;
      continue;
    }
    const f = flavorsIn(r.title, r.made);
    by.set(id, { n, s, f: f.length ? f : flavorsIn(r.tags), ...(r.made && { t: r.made.replace(/\s*[xX×+＋]\s*/g, "＋").slice(0, 50) }), ...(w && { w }), sold: r.sold ?? 0 });
  }
  const list = [...by.values()];
  const inch = (s: string) => Number(s.match(/^(\d+)吋/)?.[1] ?? 99);
  for (const i of list) i.s.sort((a, b) => inch(a[0]) - inch(b[0]) || a[1] - b[1]);
  const ranked = list.filter((i) => i.sold > 0).length >= 3;
  if (ranked) list.sort((a, b) => b.sold - a.sold);
  return { ranked, items: list.slice(0, 40).map(({ sold, ...i }, k) => (ranked && k < 3 && sold > 0 ? { ...i, hot: 1 as const } : i)) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const daysSince = (from: string | undefined, today: string) => (from ? (Date.parse(today) - Date.parse(from)) / 86400_000 : 99);
const EVERY = 3;
/** 讀幾個品牌（3 天內讀過的跳過） */
export async function checkCakes(state: CakeState, today: string, timeLeft: () => number, max = 12, get = getText, robots = allowedByRobots) {
  let changed = 0;
  const failed: string[] = [];
  const due = CAKE_SOURCES.filter((s) => daysSince(state[s.key]?.checkAt, today) >= EVERY).slice(0, max);
  for (const src of due) {
    if (timeLeft() < 90_000) break;
    const e = (state[src.key] ??= {});
    const raw: Raw[] = [];
    let bad = "";
    for (const [kind, url, size] of src.reads) {
      try {
        if (!(await robots(url))) bad = "網站不允許讀取";
        else {
          const r = await get(url);
          if (r.status === 200) raw.push(...PARSE[kind](r.text).map((x) => (size ? { ...x, sizes: x.sizes.map(([k, p]) => [k || size, p] as [string, number]) } : x)));
          else bad = `HTTP ${r.status}`;
        }
      } catch (err) {
        bad = (err as Error).message.slice(0, 60);
      }
      await sleep(get === getText ? 1000 : 0);
    }
    e.checkAt = today;
    const { items, ranked } = cleanCakes(raw);
    const before = e.items?.length ?? 0;
    // 讀不到、或突然少一半以上：先留舊的；連續第二次還是這樣（而且真的有讀到東西）才換
    if (items.length < 2 || bad || (before && items.length < before / 2)) {
      e.miss = (e.miss ?? 0) + 1;
      e.note = bad || (items.length < 2 ? "讀不到品項（官網可能改版）" : `品項從 ${before} 變 ${items.length}`);
      if (before && (items.length < 2 || e.miss < 2)) {
        failed.push(src.key);
        continue;
      }
      if (items.length < 2) {
        failed.push(src.key);
        continue;
      }
    } else {
      delete e.miss;
      delete e.note;
    }
    const sig = (x: CakeItem[] | undefined) => createHash("sha1").update(JSON.stringify(x ?? [])).digest("hex");
    if (sig(items) !== sig(e.items)) changed++;
    Object.assign(e, { items, ranked, page: src.page, at: today });
  }
  return { checked: due.length, changed, failed };
}

/** 超過 45 天沒讀成功的不顯示（價格可能已經不準） */
export function cakeBrands(state: CakeState, today: string): CakeBrand[] {
  return CAKE_BRANDS.flatMap((b) => {
    const e = state[b.key];
    if (!e?.items?.length || !e.at || !e.page || daysSince(e.at, today) > 45) return [];
    return [{ key: b.key, name: b.name, ...(b.slug && { slug: b.slug }), page: e.page, at: e.at, ...(e.ranked && { ranked: true }), items: e.items }];
  });
}
