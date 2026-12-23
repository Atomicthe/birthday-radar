import "server-only";
import type { GeminiSession } from "./gemini";
import { siteName } from "../normalize";
import { FOREIGN, isBirthdayTitle, ROOM_KEYWORDS, SOURCES, TITLE_KEYWORDS, type FeedSource } from "./sources";
import { DEAL_KEYWORDS } from "./drinks";
import { allowedByRobots, getText, htmlToText, isListing, linksOf, newestDay, parseFeed } from "./web";

/**
 * 自動發現新來源（學 DTA）：
 * ① 候選：Google 新聞統計裡常寫壽星優惠、但還不在來源清單的網站（每天累積）
 * ② 自動找它公開的 RSS／新聞 sitemap（不用 AI）
 * ③ Gemini Decision 2 審核：要是台灣的新聞、生活或美食媒體；專門彙整優惠的資料庫網站、論壇、購物站不收
 * ④ 汰除：連續 7 天讀不到、或加入 21 天都沒有壽星文章 → 自動移除
 * 一律遵守 robots.txt；只讀標題找線索，內容一樣經過查核、改寫、附來源。
 */

export type ExtraSource = FeedSource & { addedAt: string; reason: string; fails: number; hits: number; lastHit?: string; failSince?: string /* 從哪天開始連續讀不到 */ };
export type DiscoveryState = {
  extra: ExtraSource[];
  candidates: Record<string, { mentions: number; firstSeen: string; triedAt?: string }>;
  rejected: Record<string, { at: string; why: string }>;
  /** 每個來源的品質統計（近況）：讀到幾則、幾則是壽星文章、整理出幾筆優惠 */
  stats: Record<string, { items: number; hits: number; offers: number; since: string }>;
  /** 媒體的「#壽星優惠」標籤頁（從文章裡的標籤連結自動收集）：定期翻頁回補舊文章 */
  /** 內建來源從哪天開始連續讀不到（恢復就刪掉） */
  down?: Record<string, { since: string; why: string }>;
  tagPages: Record<string, { source: string; firstSeen: string; lastAt?: string; found: number; empty: number; kind?: "room" | "deal" }>;
};

export const emptyDiscovery = (): DiscoveryState => ({ extra: [], candidates: {}, rejected: {}, stats: {}, tagPages: {} });

/** 不考慮的網站：論壇、社群、購物、優惠券／優惠彙整站、搜尋引擎 */
const NEVER =
  /dcard|ptt\.cc|mobile01|facebook|instagram|threads|youtube|tiktok|line\.me|google\.|bing\.|yahoo\.com$|shopee|momo|pchome|coupon|discount|deal|優惠|birthday|shouxing|wikipedia|gov\.tw/i;

// 自動加入的來源，RSS 可能放在別的網域（travel.ettoday.net 的在 www.ettoday.net），原本的網域也要算「已經有了」，不然會一直重複加
const knownHosts = (extra: ExtraSource[]) => new Set([...[...SOURCES, ...extra].map((s) => new URL(s.url).hostname.replace(/^www\./, "")), ...extra.map((s) => s.id.replace(/^auto-/, ""))]);

/** 最新一篇超過這麼多天＝這個來源停更了（檔案還在、照樣回 200，不看日期不會發現） */
export const STALE_DAYS = 21;
const days = (from: string, today: string) => (Date.parse(today) - Date.parse(from)) / 86400_000;
/** 來源的健康判斷：沒文章、停更都算壞掉；回傳原因，正常就空字串 */
export function feedTrouble(items: number, newest: string | undefined, today: string): string {
  if (!items) return "讀不到文章（格式可能改了）";
  return newest && days(newest, today) > STALE_DAYS ? `停更：最新一篇是 ${newest}` : "";
}

/** 記下來源這次好不好：自動來源壞滿 7 天會剔除，內建來源壞 3 天會寄信提醒 */
export function markSource(state: DiscoveryState, src: FeedSource, why: string, today: string) {
  const extra = state.extra.find((x) => x.id === src.id);
  if (extra) {
    extra.fails = why ? extra.fails + 1 : 0;
    if (why) extra.failSince ??= today;
    else delete extra.failSince;
    return;
  }
  const down = (state.down ??= {});
  if (why) down[src.id] = { since: down[src.id]?.since ?? today, why };
  else delete down[src.id];
}
export const downSources = (state: DiscoveryState, today: string) =>
  SOURCES.flatMap((s) => {
    const d = state.down?.[s.id];
    return d && days(d.since, today) >= 3 ? [{ id: s.id, name: s.name, ...d }] : [];
  });

/** 同一個網址只讀一次：跟內建來源或前面的重複就拿掉 */
export function dedupeSources(state: DiscoveryState): number {
  const seen = new Set(SOURCES.map((s) => s.url));
  const n = state.extra.length;
  state.extra = state.extra.filter((s) => !seen.has(s.url) && seen.add(s.url));
  return n - state.extra.length;
}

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
async function findFeed(host: string, today: string): Promise<{ url: string; titles: string[]; index?: number } | null> {
  const base = `https://${host}`;
  const tryFeed = async (url: string) => {
    if (!(await allowedByRobots(url))) return null;
    const r = await getText(url).catch(() => null);
    if (!r || r.status !== 200) return null;
    const f = parseFeed(r.text);
    if (feedTrouble(1, newestDay(f.items), today)) return null; // 停更的不收，換下一個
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

/** ②③ 每次最多審 4 個候選（被提到最多次的先） */
export async function reviewCandidates(ai: GeminiSession, state: DiscoveryState, today: string, timeLeft: () => number): Promise<string[]> {
  const added: string[] = [];
  const todo = Object.entries(state.candidates)
    .filter(([, c]) => c.mentions >= 2 && !c.triedAt)
    .sort((a, b) => b[1].mentions - a[1].mentions)
    .slice(0, 4);
  for (const [host, c] of todo) {
    if (timeLeft() < 90_000) break;
    c.triedAt = today;
    const feed = await findFeed(host, today);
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
    if (score === undefined) {
      delete c.triedAt; // 判斷服務暫時不能用：不算審過，下次再審
      break;
    }
    if (score < 0.6) {
      state.rejected[host] = { at: today, why: `審核未通過（${score.toFixed(2)}）` };
      delete state.candidates[host];
      continue;
    }
    if ([...SOURCES, ...state.extra].some((s) => s.url === feed.url)) {
      state.rejected[host] = { at: today, why: "RSS 已經在來源清單裡" };
      delete state.candidates[host];
      continue;
    }
    const hits = feed.titles.filter((t) => TITLE_KEYWORDS.test(t)).length;
    state.extra.push({ id: `auto-${host}`, name: siteName(title).slice(0, 20) || host, url: feed.url, ...(feed.index && { index: feed.index }), addedAt: today, reason: `Google 新聞提到 ${c.mentions} 次，審核 ${score.toFixed(2)}`, fails: 0, hits });
    delete state.candidates[host];
    added.push(host);
  }
  // 審過沒結果的候選 30 天後可以再審
  // 被剔除的 90 天後也可以重來（網站可能只是那陣子掛掉）
  for (const [host, r] of Object.entries(state.rejected)) if (days(r.at, today) > 90) delete state.rejected[host];
  for (const c of Object.values(state.candidates)) if (c.triedAt && Date.parse(today) - Date.parse(c.triedAt) > 30 * 86400_000) delete c.triedAt;
  return added;
}

/** ④ 汰除不好的自動來源 */
export function pruneSources(state: DiscoveryState, today: string): string[] {
  const removed: string[] = [];
  state.extra = state.extra.filter((s) => {
    const age = (Date.parse(today) - Date.parse(s.addedAt)) / 86400_000;
    // 每小時掃一次，不能數次數（7 次＝7 小時）：要看從哪天開始連續讀不到
    const why = s.failSince && days(s.failSince, today) >= 7 ? "連續 7 天讀不到" : age >= 21 && !s.hits ? "21 天沒有壽星文章" : "";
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

const TAG_TEXT = /壽星|生日優惠|生日禮|慶生/;
const TAG_URL = /tag|topic|keyword|search|label|hashtag|tags|主題|標籤/i;
const NEXT_TEXT = /^(下一頁|下頁|next|›|»|>|更多)$/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 從文章頁收集標籤頁連結（同網站、連結文字是壽星相關、網址像標籤或搜尋頁） */
export function collectTagPages(state: DiscoveryState, html: string, pageUrl: string, source: string, today: string) {
  const host = new URL(pageUrl).hostname;
  for (const l of linksOf(html, pageUrl)) {
    if (new URL(l.href).hostname !== host || !TAG_TEXT.test(l.text) || l.text.length > 20 || !TAG_URL.test(decodeURIComponentSafe(l.href))) continue;
    state.tagPages[l.href] ??= { source, firstSeen: today, found: 0, empty: 0 };
  }
}

const decodeURIComponentSafe = (u: string) => {
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
};

/**
 * 回補舊文章：翻標籤頁（最多 10 頁），把還沒讀過的壽星文章放進待讀清單。
 * 每個標籤頁 3 天翻一次；連續 3 次都沒新文章就改 14 天。每次讀頁之間隔 1.5 秒。
 */
export async function backfillFromTags(
  state: DiscoveryState,
  isKnown: (url: string) => boolean,
  push: (item: { url: string; title: string; source: string; kind?: "room" | "deal" }) => void,
  today: string,
  timeLeft: () => number,
  maxPages = 60,
): Promise<{ pages: number; added: number }> {
  let pages = 0;
  let added = 0;
  const due = Object.entries(state.tagPages)
    .filter(([, t]) => !t.lastAt || Date.parse(today) - Date.parse(t.lastAt) >= (t.empty >= 3 ? 14 : 3) * 86400_000)
    .sort((a, b) => (a[1].lastAt ?? "").localeCompare(b[1].lastAt ?? ""));
  for (const [url, t] of due) {
    if (timeLeft() < 120_000 || pages >= maxPages) break;
    t.lastAt = today;
    let next: string | undefined = url;
    let newHere = 0;
    for (let n = 0; next && n < 10 && pages < maxPages && timeLeft() > 90_000; n++) {
      if (!(await allowedByRobots(next))) break;
      const p = await getText(next).catch(() => null);
      pages++;
      if (!p || p.status !== 200) break;
      const host = new URL(p.finalUrl).hostname;
      const links = linksOf(p.text, p.finalUrl);
      for (const l of links) {
        const want = t.kind === "room" ? ROOM_KEYWORDS : t.kind === "deal" ? DEAL_KEYWORDS : TITLE_KEYWORDS;
        if (new URL(l.href).hostname !== host || !want.test(l.text) || (!t.kind && !isBirthdayTitle(l.text)) || l.text.length < (t.kind === "room" ? 12 : 8) || isKnown(l.href) || isListing(l.href)) continue;
        push({ url: l.href, title: l.text, source: t.source, ...(t.kind && { kind: t.kind }) });
        newHere++;
      }
      next = links.find((l) => NEXT_TEXT.test(l.text.trim()) && l.href !== next)?.href;
      await sleep(1_500);
    }
    t.found += newHere;
    t.empty = newHere ? 0 : t.empty + 1;
    added += newHere;
  }
  return { pages, added };
}

const TAG_PATTERNS = (k: string) => [`/tag/${k}`, `/tags/${k}`, `/topic/${k}`, `/keyword/${k}`, `/search?q=${k}`, `/search/${k}`, `/?s=${k}`, `/search?keyword=${k}`, `/search?query=${k}`, `/search/tag/${k}`];
// 壽星文章，以及「包廂、聚餐」文章（補包廂資訊用）
const SEARCH_WORDS: [string, "room" | "deal" | undefined][] = [
  ["壽星優惠", undefined], ["生日優惠", undefined], ["壽星", undefined], ["生日禮", undefined], ["慶生", undefined], ["生日當月", undefined],
  ["包廂餐廳", "room"], ["聚餐餐廳", "room"],
  ["手搖飲優惠", "deal"], ["飲料優惠", "deal"], ["買一送一", "deal"],
];

/**
 * 主動找站內搜尋／標籤頁：每個來源網站每 14 天試一次常見網址（robots.txt 不允許的不試），
 * 頁面上有 3 篇以上壽星文章連結才收進標籤頁清單。
 */
export async function seedTagPages(state: DiscoveryState, today: string, timeLeft: () => number) {
  const m = ((state as DiscoveryState & { tagSeed?: Record<string, string> }).tagSeed ??= {});
  let found = 0;
  for (const src of [...SOURCES, ...state.extra]) {
    if (timeLeft() < 150_000) break;
    const host = new URL(src.url).hostname;
    if (/feedburner/.test(host) || (m[host] && Date.parse(today) - Date.parse(m[host]) < 14 * 86400_000)) continue;
    for (const [w, kind] of SEARCH_WORDS)
      for (const p of TAG_PATTERNS(encodeURIComponent(w))) {
        if (timeLeft() < 150_000) return found; // 這個網站還沒試完，下一輪接著試
        const u = `https://${host}${p}`;
        if (state.tagPages[u] || !(await allowedByRobots(u))) continue;
        const r = await getText(u).catch(() => null);
        if (!r || r.status !== 200) {
          await sleep(300); // 對同一個網站不要連續狂打
          continue;
        }
        const want = kind === "room" ? ROOM_KEYWORDS : kind === "deal" ? DEAL_KEYWORDS : TITLE_KEYWORDS;
        const n = linksOf(r.text, r.finalUrl).filter((l) => want.test(l.text) && l.text.length >= (kind === "room" ? 12 : 8)).length;
        if (n >= 3) {
          state.tagPages[u] = { source: src.name, firstSeen: today, found: 0, empty: 0, ...(kind && { kind }) };
          found++;
        }
        await sleep(800);
      }
    m[host] = today; // 全部試完才記錄，中途時間不夠的下一輪接著試
  }
  return found;
}
