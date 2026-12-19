import "server-only";
import type { GeminiSession } from "./gemini";
import { FOREIGN, SOURCES, TITLE_KEYWORDS, type FeedSource } from "./sources";
import { allowedByRobots, getText, htmlToText, parseFeed } from "./web";

/**
 * 自動發現新來源（學 DTA）：
 * ① 候選：Google 新聞統計裡常寫壽星優惠、但還不在來源清單的網站（每天累積）
 * ② 自動找它公開的 RSS／新聞 sitemap（不用 AI）
 * ③ Gemini Decision 2 審核：要是台灣的新聞、生活或美食媒體；專門彙整優惠的資料庫網站、論壇、購物站不收
 * ④ 汰除：連續 7 天讀不到、或加入 21 天都沒有壽星文章 → 自動移除
 * 一律遵守 robots.txt；只讀標題找線索，內容一樣經過查核、改寫、附來源。
 */

export type ExtraSource = FeedSource & { addedAt: string; reason: string; fails: number; hits: number; lastHit?: string };
export type DiscoveryState = {
  extra: ExtraSource[];
  candidates: Record<string, { mentions: number; firstSeen: string; triedAt?: string }>;
  rejected: Record<string, { at: string; why: string }>;
  /** 每個來源的品質統計（近況）：讀到幾則、幾則是壽星文章、整理出幾筆優惠 */
  stats: Record<string, { items: number; hits: number; offers: number; since: string }>;
};

export const emptyDiscovery = (): DiscoveryState => ({ extra: [], candidates: {}, rejected: {}, stats: {} });

/** 不考慮的網站：論壇、社群、購物、優惠券／優惠彙整站、搜尋引擎 */
const NEVER =
  /dcard|ptt\.cc|mobile01|facebook|instagram|threads|youtube|tiktok|line\.me|google\.|bing\.|yahoo\.com$|shopee|momo|pchome|coupon|discount|deal|優惠|birthday|shouxing|wikipedia|gov\.tw/i;

const knownHosts = (extra: ExtraSource[]) => new Set([...SOURCES, ...extra].map((s) => new URL(s.url).hostname.replace(/^www\./, "")));

/** ① 把 Google 新聞統計到的網站累積成候選 */
export function addCandidates(state: DiscoveryState, signals: { site: string; count: number }[], today: string) {
  const known = knownHosts(state.extra);
  for (const s of signals) {
    const host = s.site.replace(/^www\./, "");
    if (known.has(host) || NEVER.test(host) || FOREIGN.test(host) || state.rejected[host]) continue;
    const c = (state.candidates[host] ??= { mentions: 0, firstSeen: today });
    c.mentions += s.count;
  }
}

/** ② 找網站公開的 RSS／Atom／新聞 sitemap */
async function findFeed(host: string): Promise<{ url: string; titles: string[]; index?: number } | null> {
  const base = `https://${host}`;
  const tryFeed = async (url: string) => {
    if (!(await allowedByRobots(url))) return null;
    const r = await getText(url).catch(() => null);
    if (!r || r.status !== 200) return null;
    const f = parseFeed(r.text);
    if (f.items.filter((i) => i.title).length >= 5) return { url, titles: f.items.map((i) => i.title).filter(Boolean) };
    // sitemap 索引：讀最新的子 sitemap 看看有沒有標題
    if (f.children.length) {
      const c = await getText(f.children[0]).catch(() => null);
      const items = c?.status === 200 ? parseFeed(c.text).items.filter((i) => i.title) : [];
      if (items.length >= 5) return { url, titles: items.map((i) => i.title), index: 2 };
    }
    return null;
  };
  const cands: string[] = [];
  const home = await getText(base).catch(() => null);
  if (home?.status === 200) {
    for (const m of home.text.matchAll(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/gi)) {
      const href = m[0].match(/href=["']([^"']+)/)?.[1];
      if (href) cands.push(new URL(href, base).href);
    }
  }
  const robots = await getText(`${base}/robots.txt`).catch(() => null);
  if (robots?.status === 200) for (const m of robots.text.matchAll(/^sitemap:\s*(\S+)/gim)) if (/news|rss|google/i.test(m[1])) cands.push(m[1]);
  cands.push(`${base}/rss`, `${base}/feed`, `${base}/rss.xml`, `${base}/news-sitemap.xml`, `${base}/sitemap_news.xml`);
  for (const u of [...new Set(cands)].slice(0, 8)) {
    const f = await tryFeed(u);
    if (f) return f;
  }
  return null;
}

/** ②③ 每次最多審 2 個候選（被提到最多次的先） */
export async function reviewCandidates(ai: GeminiSession, state: DiscoveryState, today: string, timeLeft: () => number): Promise<string[]> {
  const added: string[] = [];
  const todo = Object.entries(state.candidates)
    .filter(([, c]) => c.mentions >= 2 && !c.triedAt)
    .sort((a, b) => b[1].mentions - a[1].mentions)
    .slice(0, 2);
  for (const [host, c] of todo) {
    if (timeLeft() < 90_000) break;
    c.triedAt = today;
    const feed = await findFeed(host);
    if (!feed) {
      state.rejected[host] = { at: today, why: "找不到公開的 RSS／新聞 sitemap" };
      delete state.candidates[host];
      continue;
    }
    const home = await getText(`https://${host}`).catch(() => null);
    const { title } = home?.status === 200 ? htmlToText(home.text) : { title: "" };
    const desc = home?.text.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i)?.[1] ?? "";
    const a = await ai.decide(`網站：${host}\n名稱：${title}\n簡介：${desc}\n最近文章標題：\n${feed.titles.slice(0, 40).join("\n")}`, {
      media: {
        type: "noul",
        instructions: "這是台灣的新聞、生活或美食媒體（有編輯團隊寫報導，會介紹餐廳優惠）嗎？專門彙整優惠／折價券的資料庫網站、論壇、購物網站、個人部落格、非台灣媒體都不算。",
      },
    });
    const score = a?.media?.noul;
    if (score === undefined) continue; // 判斷服務暫時不能用，下次再審（triedAt 已記錄，隔天會重試）
    if (score < 0.6) {
      state.rejected[host] = { at: today, why: `審核未通過（${score.toFixed(2)}）` };
      delete state.candidates[host];
      continue;
    }
    const hits = feed.titles.filter((t) => TITLE_KEYWORDS.test(t)).length;
    state.extra.push({ id: `auto-${host}`, name: title.slice(0, 20) || host, url: feed.url, ...(feed.index && { index: feed.index }), addedAt: today, reason: `Google 新聞提到 ${c.mentions} 次，審核 ${score.toFixed(2)}`, fails: 0, hits });
    delete state.candidates[host];
    added.push(host);
  }
  // 審過沒結果的候選 30 天後可以再審
  for (const c of Object.values(state.candidates)) if (c.triedAt && Date.parse(today) - Date.parse(c.triedAt) > 30 * 86400_000) delete c.triedAt;
  return added;
}

/** ④ 汰除不好的自動來源 */
export function pruneSources(state: DiscoveryState, today: string): string[] {
  const removed: string[] = [];
  state.extra = state.extra.filter((s) => {
    const age = (Date.parse(today) - Date.parse(s.addedAt)) / 86400_000;
    const why = s.fails >= 7 ? "連續 7 天讀不到" : age >= 21 && !s.hits ? "21 天沒有壽星文章" : "";
    if (why) {
      removed.push(`${s.name}（${why}）`);
      state.rejected[new URL(s.url).hostname.replace(/^www\./, "")] = { at: today, why };
    }
    return !why;
  });
  return removed;
}

/** 來源品質：近 60 天統計，每 60 天重新累計 */
export function recordStat(state: DiscoveryState, id: string, today: string, d: { items?: number; hits?: number; offers?: number }) {
  let s = state.stats[id];
  if (!s || Date.parse(today) - Date.parse(s.since) > 60 * 86400_000) s = state.stats[id] = { items: 0, hits: 0, offers: 0, since: today };
  s.items += d.items ?? 0;
  s.hits += d.hits ?? 0;
  s.offers += d.offers ?? 0;
}
