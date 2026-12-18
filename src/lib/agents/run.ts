import "server-only";
import type { Branch, Offer, Source } from "../offers";
import { SEED_OFFERS } from "../seed";
import { readJson, tryLock, unlock, writeJson } from "../store";
import { sendAlert } from "./alert";
import { classifyOffers, extractOffers } from "./extract";
import { GeminiSession } from "./gemini";
import { guardOffer } from "./guard";
import { mergeOffers, type Change } from "./merge";
import { pingIndexNow } from "./indexnow";
import { crawlOfficial, findWebsites, geocodeRoad, type OfficialState } from "./official";
import { FOREIGN, SIGNAL_QUERIES, SOURCES, TITLE_KEYWORDS } from "./sources";
import { allowedByRobots, getText, htmlToText, linksOf, parseFeed } from "./web";

/**
 * 總指揮（任務佇列）：依優先順序做事，直到時間或今天的 AI 額度用完。
 * - GitHub Actions 每天跑一次長的（最多數小時，把免費額度用完）
 * - Vercel Cron 每天跑一次短的（備援，4 分鐘）
 * 順序：① 偵察新文章 ② 讀文章（並順著「相關文章」連結找更舊的）③ 重新分類
 *      ④ 找官網（維基數據）⑤ 讀官網壽星頁＋門市頁 ⑥ 分店地址換座標
 * 每 5 分鐘存一次進度，中途當掉也不會白做。
 */

export type QueueItem = { url: string; title: string; source: string; date?: string; addedAt: string; via?: string };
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
  feeds: { id: string; ok: boolean; items: number; hits: number; error?: string }[];
  errors: string[];
  notes: string[];
};
export type Signal = { site: string; count: number; inSources: boolean };

export const K = { offers: "offers", queue: "queue", seen: "seen", runs: "runs", history: "history", signals: "signals", meta: "meta", official: "official", branches: "branches" } as const;

const MAX_AGE_DAYS = 400; // 太舊的文章不讀
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const taipeiDay = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
const dayOf = (d?: string) => {
  const t = d ? Date.parse(d) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t + 8 * 3600_000).toISOString().slice(0, 10);
};
const ageDays = (day: string) => (Date.now() - Date.parse(day)) / 86400_000;

async function discover(seen: Record<string, SeenEntry>, queue: QueueItem[], log: RunLog) {
  const inQueue = new Set(queue.map((q) => q.url));
  const today = taipeiDay();
  for (const src of SOURCES) {
    const f: RunLog["feeds"][number] = { id: src.id, ok: false, items: 0, hits: 0 };
    try {
      if (!(await allowedByRobots(src.url))) throw new Error("robots.txt 不允許");
      let { status, text } = await getText(src.url);
      if (status !== 200) throw new Error(`HTTP ${status}`);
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
        if (!it.title || !TITLE_KEYWORDS.test(it.title) || FOREIGN.test(it.url)) continue;
        f.hits++;
        if (seen[it.url] || inQueue.has(it.url)) continue;
        const d = dayOf(it.date);
        if (d && ageDays(d) > MAX_AGE_DAYS) continue;
        queue.push({ url: it.url, title: it.title, source: src.name, date: d, addedAt: today });
        inQueue.add(it.url);
        log.discovered++;
      }
      f.ok = true;
    } catch (e) {
      f.error = (e as Error).message.slice(0, 100);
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
  }
  const known = new Set(SOURCES.map((s) => new URL(s.url).hostname));
  return [...count].map(([site, n]) => ({ site, count: n, inSources: known.has(site) })).sort((a, b) => b.count - a.count).slice(0, 30);
}

export type RunOptions = { force?: boolean; timeBudgetMs?: number; runner?: string; onSaved?: () => Promise<void> };

export async function runDaily({ force = false, timeBudgetMs = Number(process.env.RUN_TIME_BUDGET_MS || 240_000), runner = "vercel", onSaved }: RunOptions = {}): Promise<RunLog> {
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
    const [offersRaw, queueRaw, seenRaw, meta0, official0, branches0, history0] = await Promise.all([
      readJson<Offer[]>(K.offers),
      readJson<QueueItem[]>(K.queue),
      readJson<Record<string, SeenEntry>>(K.seen),
      readJson<{ discoveredOn?: string }>(K.meta),
      readJson<OfficialState>(K.official),
      readJson<Record<string, Branch[]>>(K.branches),
      readJson<Change[]>(K.history),
    ]);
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
    let dirty = !offersRaw?.length; // 資料有變動、需要更新頁面
    let lastSave = Date.now();

    const touched = new Set<string>(); // 有變動的品牌頁，最後通知搜尋引擎
    const save = async (final = false) => {
      for (const c of changes) if (c.type !== "source") touched.add(c.slug);
      const seenTrimmed = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 8000));
      history = [...changes.splice(0).reverse(), ...history].slice(0, 2000);
      await Promise.all([
        writeJson(K.queue, queue.slice(0, 1500)),
        writeJson(K.seen, seenTrimmed),
        writeJson(K.meta, meta),
        writeJson(K.official, official),
        writeJson(K.branches, branches),
        writeJson(K.offers, offers),
        writeJson(K.history, history),
        ai.save(),
      ]);
      lastSave = Date.now();
      if (dirty) {
        dirty = false;
        await refreshPages(log, onSaved);
      }
      if (!final) console.log(`[run] 已存檔：讀 ${log.read} 篇、AI ${ai.calls} 次、分店 ${log.branches}、座標 ${log.geocoded}`);
    };
    const maybeSave = async () => {
      if (Date.now() - lastSave > 5 * 60_000) await save();
    };

    // ① 偵察（一天一次）
    if (force || (meta as { discoveredOn?: string }).discoveredOn !== today) {
      await discover(seen, queue, log);
      (meta as { discoveredOn?: string }).discoveredOn = today;
      const signals = await collectSignals();
      if (signals.length) await writeJson(K.signals, { at: log.at, list: signals });
      if (log.feeds.every((f) => !f.ok)) log.errors.push("所有來源都讀取失敗");
    }

    const ai = await new GeminiSession().init();
    const aiLeft = () => ai.remaining() > 0;
    let aiFails = 0;
    const aiBroken = () => aiFails >= 4;

    // ② 讀文章（新的先讀）
    queue.sort((a, b) => (b.date ?? b.addedAt).localeCompare(a.date ?? a.addedAt));
    while (queue.length && timeLeft() > 60_000 && aiLeft() && !aiBroken()) {
      const item = queue[0];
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

        // 順著同網站的「相關文章」連結找更多壽星文章（回補舊文章）
        const host = new URL(page.finalUrl).hostname;
        const inQueue = new Set(queue.map((q) => q.url));
        let added = 0;
        for (const l of linksOf(page.text, page.finalUrl)) {
          if (added >= 15) break;
          if (new URL(l.href).hostname !== host || !TITLE_KEYWORDS.test(l.text) || seen[l.href] || inQueue.has(l.href) || l.href === page.finalUrl) continue;
          queue.push({ url: l.href, title: l.text, source: item.source, addedAt: today, via: item.url });
          inQueue.add(l.href);
          added++;
        }

        const r = await extractOffers(ai, { title: title || item.title, text, date: day });
        if (!r.data) {
          aiFails++;
          log.errors.push(`AI：${r.error}`);
          continue; // 留在清單裡，下次再試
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
          const source: Source = { title: `${item.source}〈${(title || item.title).slice(0, 40)}〉`, url: page.finalUrl, date: day, type: "media", site: host };
          const c = mergeOffers(offers, ok, source, today);
          changes.push(...c);
          if (c.length) dirty = true;
          found = ok.length;
          log.offersFound += found;
          result = `收錄 ${ok.length}／AI 找到 ${r.data.offers.length}${added ? `，延伸 ${added} 篇` : ""}`;
          if (dropped.length) log.notes.push(`${item.source}：查核刪掉 ${dropped.length} 項（${dropped.slice(0, 2).join("；")}）`);
        }
      } catch (e) {
        result = `略過：${(e as Error).message.slice(0, 80)}`;
      }
      queue.shift();
      seen[item.url] = { at: today, result, offers: found };
      log.read++;
      await maybeSave();
    }

    // ③ 重新分類（類別變多了，舊資料重分一次）
    while (timeLeft() > 60_000 && aiLeft() && !aiBroken()) {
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

    // ④ 找官網（維基數據，不花 AI）
    if (timeLeft() > 60_000) {
      log.websites += await findWebsites(offers, official, today);
      if (log.websites) dirty = true;
    }

    // ⑤ 讀官網：壽星頁＋門市頁（先做還沒讀過的、再做 14 天前讀過的）
    const due = offers
      .filter((o) => o.website && (!official[o.slug]?.crawlAt || ageDays(official[o.slug]!.crawlAt!) > 14))
      .sort((a, b) => (official[a.slug]?.crawlAt ?? "").localeCompare(official[b.slug]?.crawlAt ?? ""));
    for (const o of due) {
      if (timeLeft() < 90_000 || !aiLeft() || aiBroken()) break;
      try {
        const r = await crawlOfficial(ai, o, offers, official, branches, today);
        changes.push(...r.changes);
        if (r.changes.length || r.branches) dirty = true;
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

    log.changes = changes.filter((c) => c.type !== "update" || c.note !== "內容相同").length;
    log.queueLeft = queue.length;
    log.aiCalls = ai.calls;
    if (!aiLeft()) log.notes.push(`今天的 AI 額度（${ai.calls} 次）用完了`);
    if (aiBroken()) log.notes.push("AI 連續失敗，先停，下次再試");
    // 過期巡查：活動期限已過的優惠標成過期（不刪除，頁面顯示「可能已過期」並排到最後）
    for (const o of offers) if (o.validUntil && o.validUntil < today && !o.expired) {
      o.expired = true;
      dirty = true;
      log.notes.push(`${o.brand}：活動期限 ${o.validUntil} 已過`);
    }
    await save(true);
    if (touched.size) log.notes.push(await pingIndexNow([...touched].map((s) => `/brand/${s}`).concat(["/", "/offers"])));
  } catch (e) {
    log.errors.push(`流程中斷：${(e as Error).message}`);
  } finally {
    log.ms = Date.now() - started;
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
async function refreshPages(log: RunLog, onSaved?: () => Promise<void>) {
  if (onSaved) {
    await onSaved().catch((e) => log.notes.push(`頁面更新失敗：${(e as Error).message}`));
    return;
  }
  try {
    const { revalidateTag } = await import("next/cache");
    revalidateTag("offers", "max");
  } catch {
    log.notes.push("不在 Next 環境，略過頁面更新");
  }
}
