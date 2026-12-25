import { searchKey } from "./drink-rules";
import type { GroupKey, MarketItem } from "./market";

/**
 * 追蹤降價、收藏比價的商品。只存在這台裝置（localStorage），不用帳號、不經過我們的資料庫。
 * 這裡是純規則：現在的價錢怎麼對、什麼時候要提醒。畫面在 app/deals/MyItems.tsx。
 */
export type Priced = MarketItem & { /** 哪一家的 */ shop: string; /** 整檔到哪一天（過了就不是現在的價錢） */ till?: string };
export type Saved = {
  k: string; shop: string; n: string; z?: string; u: string; c: GroupKey;
  /** 線上商品編號、另一家同款的編號 */
  id?: string; s?: string;
  /** 按下去那天的價錢；m＝那天另一家同款的價錢（0＝沒有，沒寫＝還沒對過）；r＝那時是平常價 */
  p: number; on: string; m?: number; r?: 1;
  fav?: 1; bell?: 1;
  /** 已經按過「知道了」的價錢：再更低才提醒 */
  ok?: number;
  /** 上次來看時特價已經結束 */
  gone?: 1;
  /** 買菜清單：那天打勾買到了 */
  got?: string;
  /** 要買幾份（沒寫＝1） */
  qty?: number;
  /** 已經知道這個日子結束（「快結束」按過知道了） */
  se?: string;
};
export type Want = "fav" | "bell";
export const MAX_ITEMS = 200;

/** 全聯沒有商品編號，用品名認（品名含容量，同一檔不會重複） */
export const itemKey = (i: Pick<MarketItem, "id" | "n">) => (i.id ? `p:${i.id}` : `x:${searchKey(i.n)}`);
export const priceLive = (i: Priced, day: string) => (!i.e || i.e >= day) && (!i.till || i.till >= day);

const snap = (i: Priced, day: string) => ({ shop: i.shop, n: i.n, ...(i.z && { z: i.z }), u: i.u, c: i.c, ...(i.id && { id: i.id }), ...(i.s && { s: i.s }), p: i.p, on: day, ...(i.r && { r: 1 as const }) });

/** 按一下追蹤或收藏；兩個都沒有了就整筆拿掉。滿了回傳 null */
export function toggleSaved(list: Saved[], i: Priced, what: Want, day: string): { list: Saved[]; on: boolean } | null {
  const k = itemKey(i);
  const old = list.find((x) => x.k === k);
  if (old?.[what]) {
    const rest: Saved = { ...old };
    delete rest[what];
    return { list: rest.fav || rest.bell ? list.map((x) => (x === old ? rest : x)) : list.filter((x) => x !== old), on: false };
  }
  if (!old && list.length >= MAX_ITEMS) return null;
  // 追蹤從按下去那一刻的價錢算起；先收藏、後追蹤的也一樣
  const next: Saved = what === "bell" || !old ? { k, ...snap(i, day), ...(old?.fav && { fav: 1 }), [what]: 1 } : { ...old, fav: 1 };
  return { list: old ? list.map((x) => (x === old ? next : x)) : [...list, next], on: true };
}

/** 照特價的買法最少要付多少：「任 2 包 99 元」就是 99 元，不是平均的 50 元 */
export function packCost(i: Pick<Priced, "p" | "a" | "t">): { n: number; cost: number } {
  const m = i.a ? i.t?.match(/(\d+)\s*[^\d\s,]{1,3}\s*([\d,]+)\s*元/) : undefined;
  return m ? { n: Number(m[1]), cost: Number(m[2].replace(/,/g, "")) } : { n: 1, cost: i.p };
}
export const MAX_QTY = 20;
export const qtyOf = (x: Pick<Saved, "qty">) => (Number.isInteger(x.qty) && x.qty! > 0 && x.qty! <= MAX_QTY ? x.qty! : 1);
export const costOfItem = (i: Priced, x: Pick<Saved, "qty">) => packCost(i).cost * qtyOf(x);
/**
 * 兩家都有同款的那幾項，全部在同一家買各要多少（照平均單價算，便宜的在前面）。一項也沒有就不寫。
 * 只有一項時商品下面已經寫了，不用再算一次。
 */
export function samePairs(list: { x: Pick<Saved, "qty">; own: Priced; mate?: Priced }[]): { n: number; rows: { shop: string; cost: number; /** 裡面有平常價（不是特價） */ r?: true }[]; save: number } | null {
  const both = list.filter((l) => l.mate && l.mate.u === l.own.u);
  if (both.length < 2) return null;
  const by = new Map<string, number>();
  const usual = new Set(both.flatMap((l) => [l.own, l.mate!]).filter((i) => i.r).map((i) => i.shop));
  for (const { x, own, mate } of both) for (const i of [own, mate!]) by.set(i.shop, (by.get(i.shop) ?? 0) + i.p * packCost(own).n * qtyOf(x));
  if (by.size !== 2) return null;
  const rows = [...by].map(([shop, cost]) => ({ shop, cost: Math.round(cost), ...(usual.has(shop) && { r: true as const }) })).sort((a, b) => a.cost - b.cost);
  const save = rows[1].cost - rows[0].cost;
  return { n: both.length, rows, save: save < rows[1].cost * 0.01 ? 0 : save };
}
/** 特價到哪天。平常價沒有結束日 */
export const endOf = (i: Priced) => (i.r ? undefined : (i.e ?? i.till));
/** 今天或明天就結束、還沒按過「知道了」、也還沒買 */
export function endsSoon(x: Saved, own: Priced | undefined, day: string): string | undefined {
  const e = own && endOf(own);
  return e && e >= day && Date.parse(e) - Date.parse(day) <= 86400_000 && x.se !== e && !x.got ? e : undefined;
}

/** 傳清單用的短碼：網址裡放整個品名太長，換成 7 個字，打開時再跟現在的價格表對回來 */
export function codeOf(k: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const c of k) {
    const x = c.codePointAt(0)!;
    a = Math.imul(a ^ x, 2654435761);
    b = Math.imul(b ^ x, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(7, "0").slice(-7);
}
/** 一次最多傳幾項：再多 LINE 的連結會太長 */
export const MAX_SEND = 40;
export const packCodes = (list: { k: string; n?: number }[]) => list.slice(0, MAX_SEND).map(({ k, n = 1 }) => `${codeOf(k)}${n > 1 ? `-${n}` : ""}`).join(".");
/** 收到的清單 → 現在的商品和幾份；found 照原本的順序，lost＝已經沒有特價的有幾項 */
export function openCodes(raw: string, all: Priced[]): { found: { i: Priced; n: number }[]; lost: number } {
  const want = new Map<string, number>();
  for (const c of raw.split(".")) {
    const m = c.match(/^([0-9a-z]{7})(?:-(\d{1,2}))?$/);
    if (m && !want.has(m[1]) && want.size < MAX_SEND) want.set(m[1], Math.min(MAX_QTY, Math.max(1, Number(m[2] ?? 1))));
  }
  const by = new Map<string, Priced>();
  if (want.size) for (const i of all) by.set(codeOf(itemKey(i)), i);
  const found = [...want].flatMap(([c, n]) => (by.has(c) ? [{ i: by.get(c)!, n }] : []));
  return { found, lost: want.size - found.length };
}

/** 教學結束：練習時動過的（keys）恢復成原本的樣子，原本沒有的拿掉；其他的不動 */
export function restore(now: Saved[], before: Saved[], keys: Set<string>): Saved[] {
  const old = new Map(before.map((x) => [x.k, x]));
  const kept = now.flatMap((x) => (keys.has(x.k) ? (old.get(x.k) ?? []) : [x]));
  const have = new Set(kept.map((x) => x.k));
  return [...kept, ...before.filter((x) => keys.has(x.k) && !have.has(x.k))];
}

export type Book = { shops: Set<string>; byId: Map<string, Priced>; byKey: Map<string, Priced>; px: Map<string, Priced[]> };
/** 現在的價錢，和另一家的同款（要同規格） */
export function nowOf(x: Saved, b: Book, day: string): { own?: Priced; mate?: Priced } {
  const live = (i?: Priced) => (i && priceLive(i, day) ? i : undefined);
  const own = live(x.id ? b.byId.get(x.id) : b.byKey.get(x.k));
  if (x.id) return { own, mate: b.px.get(x.id)?.find((i) => i.s === x.id && priceLive(i, day)) };
  const s = own ? own.s : x.s;
  return { own, mate: s ? live(b.byId.get(s)) : undefined };
}

export type News = { kind: "drop" | "other" | "back"; i: Priced; save: number };
/** 要不要提醒：自己那家降了、另一家的同款更便宜，或特價結束後又開始 */
export function newsOf(x: Saved, own?: Priced, mate?: Priced): News | null {
  if (!x.bell) return null;
  const seen = x.ok ?? Infinity;
  // 單位換了（瓶 → 組）就不是同一個比法
  if (own && own.u === x.u && Math.min(x.p, seen) - own.p >= 1) return { kind: "drop", i: own, save: x.p - own.p };
  if (mate && x.m !== undefined && Math.min(x.p, x.m || Infinity, seen) - mate.p >= 1) return { kind: "other", i: mate, save: x.p - mate.p };
  if (x.gone && own && !own.r) return { kind: "back", i: own, save: 0 };
  return null;
}

/** 每次拿到新價錢時整理一次：記下另一家的價錢、特價結束了沒；漲回去以後，下次再降要重新提醒 */
export function settle(x: Saved, b: Book, day: string): Saved {
  if (!x.bell || !b.shops.has(x.shop)) return x; // 那一家這次沒讀到，不能當作特價結束
  const { own, mate } = nowOf(x, b, day);
  const y = { ...x };
  if (y.m === undefined) y.m = mate?.p ?? 0;
  if (own?.s) y.s = own.s;
  if ((!own || own.r) && !x.r) {
    y.gone = 1;
    if (!mate || mate.p >= x.p) delete y.ok;
  } else if (own && own.p >= x.p && (!mate || mate.p >= Math.min(x.p, y.m || Infinity))) delete y.ok;
  return JSON.stringify(y) === JSON.stringify(x) ? x : y;
}
/** 按「知道了」 */
export function acked(x: Saved, n: News): Saved {
  const { gone: _, ...y } = x;
  void _;
  return n.kind === "back" ? y : { ...y, ok: n.i.p };
}

/** 讀出來的東西可能壞掉或是舊格式：不合的丟掉，不要讓整頁掛掉 */
export function parseSaved(raw: string | null): Saved[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.k === "string" && typeof x.n === "string" && typeof x.shop === "string" && typeof x.u === "string" && typeof x.c === "string" && Number.isFinite(x.p) && typeof x.on === "string" && (x.fav || x.bell)).slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

/* ───────── 價差排行 ───────── */

/** 同一系列、同樣價錢的（衛生棉各種長度）只佔一個名次，其他款收在下面 */
export function foldSame<T>(list: T[], of: (x: T) => { n: string; p: number; o: number }): { x: T; more: T[] }[] {
  const out = new Map<string, { x: T; more: T[] }>();
  for (const x of list) {
    const { n, p, o } = of(x);
    const k = `${p}|${o}|${searchKey(n).replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2)}`;
    const hit = out.get(k);
    if (hit) hit.more.push(x);
    else out.set(k, { x, more: [] });
  }
  return [...out.values()];
}
