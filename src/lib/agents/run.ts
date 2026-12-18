import "server-only";
import type { Offer, Source } from "../offers";
import { SEED_OFFERS } from "../seed";
import { readJson, tryLock, unlock, writeJson } from "../store";
import { sendAlert } from "./alert";
import { extractOffers } from "./extract";
import { GeminiSession } from "./gemini";
import { guardOffer } from "./guard";
import { mergeOffers, type Change } from "./merge";
import { FOREIGN, SIGNAL_QUERIES, SOURCES, TITLE_KEYWORDS } from "./sources";
import { allowedByRobots, getText, htmlToText, parseFeed } from "./web";

/**
 * 總指揮：每天由 Vercel Cron 呼叫一次（/api/refresh）。
 * ① 偵察：讀各媒體 RSS／sitemap，標題有壽星相關字的放進待讀清單（每天一次）
 * ② 閱讀：抓內文 → Gemini 整理成結構化資料
 * ③ 查核：品牌名、每個數字都要在原文找得到
 * ④ 合併：同品牌合併、來源累積、留變動紀錄
 * ⑤ 發布：有變動才讓頁面在背景更新
 * 待讀清單讀不完就留到明天（時間與額度有上限），資料會一天一天累積。
 */

export type QueueItem = { url: string; title: string; source: string; date?: string; addedAt: string };
export type SeenEntry = { at: string; result: string; offers?: number };
export type RunLog = {
  at: string;
  ms: number;
  discovered: number;
  read: number;
  offersFound: number;
  changes: number;
  queueLeft: number;
  aiCalls: number;
  feeds: { id: string; ok: boolean; items: number; hits: number; error?: string }[];
  errors: string[];
  notes: string[];
};
export type Signal = { site: string; count: number; inSources: boolean };

export const K = { offers: "offers", queue: "queue", seen: "seen", runs: "runs", history: "history", signals: "signals", meta: "meta" } as const;

const MAX_AGE_DAYS = 400; // 太舊的文章不讀
const TIME_BUDGET_MS = Number(process.env.RUN_TIME_BUDGET_MS || 240_000);
const MAX_READ = Number(process.env.RUN_MAX_ARTICLES || 25);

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

export async function runDaily({ force = false }: { force?: boolean } = {}): Promise<RunLog> {
  const started = Date.now();
  const log: RunLog = { at: new Date().toISOString(), ms: 0, discovered: 0, read: 0, offersFound: 0, changes: 0, queueLeft: 0, aiCalls: 0, feeds: [], errors: [], notes: [] };
  let locked = false;
  try {
    locked = await tryLock("daily", 600);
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
    const [offersRaw, queueRaw, seenRaw, meta] = await Promise.all([
      readJson<Offer[]>(K.offers),
      readJson<QueueItem[]>(K.queue),
      readJson<Record<string, SeenEntry>>(K.seen),
      readJson<{ discoveredOn?: string }>(K.meta),
    ]);
    const offers = offersRaw?.length ? offersRaw : structuredClone(SEED_OFFERS);
    if (!offersRaw?.length) log.notes.push("資料庫是空的，先寫入種子資料");
    const queue = queueRaw ?? [];
    const seen = seenRaw ?? {};
    const today = taipeiDay();
    const m = meta ?? {};

    // ① 偵察（一天一次）
    if (force || m.discoveredOn !== today) {
      await discover(seen, queue, log);
      m.discoveredOn = today;
      const signals = await collectSignals();
      if (signals.length) await writeJson(K.signals, { at: log.at, list: signals });
      if (log.feeds.every((f) => !f.ok)) log.errors.push("所有來源都讀取失敗");
    }

    // 新的先讀
    queue.sort((a, b) => (b.date ?? b.addedAt).localeCompare(a.date ?? a.addedAt));

    // ②③④ 閱讀、查核、合併
    const ai = await new GeminiSession().init();
    const changes: Change[] = [];
    let aiFailStreak = 0;
    while (queue.length && log.read < MAX_READ && Date.now() - started < TIME_BUDGET_MS) {
      if (ai.remaining() <= 0) {
        log.notes.push("今天的 AI 額度上限到了，剩下的明天讀");
        break;
      }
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
        const r = await extractOffers(ai, { title: title || item.title, text, date: day });
        if (!r.data) {
          aiFailStreak++;
          log.errors.push(`AI：${r.error}`);
          if (aiFailStreak >= 3) {
            log.notes.push("AI 連續失敗 3 次，先停，留到明天");
            break;
          }
          continue; // 留在清單裡，下一輪再試
        }
        aiFailStreak = 0;
        if (!r.data.taiwan) {
          result = "非台灣";
        } else {
          const ok = [];
          const dropped: string[] = [];
          for (const e of r.data.offers) {
            const g = guardOffer(e, text);
            dropped.push(...g.dropped);
            if (g.offer) ok.push(g.offer);
          }
          const site = new URL(page.finalUrl).hostname;
          const source: Source = { title: `${item.source}〈${(title || item.title).slice(0, 40)}〉`, url: page.finalUrl, date: day, type: "media", site };
          changes.push(...mergeOffers(offers, ok, source, today));
          found = ok.length;
          log.offersFound += found;
          result = `收錄 ${ok.length}／AI 找到 ${r.data.offers.length}`;
          if (dropped.length) log.notes.push(`${item.source}：查核刪掉 ${dropped.length} 項（${dropped.slice(0, 3).join("；")}）`);
        }
      } catch (e) {
        result = `略過：${(e as Error).message.slice(0, 80)}`;
      }
      queue.shift();
      seen[item.url] = { at: today, result, offers: found };
      log.read++;
    }

    // ⑤ 儲存與發布
    log.changes = changes.filter((c) => c.type !== "update" || c.note !== "內容相同").length;
    log.queueLeft = queue.length;
    log.aiCalls = ai.calls;
    const seenTrimmed = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 6000));
    const writes: Promise<unknown>[] = [writeJson(K.queue, queue.slice(0, 500)), writeJson(K.seen, seenTrimmed), writeJson(K.meta, m), ai.save()];
    if (changes.length || !offersRaw?.length) {
      writes.push(writeJson(K.offers, offers));
      const history = (await readJson<Change[]>(K.history)) ?? [];
      writes.push(writeJson(K.history, [...changes.reverse(), ...history].slice(0, 1000)));
    }
    await Promise.all(writes);
    if (changes.length || !offersRaw?.length) {
      try {
        const { revalidateTag } = await import("next/cache");
        revalidateTag("offers", "max"); // 背景更新，舊頁面先照常顯示
      } catch {
        log.notes.push("不在 Next 環境，略過頁面更新");
      }
    }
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
