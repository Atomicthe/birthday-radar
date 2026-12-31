import { dealNeedsMember, searchKey } from "./drink-rules";
import { nameHit, wordHit } from "./near-names";
import { CATEGORIES, type Category } from "./offers";

/**
 * 一般優惠（不用生日也能用）：頁面和 agent 共用的型別與純函式。
 * 來源跟壽星優惠是同一批新聞，讀文章時一起整理出來；手搖、咖啡的優惠沿用手搖頁的資料。
 */

/** 超市、超商不屬於任何餐廳類別，另外兩類 */
export type DealCat = Category | "market" | "store";
export const isShop = (c: DealCat): c is "market" | "store" => c === "market" || c === "store";
export const dealCat = (c: DealCat) => (c === "market" ? { label: "超市・量販", emoji: "🛒" } : c === "store" ? { label: "超商", emoji: "🏪" } : c === "hotel" ? { label: "飯店餐廳", emoji: "🏨" } : (CATEGORIES[c] ?? CATEGORIES.restaurant));

export type DealKind = "bogo" | "second" | "off" | "free" | "points" | "other";
export type Channel = "store" | "delivery" | "app" | "any";
export type Deal = {
  id: string;
  brand: string;
  key: string; // 品牌
  text: string; // 優惠內容（一句話）
  kind: DealKind;
  from?: string; // YYYY-MM-DD
  until?: string; // YYYY-MM-DD
  /** 原文沒寫結束日：until 是推算的（報導日 + 10 天），頁面要照實說「沒寫期限」 */
  guess?: true;
  days?: number[]; // 只限星期幾（0＝日）
  channel: Channel;
  conditions?: string;
  src: { title: string; url: string; date: string; site: string };
  at: string; // 收錄日期
  /** 搜尋超市商品找到的單項（只在瀏覽器裡產生） */
  item?: true;
  /** 官網逐項特價的總計（「買一送一 154 項：…」），不是單一活動 */
  sum?: true;
};
export type DealBrand = { key: string; name: string; cat: DealCat; /** 有壽星優惠的話，對應的品牌頁 */ slug?: string; /** 官網逐項列出的特價有幾項（超市） */ items?: number };
export type DealData = { brands: DealBrand[]; deals: Deal[]; /** 超市逐項特價：哪一種東西、哪幾家這一檔有 */ compare?: Record<string, string[]>; /** 目前熱門的種類（萬家福熱門搜尋＋熱銷榜） */ hot?: string[] };

export const DEAL_KIND: Record<DealKind, { label: string; emoji: string }> = {
  bogo: { label: "買一送一", emoji: "2️⃣" },
  second: { label: "第二件優惠", emoji: "🥢" },
  off: { label: "折扣・特價", emoji: "💸" },
  free: { label: "免費送", emoji: "🆓" },
  points: { label: "集點・加購", emoji: "🎟️" },
  other: { label: "其他", emoji: "✨" },
};
export const CHANNEL_LABEL: Record<Channel, string> = { store: "限門市", delivery: "限外送平台", app: "限 App／會員", any: "" };

/** 今天能不能用：已經開始、還沒結束、星期幾對得上 */
export const usableOn = (d: Pick<Deal, "from" | "until" | "days">, day: string, dow = new Date(`${day}T00:00:00Z`).getUTCDay()) =>
  (!d.from || d.from <= day) && (!d.until || d.until >= day) && (!d.days?.length || d.days.includes(dow));
/**
 * 最後一個真的能用的日子。「每週一、到 12/31（週四）」最後一次是 12/28，過了就等於結束
 * （2026-12-30 的文章就這樣介紹了已經用不到的星巴克週一買一送一）。期限是系統暫定的（guess）照原樣。
 */
export function lastDay(d: Pick<Deal, "until" | "days" | "guess">): string | undefined {
  if (!d.until || !d.days?.length || d.guess) return d.until;
  for (let i = 0; i < 7; i++) {
    const t = new Date(Date.parse(d.until) - i * 86400_000);
    if (d.days.includes(t.getUTCDay())) return t.toISOString().slice(0, 10);
  }
  return d.until;
}
export const isLive = (d: Pick<Deal, "until" | "days" | "guess">, day: string) => !d.until || lastDay(d)! >= day;
/** 還剩幾天（最後一天＝0）；沒寫期限的不算 */
export const daysLeft = (d: Pick<Deal, "until" | "days" | "guess">, day: string) => (d.until && !d.guess ? Math.round((Date.parse(lastDay(d)!) - Date.parse(day)) / 86400_000) : null);

export type DealSort = "" | "soon" | "new";
export type DealF = { q: string; /** 可以多選；空的＝不限 */ cats: DealCat[]; kinds: DealKind[]; today: boolean; noMember: boolean; radius: number; sort: DealSort; /** 只看我標記過會員的品牌 */ mine: boolean };
export const AUTO_RADIUS = -1;
export const EMPTY_DEAL: DealF = { q: "", cats: [], kinds: [], today: false, noMember: false, radius: AUTO_RADIUS, sort: "", mine: false };
/** 沒有自己拉過距離：超市、超商不限（買菜先看哪家划算），其他先看 5 公里內。這是距離條上顯示的 */
export const radiusOf = (f: Pick<DealF, "radius" | "cats">) => (f.radius !== AUTO_RADIUS ? f.radius : f.cats.length && f.cats.every(isShop) ? 0 : 5);
/** 某一類實際用的距離：火鍋和超市一起選，超市照樣不限、火鍋照樣 5 公里 */
export const radiusFor = (f: Pick<DealF, "radius" | "cats">, cat: DealCat) => (f.radius !== AUTO_RADIUS ? f.radius : isShop(cat) && f.cats.includes(cat) ? 0 : 5);

/** 一則優惠符不符合條件（品牌類別、地點另外看） */
export function dealOk(d: Deal, f: DealF, day: string): boolean {
  return isLive(d, day) && (!f.kinds.length || f.kinds.includes(d.kind)) && (!f.today || usableOn(d, day)) && (!f.noMember || !dealNeedsMember(d));
}
/** 搜尋：品牌名、類別名對得上就列全部優惠；不然只列內容對得上的那幾則 */
export function dealHits(b: DealBrand, deals: Deal[], q: string): Deal[] {
  const k = searchKey(q);
  if (!k || nameHit([b.name], q) || wordHit([dealCat(b.cat).label], q)) return deals;
  return deals.filter((d) => d.item || searchKey(`${d.text}${d.conditions ?? ""}`).includes(k));
}
/** 今天能用的排前面，再來是快結束的，最後是沒寫期限的 */
export const byUrgency = (day: string) => (a: Deal, b: Deal) =>
  Number(usableOn(b, day)) - Number(usableOn(a, day)) || (daysLeft(a, day) ?? 999) - (daysLeft(b, day) ?? 999) || b.src.date.localeCompare(a.src.date);

/** 品牌＋符合條件的優惠（地點以外的條件都套用），快結束的品牌排前面 */
export function dealList(data: DealData, f: DealF, day: string): { b: DealBrand; deals: Deal[] }[] {
  const by = new Map<string, Deal[]>(); // 不用 Map.groupBy：舊手機沒有
  for (const d of data.deals) if (dealOk(d, f, day)) (by.get(d.key) ?? by.set(d.key, []).get(d.key)!).push(d);
  return data.brands
    .filter((b) => !f.cats.length || f.cats.includes(b.cat))
    .map((b) => ({ b, deals: dealHits(b, by.get(b.key) ?? [], f.q).sort(byUrgency(day)) }))
    .filter((x) => x.deals.length)
    .sort((x, y) => byUrgency(day)(x.deals[0], y.deals[0]));
}

/** 網址 ↔ 條件（跟 filter.ts 的 readUrl／writeUrl 同一套寫法） */
export function readDealUrl(search: string, have: (c: string) => boolean): Partial<DealF> {
  const u = new URLSearchParams(search);
  const out: Partial<DealF> = {};
  const list = (k: string) => [...new Set((u.get(k) ?? "").split(","))];
  // 從「有壽星」帶過來的類別，這裡沒有優惠就不套用
  const cats = list("cat").filter(have) as DealCat[];
  if (cats.length) out.cats = cats;
  const kinds = list("kind").filter((k) => Object.hasOwn(DEAL_KIND, k)) as DealKind[];
  if (kinds.length) out.kinds = kinds;
  if (u.get("today") === "1") out.today = true;
  if (u.get("nojoin") === "1") out.noMember = true;
  if (u.get("mine") === "1") out.mine = true;
  const sort = u.get("sort");
  if (sort === "soon" || sort === "new") out.sort = sort;
  const km = Number(u.get("km") ?? "x");
  if (Number.isInteger(km) && km >= 0 && km <= 100) out.radius = km;
  if (u.get("q")) out.q = u.get("q")!.slice(0, 60);
  return out;
}
/** 超市特區看哪一頁（同類一起比、價差排行、我的清單）也寫進網址：重新整理、按上一頁回來還在同一頁 */
export type Zone = { view: "shop" | "same" | "rank" | "mine"; my: "fav" | "buy" | "bell"; /** 同類一起比選了哪一種 */ item: string };
export function readZone(search: string): Partial<Zone> {
  const u = new URLSearchParams(search);
  const my = u.get("my");
  if (my === "fav" || my === "buy" || my === "bell") return { view: "mine", my };
  const v = u.get("view");
  if (v === "rank") return { view: "rank" };
  const item = u.get("item") ?? "";
  return v === "same" ? { view: "same", ...(/^[a-z-]{2,20}$/.test(item) && { item }) } : {};
}
export function writeZone(search: string, z: Zone): string {
  const u = new URLSearchParams(search);
  const put = (k: string, v: string) => (v ? u.set(k, v) : u.delete(k));
  put("view", z.view === "rank" || z.view === "same" ? z.view : "");
  put("my", z.view === "mine" ? z.my : "");
  put("item", z.view === "same" ? z.item : "");
  return u.toString().replace(/%2C/g, ",");
}
export function writeDealUrl(f: DealF, base: DealF, search = ""): string {
  const u = new URLSearchParams(search);
  const put = (k: string, v: string) => (v ? u.set(k, v) : u.delete(k));
  put("cat", JSON.stringify(f.cats) === JSON.stringify(base.cats) ? "" : f.cats.join(","));
  put("kind", f.kinds.join(","));
  put("today", f.today ? "1" : "");
  put("nojoin", f.noMember ? "1" : "");
  put("mine", f.mine ? "1" : "");
  put("sort", f.sort);
  put("km", f.radius === base.radius ? "" : String(f.radius));
  put("q", f.q.trim());
  return u.toString().replace(/%2C/g, ",");
}
