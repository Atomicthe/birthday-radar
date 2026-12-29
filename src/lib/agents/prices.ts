import "server-only";
import { addUnits, finder, mainDim, mergeSize, sizeOf } from "../compare";
import { isAlcohol, PLAZA, type GroupKey, type ItemKind, type MarketItem } from "../market";
import { readMany, writeMany } from "../store";
import type { MarketState } from "./market";
import { allowedByRobots, getText } from "./web";

/**
 * 萬家福線上購物的價格（拿來跟全聯比價）：固定規則照抄，不用 AI。
 * - 只讀食品、日用品的分類頁；每一類 3 天讀一次，一輪讀幾類，慢慢讀（每頁之間停 2 秒）
 * - 只收官方自營的商品；商城賣家、整箱、Mia C'bon 寄賣、酒類、嬰兒奶粉不收
 * - 只抄品名、規格、價格、原價和商品編號，不抄圖片和介紹
 * - 存的只有用得到的：特價的、每種常買東西最便宜的幾個、跟全聯本檔同款的
 * 資料：kv "price:<分類>"，另外存，主流程不用讀
 */
export const PLAZA_CATS: { id: string; path: [string, string]; c: GroupKey }[] = [
  { id: "dairy", path: ["生鮮冷凍", "奶蛋點心食品"], c: "chill" },
  { id: "tissue", path: ["日用生活", "衛生紙"], c: "home" },
  { id: "rice", path: ["米油沖泡", "米食用油"], c: "pantry" },
  { id: "clean", path: ["日用生活", "家庭清潔-殺蟲"], c: "home" },
  { id: "body", path: ["美妝個清", "個人清潔"], c: "care" },
  { id: "drink", path: ["米油沖泡", "沖泡飲品食品"], c: "drink" },
  { id: "coffee", path: ["米油沖泡", "咖啡茶包"], c: "drink" },
  { id: "ramen", path: ["米油沖泡", "泡麵麵條"], c: "pantry" },
  { id: "season", path: ["米油沖泡", "調味罐頭湯品南北貨"], c: "pantry" },
  { id: "cookie", path: ["飲料零食", "精選餅乾"], c: "snack" },
  { id: "snack", path: ["飲料零食", "休閒零食"], c: "snack" },
  { id: "candy", path: ["飲料零食", "糖果巧克力口香糖"], c: "snack" },
  { id: "tea", path: ["飲料零食", "茶飲咖啡"], c: "drink" },
  { id: "soda", path: ["飲料零食", "水汽水"], c: "drink" },
  { id: "juice", path: ["飲料零食", "果汁養生"], c: "drink" },
  { id: "frozen", path: ["生鮮冷凍", "冷凍調理"], c: "frozen" },
  { id: "ice", path: ["生鮮冷凍", "冰品"], c: "frozen" },
  { id: "pads", path: ["美妝個清", "女性衛生"], c: "care" },
  { id: "meat", path: ["生鮮冷凍", "肉品"], c: "fresh" },
  { id: "fish", path: ["生鮮冷凍", "海鮮水產"], c: "fresh" },
  { id: "veg", path: ["生鮮冷凍", "蔬菜水果農特產"], c: "fresh" },
  { id: "bakery", path: ["飲料零食", "烘培糕餅"], c: "ready" },
  { id: "spread", path: ["米油沖泡", "抹醬沾醬"], c: "pantry" },
];
/** 每一類的進度。n＝上次讀到幾個自營商品 */
export type CatState = { at?: string; checkAt?: string; n?: number; miss?: number; note?: string };
const PAGE = 240; // 一頁幾個（約 2 MB，太多會超過讀取上限）
export const priceKey = (id: string) => `price:${id}`;
export const plazaUrl = (c: { path: [string, string] }, start = 0, size = PAGE) => `${PLAZA}/zh/${c.path.map(encodeURIComponent).join("/")}?start=${start}&sz=${size}`;

const EVERY = 3; // 天
const KEEP_DAYS = 8; // 這麼久沒讀成功的不再顯示
const SALE = 0.85; // 比原價便宜 15% 以上才算特價
const CHEAPEST = 25;
const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&plusmn;/g, "±").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
const money = (s?: string) => Number((s ?? "").replace(/,/g, "")) || 0;
/** 包裝最後的單位：「6Bottle瓶」→ 組（一組 6 瓶）、「1Pack包」→ 包 */
function unitOf(v: string): string {
  const m = v.match(/x\s*(\d+)\s*x\s*(\d+)\s*[a-z]*\s*([\u4e00-\u9fff])?/i);
  return !m ? "件" : Number(m[1]) * Number(m[2]) > 1 && !/組|箱|盒|串|袋/.test(m[3] ?? "") ? "組" : m[3] && m[3] !== "個" ? m[3] : "件";
}
const tidyName = (n: string) => n.replace(/※.*$/, "").replace(/到貨效期.*$/, "").replace(/\*?\s*(?:限量包裝|恕不指定|包裝隨機|隨機出貨|顏色隨機).*$/, "").replace(/\((?:箱購|非籠飼冷藏)[^)]*\)/g, "").replace(/^\s*\[(?:限量|限時)\]\s*/, "").replace(/\s+/g, " ").trim();

/** 一格商品 → 我們的格式；不收的回 null */
export function plazaItem(tile: string, c: GroupKey): MarketItem | null {
  const at = (k: string) => decode(tile.match(new RegExp(`data-${k}="([^"]*)"`))?.[1] ?? "");
  const id = at("pid");
  const raw = at("name");
  const z = at("variant");
  const now = money(tile.match(/current-price"><em>\$\s*([\d,]+)/)?.[1]) || money(at("price"));
  const was = money(tile.match(/original-price"><i>\$\s*([\d,]+)/)?.[1]);
  const labels = [...tile.matchAll(/active-desc[^>]*>([^<]*)</g)].map((m) => decode(m[1])).filter(Boolean);
  const n = tidyName(raw);
  // 自營商品的規格固定寫成「250ml毫升 x 1 x 6Bottle瓶」；商城賣家的格式不一
  if (!/^\d+$/.test(id) || n.length < 2 || !(now > 0) || at("ifavailable") === "false" || !/x\s*\d+\s*x\s*\d+/i.test(z)) return null;
  if (/箱購|福利品|即期|員購|Mia C.?bon/i.test(raw) || labels.some((l) => /Mia C|免運\)|專館/.test(l)) || isAlcohol(`${at("category")} ${n}`) || /嬰兒(?:配方|奶粉)|(?:較大|成長)嬰/.test(n)) return null;
  const u = unitOf(z);
  const base = { n: n.slice(0, 60), u, c, id, z: z.replace(/[a-z]+(?=[\u4e00-\u9fff])/gi, "").replace(/\s+/g, "").slice(0, 24) };
  const two = labels.map((l) => l.match(/^(\d)件\$([\d,]+)$/)).find(Boolean);
  if (labels.includes("買一送一")) return { ...base, k: "bogo", t: `2 ${u} ${now.toLocaleString()} 元`, p: Math.round(now / 2), a: 1 };
  if (labels.some((l) => /^第[2二]件[5五]折$/.test(l))) return { ...base, k: "second", t: `任 2 ${u} ${Math.round(now * 1.5).toLocaleString()} 元`, p: Math.round(now * 0.75), a: 1 };
  if (two && money(two[2]) < now * Number(two[1])) return { ...base, k: "off", t: `任 ${two[1]} ${u} ${money(two[2]).toLocaleString()} 元`, p: Math.round(money(two[2]) / Number(two[1])), a: 1, o: now };
  const sale = was > now;
  return { ...base, k: "off" satisfies ItemKind, p: now, ...(sale && { o: was }), ...(!(sale && now <= was * SALE) && { r: 1 as const }) };
}
/** 一頁分類 → 商品。count＝這頁總共幾格；own＝官方自營的幾格（自營的排前面，商城賣家的全排在後面） */
export function plazaPage(html: string, c: GroupKey): { items: MarketItem[]; count: number; own: number } {
  const tiles = html.split('class="hot-recommend-item').slice(1);
  return { items: tiles.flatMap((t) => plazaItem(t, c) ?? []), count: tiles.length, own: tiles.filter((t) => /data-pid="\d/.test(t)).length };
}

/** 只留用得到的：特價的、每種常買東西最便宜的幾個、跟另一家同款的 */
export function keepUseful(items: MarketItem[], px: MarketItem[]): MarketItem[] {
  const u = addUnits(items);
  const keep = new Set<string>();
  const by = new Map<string, MarketItem[]>();
  for (const i of u) {
    if (!i.r) keep.add(i.id!);
    if (i.x) (by.get(i.x) ?? by.set(i.x, []).get(i.x)!).push(i);
  }
  for (const l of by.values()) l.sort((a, b) => a.v! - b.v!).slice(0, CHEAPEST).forEach((i) => keep.add(i.id!));
  const find = finder(items);
  for (const i of px) {
    const h = find(i);
    const hit = h.same ?? h.alt;
    if (hit) keep.add(hit.id!);
  }
  return items.filter((i) => keep.has(i.id!));
}

/** 每一頁上方的「熱門搜尋」：只拿字，用來決定哪些種類排前面 */
export function hotWords(html: string): string[] {
  const at = html.indexOf('class="search-always');
  if (at < 0) return [];
  const list = [...html.slice(at, at + 12_000).split(/<\/div>/)[0].matchAll(/<a [^>]*>([^<]{1,12})<\/a>/g)].map((m) => m[1].trim());
  return [...new Set(list)].filter((w) => w && !/openpoint|點數|安心價|箱購/i.test(w)).slice(0, 24);
}

const daysSince = (from: string | undefined, today: string) => (from ? (Date.parse(today) - Date.parse(from)) / 86400_000 : 99);
export type PriceDeps = { get: typeof getText; robots: typeof allowedByRobots; write: typeof writeMany; gap: number };
const DEPS: PriceDeps = { get: getText, robots: allowedByRobots, write: writeMany, gap: 2_000 };

/** 一輪讀幾類：最久沒讀的先讀。每讀完一類就存，中斷也不會白做 */
export async function checkPlaza(state: MarketState, today: string, timeLeft: () => number, deps: Partial<PriceDeps> = {}) {
  const { get, robots, write, gap } = { ...DEPS, ...deps };
  const cats = ((state.plaza ??= {}).cats ??= {});
  const due = PLAZA_CATS.filter((c) => cats[c.id]?.checkAt !== today && daysSince(cats[c.id]?.at, today) >= EVERY).sort((a, b) => (cats[a.id]?.at ?? "").localeCompare(cats[b.id]?.at ?? ""));
  const read: string[] = [];
  const failed: string[] = [];
  if (!due.length || timeLeft() < 240_000) return { read, failed, left: due.length };
  // 第一次要讀完 23 類：一輪多讀幾類；之後一輪 3 類（一天約 4 輪，兩天輪完一遍，偶爾讀不到也來得及補）
  const max = due.filter((c) => !cats[c.id]?.at).length > 5 ? 6 : 3;
  const stop = Math.min(timeLeft() - 180_000, max * 60_000);
  const t0 = timeLeft();
  const px = state.pxmart?.until && state.pxmart.until >= today ? (state.pxmart.items ?? []) : [];
  if (!(await robots(plazaUrl(due[0])))) {
    for (const c of due) cats[c.id] = { ...cats[c.id], checkAt: today, note: "網站不允許讀取，或暫時連不上" };
    return { read, failed: [due[0].path[1]], left: due.length };
  }
  for (const c of due.slice(0, max)) {
    if (t0 - timeLeft() > stop) break;
    const old = cats[c.id] ?? {};
    try {
      const all = new Map<string, MarketItem>();
      for (let start = 0; start < 6000; start += PAGE) {
        const r = await get(plazaUrl(c, start), 45_000);
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        const words = hotWords(r.text);
        if (words.length >= 5) state.plaza!.hot = words;
        const p = plazaPage(r.text, c.c);
        for (const i of p.items) all.set(i.id!, i);
        await new Promise((s) => setTimeout(s, gap));
        // 最後一頁，或已經翻到全是商城賣家的地方
        if (p.count < PAGE || p.own <= 3) break;
      }
      const n = all.size;
      if (n < 5) throw new Error(`只讀到 ${n} 項（官網可能改版）`);
      // 突然少一半：多半只載到一部分，先留舊的；連續兩次都這樣才換
      if (old.n && n < old.n / 2 && !old.miss) throw new Error(`商品從 ${old.n} 變 ${n}`);
      await write([{ key: priceKey(c.id), text: JSON.stringify(keepUseful([...all.values()], px)) }]);
      cats[c.id] = { at: today, checkAt: today, n };
      read.push(c.path[1]);
    } catch (e) {
      cats[c.id] = { ...old, checkAt: today, miss: (old.miss ?? 0) + 1, note: (e as Error).message.slice(0, 60) };
      failed.push(`${c.path[1]}（${cats[c.id].note}）`);
    }
  }
  return { read, failed, left: due.length - read.length };
}

/** 給頁面用：太久沒讀到的分類不列；同一個商品出現在兩類只留一個 */
/**
 * 價格是不是讀不到了：官網改版時舊價格會先留著，沒人看後台就不會發現，等到滿 8 天整批消失才知道。
 * 全聯：檔期過了 2 天還沒有新的；萬家福：有分類超過 6 天沒讀成功（正常 3 天一次）。
 */
export function priceTrouble(state: MarketState, today: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  const px = state.pxmart;
  if (px?.until && daysSince(px.until, today) > 2) out.push({ id: "pxmart", text: `全聯：上一檔 ${px.until} 就結束了，新的一檔還讀不到（${px.note ?? "沒有錯誤訊息"}）` });
  const late = PLAZA_CATS.filter((c) => state.plaza?.cats?.[c.id]?.at && daysSince(state.plaza.cats[c.id].at, today) > 6);
  if (late.length) out.push({ id: "plaza", text: `萬家福線上購物：${late.length} 類超過 6 天沒讀到（${state.plaza!.cats![late[0].id].note ?? "沒有錯誤訊息"}），滿 ${KEEP_DAYS} 天就不會再顯示` });
  return out;
}

export async function loadPlaza(state: MarketState, today: string): Promise<{ items: MarketItem[]; at: string } | null> {
  const cats = state.plaza?.cats ?? {};
  const ok = PLAZA_CATS.filter((c) => daysSince(cats[c.id]?.at, today) <= KEEP_DAYS);
  if (!ok.length) return null;
  const rows = await readMany(ok.map((c) => priceKey(c.id)));
  const all = new Map<string, MarketItem>();
  for (const c of ok) for (const i of JSON.parse(rows.get(priceKey(c.id)) ?? "[]") as MarketItem[]) if (!all.has(i.id!)) all.set(i.id!, i);
  return all.size ? { items: [...all.values()], at: ok.map((c) => cats[c.id].at!).sort()[0] } : null;
}

/** 兩家的商品標上單位價格、同款 */
export function linkPrices(px: MarketItem[], plaza: MarketItem[]): { px: MarketItem[]; plaza: MarketItem[] } {
  const all = addUnits([...px, ...plaza]);
  const find = finder(plaza);
  const hits = all.slice(0, px.length).map((i) => {
    const h = find(i);
    return h.same && vague(i, h.same) ? { i } : { i, ...h };
  });
  // 好幾個都配到同一個時只留最像的：已經有「山藥黑芝麻糊」，「黑芝麻糊」就不是它
  const best = new Map<string, number>();
  for (const h of hits) if (h.same) best.set(h.same.id!, Math.max(best.get(h.same.id!) ?? 0, h.score ?? 0));
  return {
    px: hits.map(({ i, same, alt, score }) => (same ? (score! >= best.get(same.id!)! - 0.001 ? { ...i, s: same.id } : i) : alt ? { ...i, l: alt.id } : i)),
    plaza: all.slice(px.length).map(({ z, ...i }) => ({ ...i, ...(z && !told(i.n, z) && { z: packText(z) }) })),
  };
}
/**
 * 線上賣「一組 105 元」卻沒寫一組幾瓶，全聯一瓶平均 26 元：多半是 4 瓶一組，不是便宜 75%。
 * 分不出來的不當同款，寧可少比一項也不要寫錯。
 */
const vague = (i: MarketItem, m: MarketItem) => /^[組箱串件]$/.test(m.u) && !m.z && m.u !== i.u && i.p / m.p < 0.6;
/** 品名已經把總量寫清楚了，就不用再附規格（只寫「200ml」但一組 6 瓶的還是要附） */
function told(n: string, z: string): boolean {
  const [a, b] = [sizeOf(n), mergeSize(n, z)];
  const d = mainDim(b);
  return d === undefined || Math.abs((a[d] ?? 0) - b[d]!) < b[d]! * 0.02;
}
/** 「250毫升x1x6瓶」→「250毫升×6瓶」 */
export const packText = (z: string) => z.replace(/x1(?=x)/, "").replace(/x1\D*$/, "").replace(/x/g, "×");
