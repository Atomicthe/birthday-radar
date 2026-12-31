import "server-only";
import { fullDesc } from "./cover";
import { withPack } from "./branch-pack";
import { isLive, type Deal, type DealBrand, type DealCat, type DealData } from "./deals";
import { brandName } from "./brand-names";
import { fixDates } from "./deal-dates";
import { isWrong, type Ended } from "./agents/deal-sense";
import { dedupeDeals } from "./deal-dedupe";
import { isDrinkBrand, isDrinkDeal, sameDealText, searchKey } from "./drink-rules";
import { hotKinds } from "./hot";
import { bookDeals, isAlcohol, marketByKey, marketOf, type MarketBook, type MarketItem } from "./market";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import fixes from "@/data/articles.json";
import FEST_PHOTOS from "@/data/festival-photos.json";
import HOLIDAYS from "@/data/holidays.json";
import { mergeFestPhotos, type FestPhotos } from "./festival-photos";
import type { Holidays } from "./festivals";
import { readable } from "./article-check";
import { dealEnds, fixArticleDays, lastEnd } from "./article-dates";
import { normalizeOffer, relatedTo, unifyGroups } from "./normalize";
import { slimSources, srcCount, trustOf, type Branch, type Offer } from "./offers";
import { SOURCES } from "./agents/sources";
import { activeMedia, countBranches } from "./reach";
import { SEED_OFFERS } from "./seed";
import { readJson, StorageError } from "./store";

export const OFFERS_KEY = "offers";
export const OFFERS_TAG = "offers";

/**
 * 讀全部優惠。
 * - 資料庫還沒有資料 → 用種子資料（第一次每日流程會把它寫進去）
 * - build 時資料庫連不上 → 用種子資料，讓部署不會失敗
 * - 執行中連不上 → 丟錯：ISR 會保留上一版頁面，不會變成空白
 */
async function loadOffers(): Promise<Offer[]> {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  return unifyGroups((await loadRaw()).map((o) => normalizeOffer(o, today)));
}
async function loadRaw(): Promise<Offer[]> {
  try {
    const list = await readJson<Offer[]>(OFFERS_KEY);
    return list?.length ? list : SEED_OFFERS;
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") {
      console.warn("[data] build 時資料庫連不上，改用種子資料：", e.message);
      return SEED_OFFERS;
    }
    throw e;
  }
}

// 所有頁面共用同一份快取（平常每天最多讀一次資料庫）；每日流程有新資料時用 revalidateTag(…, "max") 讓它在背景更新（最多每 6 小時）
// 時間到自動重做也算 ISR 寫入，所以保底更新拉長到 1 天，有變動時靠 agent 通知
// cache()：同一頁裡不管幾個區塊要用，都是同一份物件，送到瀏覽器時就不會重複好幾份
export const getOffers = cache(unstable_cache(async () => (await loadOffers()).map(slimOffer), ["offers-v4"], { revalidate: 86400, tags: [OFFERS_TAG] }));

/** 列表、卡片用的：拿掉 agent 自己的記號；來源只留畫面和可信度要用的（品牌頁用 getBrand，來源是完整的） */
export function slimOffer(o: Offer): Offer {
  const x: Offer = { ...o, ...slimSources(o.sources) };
  for (const k of ["dietV", "periodV", "catV", "styleV", "osmV", "osmAt", "reqV", "roomAt"] as const) delete x[k];
  return x;
}

export async function getOffer(slug: string) {
  return (await getOffers()).find((o) => o.slug === slug);
}

/** 列表排序：可信度高、最近有人提到的在前 */
export function sortOffers(list: Offer[]) {
  const stale = (o: Offer) => Number(trustOf(o) === "stale");
  return [...list].sort((a, b) => stale(a) - stale(b) || Number(Boolean(b.verifiedAt)) - Number(Boolean(a.verifiedAt)) || srcCount(b) - srcCount(a) || b.lastSeen.localeCompare(a.lastSeen));
}

/** 分店（品牌 → 分店清單）；沒有資料就是空的 */
async function loadBranches(): Promise<Record<string, Branch[]>> {
  try {
    return withPack((await readJson<Record<string, Branch[]>>("branches")) ?? {});
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return {};
    throw e;
  }
}
export const getBranches = unstable_cache(loadBranches, ["branches-v2"], { revalidate: 86400, tags: [OFFERS_TAG] });

/**
 * 品牌頁專用：每個品牌一份快取、各自一個標記（brand:<slug>）。
 * 每日流程只讓「這次有變動」的品牌頁重新產生，不會因為一個品牌更新就讓全部品牌頁重做（省 ISR 寫入額度）。
 */
export const brandTag = (slug: string) => `brand:${slug}`;
export function getBrand(slug: string) {
  return unstable_cache(
    async () => {
      const offersNow = loadOffers();
      const [offers, branches, general, hist] = await Promise.all([offersNow, loadBranches(), loadDeals(offersNow), readJson<import("./agents/run").PerkHistory>("perk-history").catch(() => null)]);
      const o = offers.find((x) => x.slug === slug) ?? offers.find((x) => x.oldSlugs?.includes(slug));
      if (!o) return null;
      if (o.slug !== slug) return { o, branches: [], related: [], relatedBy: "category" as const, history: [], deals: [] }; // 合併過的舊網址：頁面會轉到新網址
      const { by, list } = relatedTo(o, offers);
      return { o, branches: branches[slug] ?? [], related: sortOffers(list).slice(0, 4), relatedBy: by, history: hist?.[slug] ?? [], deals: general.deals.filter((d) => d.key === slug) };
    },
    ["brand-v8", slug],
    { revalidate: 7 * 86400, tags: [brandTag(slug)] },
  )();
}

/** 首頁用的統計：最後一次成功執行的時間 */
async function loadLastRun(): Promise<string | null> {
  try {
    const runs = (await readJson<{ at: string; ms: number; errors: string[] }[]>("runs")) ?? [];
    const ok = runs.find((r) => !r.errors?.some((e) => e.startsWith("流程中斷")));
    return ok ? new Date(Date.parse(ok.at) + (ok.ms ?? 0)).toISOString() : null;
  } catch {
    return null;
  }
}
export const getLastRun = unstable_cache(loadLastRun, ["last-run-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 手搖分頁（不限壽星）：品牌＋目前的優惠 */
export type DrinkData = { brands: { key: string; name: string; slug?: string; styles?: string[]; count?: number }[]; deals: import("./agents/drinks").DrinkDeal[] };
async function loadDrinks(): Promise<DrinkData> {
  try {
    const s = await readJson<import("./agents/drinks").DrinkState>("drinks");
    if (!s) return { brands: [], deals: [] };
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const all = dedupeDeals((s.deals ?? []).map(fixDates).filter((d) => isLive(d, today) && !isWrong(d, s.ended, today) && isDrinkDeal(s.brands[d.key]?.name ?? d.brand, d.text))) as typeof s.deals;
    const withDeal = new Set(all.map((d) => d.key));
    const menus = (await readJson<Record<string, unknown>>("menus")) ?? {};
    // 什麼都還沒有的品牌（沒優惠、沒口味、沒菜單）先不列，點開也是空的
    const brands = Object.entries(s.brands).filter(([k, b]) => b.slug || (isDrinkBrand(b.name) && (withDeal.has(k) || b.styles?.length || menus[k]))).map(([key, b]) => ({ key, name: b.name, ...(b.slug && { slug: b.slug }), ...(b.styles?.length && { styles: b.styles }), ...(b.count && { count: b.count }) }));
    return { brands, deals: all };
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return { brands: [], deals: [] };
    throw e;
  }
}
export const getDrinks = unstable_cache(loadDrinks, ["drinks-v4"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 速食、咖啡店：手搖資料沒有分類，用名字分 */
const FAST_NAME = /麥當勞|肯德基|摩斯|漢堡王|必勝客|達美樂|拿坡里/;
const CAFE_NAME = /咖啡|星巴克|路易莎|cama|85度|caf[eé]|coffee/i;
/**
 * 一般優惠（不用生日）：餐廳的＋手搖頁的，同一個品牌合成一筆。
 * 手搖頁不收的（速食店的漢堡餐）也在這裡列出來；過期的不送。
 * 超市、超商：新聞報導的＋官網本檔（逐項特價只放「共幾項」，清單另外由 /api/market 給）。
 */
async function loadDeals(offersNow = loadOffers()): Promise<DealData> {
  try {
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const [food, drinks, offers, { books, hot }] = await Promise.all([readJson<import("./agents/food-deals").FoodDealState>("food-deals"), readJson<import("./agents/drinks").DrinkState>("drinks"), offersNow, loadMarket()]);
    const slugs = new Map(offers.flatMap((o) => [o.slug, ...(o.oldSlugs ?? [])].map((s) => [s, o] as const)));
    // 餐廳和手搖兩邊各自建檔的同一個品牌（摩斯漢堡）：名字一樣就併成一張卡
    const byName = new Map(offers.map((o) => [searchKey(o.brand), o] as const));
    const keyOf = new Map<string, string>();
    const brands = new Map<string, DealBrand>();
    const deals: Deal[] = [];
    const add = (list: Deal[], ended: Ended[] | undefined, of: (key: string) => { name: string; slug?: string; cat?: DealCat } | undefined) => {
      for (const d of list.map(fixDates)) {
        const b = of(d.key);
        if (!isLive(d, today) || isWrong(d, ended, today) || !isDrinkBrand(b?.name ?? d.brand)) continue;
        const raw = brandName(b?.name ?? d.brand);
        const o = (b?.slug ? slugs.get(b.slug) : undefined) ?? byName.get(searchKey(raw));
        const m = marketOf(raw);
        if (m && isAlcohol(d.text)) continue; // 酒類促銷有法規限制
        const name = m?.name ?? o?.brand ?? raw;
        const key = m?.key ?? o?.slug ?? keyOf.get(searchKey(name)) ?? d.key; // 有品牌頁的用同一個代稱：分店資料直接沿用
        keyOf.set(searchKey(name), key);
        if (!brands.has(key)) brands.set(key, { key, name, cat: m?.cat ?? o?.category ?? (b?.cat === "store" ? (/超市|量販|生鮮|mart/i.test(name) ? "market" : "shopping") : b?.cat) ?? (FAST_NAME.test(name) ? "fastfood" : CAFE_NAME.test(name) ? "cafe" : "drinks"), ...(o && { slug: o.slug }) });
        if (deals.some((x) => x.key === key && x.kind === d.kind && x.until === d.until && sameDealText(x.text, d.text))) continue;
        deals.push({ ...d, key, brand: name });
      }
    };
    add(food?.deals ?? [], food?.ended, (k) => food!.brands[k]);
    add(drinks?.deals ?? [], drinks?.ended, (k) => drinks!.brands[k]);
    for (const b of books) {
      const list = bookDeals(b, today);
      const m = marketByKey(b.key)!;
      if (list.length) brands.set(b.key, { ...(brands.get(b.key) ?? { key: b.key, name: m.name, cat: m.cat }), ...(b.items?.length && { items: b.items.length }) });
      deals.push(...list);
    }
    const unique = dedupeDeals(deals);
    // 每一種東西有哪幾家在特價；頁面再加上活動裡提到的，兩家以上才列出來比
    const compare: Record<string, string[]> = {};
    for (const b of books) for (const x of new Set((b.items ?? []).filter((i) => !i.e || i.e >= today).flatMap((i) => (i.x ? [i.x] : [])))) (compare[x] ??= []).push(b.key);
    // 出處的標題、讀取日只有 agent 要用，畫面用不到：不送，手機少下載一些
    const slim = unique.map((d) => ({ ...d, at: undefined, src: { url: d.src.url, date: d.src.date, site: d.src.site } }) as unknown as Deal);
    return { brands: [...brands.values()], deals: slim, ...(Object.keys(compare).length && { compare }), ...(hot && { hot: hotKinds(hot) }) };
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return { brands: [], deals: [] };
    throw e;
  }
}
export const getDeals = unstable_cache(() => loadDeals(), ["deals-v12"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 一般優惠的分店（只送目前有優惠的品牌）：[品牌 key, 分店名, 縣市, 行政區, 緯度, 經度] */
async function loadDealRows(): Promise<[string, string, string, string, number, number][]> {
  try {
    const [{ brands }, main, food0, drinks0, state, foodState] = await Promise.all([loadDeals(), loadBranches(), readJson<Record<string, Branch[]>>("food-branches"), readJson<Record<string, Branch[]>>("drink-branches"), readJson<import("./agents/drinks").DrinkState>("drinks"), readJson<import("./agents/food-deals").FoodDealState>("food-deals")]);
    const food = withPack(food0 ?? {}, "deal");
    const drinks = drinks0 ?? {};
    // 同一個品牌在餐廳、手搖兩邊的代稱不一樣（摩斯漢堡）：用名字找回來
    const alt = new Map<string, string[]>();
    for (const s of [foodState, state]) for (const [k, b] of Object.entries(s?.brands ?? {})) alt.set(searchKey(b.name), [...(alt.get(searchKey(b.name)) ?? []), k, ...(b.slug ? [b.slug] : [])]);
    const rows: [string, string, string, string, number, number][] = [];
    for (const b of brands) {
      const keys = [...new Set([b.slug ?? b.key, b.key, ...(alt.get(searchKey(b.name)) ?? [])])];
      const list = keys.flatMap((k) => [main[k], food[k], drinks[k]]).find((l) => l?.some((x) => x.lat != null && x.lon != null)) ?? [];
      for (const x of list) if (x.lat != null && x.lon != null) rows.push([b.key, x.name, x.city, x.district, x.lat, x.lon]);
    }
    return rows;
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return [];
    throw e;
  }
}
export const getDealRows = unstable_cache(loadDealRows, ["deal-rows-v4"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 首頁「我們查了多少」：監看的媒體、對照過的官網、有優惠的品牌、優惠則數、分店（一般優惠和手搖也算進來） */
export type Reach = { media: string[]; official: string[]; brands: number; deals: number; branches: number };
async function loadReach(): Promise<Reach> {
  try {
    const offersNow = loadOffers();
    const [offers, general, main, food, drinks, disc] = await Promise.all([
      offersNow,
      loadDeals(offersNow),
      loadBranches(),
      readJson<Record<string, Branch[]>>("food-branches"),
      readJson<Record<string, Branch[]>>("drink-branches"),
      readJson<import("./agents/discovery").DiscoveryState>("discovery"),
    ]);
    const live = offers.filter((o) => !o.expired);
    const slugs = new Set(live.map((o) => o.slug));
    return {
      media: activeMedia(SOURCES, disc?.extra ?? [], disc?.down),
      official: [...new Set(offers.flatMap((o) => o.sources.filter((s) => s.type === "official").flatMap((s) => (URL.canParse(s.url) ? new URL(s.url).hostname.replace(/^www\./, "") : []))))].sort(),
      brands: live.length + general.brands.filter((b) => !slugs.has(b.key)).length,
      deals: live.reduce((n, o) => n + o.perks.length, 0) + general.deals.length,
      branches: countBranches(main, food, drinks),
    };
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return { media: activeMedia(SOURCES, []), official: [], brands: 0, deals: 0, branches: 0 };
    throw e;
  }
}
export const getReach = unstable_cache(loadReach, ["reach-v3"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 手搖品牌的分店：沒有壽星優惠的（OpenStreetMap）＋有壽星優惠的（沿用分店資料） */
async function loadDrinkRows(): Promise<[string, string, string, string, number, number][]> {
  try {
    const [s, extra, main] = await Promise.all([readJson<import("./agents/drinks").DrinkState>("drinks"), readJson<Record<string, Branch[]>>("drink-branches"), loadBranches()]);
    const rows: [string, string, string, string, number, number][] = [];
    const push = (key: string, list: Branch[] = []) => {
      for (const b of list) if (b.lat != null && b.lon != null) rows.push([key, b.name, b.city, b.district, b.lat, b.lon]);
    };
    const packed = withPack(extra ?? {}, "deal");
    for (const [key, list] of Object.entries(packed)) if (extra?.[key] || s?.brands[key]) push(key, list);
    const linked = new Set<string>();
    for (const [key, b] of Object.entries(s?.brands ?? {}))
      if (b.slug) {
        push(key, main[b.slug]);
        linked.add(b.slug);
      }
    // 手搖 agent 還沒整理到的手搖壽星優惠品牌：用品牌頁的 slug 當 key（跟手搖頁一致）
    for (const o of await loadOffers()) if (o.category === "drinks" && !linked.has(o.slug)) push(o.slug, main[o.slug]);
    return rows;
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return [];
    throw e;
  }
}
export const getDrinkRows = unstable_cache(loadDrinkRows, ["drink-rows-v2"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 手搖菜單價錢（分地區）：/api/drink-menus 用 */
async function loadMenuRows(): Promise<import("./menu").MenuRow[]> {
  try {
    const { menuItems } = await import("./agents/menus");
    const menus = (await readJson<import("./agents/menus").MenuState>("menus")) ?? {};
    const rows: import("./menu").MenuRow[] = [];
    const { catOf } = await import("./menu");
    for (const [key, m] of Object.entries(menus)) for (const i of menuItems(m)) rows.push([key, i.region, i.name, i.m ?? 0, i.l ?? 0, i.one ?? 0, i.hot ? 1 : 0, i.cat ?? catOf(i.name), i.sec ?? ""]);
    return rows;
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return [];
    throw e;
  }
}
export const getMenuRows = unstable_cache(loadMenuRows, ["menu-rows-v2"], { revalidate: 86400, tags: [OFFERS_TAG] });
/** 各品牌菜單的更新日期與網頁（顯示「官網菜單 12/21」） */
export type MenuMeta = { page?: string; at?: string; rules?: import("./menu").MenuRules };
async function loadMenuMeta(): Promise<Record<string, MenuMeta>> {
  try {
    const { menuRules } = await import("./agents/menus");
    const menus = (await readJson<import("./agents/menus").MenuState>("menus")) ?? {};
    return Object.fromEntries(Object.entries(menus).filter(([, m]) => m.page).map(([k, m]) => [k, { page: m.page, at: m.changedAt, rules: menuRules(m) }]));
  } catch {
    return {};
  }
}
export const getMenuMeta = unstable_cache(loadMenuMeta, ["menu-meta-v2"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 官方放假日：程式裡帶一份，agent 抓到新年度的會存進資料庫（agents/holidays.ts）。一年才變一次，7 天看一次就夠 */
export const getHolidays = cache(
  unstable_cache(
    async (): Promise<Holidays> => {
      // 讀不到資料庫就用程式裡帶的，不影響頁面
      const db = await readJson<import("./agents/holidays").HolidayState>("holidays").catch(() => null);
      return { ...HOLIDAYS, ...db?.years };
    },
    ["holidays-v1"],
    { revalidate: 604800 },
  ),
);

/** 節慶專區的照片：人工核對過的在程式裡，agent 之後找到的在資料庫（agents/festival-photos.ts）；跟優惠一起更新 */
const foundPhotos = unstable_cache(
  async () => {
    const db = await readJson<import("./agents/festival-photos").FestPhotoState>("festival-photos").catch(() => null);
    return { books: db?.books ?? {}, gone: db?.gone ?? [] };
  },
  ["festival-photos-v1"],
  { revalidate: 86400, tags: [OFFERS_TAG] },
);
export const getFestivalPhotos = cache(async (): Promise<FestPhotos> => {
  const { books, gone } = await foundPhotos();
  return mergeFestPhotos(FEST_PHOTOS as FestPhotos, books, gone);
});

/* ───────── 文章（寫文章 agent；tag "articles"：新文章發出時才更新） ───────── */
export type ArticleCard = Pick<import("./agents/writer").Article, "slug" | "kind" | "title" | "desc" | "date" | "cover" | "image" | "prev"> & { /** 全部優惠都結束的那一天 */ end?: string };
async function loadArticles(): Promise<import("./agents/writer").Article[]> {
  try {
    // 舊文章的「今天」也在讀取時換成實際日期（不用改資料庫）
    // 空殼版面、沒寫到的品牌、已經過了的截止日也在這裡處理（article-check.ts）
    return ((await readJson<import("./agents/writer").ArticleState>("articles"))?.list ?? []).map(fixArticleDays).flatMap((a) => readable(a) ?? []);
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return [];
    throw e;
  }
}
/** 這層快取重新部署也不會清掉：articles.json（人工改寫、選好的照片）一有變動，版本號就跟著變，不用記得手動換 */
const FIXES = createHash("sha1").update(JSON.stringify(fixes)).digest("hex").slice(0, 8);
/** 列表用（不含內文） */
export const getArticleCards = unstable_cache(
  async (): Promise<ArticleCard[]> => (await loadArticles()).map((a) => {
      const { slug, kind, title, desc, date, cover, image, prev } = a;
      const end = lastEnd(dealEnds(a));
      // 摘要太短的接上文章重點（「1 月壽星注意！」看不出在講什麼）
      const points = a.layout?.flatMap((b) => (b.t === "tldr" ? b.items : [])) ?? [];
      return { slug, kind, title, desc: fullDesc(desc, points, title), date, cover, ...(image && { image }), ...(prev && { prev }), ...(end && { end }) };
    }),
  ["article-cards-v6", FIXES],
  { revalidate: 604800, tags: ["articles"] },
);
export const getArticle = (slug: string) =>
  unstable_cache(async () => (await loadArticles()).find((a) => a.slug === slug) ?? null, ["article-v5", FIXES, slug], { revalidate: 604800, tags: ["articles"] })();

/** 超市・超商官網的本檔資料（酒類已在 agent 濾掉），以及只拿來比價的平常價 */
async function loadMarket(): Promise<{ books: MarketBook[]; more: MarketItem[]; hot?: string[] }> {
  const [{ marketBooks }, { loadPlaza, linkPrices }, { LOG_KEY, withHistory }, state] = await Promise.all([import("./agents/market"), import("./agents/prices"), import("./agents/price-log"), readJson<import("./agents/market").MarketState>("market")]);
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const plaza = await loadPlaza(state ?? {}, today);
  const hot = state?.plaza?.hot;
  if (!plaza) return { books: marketBooks(state ?? {}, today), more: [], hot };
  const all = marketBooks(state ?? {}, today, plaza);
  const px = all.find((b) => b.key === "pxmart");
  // 價格記錄讀不到就不寫「比上次便宜」，不影響價格本身
  const log = await readJson<import("./agents/price-log").PriceLog>(LOG_KEY).catch(() => null);
  const links = linkPrices(px?.items ?? [], plaza.items);
  const linked = { px: withHistory(links.px, log, today), plaza: withHistory(links.plaza, log, today) };
  if (px?.items) px.items = linked.px;
  const books = all.map((b) => (b.key === "plaza" ? { ...b, items: linked.plaza.filter((i) => !i.r) } : b));
  return { books, more: linked.plaza.filter((i) => i.r), hot };
}
const itemsOnly = async <T,>(f: (m: Awaited<ReturnType<typeof loadMarket>>) => T, empty: T): Promise<T> => {
  try {
    return f(await loadMarket());
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return empty;
    throw e;
  }
};
/** 逐項特價（/api/market）：搜尋商品、點開超市卡片才下載 */
export const getMarketItems = unstable_cache(() => itemsOnly<MarketBook[]>((m) => m.books.filter((b) => b.items?.length).map(({ events, ...b }) => (void events, b)), []), ["market-v2"], { revalidate: 86400, tags: [OFFERS_TAG] });
/** 不是特價、只拿來比的平常價（/api/market/prices）：點開比價才下載 */
export const getMarketPrices = unstable_cache(() => itemsOnly<MarketItem[]>((m) => m.more, []), ["market-prices-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 附近蛋糕（/api/cakes）：各蛋糕品牌的招牌・口味・價格，以及有壽星優惠的甜點品牌 */
async function loadCakes(): Promise<import("./cakes").CakeData> {
  try {
    const [{ cakeBrands }, state, offers] = await Promise.all([import("./agents/cakes"), readJson<import("./agents/cakes").CakeState>("cakes"), loadOffers()]);
    const sweet = offers.filter((o) => !o.expired && (o.category === "dessert" || o.category === "bakery"));
    const perk = new Map(sweet.map((o) => [o.slug, o.perks[0]?.text ?? ""]));
    return {
      brands: cakeBrands(state ?? {}, new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)).map((b) => (b.slug && perk.get(b.slug) ? { ...b, perk: perk.get(b.slug) } : b)),
      sweet: sweet.map((o) => [o.slug, o.brand.split("／")[0], perk.get(o.slug) ?? ""]),
    };
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return { brands: [], sweet: [] };
    throw e;
  }
}
export const getCakes = unstable_cache(loadCakes, ["cakes-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });
