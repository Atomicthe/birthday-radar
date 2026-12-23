import "server-only";
import { bySourceDate, type Offer } from "../offers";
import type { OfficialState } from "./official";
import type { QueueItem } from "./run";
import { allowedByRobots, articleDay, getText, htmlToText, isListing } from "./web";

/**
 * 來源日期校正（不花 AI，只做一次）：以前網頁沒標日期就當成「今天」，2019 年的舊文章因此變成最新、蓋掉今年的優惠。
 * 把所有媒體來源重看一次日期；排第一的來源換人的品牌，用正確的文章重讀一次。
 */
export const DATE_FIX_V = 1;
/** 每個來源網址的結果：d＝真正的日期、undated＝查不到、listing＝不是文章、ok＝不用改 */
export type DateCheck = { d?: string; undated?: true; listing?: true };
export type DateFix = { v: number; done?: true; seen?: Record<string, DateCheck> };

const DAY = 86400_000;

/** 把查到的日期套到品牌上；回傳「內容來自錯的文章」、要重讀的品牌 */
export function applyDates(offers: Offer[], seen: Record<string, DateCheck>): { fixed: number; redo: Offer[] } {
  let fixed = 0;
  const redo: Offer[] = [];
  for (const o of offers) {
    const top = o.sources[0]?.url;
    let hit = false;
    const list = o.sources.map((s) => {
      const c = seen[s.url];
      if (!c || s.type === "official" || (!c.d && !c.undated && !c.listing)) return s;
      hit = true;
      return c.d ? { ...s, date: c.d } : { ...s, undated: true as const };
    });
    if (!hit) continue;
    fixed++;
    const articles = list.filter((s) => !seen[s.url]?.listing);
    o.sources = (articles.length ? articles : list).sort(bySourceDate);
    const dated = o.sources.filter((s) => !s.undated).map((s) => s.date).sort().at(-1);
    if (dated) o.lastSeen = dated;
    // 內容來自排第一的來源：它其實是舊文章、或是列表頁 → 要重讀。官方查證過的內容來自官網，不受影響
    const was = seen[top ?? ""];
    if (!o.verifiedAt && (was?.d || was?.listing)) redo.push(o);
  }
  return { fixed, redo };
}

export async function repairDates(state: DateFix, offers: Offer[], seenAt: (url: string) => string | undefined, official: OfficialState, today: string, timeLeft: () => number): Promise<{ checked: number; fixed: number }> {
  const out = { checked: 0, fixed: 0 };
  const seen = (state.seen ??= {});
  const dates = new Map(offers.flatMap((o) => o.sources.filter((s) => s.type !== "official" && !s.undated).map((s) => [s.url, s.date] as const)));
  const byHost = new Map<string, string[]>();
  for (const u of dates.keys()) if (!seen[u]) (byHost.get(new URL(u).host) ?? byHost.set(new URL(u).host, []).get(new URL(u).host)!).push(u);
  const hosts = [...byHost.values()];
  // 不同網站同時看 4 個；同一個網站一次一頁、間隔 1.2 秒
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let list = hosts.shift(); list; list = hosts.shift())
        for (const url of list) {
          if (timeLeft() < 90_000) return;
          out.checked++;
          if (isListing(url)) {
            seen[url] = { listing: true };
            continue;
          }
          try {
            if (await allowedByRobots(url)) {
              const p = await getText(url);
              if (p.status === 200) {
                const was = dates.get(url)!;
                const r = articleDay(undefined, p.text, htmlToText(p.text).text, p.finalUrl, today);
                // 記錄的日期比網頁寫的新很多＝當時沒看到日期；日期剛好是讀到的那天、網頁又沒寫＝不明
                if (r.undated) seen[url] = seenAt(url) === was ? { undated: true } : {};
                else seen[url] = Date.parse(was) - Date.parse(r.day) > 30 * DAY ? { d: r.day } : {};
              } else seen[url] = {};
            } else seen[url] = {};
          } catch {
            // 連不上：這次先不改，之後也不再查（日期維持原樣）
            seen[url] = {};
          }
          await new Promise((r) => setTimeout(r, 1_200));
        }
    }),
  );
  if ([...dates.keys()].some((u) => !seen[u])) return out; // 時間不夠：進度留著，下一輪接著查
  const { fixed, redo } = applyDates(offers, seen);
  out.fixed = fixed;
  for (const o of redo) {
    o.rewrite = [];
    // 官網也重看一次（不管內容有沒有變）
    if (official[o.slug]) {
      delete official[o.slug].crawlAt;
      delete official[o.slug].bdHash;
    }
  }
  state.done = true;
  delete state.seen;
  return out;
}

/** 等著重讀的品牌：從最新的來源開始排進待讀；那篇沒整理出這個品牌，下一輪就換次新的，都試過就算了 */
export function queueRewrites(offers: Offer[], queue: QueueItem[], today: string): number {
  const inQueue = new Set(queue.map((q) => q.url));
  let n = 0;
  for (const o of offers) {
    if (!o.rewrite || o.rewrite.some((u) => inQueue.has(u))) continue;
    const s = o.sources.find((x) => x.type !== "official" && !x.undated && !o.rewrite!.includes(x.url) && Date.parse(today) - Date.parse(x.date) <= 400 * DAY);
    if (!s) {
      delete o.rewrite;
      continue;
    }
    o.rewrite.push(s.url);
    if (inQueue.has(s.url)) continue;
    queue.push({ url: s.url, title: s.title, source: s.title.split("〈")[0] || "媒體", date: s.date, addedAt: today, via: "日期校正" });
    inQueue.add(s.url);
    n++;
  }
  return n;
}
