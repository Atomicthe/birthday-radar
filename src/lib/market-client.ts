import type { MarketBook, MarketItem } from "./market";
import { itemKey, type Book, type Priced } from "./my-items";

/** 抓一次就記著；失敗的不記，下次再試 */
function once<T>(url: string): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () =>
    (p ??= fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error("載入失敗"))))
      .catch((e) => {
        p = null;
        throw e;
      }));
}
/** 超市逐項特價：搜尋商品或點開超市卡片才下載，一頁只抓一次 */
export const loadMarket = once<MarketBook[]>("/api/market");
/** 只拿來比的平常價：打開比價才下載 */
const loadRegular = once<MarketItem[]>("/api/market/prices");

export type { Priced };
/** px：線上商品編號 → 全聯同款；byKey：沒有編號的用品名找 */
export type PriceBook = Book & { all: Priced[]; books: MarketBook[] };
let made: Promise<PriceBook> | null = null;
export const loadPrices = () =>
  (made ??= Promise.all([loadMarket(), loadRegular()])
    .then(([books, more]) => {
      const all: Priced[] = [...books.flatMap((b) => (b.items ?? []).map((i) => ({ ...i, shop: b.key, ...(b.until && { till: b.until }) }))), ...more.map((i) => ({ ...i, shop: "plaza" }))];
      const px = new Map<string, Priced[]>();
      for (const i of all) if (i.s ?? i.l) (px.get((i.s ?? i.l)!) ?? px.set((i.s ?? i.l)!, []).get((i.s ?? i.l)!)!).push(i);
      return { all, books, shops: new Set(all.map((i) => i.shop)), byKey: new Map(all.map((i) => [itemKey(i), i])), byId: new Map(all.flatMap((i) => (i.id ? [[i.id, i] as const] : []))), px };
    })
    .catch((e) => {
      made = null;
      throw e;
    }));
