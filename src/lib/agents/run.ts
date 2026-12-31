import { checkCakes, type CakeState } from "./cakes";
import { checkMarkets, marketBranches, type MarketState } from "./market";
import { checkPlaza, priceTrouble } from "./prices";
import { logPrices } from "./price-log";
import BUILTIN_HOLIDAYS from "../../data/holidays.json";
import { fetchCalendar, HOLIDAY_KEY, missingYear, type HolidayState } from "./holidays";
import { openWords, type Holidays } from "../festivals";
import { checkMenus, type MenuState } from "./menus";
import { emptyArticles, ownFacts, writeArticles, type ArticleState, type Verify } from "./writer";
import { verifyArticle } from "./article-verify";
import type { AuditState } from "./audit";
import { pageBook } from "./pages";
import { scoutModels } from "./scout";
import { photoRound } from "./article-photos";
import { emptyFestPhotos, FEST_PHOTO_KEY, festivalData, festivalPhotoRound, type FestPhotoState } from "./festival-photos";
import FEST_PHOTOS from "../../data/festival-photos.json";
import type { FestPhotos } from "../festival-photos";
import { hasPhoto } from "../article-check";
import { checkDeals, emptyFoodDeals, hasBirthdayToo, isFoodDealTitle, linkFood, mergeFoodDeals, splitDeals, tidyFoodDeals, type FoodDealState } from "./food-deals";
import { applyStyles, canonDrinks, DEAL_KEYWORDS, mergeNews, NEWS_KEYWORDS, drinkBranches, emptyDrinks, expireDeals, extractDeals, findBrand, judgeDrinkChains, mergeDeals, refreshDrinkBrands, stylesTodo, type DrinkState } from "./drinks";
import "server-only";
import { CATEGORIES, isFood, reqOf, STYLES, styleVersion, type Branch, type Category, type Offer, type Source } from "../offers";
import { SEED_OFFERS } from "../seed";
import { finishAsk, listAsks, pruneAsks, readJson, readMany, tryLock, unlock, writeJson, writeMany } from "../store";
import { listsOwed, markOwed } from "../revalidate-gate";
import { auditData, checkLinks, joinCoverage, type HealthState } from "./health";
import { sendAlert } from "./alert";
import { classifyOffers, classifyStyles, extractOffers, extractRooms } from "./extract";
import { applyDealPack, applyMenuPack, applyOfferPack, PACK_V, type DealPack, type MenuPack, type OfferPack } from "./backfill";
import { judgeReqs, mergeDuplicates } from "./quality";
import { DATE_FIX_V, queueRewrites, repairDates, type DateFix } from "./dates";
import { fixDistricts, geocodeDue, geocodeRoads, OSM_BATCH, OSM_V, osmPlaces, syncBranches } from "./osm";
import { addSearchedBrands, checkChains, classifyChains, emptyChains, findChainSites, refreshChainList, type ChainState } from "./chains";
import { runGsc, type GscState } from "./gsc";
import { GeminiSession } from "./gemini";
import { guardOffer } from "./guard";
import { findSame, fixPeriod, mergeOffers, type Change, missedBrands, applyNext, restoreBase } from "./merge";
import { recheckUntil, requeueDropped } from "./recheck";
import { reviewOffers } from "./review";
import { processAsks } from "./asks";
import { emptyReports, processReports, type ReportsState, type TipDecision } from "./reports";
import { recordAwake } from "./neon-budget";
import { ROUND_HOURS } from "./pace";
import type { Plan } from "./governor";
import { pingIndexNow } from "./indexnow";
import { isAbroad, sitesFromAi, sitesFromArticles, sitesFromWikiSearch, verifySite } from "./sites";
import { crawlOfficial, crawlPlan, findWebsites, type OfficialState } from "./official";
import { addCandidates, backfillFromTags, collectTagPages, dedupeSources, downSources, feedTrouble, markSource, seedTagPages, emptyDiscovery, pruneSources, recordStat, reviewCandidates, type DiscoveryState } from "./discovery";
import { isShop } from "../deals";
import { marketByKey } from "../market";
import { siteName } from "../normalize";
import { FOREIGN, isBirthdayTitle, SIGNAL_QUERIES, SOURCES, TITLE_KEYWORDS } from "./sources";
import { dayOf, newestDay, allowedByRobots, getText, htmlToText, linksOf, parseFeed, articleDay, isListing } from "./web";

/**
 * 總指揮（任務佇列）：依優先順序做事，直到時間或今天的 AI 額度用完。
 * - GitHub Actions 一天大約跑 4 輪（見 .github/workflows/agent.yml）
 * - Vercel Cron 每天跑一次短的（備援，約 3.5 分鐘）
 * 順序：① 偵察新文章 ② 讀文章（並順著「相關文章」連結找更舊的）③ 重新分類
 *      ④ 找官網（維基數據）④-2 連鎖品牌清單 → 官網壽星頁（新品牌）⑤ 讀官網壽星頁＋門市頁 ⑥ 分店地址換座標
 * 每 5 分鐘存一次進度，中途當掉也不會白做。
 */

export type QueueItem = { url: string; title: string; source: string; sid?: string; date?: string; addedAt: string; via?: string; /** room＝包廂、聚餐文章（只補包廂資訊）；deal＝手搖飲優惠文章（不限壽星） */ kind?: "room" | "deal" };
export type SeenEntry = { at: string; result: string; offers?: number };
export type RunLog = {
  at: string;
  ms: number;
  runner: string;
  discovered: number;
  read: number;
  offersFound: number;
  changes: number;
  queueLeft: number;
  aiCalls: number;
  classified: number;
  websites: number;
  officialCrawled: number;
  branches: number;
  geocoded: number;
  feeds: { id: string; ok: boolean; items: number; hits: number; error?: string; note?: string }[];
  /** 內建來源連續壞 3 天以上（寄一次信提醒換網址） */
  down?: { id: string; name: string; since: string; why: string }[];
  errors: string[];
  notes: string[];
};
export type Signal = { site: string; count: number; inSources: boolean };

export const K = { offers: "offers", queue: "queue", seen: "seen", runs: "runs", history: "history", signals: "signals", meta: "meta", official: "official", branches: "branches", discovery: "discovery", chains: "chains", drinks: "drinks", drinkBranches: "drink-branches", menus: "menus", cakes: "cakes", market: "market", articles: "articles", perkHistory: "perk-history", reports: "reports-state", health: "health", foodDeals: "food-deals", foodBranches: "food-branches" } as const;

/** 歷年變化：每個品牌的優惠內容版本（內容變了才多一筆），品牌頁顯示「2026 送 X → 2027 改成 Y」 */
export type PerkVersion = { since: string; perks: string[]; src?: string };
export type PerkHistory = Record<string, PerkVersion[]>;
/** 有變才記；回傳有變動的品牌 */
export function recordPerkHistory(h: PerkHistory, offers: Offer[], today: string): string[] {
  const changed: string[] = [];
  for (const o of offers) {
    const perks = o.perks.map((p) => p.text.trim()).filter(Boolean);
    if (!perks.length) continue;
    const list = (h[o.slug] ??= []);
    const last = list[list.length - 1];
    if (last && JSON.stringify(last.perks) === JSON.stringify(perks)) continue;
    // 同一天改了好幾次：只留最後一次
    if (last?.since === today) list.pop();
    list.push({ since: today, perks, ...(o.sources[0]?.url && { src: o.sources[0].url }) });
    if (list.length > 12) list.splice(0, list.length - 12);
    if (last) changed.push(o.slug);
  }
  return changed;
}

const MAX_AGE_DAYS = 400; // 太舊的文章不讀
const UNDATED_DEALS = 10; // 每個來源最多收幾篇沒寫日期的優惠文章
const DEAL_MAX_AGE_DAYS = 30; // 手搖優惠很快就結束，只讀 30 天內的
const READ_WORKERS = Number(process.env.READ_WORKERS || 4); // 同時讀幾篇文章
const VERIFY_WORKERS = Number(process.env.VERIFY_WORKERS || 3); // 同時讀幾個官網
const MENU_MAX = Number(process.env.MENU_MAX || 10); // 每輪最多檢查幾個手搖品牌的菜單
const CHAIN_MAX = Number(process.env.CHAIN_MAX || 4); // 每輪最多讀幾個連鎖品牌的官網
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
};
/** 同時跑 n 個工作者，全部結束才回來 */
const pool = (n: number, worker: () => Promise<void>) => Promise.all(Array.from({ length: n }, () => worker()));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const taipeiDay = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
const ageDays = (day: string) => (Date.now() - Date.parse(day)) / 86400_000;

/** 來源的 ETag／Last-Modified（下次帶著問「有沒有變」，沒變對方回 304、不用整份下載） */
type Validators = Record<string, { etag?: string; lm?: string; newest?: string /* 當時最新一篇的日期：回 304 時才看得出停更 */ }>;

/** 要不要讀這篇（2026-12-23 用 11 篇比過：舊問法把「樂園 8 月優惠總整理」這種混合文章當成不是，0.08 → 1.00） */
const ARTICLE_QUESTION =
  "這篇文章裡，有沒有寫到至少一家台灣的餐廳、店家、飯店、樂園或品牌，給壽星（生日當天、當週或當月的客人）的優惠？只要有一家就算，跟其他促銷寫在同一篇也算。政府補助、名人或公司內部慶生、介紹生日禮物商品、只能刷信用卡才有的，不算。";

export async function discover(seen: Record<string, SeenEntry>, queue: QueueItem[], log: RunLog, disc: DiscoveryState, http: Validators = {}) {
  const inQueue = new Set(queue.map((q) => q.url));
  const today = taipeiDay();
  dedupeSources(disc);
  const used = new Set<string>();
  /** 讀一份清單；跟上次一樣（304）就 items 空、same=true */
  const load = async (url: string) => {
    used.add(url);
    const v = http[url]?.newest === undefined ? undefined : http[url]; // 舊記號沒存最新日期：整份重讀一次，不然停更的看不出來
    const r = await getText(url, 15_000, { etag: v?.etag, lastModified: v?.lm });
    if (r.status === 304) return { same: true, items: [], newest: v?.newest || undefined };
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const { items } = parseFeed(r.text);
    const newest = newestDay(items);
    if (items.length && (r.etag || r.lastModified)) http[url] = { ...(r.etag && { etag: r.etag }), ...(r.lastModified && { lm: r.lastModified }), newest: newest ?? "" };
    else delete http[url];
    return { same: false, items, newest };
  };
  for (const src of [...SOURCES, ...disc.extra]) {
    const extra = disc.extra.find((x) => x.id === src.id);
    const f: RunLog["feeds"][number] = { id: src.id, ok: false, items: 0, hits: 0 };
    try {
      if (!(await allowedByRobots(src.url))) throw new Error("robots.txt 不允許");
      const parts: Awaited<ReturnType<typeof load>>[] = [];
      if (src.index) {
        // 索引檔不問「有沒有變」：風傳媒的索引一天才更新一次，裡面的子檔卻每小時都有新文章
        used.add(src.url);
        delete http[src.url];
        const idx = await getText(src.url, 15_000);
        if (idx.status !== 200) throw new Error(`HTTP ${idx.status}`);
        const top = parseFeed(idx.text);
        let why = "";
        for (const child of top.children.slice(0, src.index)) await load(child).then((r) => parts.push(r), (e) => (why = (e as Error).message));
        if (!top.children.length) parts.push({ same: false, items: top.items, newest: newestDay(top.items) });
        if (!parts.length) throw new Error(why || "子清單讀不到");
      } else parts.push(await load(src.url));
      const items = parts.flatMap((x) => x.items);
      const same = parts.every((x) => x.same);
      f.items = items.length;
      if (same) f.note = "沒變";
      let undatedDeals = 0;
      for (const it of items) {
        if (!it.title || FOREIGN.test(it.url)) continue;
        // 壽星文章；不是的話，看是不是餐飲優惠文章（手搖頁、「沒有壽星」頁用，只收 30 天內的）
        const deal = !TITLE_KEYWORDS.test(it.title) && (DEAL_KEYWORDS.test(it.title) || NEWS_KEYWORDS.test(it.title) || isFoodDealTitle(it.title));
        if (!deal && !isBirthdayTitle(it.title)) continue;
        f.hits++;
        if (seen[it.url] || inQueue.has(it.url)) continue;
        const d = dayOf(it.date);
        // 清單沒寫日期的優惠文章：有的網站連一年前的都列，只取最前面（最新）的幾篇
        if (deal && !d && ++undatedDeals > UNDATED_DEALS) continue;
        if (d && ageDays(d) > (deal ? DEAL_MAX_AGE_DAYS : MAX_AGE_DAYS)) continue;
        queue.push({ url: it.url, title: it.title, source: siteName(src.name), sid: src.id, date: d, addedAt: today, ...(deal && { kind: "deal" as const }) });
        inQueue.add(it.url);
        log.discovered++;
      }
      if (!same) recordStat(disc, src.id, today, { items: f.items, hits: f.hits });
      if (extra) {
        extra.hits += f.hits;
        if (f.hits) extra.lastHit = today;
      }
      // 回 200 不代表還在更新：沒文章、最新一篇很舊都算壞掉
      const newest = parts.map((x) => x.newest).reduce((a, d) => (d && (!a || d > a) ? d : a), undefined);
      const trouble = feedTrouble(same ? 1 : f.items, newest, today);
      if (trouble) throw new Error(trouble);
      f.ok = true;
    } catch (e) {
      f.error = (e as Error).message.slice(0, 100);
    }
    markSource(disc, src, f.ok ? "" : f.error!, today);
    log.feeds.push(f);
  }
  // 子檔的網址每小時都會換，用不到的記號不要一直累積
  for (const u of Object.keys(http)) if (!used.has(u)) delete http[u];
  log.down = downSources(disc, today);
}

/** Google 新聞只拿來統計哪些網站常寫壽星優惠（給後台參考要不要加來源），不讀內容 */
async function collectSignals(): Promise<Signal[]> {
  const count = new Map<string, number>();
  for (const q of SIGNAL_QUERIES) {
    try {
      const { status, text } = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:30d`)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`);
      if (status !== 200) continue;
      for (const m of text.matchAll(/<source url="([^"]+)">/g)) {
        const site = new URL(m[1]).hostname;
        if (!FOREIGN.test(site)) count.set(site, (count.get(site) ?? 0) + 1);
      }
    } catch {}
    await sleep(1_000); // 一天一次、每秒最多 1 次，不要對 Google 新聞連續狂打
  }
  const known = new Set(SOURCES.map((s) => new URL(s.url).hostname));
  return [...count].map(([site, n]) => ({ site, count: n, inSources: known.has(site) })).sort((a, b) => b.count - a.count).slice(0, 60);
}

/** 頁面更新：slugs＝有變動的品牌頁；lists＝列表頁（首頁、類別、地區…）要不要更新 */
export type PageRefresh = { slugs: string[]; lists: boolean; articles?: string[] };
export type RunOptions = { force?: boolean; timeBudgetMs?: number; runner?: string; onSaved?: (r: PageRefresh) => Promise<void>; plan?: Partial<Plan> };

export async function runDaily({ force = false, timeBudgetMs = Number(process.env.RUN_TIME_BUDGET_MS || 210_000), runner = "vercel", onSaved, plan = {} }: RunOptions = {}): Promise<RunLog> {
  const started = Date.now();
  const timeLeft = () => timeBudgetMs - (Date.now() - started);
  const log: RunLog = { at: new Date().toISOString(), ms: 0, runner, discovered: 0, read: 0, offersFound: 0, changes: 0, queueLeft: 0, aiCalls: 0, classified: 0, websites: 0, officialCrawled: 0, branches: 0, geocoded: 0, feeds: [], errors: [], notes: [] };
  let locked = false;
  let priceBad: { id: string; text: string }[] | undefined;
  try {
    locked = await tryLock("daily", Math.ceil(timeBudgetMs / 1000) + 600);
  } catch (e) {
    // 資料庫連不上：照樣往下走到 finally，讓監控寄出警報
    log.errors.push(`流程中斷：資料庫連不上（${(e as Error).message.slice(0, 120)}）`);
  }
  if (!locked && !log.errors.length) {
    log.notes.push("另一個流程正在跑，這次跳過");
    return log;
  }
  try {
    if (!locked) throw new Error("資料庫連不上，今天不執行");
    // 一次查詢讀完所有資料；存檔時跟這份比，沒變的不寫（省 Neon 寫入）
    const written = await readMany([...Object.values(K).filter((k) => k !== K.runs && k !== K.signals), "tip-decisions", "audit", HOLIDAY_KEY, FEST_PHOTO_KEY]);
    const load = <T>(key: string): T | null => {
      const text = written.get(key);
      if (text === undefined) return null;
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new Error(`資料格式壞掉：${key}`);
      }
    };
    const offersRaw = load<Offer[]>(K.offers);
    const queueRaw = load<QueueItem[]>(K.queue);
    const seenRaw = load<Record<string, SeenEntry>>(K.seen);
    const meta0 = load<{ discoveredOn?: string }>(K.meta);
    const official0 = load<OfficialState>(K.official);
    const branches0 = load<Record<string, Branch[]>>(K.branches);
    const history0 = load<Change[]>(K.history);
    const disc0 = load<DiscoveryState>(K.discovery);
    const chains0 = load<ChainState>(K.chains);
    const drinks0 = load<DrinkState>(K.drinks);
    const drinkBr0 = load<Record<string, Branch[]>>(K.drinkBranches);
    const menus0 = load<MenuState>(K.menus);
    const cakes0 = load<CakeState>(K.cakes);
    const market0 = load<MarketState>(K.market);
    const food0 = load<FoodDealState>(K.foodDeals);
    const foodBr0 = load<Record<string, Branch[]>>(K.foodBranches);
    const articles0 = load<ArticleState>(K.articles);
    const perkHist0 = load<PerkHistory>(K.perkHistory);
    const reports0 = load<ReportsState>(K.reports);
    const audit0 = load<AuditState>("audit"); // 對照巡查員的記號（quiet.ts 寫的，這裡只讀）
    const tipDecisions0 = load<TipDecision[]>("tip-decisions");
    const health0 = load<HealthState>(K.health);
    const health: HealthState = health0 ?? {};
    const menus = menus0 ?? {};
    const cakes = cakes0 ?? {};
    const market = market0 ?? {};
    const perkHist: PerkHistory = perkHist0 ?? {};
    const reports: ReportsState = { ...emptyReports(), ...(reports0 ?? {}) };
    const articles = { ...emptyArticles(), ...(articles0 ?? {}) };
    const festPhotos: FestPhotoState = { ...emptyFestPhotos(), ...(load<FestPhotoState>(FEST_PHOTO_KEY) ?? {}) };
    const newArticles: string[] = [];
    const drinks = { ...emptyDrinks(), ...(drinks0 ?? {}) };
    const drinkBr = drinkBr0 ?? {};
    const food: FoodDealState = { ...emptyFoodDeals(), ...(food0 ?? {}) };
    const foodBr = foodBr0 ?? {};
    const chains = { ...emptyChains(), ...(chains0 ?? {}) };
    const disc = { ...emptyDiscovery(), ...(disc0 ?? {}) };
    const offers = offersRaw?.length ? offersRaw : structuredClone(SEED_OFFERS);
    if (!offersRaw?.length) log.notes.push("資料庫是空的，先寫入種子資料");
    const queue = queueRaw ?? [];
    const seen = seenRaw ?? {};
    const meta = meta0 ?? {};
    const official = official0 ?? {};
    const branches = branches0 ?? {};
    let history = history0 ?? [];
    const today = taipeiDay();
    const changes: Change[] = [];
    // 產出追蹤：次要步驟連續 6 次執行都沒有新東西，就隔幾輪才跑 1 次；一有產出就恢復每輪跑（時間留給有產出的步驟）
    const yields = ((meta as { stepYield?: Record<string, { zeros: number; skipped: number }> }).stepYield ??= {});
    const STEP_NAME: Record<string, string> = { backfill: "回補舊文章", aiSites: "AI 推測官網", chains: "連鎖品牌", room: "包廂" };
    const SKIP = ROUND_HOURS > 2 ? 1 : 3; // 每小時一輪時隔 3 輪；一天只有幾輪時隔 1 輪
    const shouldRun = (id: string) => {
      const y = (yields[id] ??= { zeros: 0, skipped: 0 });
      if (y.zeros < 6 || y.skipped >= SKIP) {
        y.skipped = 0;
        return true;
      }
      y.skipped++;
      log.notes.push(`${STEP_NAME[id] ?? id}：最近 ${y.zeros} 次都沒有新東西，這輪先跳過（每 ${SKIP + 1} 輪試 1 次）`);
      return false;
    };
    const report = (id: string, n: number) => {
      const y = (yields[id] ??= { zeros: 0, skipped: 0 });
      y.zeros = n > 0 ? 0 : y.zeros + 1;
    };
    let roomFound = 0;
    let dirty = !offersRaw?.length; // 資料有變動、需要更新頁面
    let lastSave = Date.now();

    const touched = new Set<string>(); // 有變動的品牌頁：最後只讓這幾頁重新產生，並通知搜尋引擎
    // 保險：品牌數突然少三成以上，多半是程式或資料出錯，寧可這輪不存也不要蓋掉好資料
    const minOffers = Math.floor((offersRaw?.length ?? 0) * 0.7);
    const save = async (final = false) => {
      // 優惠內容有變的品牌記一個新版本（第一次只記下目前內容）
      for (const slug of recordPerkHistory(perkHist, offers, today)) touched.add(slug);
      for (const c of changes) if (c.type === "new" || (c.type === "update" && c.note !== "內容相同")) touched.add(c.slug);
      const seenTrimmed = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 8000));
      log.changes += changes.filter((c) => c.type !== "update" || c.note !== "內容相同").length;
      if (changes.length) history = [...changes.splice(0).reverse(), ...history].slice(0, 2000);
      if (offers.length < minOffers) throw new Error(`品牌從 ${offersRaw?.length} 個變成 ${offers.length} 個，不正常，這輪不存`);
      const now: [string, unknown][] = [
        [K.queue, queue.slice(0, 1500)],
        [K.seen, seenTrimmed],
        [K.meta, meta],
        [K.official, official],
        [K.branches, branches],
        [K.offers, offers],
        [K.history, history],
        [K.discovery, disc],
        [K.chains, chains],
        [K.drinks, drinks],
        [K.drinkBranches, drinkBr],
        [K.foodDeals, food],
        [K.foodBranches, foodBr],
        [K.menus, menus],
        [K.cakes, cakes],
        [K.market, market],
        [K.articles, articles],
        [K.perkHistory, perkHist],
        [K.reports, reports],
        [K.health, health],
        [FEST_PHOTO_KEY, festPhotos],
      ];
      const diff = now.map(([key, v]) => ({ key, text: JSON.stringify(v) })).filter((r) => written.get(r.key) !== r.text);
      await writeMany(diff);
      for (const r of diff) written.set(r.key, r.text);
      await ai.save();
      lastSave = Date.now();
      // 頁面只在整輪結束時更新一次（ISR 寫入額度有限）：品牌頁只更新有變動的；列表頁最多每 6 小時
      // 之前時間沒到略過的，這輪沒有新變動也要補（不然新資料要等到隔天才看得到）
      const owed = final && !dirty && (await listsOwed());
      if (owed) log.notes.push("補上之前略過的列表頁更新");
      if (final && (dirty || owed || touched.size || newArticles.length)) {
        await refreshPages(log, { slugs: [...touched], lists: dirty || owed, articles: newArticles }, onSaved);
        dirty = false;
      }
      if (!final) console.log(`[run] 已存檔：讀 ${log.read} 篇、AI ${ai.calls} 次、分店 ${log.branches}、座標 ${log.geocoded}`);
    };
    // 存檔間隔：GitHub 長跑由調度員照 Neon 預算決定（存得少，資料庫才睡得著）；沒指定就每 5 分鐘；Vercel 短跑（4 分鐘）每 1 分鐘，被強制中斷也不會白做
    const saveEvery = plan.saveEvery ? plan.saveEvery * 60_000 : Math.min(5 * 60_000, Math.max(60_000, timeBudgetMs / 4));
    let saving = false; // 好幾個工作者同時在跑，同一時間只存一次
    const maybeSave = async () => {
      if (saving || Date.now() - lastSave <= saveEvery) return;
      saving = true;
      try {
        await save();
      } finally {
        saving = false;
      }
    };

    // 第一次收一般優惠：清單整份重掃（不然沒變的來源不會再看標題）、最近讀過的優惠文章重讀一次（以前只留飲料）
    if (!(meta as { foodV?: number }).foodV) {
      (meta as { foodV?: number }).foodV = 1;
      Object.assign(meta, { discoveredAt: undefined, http: undefined });
      let n = 0;
      for (const [url, x] of Object.entries(seen)) {
        if (!x.result.startsWith("手搖優惠文章") || ageDays(x.at) > 10) continue;
        delete seen[url];
        queue.push({ url, title: "", source: siteName(SOURCES.find((s) => hostOf(s.url) === hostOf(url))?.name ?? hostOf(url).replace(/^www\./, "")), addedAt: today, kind: "deal" });
        n++;
      }
      if (n) log.notes.push(`開始收一般優惠：最近 ${n} 篇優惠文章重讀`);
    }

    // ① 偵察：新文章每次都掃（間隔至少 50 分鐘）；Google 新聞的網站統計一天一次
    const m0 = meta as { discoveredOn?: string; discoveredAt?: string; signalsOn?: string; http?: Validators };
    if (force || !m0.discoveredAt || Date.now() - Date.parse(m0.discoveredAt) > 50 * 60_000) {
      // 重新偵察時不帶 ETag：整份重讀
      if (force) delete m0.http;
      await discover(seen, queue, log, disc, (m0.http ??= {}));
      const unchanged = log.feeds.filter((f) => f.note === "沒變").length;
      if (unchanged) log.notes.push(`來源沒變（304，不用下載）：${unchanged} 個`);
      m0.discoveredAt = new Date().toISOString();
      if (log.feeds.every((f) => !f.ok)) log.errors.push("所有來源都讀取失敗");
    }
    if (force || (m0.signalsOn ?? m0.discoveredOn) !== today) {
      const signals = await collectSignals();
      if (signals.length) await writeJson(K.signals, { at: log.at, list: signals });
      m0.signalsOn = today;
      addCandidates(disc, signals, today);
      const removed = pruneSources(disc, today);
      if (removed.length) log.notes.push(`移除來源：${removed.join("、")}`);
    }

    const ai = await new GeminiSession().init();
    ai.deadline = started + timeBudgetMs;
    ai.gapFactor = plan.gapFactor ?? 1;
    ai.paceBoost = plan.paceBoost ?? 1;
    ai.keep = plan.keep ?? 0;
    // 今天的文章還沒寫（11 點後才寫）：中間的步驟替它留最多 5 分鐘和 Flash 額度。一天只有幾輪，錯過就要等好幾個小時
    const articleDue = new Date(started + 8 * 3600_000).getUTCHours() >= 11 && !articles.list.some((a) => a.date === today && (a.kind === "daily" || a.kind === "followup"));
    const tail = articleDue ? Math.min(300_000, timeBudgetMs / 4) : 0;
    const midLeft = () => timeLeft() - tail;
    ai.holdFlash = articleDue;
    if (plan.reasons?.length) log.notes.push(`調度員：${plan.reasons.join("；")}`);
    // ①-00 額度：每天點名一次有哪些模型、新的先考試（一天最多 4 次呼叫）
    if (runner === "github" || process.env.SCOUT === "1") log.notes.push(...(await scoutModels(ai, today, timeLeft).catch((e: Error) => [`模型點名出錯：${e.message.slice(0, 60)}`])));
    // ①-1 網友回報：👎 排進重新查證、多人說沒有就標示；App 補充先篩過，等站長確認
    try {
      const r = await processReports(ai, reports, offers, official, tipDecisions0 ?? [], today);
      for (const slug of r.touched) touched.add(slug);
      if (r.touched.length) dirty = true;
      log.notes.push(...r.notes);
    } catch (e) {
      log.errors.push(`網友回報：${(e as Error).message.slice(0, 80)}`);
    }
    const aiLeft = () => ai.remaining() > 0;
    const aiPaced = () => ai.pacedLeft() > 0; // 次要工作：照時間平均分配

    // ①-0a 蛋糕目錄（不用 AI、很快，放在補分店前面，才不會時間被用完輪不到）：每個品牌 3 天讀一次官網（品名、尺寸、價格、口味），固定規則、不用 AI
    try {
      const r = await checkCakes(cakes, today, timeLeft);
      if (r.changed) {
        dirty = true;
        log.notes.push(`蛋糕目錄：讀了 ${r.checked} 個品牌，${r.changed} 個有更新`);
      }
      if (r.failed.length) log.notes.push(`蛋糕目錄讀不到：${r.failed.map((k) => `${k}（${cakes[k]?.note ?? "?"}）`).join("、")}，先保留舊的`);
    } catch (e) {
      log.errors.push(`蛋糕目錄：${(e as Error).message.slice(0, 80)}`);
    }
    // ①-0b 超市・超商本檔優惠：讀官網的特價清單和檔期，固定規則、不用 AI
    try {
      const r = await checkMarkets(market, today, timeLeft);
      if (r.changed.length) {
        dirty = true;
        log.notes.push(`超市・超商：看了 ${r.checked} 家，${r.changed.map((k) => marketByKey(k)?.name).join("、")} 有更新${r.changed.includes("pxmart") ? `（全聯 ${market.pxmart.items?.length ?? 0} 項）` : ""}`);
      }
      // 萬家福線上購物的價格：拿來跟全聯比價，一輪讀幾類
      const p = await checkPlaza(market, today, timeLeft);
      if (p.read.length) {
        dirty = true;
        log.notes.push(`超市比價：讀了萬家福線上 ${p.read.join("、")}${p.left ? `，還有 ${p.left} 類下一輪再讀` : ""}`);
      }
      // 一天記一次價錢，才說得出「比上次便宜」「記錄以來最低」
      priceBad = priceTrouble(market, today);
      for (const b of priceBad) log.notes.push(`⚠️ 超市價格讀不到：${b.text}`);
      const moved = await logPrices(market, today);
      if (moved !== null) {
        dirty = true;
        log.notes.push(`超市價格記錄：今天有 ${moved} 項變價`);
      }
      if (p.failed.length) log.notes.push(`超市比價讀不到：${p.failed.join("、")}，先保留舊的`);
      if (r.failed.length) log.notes.push(`超市・超商讀不到：${r.failed.map((k) => `${marketByKey(k)?.name}（${market[k]?.note ?? "?"}）`).join("、")}，先保留舊的`);
    } catch (e) {
      log.errors.push(`超市・超商：${(e as Error).message.slice(0, 80)}`);
    }

    // ①-0 分店（不花 AI，放最前面：沒事時不花時間，有事也只要幾十秒，不會被後面吃時間的步驟擠掉）：行政區切錯的修正 → 地址換約略座標（一批 40 個一起查）→ 地圖資料補齊（一次查 50 個品牌）
    try {
      const fixed = fixDistricts(branches) + fixDistricts(drinkBr) + fixDistricts(foodBr);
      if (fixed) {
        dirty = true;
        log.notes.push(`分店：修正 ${fixed} 筆行政區`);
      }
      const noPos = [...Object.values(branches), ...Object.values(drinkBr), ...Object.values(foodBr)].flat().filter((b) => geocodeDue(b, today));
      for (let i = 0; i < noPos.length && i < 200 && timeLeft() > 100_000; i += 40) {
        const n = await geocodeRoads(noPos.slice(i, i + 40), today);
        log.geocoded += n;
        if (n) dirty = true;
        await sleep(2_000);
      }
    } catch (e) {
      log.errors.push(`地址換座標：${(e as Error).message.slice(0, 80)}`); // 沒記查過的日期，下一輪再試
    }
    await maybeSave();
    {
      // 還沒查過（或規則改版）的馬上查；完全沒有分店位置的每週再查；其他 30 天一次
      const age = (o: Offer) => (o.osmAt && (o.osmV ?? 1) >= OSM_V ? (Date.parse(today) - Date.parse(o.osmAt)) / 86400_000 : Infinity);
      const placed = (o: Offer) => branches[o.slug]?.some((b) => b.lat != null);
      const due = offers.filter((o) => !o.expired && age(o) >= (placed(o) ? 30 : 7)).sort((a, b) => Number(Boolean(placed(a))) - Number(Boolean(placed(b))));
      const sum = { added: 0, removed: 0, merged: 0 };
      const budget = { roads: 60 }; // 一輪最多查幾次路名（每次 1 秒）
      let failed = 0;
      for (let i = 0; i < due.length && timeLeft() > 100_000; i += OSM_BATCH) {
        const batch = due.slice(i, i + OSM_BATCH);
        try {
          const { found, asked } = await osmPlaces(batch);
          const before = batch.reduce((n, o) => n + (branches[o.slug]?.filter((b) => b.precision === "osm").length ?? 0), 0);
          const after = [...found.values()].reduce((n, l) => n + l.length, 0);
          // 結果少得不正常（地圖服務資料不完整）：不要拿來刪分店，下一輪再查
          if (before >= 30 && after < before * 0.3) throw new Error(`結果只有 ${after} 筆（原本 ${before} 筆），不採用`);
          for (const o of batch) {
            if (asked.has(o.slug)) {
              const had = JSON.stringify(branches[o.slug] ?? []);
              const r = await syncBranches(o, found.get(o.slug) ?? [], branches, today, timeLeft, budget);
              sum.added += r.added;
              sum.removed += r.removed;
              sum.merged += r.merged;
              if (JSON.stringify(branches[o.slug] ?? []) !== had) {
                touched.add(o.slug);
                dirty = true;
              }
              // 查縣市失敗：先跳過這個品牌（下一輪再補）；失敗太多個就是服務掛了，不要一直試
              if (r.error) {
                if (++failed >= 3) throw new Error(r.error);
                continue;
              }
              if (!r.complete) break; // 時間不夠：這個品牌不記日期，下一輪接著做
            }
            o.osmAt = today; // 只是查過的日期，不用更新頁面
            o.osmV = OSM_V;
          }
        } catch (e) {
          log.errors.push(`地圖補分店：${(e as Error).message.slice(0, 80)}`);
          break;
        }
        await maybeSave();
        await sleep(2_000);
      }
      log.branches += sum.added;
      if (sum.added || sum.removed || sum.merged) log.notes.push(`地圖補分店：新增 ${sum.added} 間、拿掉 ${sum.removed} 間（地圖上已經沒有或抓錯）、合併 ${sum.merged} 間重複的`);
    }

    // 手搖品牌的分店：先合併同品牌的不同寫法，再查地圖
    if (timeLeft() > 90_000) {
      try {
        if (canonDrinks(drinks, menus, drinkBr)) {
          dirty = true;
          log.notes.push("手搖品牌：合併了重複的品牌名稱");
        }
        // 沒有壽星優惠的餐廳也補分店，才能依距離找；超商超市到處都有，不用
        tidyFoodDeals(food, offers, foodBr, today);
        const f = await drinkBranches(food, foodBr, today, timeLeft, (k) => (isShop(food.brands[k].cat) ? null : (food.brands[k].cat as Category)));
        if (f) {
          dirty = true;
          log.notes.push(`一般優惠的餐廳：從 OpenStreetMap 補了 ${f} 間分店`);
        }
        const s = await marketBranches(market, foodBr, [...food.deals, ...drinks.deals], today, timeLeft);
        if (s) {
          dirty = true;
          log.notes.push(`超市：從 OpenStreetMap 補了 ${s} 間分店`);
        }
        const n = await drinkBranches(drinks, drinkBr, today, timeLeft);
        if (n) {
          dirty = true;
          log.notes.push(`手搖品牌：從 OpenStreetMap 補了 ${n} 間分店`);
        }
      } catch (e) {
        log.errors.push(`手搖分店：${(e as Error).message.slice(0, 80)}`);
      }
      await maybeSave();
    }

    // ①-2 審核新來源候選（每次最多 2 個；用 Decision 2）
    if (timeLeft() > 120_000 && Object.keys(disc.candidates).length) {
      const added = await reviewCandidates(ai, disc, today, timeLeft);
      if (added.length) log.notes.push(`新增來源：${added.join("、")}（下一輪開始讀）`);
    }
    let aiFails = 0;
    const aiBroken = () => aiFails >= 4;

    // ①-3 回補：先試各網站的站內搜尋／標籤頁，再翻頁找舊的壽星文章（不花 AI）
    if (timeLeft() > 240_000) {
      const seeded = await seedTagPages(disc, today, timeLeft);
      if (seeded) log.notes.push(`找到 ${seeded} 個站內搜尋／標籤頁`);
    }
    if (timeLeft() > 180_000 && shouldRun("backfill")) {
      const known = new Set(queue.map((q) => q.url));
      const bf = await backfillFromTags(
        disc,
        (u) => Boolean(seen[u]) || known.has(u),
        (it) => {
          queue.push({ ...it, addedAt: today, via: it.kind === "room" ? "包廂標籤頁" : it.kind === "deal" ? "手搖優惠標籤頁" : "標籤頁" });
          known.add(it.url);
        },
        today,
        timeLeft,
        plan.backfillPages ?? 60,
      );
      if (bf.added) log.notes.push(`回補：翻了 ${bf.pages} 頁標籤頁，找到 ${bf.added} 篇舊文章`);
      if (bf.pages) report("backfill", bf.added);
      log.discovered += bf.added;
    }

    // ①-4 來源日期校正（只做一次，不花 AI）：排在讀文章前面，要重讀的這輪就讀
    const dateFix = ((meta as { dateFix?: DateFix }).dateFix ??= { v: 0 });
    if (dateFix.v < DATE_FIX_V || !dateFix.done) {
      if (dateFix.v < DATE_FIX_V) Object.assign(dateFix, { v: DATE_FIX_V, done: undefined, seen: undefined });
      if (timeLeft() > 100_000) {
        const r = await repairDates(dateFix, offers, (u) => seen[u]?.at, official, today, timeLeft);
        if (r.fixed) {
          dirty = true;
          log.notes.push(`來源日期校正：看了 ${r.checked} 篇，修正 ${r.fixed} 個品牌`);
        }
      }
    }
    // ①-5 舊資料的期限對照原文（每家只查一次，用 Decision 2）：排在讀文章前面，文章多的時候才不會一直輪不到
    {
      const r = await recheckUntil(ai, offers, timeLeft);
      for (const o of r.removed) {
        touched.add(o.slug);
        changes.push({ at: today, type: "update", slug: o.slug, brand: o.brand, url: o.sources[0]?.url ?? "", note: "期限不是這個優惠的，拿掉" });
      }
      if (r.checked) {
        dirty = true;
        log.notes.push(`期限對照原文：看了 ${r.checked} 家，拿掉 ${r.removed.length} 個錯的${r.removed.length ? `（${r.removed.map((o) => o.brand).join("、")}）` : ""}`);
      }
    }

    // ①-6 一次補齊的資料包（人工整理、對過原文；每個版本只併一次，不花 AI）
    if ((meta as { pack?: string }).pack !== PACK_V) {
      const r = applyOfferPack((await import("../../data/backfill/offers.json")).default as unknown as OfferPack, offers, { branches, official, perkHist, links: [...Object.values(drinks.brands), ...Object.values(food.brands), ...Object.values(chains.items)] }, today);
      (meta as { pack?: string }).pack = PACK_V;
      changes.push(...r.changes);
      for (const c of r.changes) touched.add(c.slug);
      const d = applyDealPack((await import("../../data/backfill/deals.json")).default as unknown as DealPack, drinks, food, offers, today);
      for (const slug of d.slugs) touched.add(slug);
      const m = applyMenuPack((await import("../../data/backfill/menus.json")).default as unknown as MenuPack, drinks, menus, today);
      dirty = true;
      log.notes.push(`資料包 ${PACK_V}：一般優惠 餐廳 ${d.food} 則、飲料 ${d.drinks} 則；菜單價錢 ${m.length} 個品牌`);
      log.notes.push(`資料包 ${PACK_V}：新增 ${r.changes.filter((c) => c.type === "new").length} 個品牌、更新 ${r.changes.filter((c) => c.type === "update").length} 個${r.merged.length ? `，合併重複 ${r.merged.join("、")}` : ""}`);
    }

    const fixes = meta as { droppedFix?: true };
    if (!fixes.droppedFix) {
      const n = requeueDropped(seen, queue, today);
      fixes.droppedFix = true;
      if (n) log.notes.push(`複審規則改版：${n} 篇以前有丟掉品牌的文章重讀`);
    }
    const again = queueRewrites(offers, queue, today);
    if (again) log.notes.push(`內容來自舊文章的品牌：排了 ${again} 篇正確的文章重讀`);

    // 放假日：程式帶一份，缺新年度時每月檢查一次（不花 AI）；抓不到就用現有的
    const calendar0 = load<HolidayState>(HOLIDAY_KEY);
    const holidays: Holidays = { ...BUILTIN_HOLIDAYS, ...calendar0?.years };
    const lack = missingYear(BUILTIN_HOLIDAYS, calendar0, today);
    if (lack) {
      const got = await fetchCalendar(lack).catch(() => undefined);
      if (got) holidays[lack] = got;
      await writeJson(HOLIDAY_KEY, { years: { ...calendar0?.years, ...(got && { [lack]: got }) }, at: today } satisfies HolidayState).catch(() => {});
      if (got) log.notes.push(`節慶日曆：收到 ${lack} 年的放假日`);
    }

    // ② 讀文章（新的先讀）
    queue.sort(readFirst(today, openWords(holidays, today)));
    const retryLater: QueueItem[] = []; // AI 暫時失敗的文章，這輪結束放回清單
    const readOne = async (item: QueueItem) => {
      let result = "";
      let found = 0;
      try {
        if (!(await allowedByRobots(item.url))) throw new Error("robots.txt 不允許");
        const page = await getText(item.url);
        if (page.status !== 200) throw new Error(`HTTP ${page.status}`);
        const { text, title } = htmlToText(page.text);
        if (isListing(page.finalUrl)) throw new Error("是搜尋或標籤頁，不是文章");
        const { day, undated } = articleDay(item.date, page.text, text, page.finalUrl, today);
        if (ageDays(day) > MAX_AGE_DAYS) throw new Error("文章太舊");
        if (text.length < 300) throw new Error("內文太短（可能需要 JavaScript 才看得到）");

        // 餐飲優惠文章（不限壽星）：飲料進手搖頁，餐廳進「沒有壽星」頁；也寫到壽星優惠的接著往下整理
        let dealNote = "";
        const readDeals = async (): Promise<boolean> => {
          const r = await extractDeals(ai, { title: title || item.title, text, date: day });
          if (!r.data) return false;
          const srcInfo = { title: title || item.title, url: page.finalUrl, date: day, site: hostOf(page.finalUrl) };
          const c = await checkDeals(ai, r.data.items, text, day, today);
          const { drinks: forDrinks, food: forFood } = splitDeals(c.kept);
          const n = mergeDeals(drinks, forDrinks, srcInfo, text, today);
          const nn = mergeNews(drinks, r.data.news, srcInfo, text, today);
          const m = mergeFoodDeals(food, forFood, srcInfo, today);
          for (const slug of linkFood(food, offers, m.keys)) touched.add(slug); // 品牌頁也列一般優惠
          if (n) for (const e of forDrinks) {
            const slug = drinks.brands[findBrand(drinks, e.brand) ?? ""]?.slug;
            if (slug) touched.add(slug);
          }
          if (n || nn || m.n) dirty = true;
          dealNote = `一般優惠：餐廳 ${m.n} 則、飲料 ${n} 則；新品 ${nn} 則`;
          if (n || nn || m.n) log.notes.push(`${item.source}：${dealNote}`);
          if (c.dropped.length) log.notes.push(`${item.source}：一般優惠查核刪掉 ${c.dropped.length} 則（${c.dropped.slice(0, 2).join("；")}）`);
          return true;
        };
        if (item.kind === "deal") {
          if (undated) throw new Error("沒寫日期，不知道優惠還在不在");
          if (ageDays(day) > DEAL_MAX_AGE_DAYS) throw new Error("優惠文章太舊");
          if (!(await readDeals())) {
            aiFails++;
            retryLater.push(item);
            return;
          }
          aiFails = 0;
          if (!hasBirthdayToo(title || item.title, text)) {
            seen[item.url] = { at: today, result: dealNote, offers: 0 };
            log.read++;
            return;
          }
        }

        // 包廂、聚餐文章：只替已收錄的品牌補包廂資訊（品牌名稱和「包廂」要在原文裡靠得很近）
        if (item.kind === "room") {
          const r = await extractRooms(ai, { title: title || item.title, text });
          if (!r.data) {
            aiFails++;
            retryLater.push(item);
            return;
          }
          aiFails = 0;
          let n = 0;
          for (const e of r.data.items) {
            const o = findSame(offers, { brand: e.brand });
            if (!o || o.party?.room) continue;
            const core = e.brand.replace(/\s+/g, "").slice(0, 4);
            const near = [...text.matchAll(new RegExp(core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].some((m) => /包廂/.test(text.slice(Math.max(0, (m.index ?? 0) - 250), (m.index ?? 0) + 250)));
            if (!near) continue;
            o.party = { ...o.party, room: e.room, ...(e.roomPeople && text.includes(e.roomPeople.replace(/\s/g, "").slice(0, 2)) && { roomPeople: e.roomPeople.slice(0, 30) }), ...(e.roomMinSpend && { roomMinSpend: e.roomMinSpend.slice(0, 40) }) };
            // 包廂來源另外記，不算進壽星優惠的來源（不影響「幾個來源」可信度）
            o.party.roomSrc = page.finalUrl;
            touched.add(o.slug);
            dirty = true;
            n++;
          }
          seen[item.url] = { at: today, result: `包廂文章：補了 ${n} 個品牌`, offers: 0 };
          if (n) log.notes.push(`${item.source}：從包廂文章補了 ${n} 個品牌的包廂資訊`);
          log.read++;
          return;
        }

        // 記下文章裡的「#壽星優惠」標籤頁，之後定期翻頁回補舊文章
        collectTagPages(disc, page.text, page.finalUrl, item.source, today);
        // 順著同網站的「相關文章」連結找更多壽星文章（回補舊文章）
        const host = new URL(page.finalUrl).hostname;
        const inQueue = new Set(queue.map((q) => q.url));
        let added = 0;
        for (const l of linksOf(page.text, page.finalUrl)) {
          if (added >= 30) break;
          if (new URL(l.href).hostname !== host || !isBirthdayTitle(l.text) || seen[l.href] || inQueue.has(l.href) || l.href === page.finalUrl || isListing(l.href)) continue;
          queue.push({ url: l.href, title: l.text, source: item.source, sid: item.sid, addedAt: today, via: item.url });
          inQueue.add(l.href);
          added++;
        }

        // Gemini Decision 2 先篩：明顯不是在講壽星優惠的文章，不浪費 Flash Lite
        const relevant = await ai.yes(`標題：${title || item.title}\n${text.slice(0, 12_000)}`, ARTICLE_QUESTION);
        if (relevant !== null && relevant < 0.12) {
          result = `略過：判斷不是壽星優惠文章（${relevant.toFixed(2)}）`;
        } else {
          const r = await extractOffers(ai, { title: title || item.title, text, date: undated ? "網頁沒寫" : day });
          if (!r.data) {
            aiFails++;
            log.errors.push(`AI：${r.error}`);
            retryLater.push(item); // 留到下次再試
            return;
          }
          aiFails = 0;
          if (!r.data.taiwan) {
            result = "非台灣";
          } else {
            // 漏網複查：文章有寫、AI 沒列的已知品牌，只問那幾個（一篇最多一次）
            const miss = missedBrands(offers, r.data.offers, text).slice(0, 25);
            if (miss.length && aiPaced() && timeLeft() > 90_000) {
              const r2 = await extractOffers(ai, { title: title || item.title, text, date: undated ? "網頁沒寫" : day }, { only: miss });
              const asked = offers.filter((o) => miss.includes(o.brand));
              const more = (r2.data?.offers ?? []).filter((e) => findSame(asked, e)); // 只收有問到的
              r.data.offers.push(...more);
              if (more.length) log.notes.push(`${item.source}：漏網複查補回 ${more.length} 個品牌（${more.slice(0, 4).map((e) => e.brand).join("、")}）`);
            }
            const ok = [];
            const dropped: string[] = [];
            for (const e of r.data.offers) {
              const g = guardOffer(e, text, page.text);
              dropped.push(...g.dropped);
              if (g.offer) ok.push(g.offer);
            }
            // 審核員：Decision 2 對照原文再確認一次
            const rv = await reviewOffers(ai, ok, text);
            dropped.push(...rv.dropped);
            const source: Source = { title: `${item.source}〈${(title || item.title).slice(0, 40)}〉`, url: page.finalUrl, date: day, type: "media", site: host, ...(undated && { undated }) };
            const c = mergeOffers(offers, rv.kept, source, today);
            if (item.sid) recordStat(disc, item.sid, today, { offers: rv.kept.length });
            changes.push(...c);
            if (c.length) dirty = true;
            found = rv.kept.length;
            log.offersFound += found;
            result = `收錄 ${found}／AI 找到 ${r.data.offers.length}${added ? `，延伸 ${added} 篇` : ""}`;
            if (dropped.length) log.notes.push(`${item.source}：查核刪掉 ${dropped.length} 項（${dropped.slice(0, 2).join("；")}）`);
          }
          // 壽星文章也在講一般優惠（「週年慶買一送一，壽星再送」）：順便收，額度緊的時候先跳過
          if (!dealNote && !undated && ageDays(day) <= DEAL_MAX_AGE_DAYS && isFoodDealTitle((title || item.title).replace(/壽星優惠|生日優惠/g, "")) && aiPaced() && timeLeft() > 60_000) await readDeals();
        }
        if (dealNote) result = `${result}｜${dealNote}`;
      } catch (e) {
        result = `略過：${(e as Error).message.slice(0, 80)}`;
      }
      seen[item.url] = { at: today, result, offers: found };
      log.read++;
    };
    // 同時讀 4 篇（4 個 Flash Lite 模型分攤；同一個網站不會同時讀兩篇）
    // 後面還有判斷門檻、葷素、找官網等步驟：留三分之一的時間（最多 5 分鐘），沒讀完的下一輪再讀
    const reserve = Math.max(60_000, Math.min(timeBudgetMs / 3, 300_000)) + tail;
    const busyHosts = new Set<string>();
    await pool(READ_WORKERS, async () => {
      while (queue.length && timeLeft() > reserve && aiLeft() && !aiBroken()) {
        const i = queue.findIndex((q) => !busyHosts.has(hostOf(q.url)));
        if (i < 0) {
          await sleep(500);
          continue;
        }
        const [item] = queue.splice(i, 1);
        const h = hostOf(item.url);
        busyHosts.add(h);
        try {
          await readOne(item);
        } finally {
          busyHosts.delete(h);
        }
        await maybeSave();
      }
    });
    queue.push(...retryLater);

    // ③ 重新分類（類別變多了，舊資料重分一次）
    while (timeLeft() > 60_000 && aiPaced() && !aiBroken()) {
      const batch = offers.filter((o) => (o.catV ?? 0) < 2).slice(0, 30);
      if (!batch.length) break;
      const r = await classifyOffers(ai, batch.map((o) => ({ slug: o.slug, brand: o.brand, group: o.group, perks: o.perks.map((p) => p.text).join("／").slice(0, 60) })));
      if (!r.data) {
        aiFails++;
        continue;
      }
      for (const it of r.data.items) {
        const o = batch.find((x) => x.slug === it.slug);
        if (o) {
          o.category = it.category;
          o.catV = 2;
          log.classified++;
        }
      }
      for (const o of batch) o.catV = 2; // 沒回傳的也不要一直重試
      dirty = true;
    }

    // ③-2 期間天數（舊資料用文字規則補，不花 AI）
    for (const o of offers) {
      if ((o.periodV ?? 0) >= 1) continue;
      const before = JSON.stringify(o.perks);
      o.perks = o.perks.map((p) => fixPeriod(p, o.conditions));
      o.periodV = 1;
      if (JSON.stringify(o.perks) !== before) dirty = true;
    }

    // ③-3 葷素判斷（Gemini Decision 2，免費額度另計）：純素品牌要信心很高才標；「有素食選項」要資料裡真的寫了素
    for (const o of offers) {
      if (timeLeft() < 60_000) break;
      if ((o.dietV ?? 0) >= 1 || !isFood(o)) continue;
      const info = [o.brand, o.group, CATEGORIES[o.category]?.label, ...o.perks.map((p) => p.text), ...o.conditions, ...(o.details ?? []).map((d) => `${d.k}：${d.v}`)].filter(Boolean).join("\n");
      const a = await ai.decide(info, {
        veg: { type: "noul", instructions: `「${o.brand}」是台灣的素食（全素、蛋奶素或蔬食）餐廳品牌嗎？一般餐廳只是有素食餐點不算。` },
        option: { type: "noul", instructions: "上面的資料有寫到可以點素食餐點、素食鍋底或素食套餐嗎？" },
      });
      if (!a) break; // 判斷服務暫時不能用，下次再做
      const veg = a.veg?.noul ?? 0;
      const option = a.option?.noul ?? 0;
      const d = veg >= 0.9 ? "veg" : option >= 0.8 && /素|蔬食/.test(info) ? "veg-option" : undefined;
      if (d && d !== o.diet) {
        o.diet = d;
        dirty = true;
        log.notes.push(`${o.brand}：標成${d === "veg" ? "純素／蔬食" : "有素食選項"}`);
      }
      o.dietV = 1;
      await maybeSave();
    }

    // ③-3b 品管（Decision 2，免費額度另計）：門檻（規則和 AI 不一致就再確認一次）、重複品牌合併
    if (await judgeReqs(ai, offers, timeLeft, maybeSave, 60)) dirty = true; // 品牌頁不顯示門檻，只更新列表頁
    if (timeLeft() > 60_000) {
      const r = await mergeDuplicates(ai, offers, (health.dups ??= {}), { branches, official, perkHist, links: [...Object.values(drinks.brands), ...Object.values(food.brands), ...Object.values(chains.items)] }, today, timeLeft);
      for (const { keep, drop } of r.merged) {
        log.notes.push(`重複品牌：「${drop.brand}」併入「${keep.brand}」`);
        changes.push({ at: today, type: "source", slug: keep.slug, brand: keep.brand, url: keep.sources[0]?.url ?? "", note: `合併重複品牌「${drop.brand}」` });
        touched.add(keep.slug);
        touched.add(drop.slug);
        dirty = true;
      }
    }

    // ③-4 類型（火鍋的個人鍋／共鍋等，給「幫我選」用）：Flash Lite 一次 25 個品牌
    while (timeLeft() > 60_000 && aiPaced() && !aiBroken()) {
      const batch = offers.filter((o) => (o.styleV ?? 0) < styleVersion(o.category) && STYLES[o.category]).slice(0, 25);
      if (!batch.length) break;
      const r = await classifyStyles(ai, batch.map((o) => ({ slug: o.slug, brand: o.brand, category: o.category, text: [o.group, ...o.perks.map((p) => p.text), ...(o.details ?? []).map((d) => d.v)].filter(Boolean).join("／").slice(0, 120) })));
      if (!r.data) {
        aiFails++;
        continue;
      }
      for (const it of r.data.items) {
        const o = batch.find((x) => x.slug === it.slug);
        const allowed = o && STYLES[o.category];
        if (!o || !allowed) continue;
        const styles = [...new Set(it.styles.filter((s) => allowed.includes(s)))].slice(0, o.category === "drinks" ? 5 : 3);
        if (styles.length) o.styles = styles;
        else if (o.category === "drinks") delete o.styles; // 舊的分類（手搖茶飲／果汁）不再適用
      }
      for (const o of batch) o.styleV = styleVersion(o.category);
      dirty = true;
      await maybeSave();
    }

    // ④ 找官網：維基數據批次 → 文章連結 → 維基數據模糊搜尋（都不花 AI）→ Gemini 推測（花 AI）；每個都實際打開驗證
    if (timeLeft() > 60_000) {
      const m = meta as { siteScan?: Record<string, string> };
      m.siteScan ??= {};
      const articles = Object.entries(seen)
        .filter(([, v]) => (v.offers ?? 0) > 0)
        .sort((a, b) => b[1].at.localeCompare(a[1].at))
        .map(([u]) => u);
      // 網址一看就是別國的（.gh、/en-us/…）：拿掉重找
      for (const o of offers) {
        if (!o.website || !isAbroad(o.website, "")) continue;
        log.notes.push(`官網配錯：${o.brand} → ${o.website}，拿掉重找`);
        delete o.website;
        delete o.join;
        touched.add(o.slug);
        dirty = true;
      }
      const steps: [string, () => Promise<number>][] = [
        [
          "維基數據",
          async () => {
            const had = new Set(offers.filter((o) => o.website));
            await findWebsites(offers, official, today);
            // 維基數據常對到同名的外國網站（瓦城 → 迦納的市政府）：打開確認是台灣的、頁面上有品牌名才收
            let n = 0;
            for (const o of offers) {
              if (!o.website || had.has(o)) continue;
              const ok = timeLeft() > 60_000 ? await verifySite(o, o.website).catch(() => null) : null;
              if (ok) n++;
              if (ok) o.website = ok;
              else delete o.website;
            }
            return n;
          },
        ],
        ["文章連結", () => sitesFromArticles(ai, offers, articles, m.siteScan!, today, timeLeft)],
        ["維基搜尋", () => sitesFromWikiSearch(ai, offers, official, today, timeLeft)],
        [
          "AI 推測",
          async () => {
            if (!shouldRun("aiSites")) return 0;
            let n = 0;
            let asked = false;
            while (timeLeft() > 90_000 && aiPaced() && !aiBroken()) {
              const r = await sitesFromAi(ai, offers, official, today, timeLeft);
              if (r.failed) aiFails++;
              else aiFails = 0;
              n += r.found;
              if (!r.tried) break; // 全部問過了（60 天內不再問）
              asked = true;
            }
            if (asked) report("aiSites", n);
            return n;
          },
        ],
      ];
      const got: string[] = [];
      for (const [name, fn] of steps) {
        if (timeLeft() < 60_000) break;
        const n = await fn().catch((e) => (log.errors.push(`找官網（${name}）：${(e as Error).message.slice(0, 80)}`), 0));
        if (n) got.push(`${name} ${n}`);
        log.websites += n;
        await maybeSave();
      }
      if (log.websites) {
        dirty = true;
        log.notes.push(`找到官網：${got.join("、")}`);
      }
      // 掃過的文章紀錄只留最近 5000 篇
      m.siteScan = Object.fromEntries(Object.entries(m.siteScan).slice(-5000));
    }

    // ④-1 Search Console（每週）：曝光多點擊少的品牌頁排進重新查證；有人在搜、網站沒有的品牌放進連鎖品牌清單
    if (timeLeft() > 150_000) {
      try {
        const prev = await readJson<GscState>("gsc");
        const r = await runGsc(prev, offers, official, today, process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "");
        if (r.state && r.state !== prev) await writeJson("gsc", r.state);
        if (r.note) log.notes.push(r.note);
        const n = addSearchedBrands(chains, offers, r.wanted);
        if (n) log.notes.push(`Search Console：${n} 個有人在搜的新品牌，排進連鎖品牌清單`);
      } catch (e) {
        log.errors.push(`Search Console：${(e as Error).message.slice(0, 80)}`);
      }
    }

    // ④-1b 「幫我找這家」：使用者搜尋不到、請網站找的店（一輪最多 6 家，先登記的先查）
    if (midLeft() > 180_000) {
      try {
        const asks = await listAsks(6, "wait");
        if (asks.length) {
          const r = await processAsks(ai, asks, offers, chains, official, today, () => midLeft() - 60_000, () => aiPaced() && !aiBroken());
          aiFails += r.aiFailed;
          if (r.changes.length) {
            changes.push(...r.changes);
            dirty = true;
            for (const c of r.changes) touched.add(c.slug);
            await save(); // 品牌先存好，再告訴使用者「找到了」
          }
          for (const d of r.done) await finishAsk(d.key, { ...d, done_on: today });
          log.notes.push(`幫我找這家：${asks.length} 家在等，查完 ${r.done.length} 家${r.added.length ? `，新增 ${r.added.join("、")}` : ""}`);
        }
        await pruneAsks(today);
      } catch (e) {
        log.errors.push(`幫我找這家：${(e as Error).message.slice(0, 80)}`);
      }
    }

    // ④-2 連鎖品牌清單 → 官網壽星頁：補沒有媒體寫過的品牌（清單每週更新；每輪最多讀 CHAIN_MAX 個官網）
    if (midLeft() > 150_000 && shouldRun("chains")) {
      try {
        const note = await refreshChainList(chains, offers, today);
        if (note) log.notes.push(note);
        while (midLeft() > 120_000 && aiPaced() && !aiBroken()) {
          const r = await classifyChains(ai, chains);
          if (r.failed) aiFails++;
          if (!r.done || r.failed) break;
        }
        if (midLeft() > 150_000) {
          const n = await findChainSites(ai, chains, today, midLeft, aiPaced() && !aiBroken());
          if (n) log.notes.push(`連鎖品牌：找到 ${n} 個官網`);
        }
        const r = await checkChains(ai, offers, chains, official, today, midLeft, plan.chainMax ?? CHAIN_MAX, () => aiPaced() && !aiBroken());
        aiFails += r.aiFailed;
        if (r.changes.length) {
          changes.push(...r.changes);
          dirty = true;
          for (const c of r.changes) touched.add(c.slug);
        }
        if (r.checked) log.notes.push(`連鎖品牌：讀了 ${r.checked} 個官網${r.added.length ? `，新增 ${r.added.join("、")}` : "，這輪沒有新的壽星優惠"}`);
        if (r.checked) report("chains", r.added.length);
      } catch (e) {
        log.errors.push(`連鎖品牌：${(e as Error).message.slice(0, 80)}`);
      }
      await maybeSave();
    }

    // ⑤ 讀官網：壽星頁＋門市頁（依 crawlPlan：待查證 → 快到期 → 已過期追蹤 → 每月例行確認）
    const due = offers
      .filter((o) => o.website)
      .map((o) => ({ o, plan: crawlPlan(o, official[o.slug], today) }))
      .filter((x) => x.plan.due)
      .sort((a, b) => a.plan.priority - b.plan.priority || (official[a.o.slug]?.crawlAt ?? "").localeCompare(official[b.o.slug]?.crawlAt ?? ""))
      .map((x) => x.o);
    let verified = 0;
    const dueQ = [...due];
    // 同時讀 3 個品牌的官網（不同網站）
    await pool(VERIFY_WORKERS, async () => {
    while (dueQ.length) {
      if (midLeft() < 90_000 || !aiPaced() || aiBroken() || verified++ >= (plan.verifyMax ?? 20)) break;
      const o = dueQ.shift()!;
      try {
        const r = await crawlOfficial(ai, o, offers, official, branches, today, timeLeft);
        changes.push(...r.changes);
        if (r.changes.length || r.branches) dirty = true;
        if (r.branches) touched.add(o.slug);
        log.branches += r.branches;
        log.officialCrawled++;
        if (r.aiFailed) {
          aiFails++;
          log.errors.push(`官網 ${o.brand}：${r.note}`);
        } else aiFails = 0;
      } catch (e) {
        official[o.slug] = { ...official[o.slug], crawlAt: today, note: `錯誤：${(e as Error).message.slice(0, 60)}` };
      }
      await maybeSave();
    }
    });

    // ⑤-2 包廂：官網首頁和「包廂／訂位／宴會」頁有寫到包廂，才請 Decision 2 判斷（每 180 天查一次，每輪最多 5 個；一直查不到就降頻）
    const roomRun = shouldRun("room");
    let roomTried = 0;
    for (const o of offers) {
      if (!roomRun || midLeft() < 90_000 || roomTried >= 5) break;
      if (!o.website || !isFood(o) || o.party?.room) continue;
      if (o.roomAt && Date.parse(today) - Date.parse(o.roomAt) < 180 * 86400_000) continue;
      roomTried++;
      o.roomAt = today; // 只是查過的日期，不用更新頁面
      try {
        if (!(await allowedByRobots(o.website))) continue;
        const home = await getText(o.website);
        if (home.status !== 200) continue;
        const pages = [home];
        const links = linksOf(home.text, home.finalUrl).filter((l) => /包廂|訂位|宴會|聚餐|空間|環境|場地/.test(l.text) && new URL(l.href).hostname === new URL(home.finalUrl).hostname).slice(0, 2);
        // 門市頁常寫哪幾間有包廂；壽星頁有時寫「包廂另計」
        const known = [official[o.slug]?.storesUrl, official[o.slug]?.birthdayUrl].filter((u): u is string => Boolean(u) && !links.some((l) => l.href === u));
        for (const href of [...links.map((l) => l.href), ...known]) {
          if (!(await allowedByRobots(href))) continue;
          const p = await getText(href).catch(() => null);
          if (p?.status === 200) pages.push(p);
          await sleep(1_000);
        }
        const text = pages.map((p) => htmlToText(p.text).text).join("\n");
        const bits = [...text.matchAll(/.{0,120}包廂.{0,120}/g)].map((m) => m[0]).slice(0, 8);
        if (!bits.length) continue;
        const a = await ai.decide(bits.join("\n"), {
          room: {
            type: "choice",
            instructions: `依上面「${o.brand}」官網的文字，這個品牌的餐廳有沒有包廂？`,
            criteria: { yes: "全部或大多數分店都有包廂", some: "只有部分分店有包廂", no: "明確寫沒有包廂", unknown: "看不出來，或只是提到包廂但沒說哪裡有" },
          },
        });
        const probs = a?.room?.probabilities ?? {};
        const best = Object.entries(probs).sort((x, y) => y[1] - x[1])[0];
        const label = { yes: "有包廂", some: "部分分店有包廂", no: "沒有包廂" } as const;
        if (best && best[1] >= 0.7 && best[0] in label) {
          const room = best[0] as keyof typeof label;
          o.party = { ...o.party, room, roomSrc: o.website };
          log.notes.push(`${o.brand}：官網寫到包廂 → ${label[room]}`);
          touched.add(o.slug);
          dirty = true;
          roomFound++;
        }
      } catch {}
      await maybeSave();
    }

    if (roomTried) report("room", roomFound);

    // ⑨ 健檢（不花 AI）：每輪檢查資料（座標在台灣外就清掉重算、重複品牌、分店名對不起來）、入會連結覆蓋率；
    //    每週檢查官網壽星頁與入會連結還打不打得開（被擋不算壞；404 連續 2 週、連不上連續 3 週才處理）
    try {
      health.audit = auditData(offers, [branches, drinkBr, foodBr], today);
      if (health.audit.fixedCoords) log.notes.push(`健檢：${health.audit.fixedCoords} 個分店座標在台灣外，已清掉等重新換算`);
      health.join = joinCoverage(offers, (o) => Boolean(reqOf(o)?.member), today);
      const weekOld = !health.linkAt || (Date.parse(today) - Date.parse(health.linkAt)) / 86400_000 >= 7;
      if (weekOld && midLeft() > 150_000) {
        const r = await checkLinks(offers, official, health, today, () => timeLeft() - 90_000);
        log.notes.push(`連結檢查：${r.checked} 個${r.actions.length ? `，處理 ${r.actions.length} 個壞連結` : ""}`);
        if (r.actions.length) dirty = true;
      }
    } catch (e) {
      log.errors.push(`健檢：${(e as Error).message.slice(0, 120)}`);
    }

    // ⑧ 寫文章：每天 1 篇（今天最值得寫的新品／新優惠／跟進）＋固定專題（週一、月初、月底），寫稿用 Flash
    if (timeLeft() > 200_000 && aiLeft() && !aiBroken()) {
      try {
        const hour = new Date(Date.now() + 8 * 3600_000).getUTCHours();
        const page = pageBook(today);
        const verify: Verify = async (a) => {
          if (timeLeft() < 180_000) return undefined; // 時間不夠：先不發，等安靜時段驗完再上
          const pages = (await Promise.all(a.sources.map((s) => page(s.url)))).filter((p) => p !== null);
          return verifyArticle(ai, a, pages, ownFacts(a, { offers, menus }), today, a.sources.length - pages.length);
        };
        const write = () => writeArticles(ai, { drinks, offers, menus, food, holidays, state: articles, today, hour, timeLeft, audit: audit0, verify });
        let r = await write();
        if (r.note) log.notes.push(r.note);
        // 這個題目沒寫成：時間夠就換下一個題目再試一次，不用等下一輪
        if (r.note && !r.wrote && !("edited" in r) && timeLeft() > 420_000 && aiLeft() && !aiBroken()) {
          r = await write();
          if (r.note) log.notes.push(r.note);
        }
        ai.holdFlash = false;
        if (r.wrote && !r.wrote.hold) newArticles.push(r.wrote.slug);
        if ("edited" in r && r.edited) newArticles.push(r.edited);
        // 活動照片：官網撤下的拿掉、還沒有照片的再找一次
        const p = await photoRound(ai, articles, today, { drinks, offers, timeLeft }, hasPhoto);
        log.notes.push(...p.notes);
        newArticles.push(...p.changed.filter((x) => !newArticles.includes(x)));
      } catch (e) {
        log.errors.push(`寫文章：${(e as Error).message.slice(0, 80)}`);
      }
    }

    // ⑥-2 節慶專區配圖：有專區開著才做；一輪最多找 2 個品牌的官網
    if (timeLeft() > 200_000 && aiLeft() && !aiBroken()) {
      try {
        const r = await festivalPhotoRound(ai, festPhotos, today, { ...festivalData({ drinks, food, market, offers }, today), holidays, packed: FEST_PHOTOS as FestPhotos, timeLeft });
        if (r.changed) dirty = true;
        log.notes.push(...r.notes);
      } catch (e) {
        log.errors.push(`節慶照片：${(e as Error).message.slice(0, 80)}`);
      }
    }

    // ⑦ 手搖分頁（不限壽星）：品牌清單、哪些連鎖是飲料、口味、分店；過期優惠移除
    try {
      const gone = expireDeals(drinks, today) + tidyFoodDeals(food, offers, foodBr, today);
      if (gone) dirty = true;
      while (timeLeft() > 90_000 && aiPaced() && !aiBroken()) {
        const r = await judgeDrinkChains(ai, drinks, chains);
        if (r.failed) aiFails++;
        if (r.done || r.failed) break;
      }
      refreshDrinkBrands(drinks, chains, offers, today);
      // 同品牌不同寫法（85℃／85度C、7-11／7-ELEVEN）合併成一個
      if (canonDrinks(drinks, menus, drinkBr)) {
        dirty = true;
        log.notes.push("手搖品牌：合併了重複的品牌名稱");
      }
      while (timeLeft() > 90_000 && aiPaced() && !aiBroken()) {
        const todo = stylesTodo(drinks);
        if (!todo.length) break;
        const r = await classifyStyles(ai, todo);
        if (!r.data) {
          aiFails++;
          break;
        }
        applyStyles(drinks, r.data.items, todo.map((t) => t.slug));
        dirty = true;
      }
      // ⑦-2 菜單價錢：每個手搖品牌每天輕量檢查一次（菜單沒換就不下載、不花 AI），分北中南
      if (timeLeft() > 180_000) {
        const r = await checkMenus(ai, drinks, menus, today, timeLeft, plan.menuMax ?? MENU_MAX, () => aiPaced() && !aiBroken());
        aiFails += r.failed;
        if (r.changed) {
          dirty = true;
          log.notes.push(`菜單價錢：檢查 ${r.checked} 個品牌，${r.changed} 個菜單有更新（讀了 ${r.read} 份）`);
        }
      }
    } catch (e) {
      log.errors.push(`手搖：${(e as Error).message.slice(0, 80)}`);
    }
    await maybeSave();

    log.queueLeft = queue.length;
    log.aiCalls = ai.calls;
    if (!aiLeft()) log.notes.push(`今天的 AI 額度（${ai.calls} 次）用完了`);
    else if (!aiPaced()) log.notes.push("這個小時的次要工作份量用完了，下一輪繼續");
    if (aiBroken()) log.notes.push("AI 連續失敗，先停，下次再試");
    // 到期換檔：媒體先報過的下一檔接上，官網從頭重新查證
    for (const o of applyNext(offers, today)) {
      dirty = true;
      touched.add(o.slug);
      if (official[o.slug]) Object.assign(official[o.slug], { crawlAt: undefined, crawlCount: 0, bdHash: undefined });
      log.notes.push(`${o.brand}：上一檔結束，換成新的一檔（到 ${o.validUntil}）`);
    }
    for (const o of restoreBase(offers, today)) {
      dirty = true;
      touched.add(o.slug);
      if (official[o.slug]) Object.assign(official[o.slug], { crawlAt: undefined, bdHash: undefined }); // 官網再確認一次
      log.notes.push(`${o.brand}：限時活動結束，換回平常的優惠`);
    }
    // 過期巡查：活動期限已過的優惠標成過期（不刪除，頁面顯示「可能已過期」並排到最後）
    for (const o of offers) if (o.validUntil && o.validUntil < today && !o.expired) {
      o.expired = true;
      dirty = true;
      touched.add(o.slug);
      log.notes.push(`${o.brand}：活動期限 ${o.validUntil} 已過`);
    }
    await save(true);
    if (touched.size || newArticles.length) log.notes.push(await pingIndexNow([...touched].map((s) => `/brand/${s}`).concat(newArticles.map((s) => `/news/${s}`), ["/", "/offers"])));
  } catch (e) {
    log.errors.push(`流程中斷：${(e as Error).message}`);
  } finally {
    log.ms = Date.now() - started;
    if (runner === "github") await recordAwake().catch(() => {});
    let runs: RunLog[] = [];
    try {
      runs = (await readJson<RunLog[]>(K.runs)) ?? [];
      await writeJson(K.runs, [log, ...runs].slice(0, 60));
    } catch (e) {
      console.error("[run] 寫入執行紀錄失敗", e);
    }
    // 警報不依賴資料庫：資料庫掛了更要寄
    await sendAlert(log, runs, priceBad).catch((e) => console.error("[run] 警報寄送失敗", e));
    if (locked) await unlock("daily").catch(() => {});
  }
  return log;
}

/** 讀的順序：最近 30 天的壽星文章最先（流量最大），再來是節慶專區開著時的節慶優惠（年菜、跨年），然後是一般優惠和舊文章，都是新的先讀 */
export const readFirst = (today: string, festive?: RegExp) => {
  const day = (q: QueueItem) => q.date ?? q.addedAt;
  const late = (q: QueueItem) => (q.kind === "deal" ? (festive?.test(q.title) ? 1 : 2) : Date.parse(today) - Date.parse(day(q)) > 30 * 86400_000 ? 2 : 0);
  return (a: QueueItem, b: QueueItem) => late(a) - late(b) || day(b).localeCompare(day(a));
};

/** 讓網站頁面在背景更新：在 Next 裡直接 revalidateTag；在 GitHub Actions 裡呼叫網站的 /api/revalidate */
async function refreshPages(log: RunLog, r: PageRefresh, onSaved?: (r: PageRefresh) => Promise<void>) {
  if (onSaved) {
    await onSaved(r).catch(async (e) => {
      log.notes.push(`頁面更新失敗：${(e as Error).message}`);
      if (r.lists) await markOwed().catch(() => {});
    });
    if (r.slugs.length) log.notes.push(`通知 ${r.slugs.length} 個品牌頁重新產生`);
    return;
  }
  try {
    const { revalidateTag } = await import("next/cache");
    const { mayRevalidate } = await import("../revalidate-gate");
    const { brandTag } = await import("../data");
    for (const s of r.slugs.slice(0, 200)) revalidateTag(brandTag(s), "max");
    if (r.slugs.length) log.notes.push(`通知 ${r.slugs.length} 個品牌頁重新產生`);
    if (r.articles?.length) revalidateTag("articles", "max");
    if (!r.lists) return;
    if (!(await mayRevalidate())) {
      log.notes.push("列表頁 4 小時內更新過，這次不更新（省 ISR 額度）");
      return;
    }
    revalidateTag("offers", "max");
  } catch {
    log.notes.push("不在 Next 環境，略過頁面更新");
  }
}
