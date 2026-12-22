import { checkMenus, type MenuState } from "./menus";
import { emptyArticles, writeArticles, type ArticleState } from "./writer";
import { applyStyles, canonDrinks, DEAL_KEYWORDS, mergeNews, NEWS_KEYWORDS, drinkBranches, emptyDrinks, expireDeals, extractDeals, judgeDrinkChains, mergeDeals, refreshDrinkBrands, stylesTodo, type DrinkState } from "./drinks";
import "server-only";
import { CATEGORIES, isFood, REQ_V, reqOf, STYLES, styleVersion, type Branch, type Offer, type Source } from "../offers";
import { SEED_OFFERS } from "../seed";
import { readJson, tryLock, unlock, writeJson } from "../store";
import { auditData, checkLinks, joinCoverage, type HealthState } from "./health";
import { sendAlert } from "./alert";
import { classifyOffers, classifyStyles, extractOffers, extractRooms } from "./extract";
import { osmBranches } from "./osm";
import { addSearchedBrands, checkChains, classifyChains, emptyChains, findChainSites, refreshChainList, type ChainState } from "./chains";
import { runGsc, type GscState } from "./gsc";
import { GeminiSession } from "./gemini";
import { guardOffer } from "./guard";
import { findSame, fixPeriod, mergeOffers, type Change } from "./merge";
import { reviewOffers } from "./review";
import { emptyReports, processReports, type ReportsState, type TipDecision } from "./reports";
import { recordRun } from "./neon-budget";
import type { Plan } from "./governor";
import { pingIndexNow } from "./indexnow";
import { sitesFromAi, sitesFromArticles, sitesFromWikiSearch } from "./sites";
import { crawlOfficial, crawlPlan, findWebsites, geocodeRoad, type OfficialState } from "./official";
import { addCandidates, backfillFromTags, collectTagPages, seedTagPages, emptyDiscovery, pruneSources, recordStat, reviewCandidates, type DiscoveryState } from "./discovery";
import { FOREIGN, SIGNAL_QUERIES, SOURCES, TITLE_KEYWORDS } from "./sources";
import { allowedByRobots, getText, htmlToText, linksOf, parseFeed } from "./web";

/**
 * 總指揮（任務佇列）：依優先順序做事，直到時間或今天的 AI 額度用完。
 * - GitHub Actions 每小時跑一次（每次最多 12 分鐘，一天下來把免費額度用完）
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
  errors: string[];
  notes: string[];
};
export type Signal = { site: string; count: number; inSources: boolean };

export const K = { offers: "offers", queue: "queue", seen: "seen", runs: "runs", history: "history", signals: "signals", meta: "meta", official: "official", branches: "branches", discovery: "discovery", chains: "chains", drinks: "drinks", drinkBranches: "drink-branches", menus: "menus", articles: "articles", perkHistory: "perk-history", reports: "reports-state", health: "health" } as const;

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
const dayOf = (d?: string) => {
  const t = d ? Date.parse(d) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t + 8 * 3600_000).toISOString().slice(0, 10);
};
const ageDays = (day: string) => (Date.now() - Date.parse(day)) / 86400_000;

/** 來源的 ETag／Last-Modified（下次帶著問「有沒有變」，沒變對方回 304、不用整份下載） */
type Validators = Record<string, { etag?: string; lm?: string }>;

async function discover(seen: Record<string, SeenEntry>, queue: QueueItem[], log: RunLog, disc: DiscoveryState, http: Validators = {}) {
  const inQueue = new Set(queue.map((q) => q.url));
  const today = taipeiDay();
  for (const src of [...SOURCES, ...disc.extra]) {
    const extra = disc.extra.find((x) => x.id === src.id);
    const f: RunLog["feeds"][number] = { id: src.id, ok: false, items: 0, hits: 0 };
    try {
      if (!(await allowedByRobots(src.url))) throw new Error("robots.txt 不允許");
      const v = http[src.url];
      const r0 = await getText(src.url, 15_000, { etag: v?.etag, lastModified: v?.lm });
      let { status, text } = r0;
      if (status === 304) {
        // 跟上次一樣：沒有新文章，不用下載解析
        f.ok = true;
        f.note = "沒變";
        if (extra) extra.fails = 0;
        log.feeds.push(f);
        continue;
      }
      if (status !== 200) throw new Error(`HTTP ${status}`);
      if (r0.etag || r0.lastModified) http[src.url] = { ...(r0.etag && { etag: r0.etag }), ...(r0.lastModified && { lm: r0.lastModified }) };
      else delete http[src.url];
      let parsed = parseFeed(text);
      if (src.index && parsed.children.length) {
        const items = [];
        for (const child of parsed.children.slice(0, src.index)) {
          ({ status, text } = await getText(child));
          if (status === 200) items.push(...parseFeed(text).items);
        }
        parsed = { items, children: [] };
      }
      f.items = parsed.items.length;
      for (const it of parsed.items) {
        if (!it.title || FOREIGN.test(it.url)) continue;
        // 壽星文章；不是的話，看是不是手搖飲優惠文章（手搖分頁用，只收 30 天內的）
        const deal = !TITLE_KEYWORDS.test(it.title) && (DEAL_KEYWORDS.test(it.title) || NEWS_KEYWORDS.test(it.title));
        if (!deal && !TITLE_KEYWORDS.test(it.title)) continue;
        f.hits++;
        if (seen[it.url] || inQueue.has(it.url)) continue;
        const d = dayOf(it.date);
        if (d && ageDays(d) > (deal ? DEAL_MAX_AGE_DAYS : MAX_AGE_DAYS)) continue;
        queue.push({ url: it.url, title: it.title, source: src.name, sid: src.id, date: d, addedAt: today, ...(deal && { kind: "deal" as const }) });
        inQueue.add(it.url);
        log.discovered++;
      }
      f.ok = true;
      recordStat(disc, src.id, today, { items: f.items, hits: f.hits });
      if (extra) {
        extra.fails = 0;
        extra.hits += f.hits;
        if (f.hits) extra.lastHit = today;
      }
    } catch (e) {
      f.error = (e as Error).message.slice(0, 100);
      if (extra) extra.fails++;
    }
    log.feeds.push(f);
  }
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
    const [offersRaw, queueRaw, seenRaw, meta0, official0, branches0, history0, disc0, chains0, drinks0, drinkBr0, menus0, articles0, perkHist0, reports0, tipDecisions0, health0] = await Promise.all([
      readJson<Offer[]>(K.offers),
      readJson<QueueItem[]>(K.queue),
      readJson<Record<string, SeenEntry>>(K.seen),
      readJson<{ discoveredOn?: string }>(K.meta),
      readJson<OfficialState>(K.official),
      readJson<Record<string, Branch[]>>(K.branches),
      readJson<Change[]>(K.history),
      readJson<DiscoveryState>(K.discovery),
      readJson<ChainState>(K.chains),
      readJson<DrinkState>(K.drinks),
      readJson<Record<string, Branch[]>>(K.drinkBranches),
      readJson<MenuState>(K.menus),
      readJson<ArticleState>(K.articles),
      readJson<PerkHistory>(K.perkHistory),
      readJson<ReportsState>(K.reports),
      readJson<TipDecision[]>("tip-decisions"),
      readJson<HealthState>(K.health),
    ]);
    const health: HealthState = health0 ?? {};
    const menus = menus0 ?? {};
    const perkHist: PerkHistory = perkHist0 ?? {};
    const reports: ReportsState = { ...emptyReports(), ...(reports0 ?? {}) };
    const articles = { ...emptyArticles(), ...(articles0 ?? {}) };
    const newArticles: string[] = [];
    const drinks = { ...emptyDrinks(), ...(drinks0 ?? {}) };
    const drinkBr = drinkBr0 ?? {};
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
    // 產出追蹤：次要步驟連續 6 次執行都沒有新東西，就改成每 4 輪才跑 1 次；一有產出就恢復每輪跑（時間留給有產出的步驟）
    const yields = ((meta as { stepYield?: Record<string, { zeros: number; skipped: number }> }).stepYield ??= {});
    const STEP_NAME: Record<string, string> = { backfill: "回補舊文章", aiSites: "AI 推測官網", chains: "連鎖品牌", room: "包廂", osm: "OpenStreetMap 補分店", drinkOsm: "手搖品牌分店" };
    const shouldRun = (id: string) => {
      const y = (yields[id] ??= { zeros: 0, skipped: 0 });
      if (y.zeros < 6 || y.skipped >= 3) {
        y.skipped = 0;
        return true;
      }
      y.skipped++;
      log.notes.push(`${STEP_NAME[id] ?? id}：最近 ${y.zeros} 次都沒有新東西，這輪先跳過（每 4 輪試 1 次）`);
      return false;
    };
    const report = (id: string, n: number) => {
      const y = (yields[id] ??= { zeros: 0, skipped: 0 });
      y.zeros = n > 0 ? 0 : y.zeros + 1;
    };
    let roomFound = 0;
    let osmFound = 0;
    let dirty = !offersRaw?.length; // 資料有變動、需要更新頁面
    let lastSave = Date.now();

    const touched = new Set<string>(); // 有變動的品牌頁：最後只讓這幾頁重新產生，並通知搜尋引擎
    // 存檔時跳過沒變的資料（省 Neon 寫入）：記住每一份上次寫進去的內容
    const written = new Map<string, string>(
      (
        [
          [K.queue, queueRaw],
          [K.seen, seenRaw],
          [K.meta, meta0],
          [K.official, official0],
          [K.branches, branches0],
          [K.offers, offersRaw],
          [K.history, history0],
          [K.discovery, disc0],
          [K.chains, chains0],
          [K.drinks, drinks0],
          [K.drinkBranches, drinkBr0],
          [K.menus, menus0],
          [K.articles, articles0],
          [K.perkHistory, perkHist0],
          [K.reports, reports0],
          [K.health, health0],
        ] as [string, unknown][]
      )
        .filter(([, v]) => v != null)
        .map(([k, v]) => [k, JSON.stringify(v)]),
    );
    const writeIfChanged = async (key: string, value: unknown) => {
      const text = JSON.stringify(value);
      if (written.get(key) === text) return;
      await writeJson(key, value);
      written.set(key, text);
    };
    const save = async (final = false) => {
      // 優惠內容有變的品牌記一個新版本（第一次只記下目前內容）
      for (const slug of recordPerkHistory(perkHist, offers, today)) touched.add(slug);
      for (const c of changes) if (c.type === "new" || (c.type === "update" && c.note !== "內容相同")) touched.add(c.slug);
      const seenTrimmed = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 8000));
      log.changes += changes.filter((c) => c.type !== "update" || c.note !== "內容相同").length;
      if (changes.length) history = [...changes.splice(0).reverse(), ...history].slice(0, 2000);
      await Promise.all([
        writeIfChanged(K.queue, queue.slice(0, 1500)),
        writeIfChanged(K.seen, seenTrimmed),
        writeIfChanged(K.meta, meta),
        writeIfChanged(K.official, official),
        writeIfChanged(K.branches, branches),
        writeIfChanged(K.offers, offers),
        writeIfChanged(K.history, history),
        writeIfChanged(K.discovery, disc),
        writeIfChanged(K.chains, chains),
        writeIfChanged(K.drinks, drinks),
        writeIfChanged(K.drinkBranches, drinkBr),
        writeIfChanged(K.menus, menus),
        writeIfChanged(K.articles, articles),
        writeIfChanged(K.perkHistory, perkHist),
        writeIfChanged(K.reports, reports),
        writeIfChanged(K.health, health),
        ai.save(),
      ]);
      lastSave = Date.now();
      // 頁面只在整輪結束時更新一次（ISR 寫入額度有限）：品牌頁只更新有變動的；列表頁最多每 6 小時
      if (final && (dirty || touched.size || newArticles.length)) {
        await refreshPages(log, { slugs: [...touched], lists: dirty, articles: newArticles }, onSaved);
        dirty = false;
      }
      if (!final) console.log(`[run] 已存檔：讀 ${log.read} 篇、AI ${ai.calls} 次、分店 ${log.branches}、座標 ${log.geocoded}`);
    };
    // 存檔間隔：長跑每 5 分鐘；Vercel 短跑（4 分鐘）每 1 分鐘，被強制中斷也不會白做
    const saveEvery = Math.min(5 * 60_000, Math.max(60_000, timeBudgetMs / 4));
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
    if (plan.reasons?.length) log.notes.push(`調度員：${plan.reasons.join("；")}`);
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

    // ② 讀文章（新的先讀）
    queue.sort((a, b) => (b.date ?? b.addedAt).localeCompare(a.date ?? a.addedAt));
    const retryLater: QueueItem[] = []; // AI 暫時失敗的文章，這輪結束放回清單
    const readOne = async (item: QueueItem) => {
      let result = "";
      let found = 0;
      try {
        if (!(await allowedByRobots(item.url))) throw new Error("robots.txt 不允許");
        const page = await getText(item.url);
        if (page.status !== 200) throw new Error(`HTTP ${page.status}`);
        const { text, title, date } = htmlToText(page.text);
        const day = item.date ?? dayOf(date) ?? today;
        if (ageDays(day) > MAX_AGE_DAYS) throw new Error("文章太舊");
        if (text.length < 300) throw new Error("內文太短（可能需要 JavaScript 才看得到）");

        // 手搖飲優惠文章（不限壽星）：整理成手搖分頁的「所有優惠」
        if (item.kind === "deal") {
          if (ageDays(day) > DEAL_MAX_AGE_DAYS) throw new Error("優惠文章太舊");
          const r = await extractDeals(ai, { title: title || item.title, text, date: day });
          if (!r.data) {
            aiFails++;
            retryLater.push(item);
            return;
          }
          aiFails = 0;
          const srcInfo = { title: title || item.title, url: page.finalUrl, date: day, site: hostOf(page.finalUrl) };
          const n = mergeDeals(drinks, r.data.items, srcInfo, text, today);
          const nn = mergeNews(drinks, r.data.news, srcInfo, text, today);
          seen[item.url] = { at: today, result: `手搖優惠文章：${n} 則；新品 ${nn} 則`, offers: 0 };
          if (n || nn) {
            dirty = true;
            log.notes.push(`${item.source}：手搖優惠 ${n} 則${nn ? `、新品 ${nn} 則` : ""}`);
          }
          log.read++;
          return;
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
          if (new URL(l.href).hostname !== host || !TITLE_KEYWORDS.test(l.text) || seen[l.href] || inQueue.has(l.href) || l.href === page.finalUrl) continue;
          queue.push({ url: l.href, title: l.text, source: item.source, sid: item.sid, addedAt: today, via: item.url });
          inQueue.add(l.href);
          added++;
        }

        // Gemini Decision 2 先篩：明顯不是在講壽星優惠的文章，不浪費 Flash Lite
        const relevant = await ai.yes(`標題：${title || item.title}\n${text.slice(0, 6000)}`, "這篇文章有介紹台灣的餐廳、店家或品牌給壽星（生日當天／當月）的優惠嗎？");
        if (relevant !== null && relevant < 0.12) {
          result = `略過：判斷不是壽星優惠文章（${relevant.toFixed(2)}）`;
        } else {
          const r = await extractOffers(ai, { title: title || item.title, text, date: day });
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
            const source: Source = { title: `${item.source}〈${(title || item.title).slice(0, 40)}〉`, url: page.finalUrl, date: day, type: "media", site: host };
            const c = mergeOffers(offers, rv.kept, source, today);
            if (item.sid) recordStat(disc, item.sid, today, { offers: rv.kept.length });
            changes.push(...c);
            if (c.length) dirty = true;
            found = rv.kept.length;
            log.offersFound += found;
            result = `收錄 ${found}／AI 找到 ${r.data.offers.length}${added ? `，延伸 ${added} 篇` : ""}`;
            if (dropped.length) log.notes.push(`${item.source}：查核刪掉 ${dropped.length} 項（${dropped.slice(0, 2).join("；")}）`);
          }
        }
      } catch (e) {
        result = `略過：${(e as Error).message.slice(0, 80)}`;
      }
      seen[item.url] = { at: today, result, offers: found };
      log.read++;
    };
    // 同時讀 4 篇（4 個 Flash Lite 模型分攤；同一個網站不會同時讀兩篇）
    const busyHosts = new Set<string>();
    await pool(READ_WORKERS, async () => {
      while (queue.length && timeLeft() > 60_000 && aiLeft() && !aiBroken()) {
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

    // ③-3b 門檻（零門檻篩選用；Decision 2，免費額度另計）：要不要消費、先當會員、預約。寧可判「要」，不讓人白跑
    for (const o of offers) {
      if (timeLeft() < 60_000) break;
      if ((o.reqV ?? 0) >= REQ_V) continue;
      if (!o.conditions.length && !o.advance?.length) {
        o.reqV = REQ_V; // 條件沒寫：看不出來，不判斷（不算零門檻）
        continue;
      }
      const info = [`品牌：${o.brand}`, ...o.perks.map((p) => `優惠：${p.text}`), ...o.conditions.map((c) => `條件：${c}`), ...(o.advance ?? []).map((a) => `事先要做：${a.what}`), ...(o.details ?? []).map((d) => `${d.k}：${d.v}`)].join("\n");
      const a = await ai.decide(info, {
        spend: { type: "noul", instructions: "要拿到這個壽星優惠，壽星或同行的人需要消費、付錢用餐、買東西或達到低消嗎？（例如「用餐送甜點」「4 人同行 1 人免費」都算需要消費；「出示證件免費領」不算）" },
        member: { type: "noul", instructions: "要拿到這個壽星優惠，需要先成為會員、下載 App、加 LINE 好友或註冊嗎？" },
        booking: { type: "noul", instructions: "要拿到這個壽星優惠，需要事先訂位或預約嗎？" },
      });
      if (!a) break; // 判斷服務暫時不能用，下次再做
      const need = (k: string) => (a[k]?.noul ?? 1) >= 0.4;
      const req = { spend: need("spend"), member: need("member"), booking: need("booking") };
      if (JSON.stringify(req) !== JSON.stringify(o.req)) {
        o.req = req; // 品牌頁不顯示門檻，只更新列表頁（不讓幾百個品牌頁重做）
        dirty = true;
      }
      o.reqV = REQ_V;
      await maybeSave();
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
      const steps: [string, () => Promise<number>][] = [
        ["維基數據", () => findWebsites(offers, official, today)],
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

    // ④-2 連鎖品牌清單 → 官網壽星頁：補沒有媒體寫過的品牌（清單每週更新；每輪最多讀 CHAIN_MAX 個官網）
    if (timeLeft() > 150_000 && shouldRun("chains")) {
      try {
        const note = await refreshChainList(chains, offers, today);
        if (note) log.notes.push(note);
        while (timeLeft() > 120_000 && aiPaced() && !aiBroken()) {
          const r = await classifyChains(ai, chains);
          if (r.failed) aiFails++;
          if (!r.done || r.failed) break;
        }
        if (timeLeft() > 150_000) {
          const n = await findChainSites(ai, chains, today, timeLeft, aiPaced() && !aiBroken());
          if (n) log.notes.push(`連鎖品牌：找到 ${n} 個官網`);
        }
        const r = await checkChains(ai, offers, chains, official, today, timeLeft, plan.chainMax ?? CHAIN_MAX, () => aiPaced() && !aiBroken());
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
      if (timeLeft() < 90_000 || !aiPaced() || aiBroken() || verified++ >= (plan.verifyMax ?? 20)) break;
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
      if (!roomRun || timeLeft() < 90_000 || roomTried >= 5) break;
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

    // ⑥ 分店地址 → 約略座標（每秒 1 次，不花 AI）
    for (const list of Object.values(branches)) {
      for (const b of list) {
        if (timeLeft() < 30_000) break;
        if (b.lat || b.precision === "road" || b.tried === today) continue;
        const g = await geocodeRoad(b);
        b.tried = today;
        if (g) {
          b.lat = g.lat;
          b.lon = g.lon;
          b.precision = "road";
          log.geocoded++;
          dirty = true;
        }
        await sleep(1_100);
      }
      await maybeSave();
    }

    // ⑥-2 分店補齊（OpenStreetMap）：官網沒列到的縣市（例如台中）用地圖資料補；每個品牌 30 天查一次，分店少的先查
    {
      const due = offers
        .filter((o) => (isFood(o) || ["cafe", "dessert", "drinks", "bakery"].includes(o.category)) && (!o.osmAt || Date.parse(today) - Date.parse(o.osmAt) >= 30 * 86400_000))
        .sort((a, b) => (branches[a.slug]?.length ?? 0) - (branches[b.slug]?.length ?? 0));
      const osmRun = due.length > 0 && shouldRun("osm");
      let osmTried = 0;
      for (const o of osmRun ? due : []) {
        if (timeLeft() < 120_000) break;
        osmTried++;
        o.osmAt = today; // 只是查過的日期，不用更新頁面
        const found = await osmBranches(o, branches[o.slug] ?? [], today, timeLeft).catch(() => []);
        if (found.length) {
          branches[o.slug] = [...(branches[o.slug] ?? []), ...found];
          log.branches += found.length;
          log.notes.push(`${o.brand}：從 OpenStreetMap 補了 ${found.length} 間分店（${[...new Set(found.map((b) => b.city.slice(0, 2)))].join("、")}）`);
          touched.add(o.slug);
          dirty = true;
          osmFound += found.length;
        }
        await maybeSave();
      }
      if (osmTried) report("osm", osmFound);
    }

    // ⑨ 健檢（不花 AI）：每輪檢查資料（座標在台灣外就清掉重算、重複品牌、分店名對不起來）、入會連結覆蓋率；
    //    每週檢查官網壽星頁與入會連結還打不打得開（被擋不算壞；404 連續 2 週、連不上連續 3 週才處理）
    try {
      health.audit = auditData(offers, [branches, drinkBr], today);
      if (health.audit.fixedCoords) log.notes.push(`健檢：${health.audit.fixedCoords} 個分店座標在台灣外，已清掉等重新換算`);
      health.join = joinCoverage(offers, (o) => Boolean(reqOf(o)?.member), today);
      const weekOld = !health.linkAt || (Date.parse(today) - Date.parse(health.linkAt)) / 86400_000 >= 7;
      if (weekOld && timeLeft() > 150_000) {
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
        const r = await writeArticles(ai, { drinks, offers, menus, state: articles, today, hour });
        if (r.note) log.notes.push(r.note);
        if (r.wrote) newArticles.push(r.wrote.slug);
        if ("edited" in r && r.edited) newArticles.push(r.edited);
      } catch (e) {
        log.errors.push(`寫文章：${(e as Error).message.slice(0, 80)}`);
      }
    }

    // ⑦ 手搖分頁（不限壽星）：品牌清單、哪些連鎖是飲料、口味、分店；過期優惠移除
    try {
      const gone = expireDeals(drinks, today);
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
      if (timeLeft() > 150_000 && shouldRun("drinkOsm")) {
        const n = await drinkBranches(drinks, drinkBr, today, timeLeft, 3);
        report("drinkOsm", n);
        if (n) {
          dirty = true;
          log.notes.push(`手搖品牌：從 OpenStreetMap 補了 ${n} 間分店`);
        }
      }
      // ⑦-2 菜單價錢：每個手搖品牌每天輕量檢查一次（菜單沒換就不下載、不花 AI），分北中南
      if (timeLeft() > 180_000) {
        const r = await checkMenus(ai, drinks, menus, today, timeLeft, MENU_MAX, () => aiPaced() && !aiBroken());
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
    // 過期巡查：活動期限已過的優惠標成過期（不刪除，頁面顯示「可能已過期」並排到最後）
    for (const o of offers) if (o.validUntil && o.validUntil < today && !o.expired) {
      o.expired = true;
      dirty = true;
      log.notes.push(`${o.brand}：活動期限 ${o.validUntil} 已過`);
    }
    await save(true);
    if (touched.size || newArticles.length) log.notes.push(await pingIndexNow([...touched].map((s) => `/brand/${s}`).concat(newArticles.map((s) => `/news/${s}`), ["/", "/offers"])));
  } catch (e) {
    log.errors.push(`流程中斷：${(e as Error).message}`);
  } finally {
    log.ms = Date.now() - started;
    if (runner === "github") await recordRun(log.ms).catch(() => {});
    let runs: RunLog[] = [];
    try {
      runs = (await readJson<RunLog[]>(K.runs)) ?? [];
      await writeJson(K.runs, [log, ...runs].slice(0, 60));
    } catch (e) {
      console.error("[run] 寫入執行紀錄失敗", e);
    }
    // 警報不依賴資料庫：資料庫掛了更要寄
    await sendAlert(log, runs).catch((e) => console.error("[run] 警報寄送失敗", e));
    if (locked) await unlock("daily").catch(() => {});
  }
  return log;
}

/** 讓網站頁面在背景更新：在 Next 裡直接 revalidateTag；在 GitHub Actions 裡呼叫網站的 /api/revalidate */
async function refreshPages(log: RunLog, r: PageRefresh, onSaved?: (r: PageRefresh) => Promise<void>) {
  if (onSaved) {
    await onSaved(r).catch((e) => log.notes.push(`頁面更新失敗：${(e as Error).message}`));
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
      log.notes.push("列表頁 6 小時內更新過，這次不更新（省 ISR 額度）");
      return;
    }
    revalidateTag("offers", "max");
  } catch {
    log.notes.push("不在 Next 環境，略過頁面更新");
  }
}
