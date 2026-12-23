import "server-only";
import { unstable_cache } from "next/cache";
import { dealEnds, fixArticleDays, lastEnd } from "./article-dates";
import { trustOf, type Branch, type Offer } from "./offers";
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
export const getOffers = unstable_cache(loadOffers, ["offers-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });

export async function getOffer(slug: string) {
  return (await getOffers()).find((o) => o.slug === slug);
}

/** 列表排序：可信度高、最近有人提到的在前 */
export function sortOffers(list: Offer[]) {
  const stale = (o: Offer) => Number(trustOf(o) === "stale");
  return [...list].sort((a, b) => stale(a) - stale(b) || Number(Boolean(b.verifiedAt)) - Number(Boolean(a.verifiedAt)) || b.sources.length - a.sources.length || b.lastSeen.localeCompare(a.lastSeen));
}

/** 分店（品牌 → 分店清單）；沒有資料就是空的 */
async function loadBranches(): Promise<Record<string, Branch[]>> {
  try {
    return (await readJson<Record<string, Branch[]>>("branches")) ?? {};
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return {};
    throw e;
  }
}
export const getBranches = unstable_cache(loadBranches, ["branches-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });

/**
 * 品牌頁專用：每個品牌一份快取、各自一個標記（brand:<slug>）。
 * 每日流程只讓「這次有變動」的品牌頁重新產生，不會因為一個品牌更新就讓全部品牌頁重做（省 ISR 寫入額度）。
 */
export const brandTag = (slug: string) => `brand:${slug}`;
export function getBrand(slug: string) {
  return unstable_cache(
    async () => {
      const [offers, branches, hist] = await Promise.all([loadOffers(), loadBranches(), readJson<import("./agents/run").PerkHistory>("perk-history").catch(() => null)]);
      const o = offers.find((x) => x.slug === slug);
      if (!o) return null;
      const related = offers.filter((x) => x.slug !== o.slug && (x.group ? x.group === o.group : x.category === o.category)).slice(0, 4);
      return { o, branches: branches[slug] ?? [], related, history: hist?.[slug] ?? [] };
    },
    ["brand-v1", slug],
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
    const brands = Object.entries(s.brands).map(([key, b]) => ({ key, name: b.name, ...(b.slug && { slug: b.slug }), ...(b.styles?.length && { styles: b.styles }), ...(b.count && { count: b.count }) }));
    return { brands, deals: s.deals ?? [] };
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return { brands: [], deals: [] };
    throw e;
  }
}
export const getDrinks = unstable_cache(loadDrinks, ["drinks-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });

/** 手搖品牌的分店：沒有壽星優惠的（OpenStreetMap）＋有壽星優惠的（沿用分店資料） */
async function loadDrinkRows(): Promise<[string, string, string, string, number, number][]> {
  try {
    const [s, extra, main] = await Promise.all([readJson<import("./agents/drinks").DrinkState>("drinks"), readJson<Record<string, Branch[]>>("drink-branches"), loadBranches()]);
    const rows: [string, string, string, string, number, number][] = [];
    const push = (key: string, list: Branch[] = []) => {
      for (const b of list) if (b.lat != null && b.lon != null) rows.push([key, b.name, b.city, b.district, b.lat, b.lon]);
    };
    for (const [key, list] of Object.entries(extra ?? {})) push(key, list);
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
export const getDrinkRows = unstable_cache(loadDrinkRows, ["drink-rows-v1"], { revalidate: 86400, tags: [OFFERS_TAG] });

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

/* ───────── 文章（寫文章 agent；tag "articles"：新文章發出時才更新） ───────── */
export type ArticleCard = Pick<import("./agents/writer").Article, "slug" | "kind" | "title" | "desc" | "date" | "cover" | "image" | "prev"> & { /** 全部優惠都結束的那一天 */ end?: string };
async function loadArticles(): Promise<import("./agents/writer").Article[]> {
  try {
    // 舊文章的「今天」也在讀取時換成實際日期（不用改資料庫）
    return ((await readJson<import("./agents/writer").ArticleState>("articles"))?.list ?? []).map(fixArticleDays);
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return [];
    throw e;
  }
}
/** 列表用（不含內文） */
export const getArticleCards = unstable_cache(
  async (): Promise<ArticleCard[]> => (await loadArticles()).map((a) => {
      const { slug, kind, title, desc, date, cover, image, prev } = a;
      const end = lastEnd(dealEnds(a));
      return { slug, kind, title, desc, date, cover, ...(image && { image }), ...(prev && { prev }), ...(end && { end }) };
    }),
  ["article-cards-v2"],
  { revalidate: 604800, tags: ["articles"] },
);
export const getArticle = (slug: string) =>
  unstable_cache(async () => (await loadArticles()).find((a) => a.slug === slug) ?? null, ["article-v2", slug], { revalidate: 604800, tags: ["articles"] })();
