import "server-only";
import { createHash } from "node:crypto";
import { parseAddress } from "../geo";
import type { Branch, Offer, Source } from "../offers";
import { extractOffers } from "./extract";
import { offerImages, readOfferImages } from "./offer-images";
import { needsRender, renderEnabled, renderHtml } from "./render";
import type { GeminiSession } from "./gemini";
import { guardOffer, normalize } from "./guard";
import { findSame, mergeOffers, type Change } from "./merge";
import { reviewOffers } from "./review";
import { UA } from "./sources";
import { allowedByRobots, coordsHints, getText, htmlToText, linksOf } from "./web";

/**
 * 官網 agent：
 * ① 找官網：維基數據（免費、不用 AI）＋文章裡的官方連結
 * ② 讀官網的壽星／會員頁 → 整理成優惠（來源標成官方 → 頁面顯示「✓ 官方查證」）
 * ③ 讀官網的門市頁 → 整理成分店（地址、電話、座標）
 * 每個品牌 14 天最多重讀一次。
 */

export type OfficialState = Record<
  string,
  {
    wikiAt?: string;
    crawlAt?: string;
    crawlCount?: number; // 讀過幾次官網
    birthdayUrl?: string;
    storesUrl?: string;
    bdHash?: string; // 壽星頁內容指紋：沒變就不再花 AI
    imgHash?: string; // 壽星頁圖片指紋（優惠只放在圖片裡的品牌）：沒變就不再讀圖
    imgFound?: boolean; // 上次從圖片讀到這個品牌的優惠
    storeHash?: string; // 門市頁內容指紋
    note?: string;
    siteTry?: { links?: string; wiki?: string; ai?: string; n?: number };
  }
>;

/**
 * 什麼時候該再讀一次官網（優先順序越小越先做）：
 * - 待查證（還沒有官方確認）：最優先；前 4 次每週讀，之後每月追蹤
 * - 活動 14 天內到期：每週確認有沒有延長
 * - 已過期：90 天內每 2 週看有沒有續辦，之後每月
 * - 已官方查證、還在期限內：每月確認一次
 */
export function crawlPlan(o: Offer, st: OfficialState[string] | undefined, today: string): { due: boolean; priority: number; every: number } {
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400_000;
  const until = o.validUntil;
  let priority = 4;
  let every = 30;
  if (!o.verifiedAt) {
    priority = 1;
    // 待查證：前 7 次每天試，接著每週 4 次，之後每月追蹤
    const n = st?.crawlCount ?? 0;
    every = n < 7 ? 1 : n < 11 ? 7 : 30;
  } else if (o.expired || (until && until < today)) {
    priority = 3;
    every = until && days(until, today) <= 90 ? 14 : 30;
  } else if (until && days(today, until) <= 14) {
    priority = 2;
    every = 7;
  }
  if (!st?.crawlAt) return { due: true, priority: priority - 0.5, every };
  return { due: days(st.crawlAt, today) >= every, priority, every };
}

/** 找官網重試間隔：前 5 次每天，再 4 次每週，之後每月 */
export const siteRetryDays = (n = 0) => (n < 5 ? 1 : n < 9 ? 7 : 30);

const hashOf = (s: string) => createHash("sha1").update(s.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);

const BIRTHDAY_LINK = /壽星|生日|會員權益|會員專區|會員制度|會員福利|member|birthday|vip/i;
const STORE_LINK = /門市|據點|分店|店鋪|店舖|店家資訊|餐廳資訊|門店|store|shop-?list|locations?|branch/i;
const MEDIA = /nownews|tvbs|setn|yahoo|walkerland|yam\.com|storm\.mg|moonvoke|facebook|instagram|line\.me|youtube|google\./i;

const safeDecode = (u: string) => {
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
};
const CARD_PAGE = /dbs|ctbc|cathay|esun|taishin|fubon|credit-?card|bank|信用卡|聯名卡|銀行|持卡/i;
const daysSince = (d?: string) => (d ? (Date.now() - Date.parse(d)) / 86400_000 : Infinity);

/** ① 維基數據：一次查一批品牌的官網（P856） */
export async function findWebsites(offers: Offer[], state: OfficialState, today: string, limit = 40) {
  const todo = offers.filter((o) => !o.website && daysSince(state[o.slug]?.wikiAt) >= siteRetryDays(state[o.slug]?.siteTry?.n)).slice(0, limit);
  if (!todo.length) return 0;
  const labels = new Map<string, Offer>();
  for (const o of todo) for (const n of [o.brand, ...o.brand.split(/[／/]/), ...(o.aliases ?? [])]) if (n.trim().length >= 2) labels.set(n.trim(), o);
  const values = [...labels.keys()].map((l) => `"${l.replace(/"/g, "")}"@zh "${l.replace(/"/g, "")}"@zh-tw`).join(" ");
  const sparql = `SELECT ?label ?site WHERE { VALUES ?label { ${values} } ?item rdfs:label ?label ; wdt:P856 ?site . }`;
  let found = 0;
  try {
    // 用 POST：品牌一多，GET 網址會太長被拒
    const r = await fetch("https://query.wikidata.org/sparql", {
      method: "POST",
      headers: { "user-agent": UA, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
      body: "format=json&query=" + encodeURIComponent(sparql),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (!r.ok) console.warn(`[official] 維基數據 HTTP ${r.status}`);
    if (r.ok) {
      const j = await r.json();
      for (const b of j?.results?.bindings ?? []) {
        const o = labels.get(b.label.value);
        const site: string = b.site.value;
        // 台灣網站優先（.tw），其他國家的分站（例：鼎泰豐美國）不要
        if (o && !o.website && !MEDIA.test(site) && (/\.tw(\/|$)/.test(site) || !/\.(us|jp|cn|hk|sg|my|com\.au)(\/|$)|usa|global/i.test(site))) {
          o.website = site;
          found++;
        }
      }
    }
  } catch (e) {
    console.warn("[official] 維基數據查詢失敗", (e as Error).message);
    return 0; // 失敗不記錄日期，下次再試
  }
  for (const o of todo) state[o.slug] = { ...state[o.slug], wikiAt: today };
  return found;
}

const BRANCH_SCHEMA = {
  type: "OBJECT",
  properties: {
    branches: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "分店名，例如「台北信義店」" },
          address: { type: "STRING", description: "完整地址，照原文" },
          phone: { type: "STRING", description: "電話，沒有就空字串" },
          coord: { type: "STRING", description: "這間分店的座標「緯度,經度」，只能從頁面提供的座標清單裡選，對不上就空字串" },
        },
        required: ["name", "address", "phone", "coord"],
      },
    },
  },
  required: ["branches"],
};

type Found = { name: string; address: string; phone: string; coord: string };

/** ③ 門市頁 → 分店清單（地址必須在原文找得到，座標必須在頁面座標清單裡） */
async function extractBranches(ai: GeminiSession, o: Offer, url: string, html: string, today: string): Promise<Branch[] | null | undefined> {
  const { text } = htmlToText(html);
  if (text.length < 200) return null;
  const coords = coordsHints(html);
  const prompt = `從「${o.brand}」官網的門市頁整理出所有台灣分店。只列這個品牌的實體分店，不要編造；地址照原文。
${coords.length ? `頁面裡找到的座標（緯度,經度）：\n${coords.join("\n")}\n` : ""}
頁面內容：
${text.slice(0, 50_000)}`;
  const r = await ai.json<{ branches: Found[] }>(prompt, BRANCH_SCHEMA);
  if (!r.data) return undefined;
  const nText = normalize(text);
  const hints = new Set(coords);
  const out: Branch[] = [];
  for (const b of r.data.branches) {
    const addr = b.address.trim();
    if (addr.length < 8 || !nText.includes(normalize(addr).slice(0, 10))) continue; // 地址要在原文
    const { city, district } = parseAddress(addr);
    if (!city || !district) continue;
    const [lat, lon] = hints.has(b.coord) ? b.coord.split(",").map(Number) : [];
    out.push({ slug: o.slug, name: b.name.trim().slice(0, 40), address: addr, city, district, ...(lat && { lat, lon }), precision: lat ? "exact" : "none", ...(b.phone && nText.includes(normalize(b.phone).slice(-6)) && { phone: b.phone }), source: url, at: today });
  }
  return out;
}

type Page = { status: number; text: string; finalUrl: string; rendered?: boolean };

/** 讀官網一頁：原始 HTML 看不到字（要 JavaScript 才有內容）時，在 GitHub 上改用無頭 Chrome 打開 */
export async function getPage(url: string): Promise<Page | null> {
  const p = await getText(url).catch(() => null);
  if (!p || p.status !== 200 || !renderEnabled() || !needsRender(p.text)) return p;
  const html = await renderHtml(p.finalUrl);
  if (!html || htmlToText(html).text.length <= htmlToText(p.text).text.length) return p;
  return { status: 200, text: html, finalUrl: p.finalUrl, rendered: true };
}

/** 打開官網首頁，回傳首頁和同網域的連結 */
export async function openSite(site: string): Promise<{ home: Page; links: { href: string; text: string }[] } | { note: string }> {
  if (!(await allowedByRobots(site))) return { note: "robots.txt 不允許" };
  const home = await getPage(site);
  if (!home || home.status !== 200) return { note: `官網讀不到 ${home?.status ?? ""}` };
  const host = new URL(home.finalUrl).hostname.replace(/^www\./, "");
  const links = linksOf(home.text, home.finalUrl).filter((l) => new URL(l.href).hostname.replace(/^www\./, "").endsWith(host.split(".").slice(-3).join(".")));
  return { home, links };
}

/** 依相關程度排序連結：分數高的優先 */
export function pickLinks(links: { href: string; text: string }[], scores: [RegExp, number][], n: number) {
  const seen = new Map<string, number>();
  for (const l of links) {
    const hay = `${l.text} ${safeDecode(l.href)}`;
    const score = Math.max(0, ...scores.filter(([re]) => re.test(hay)).map(([, v]) => v));
    if (score && !/login|logout|register|signup|登入|登出|cart|javascript:/i.test(hay)) seen.set(l.href, Math.max(score, seen.get(l.href) ?? 0));
  }
  return [...seen].sort((a, b) => b[1] - a[1]).slice(0, n).map(([href]) => href);
}

/**
 * 官網上的「加入會員」入口（不花 AI）：只收官網自己的註冊頁、官方 LINE、App 商店、常見會員平台。
 * 連結文字要寫明加入／註冊會員（或加好友、下載 App），不是就不收，寧可沒有也不要放錯。
 */
const JOIN_TEXT = /加入會員|會員註冊|註冊會員|立即加入|免費加入|成為會員|入會|加入我們的會員|join\s*(?:now|us|member)|sign\s*up|register/i;
const JOIN_HOSTS = /(^|\.)(line\.me|lin\.ee|apps\.apple\.com|play\.google\.com|ocard\.co|9floor\.tw)$/;
export function joinLink(links: { href: string; text: string }[], site: string): { url: string; label: string } | null {
  let host = "";
  try {
    host = new URL(site).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  // 主網域（brand.com.tw、brand.com）：子網域的會員頁也算官網
  const parts = host.split(".");
  const base = parts.slice(/\.(com|org|net|gov|edu|idv)\.\w{2}$/.test(host) ? -3 : -2).join(".");
  let best: { url: string; label: string; score: number } | null = null;
  for (const l of links) {
    let u: URL;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    const h = u.hostname.replace(/^www\./, "");
    const own = h === base || h.endsWith(`.${base}`);
    const text = `${l.text} ${safeDecode(l.href)}`;
    let c: { label: string; score: number } | null = null;
    if (/分享|share/i.test(text)) continue; // 「分享到 LINE」之類的不是入會
    if ((h === "lin.ee" || (/line\.me$/.test(h) && /\/ti\/p\/|@/.test(u.pathname))) && /line|加入|好友|會員/i.test(l.text)) c = { label: "加 LINE 好友", score: 2 };
    else if (/apps\.apple\.com|play\.google\.com/.test(h) && /app|下載|會員/i.test(text)) c = { label: "下載 App", score: 1 };
    else if ((own || JOIN_HOSTS.test(h)) && JOIN_TEXT.test(l.text)) c = { label: "加入會員", score: 3 };
    if (c && (!best || c.score > best.score)) best = { url: u.href, ...c };
  }
  return best && { url: best.url, label: best.label };
}

/** 「壽星／生日」的連結比「會員中心」優先 */
export const birthdayLinks = (links: { href: string; text: string }[]) => pickLinks(links, [[/壽星|生日|birthday|hbd/i, 3], [/會員權益|會員福利|會員制度|會員專屬/, 2], [BIRTHDAY_LINK, 1]], 3);

/**
 * ② 讀壽星／會員頁（首頁本身有寫壽星也算）→ 整理成優惠，只收「這個品牌」（或同集團）的。
 * o 不在 offers 裡時（連鎖品牌清單的新品牌），合併後會新增一筆。
 */
export async function readBirthdayPages(
  ai: GeminiSession,
  o: Offer,
  offers: Offer[],
  home: Page,
  bdLinks: string[],
  st: OfficialState[string],
  today: string,
  timeLeft: () => number,
): Promise<{ changes: Change[]; unchanged: boolean; aiError: string; sawBirthday: boolean; imgRead: number }> {
  const changes: Change[] = [];
  let aiError = "";
  let sawBirthday = false;
  let imgRead = 0;
  const pages = [...bdLinks, ...(/壽星|生日/.test(home.text) ? [home.finalUrl] : [])].slice(0, 3);
  for (const url of pages) {
    if (timeLeft() < 45_000) break;
    if (!(await allowedByRobots(url))) continue;
    const p = url === home.finalUrl ? home : await getPage(url);
    if (!p || p.status !== 200) continue;
    const { text, title } = htmlToText(p.text);
    if (CARD_PAGE.test(`${title} ${p.finalUrl}`)) continue;
    const hasText = text.length >= 150 && /壽星|生日/.test(text);
    if (!hasText) {
      // 文字沒寫壽星：可能優惠只放在圖片裡（從「壽星／會員」連結點進來的頁面才看）
      if (url === home.finalUrl || !/壽星|生日|birthday|bday|hbd|member|會員|vip/i.test(`${safeDecode(url)} ${title} ${text.slice(0, 3000)}`)) continue;
      const r = await fromImages(ai, o, offers, p, title, url, st, today, timeLeft, changes);
      imgRead += r.read;
      if (r.error) aiError = r.error;
      if (r.unchanged) return { changes, unchanged: true, aiError, sawBirthday: true, imgRead };
      if (r.found) {
        sawBirthday = true;
        break;
      }
      continue;
    }
    sawBirthday = true;
    // 頁面內容跟上次一樣 → 優惠沒變，不再花 AI，只更新查證日期
    const h = hashOf(text);
    if (p.finalUrl === st.birthdayUrl && h === st.bdHash && o.verifiedAt) {
      o.verifiedAt = today;
      delete o.doubtAt; // 官網還寫著：網友「好像沒有了」的回報不成立
      return { changes, unchanged: true, aiError, sawBirthday, imgRead };
    }
    const r = await extractOffers(ai, { title: title || o.brand, text, date: today }, { preferFlash: true });
    if (!r.data) {
      aiError = r.error ?? "AI 失敗";
      continue;
    }
    const ok = r.data.offers.map((e) => guardOffer(e, text, p.text).offer).filter((e): e is NonNullable<typeof e> => Boolean(e));
    // 官網上只收「這個品牌」（或同集團）的優惠
    const mine0 = ok.filter((e) => findSame([o], e) || (o.group && e.group === o.group));
    const mine = (await reviewOffers(ai, mine0, text)).kept;
    if (mine.length) {
      const source: Source = { title: `${o.brand} 官網`, url: p.finalUrl, date: today, type: "official", site: new URL(p.finalUrl).hostname };
      changes.push(...mergeOffers(offers, mine, source, today));
      st.birthdayUrl = p.finalUrl;
      st.bdHash = h;
      break;
    }
    // 頁面有寫壽星、但文字整理不出這個品牌的優惠：細節可能在圖片裡
    if (url !== home.finalUrl && timeLeft() > 60_000) {
      const r = await fromImages(ai, o, offers, p, title, url, st, today, timeLeft, changes);
      imgRead += r.read;
      if (r.error) aiError = r.error;
      if (r.unchanged) return { changes, unchanged: true, aiError, sawBirthday, imgRead };
      if (r.found) break;
    }
  }
  return { changes, unchanged: false, aiError, sawBirthday, imgRead };
}

/** 讀壽星頁上的圖片 → 抄字 → 照一般流程整理＋查核（數字要在抄下來的字裡）→ 合併，來源標成「官網（圖片）」 */
async function fromImages(
  ai: GeminiSession,
  o: Offer,
  offers: Offer[],
  p: Page,
  title: string,
  url: string,
  st: OfficialState[string],
  today: string,
  timeLeft: () => number,
  changes: Change[],
): Promise<{ found: boolean; unchanged: boolean; read: number; error?: string }> {
  if (timeLeft() < 60_000) return { found: false, unchanged: false, read: 0 };
  const imgs = offerImages(p.text, p.finalUrl, true);
  if (!imgs.length) return { found: false, unchanged: false, read: 0 };
  const r = await readOfferImages(ai, o.brand, imgs, url === st.birthdayUrl ? st.imgHash : "");
  if (r.unchanged) {
    // 圖片沒換：上次從圖片讀到優惠 → 只更新查證日期；上次沒讀到 → 不再花 AI
    if (st.imgFound && o.verifiedAt) {
      o.verifiedAt = today;
      delete o.doubtAt;
      return { found: true, unchanged: true, read: 0 };
    }
    return { found: false, unchanged: false, read: 0 };
  }
  if (r.failed && !r.text) return { found: false, unchanged: false, read: r.read, error: "AI 失敗（讀圖）" };
  if (!r.text) {
    if (r.hashes) Object.assign(st, { imgHash: r.hashes, imgFound: false, birthdayUrl: st.birthdayUrl ?? url });
    return { found: false, unchanged: false, read: r.read };
  }
  const x = await extractOffers(ai, { title: title || o.brand, text: r.text, date: today }, { preferFlash: true });
  if (!x.data) return { found: false, unchanged: false, read: r.read, error: x.error ?? "AI 失敗" };
  const ok = x.data.offers.map((e) => guardOffer(e, r.text).offer).filter((e): e is NonNullable<typeof e> => Boolean(e));
  const mine0 = ok.filter((e) => findSame([o], e) || (o.group && e.group === o.group));
  const mine = (await reviewOffers(ai, mine0, r.text)).kept;
  st.imgHash = r.hashes;
  st.imgFound = mine.length > 0;
  if (!mine.length) return { found: false, unchanged: false, read: r.read };
  const source: Source = { title: `${o.brand} 官網（圖片）`, url: p.finalUrl, date: today, type: "official", site: new URL(p.finalUrl).hostname };
  changes.push(...mergeOffers(offers, mine, source, today));
  st.birthdayUrl = url;
  delete st.bdHash; // 優惠在圖片裡：每次都看圖片指紋，不看文字指紋
  return { found: true, unchanged: false, read: r.read };
}

/** ②③ 讀一個品牌的官網 */
export async function crawlOfficial(
  ai: GeminiSession,
  o: Offer,
  offers: Offer[],
  state: OfficialState,
  branches: Record<string, Branch[]>,
  today: string,
  timeLeft: () => number = () => Infinity,
): Promise<{ changes: Change[]; branches: number; note: string; aiFailed?: boolean }> {
  const st: OfficialState[string] = (state[o.slug] = { ...state[o.slug], crawlAt: today, crawlCount: (state[o.slug]?.crawlCount ?? 0) + 1 });
  const changes: Change[] = [];
  let branchCount = 0;
  let aiError = "";
  let unchanged = false;
  const site = o.website!;
  const h0 = await openSite(site);
  if ("note" in h0) return { changes, branches: 0, note: (st.note = h0.note) };
  const { home, links } = h0;
  // 加入會員入口：找到就記下來（換了才更新日期）
  const j = joinLink(links, home.finalUrl);
  if (j && j.url !== o.join?.url) o.join = { ...j, at: today };
  const bdLinks = [...new Set([...(st.birthdayUrl ? [st.birthdayUrl] : []), ...birthdayLinks(links)])].slice(0, 3);
  const storeLinks = st.storesUrl ? st.storesUrl.split(" ") : pickLinks(links, [[/門市|分店|據點|店鋪|店舖|門店|store|shop/i, 2], [STORE_LINK, 1]], 4);

  // 官網寫了素食 → Gemini Decision 2 確認是不是真的有素食餐點可選
  if ((o.diet ?? "normal") === "normal" && /素食|蔬食|全素|蛋奶素|vegan|vegetarian/i.test(home.text)) {
    const { text } = htmlToText(home.text);
    const yes = await ai.yes(text.slice(0, 8000), `依這個官網內容，「${o.brand}」有提供素食餐點（或本身是素食餐廳）嗎？`);
    if (yes !== null && yes >= 0.8) o.diet = "veg-option";
  }

  // ② 壽星／會員頁（首頁本身有寫壽星也算）
  const bd = await readBirthdayPages(ai, o, offers, home, bdLinks, st, today, timeLeft);
  changes.push(...bd.changes);
  unchanged = bd.unchanged;
  if (bd.aiError) aiError = bd.aiError;

  // ③ 門市頁（有些品牌依地區分好幾頁，全部合併）
  const found: Branch[] = [];
  const okUrls: string[] = [];
  // 先抓所有門市頁，內容跟上次一樣就沿用舊的分店資料（不花 AI）
  const storePages: { href: string; finalUrl: string; html: string }[] = [];
  for (const href of storeLinks) {
    if (timeLeft() < 45_000) break;
    if (!(await allowedByRobots(href))) continue;
    const p = await getPage(href);
    if (p?.status === 200) storePages.push({ href, finalUrl: p.finalUrl, html: p.text });
  }
  const storeHash = storePages.length ? hashOf(storePages.map((p) => htmlToText(p.html).text).join("|")) : "";
  const sameStores = Boolean(storeHash && storeHash === st.storeHash && branches[o.slug]?.length);
  if (sameStores) branchCount = branches[o.slug]!.length;
  for (const p of sameStores ? [] : storePages) {
    if (timeLeft() < 40_000) break;
    const href = p.href;
    const list = await extractBranches(ai, o, p.finalUrl, p.html, today);
    if (list === undefined) aiError = "AI 失敗（門市頁）";
    if (list?.length) {
      found.push(...list);
      okUrls.push(href);
    }
  }
  if (found.length) {
    // 同地址只留一筆；保留舊資料裡已經算好的座標
    const old = new Map((branches[o.slug] ?? []).map((b) => [normalize(b.address), b]));
    const uniq = new Map(found.map((b) => [normalize(b.address), b]));
    branches[o.slug] = [...uniq.values()].map((b) => {
      const prev = old.get(normalize(b.address));
      return b.lat || !prev?.lat ? b : { ...b, lat: prev.lat, lon: prev.lon, precision: prev.precision };
    });
    o.cities = [...new Set([...(o.cities ?? []), ...found.map((b) => b.city)])];
    branchCount = uniq.size;
    st.storesUrl = okUrls.join(" ");
    st.storeHash = storeHash;
  }
  st.note = `壽星頁${st.birthdayUrl ? (unchanged ? "✓（沒變）" : "✓") : "✗"}${st.imgFound ? "（圖片）" : bd.imgRead ? `（讀圖 ${bd.imgRead} 張）` : ""} 門市${branchCount ? `✓${branchCount}${sameStores ? "（沒變）" : ""}` : "✗"}${aiError ? `（${aiError.slice(0, 60)}）` : ""}`;
  // AI 失敗的話不要等 14 天，下次再試
  if (aiError && !st.birthdayUrl && !branchCount) delete st.crawlAt;
  return { changes, branches: branchCount, note: st.note, aiFailed: Boolean(aiError) && !st.birthdayUrl && !branchCount };
}

/**
 * 地址 → 約略座標（OpenStreetMap Nominatim，每秒最多 1 次，算過就存起來）
 * 中文門牌查不到，所以用「路名＋段、行政區、縣市」查，精度是「這條路附近」。
 */
export async function geocodeRoad(b: Branch): Promise<{ lat: number; lon: number } | null> {
  const rest = b.address.replace(/台/g, "臺").replace(/^\s*\d{3,6}/, "").split(b.district)[1] ?? "";
  const road = rest.match(/^(.+?(?:大道|路|街|道)(?:[一二三四五六七八九十\d]+段)?)/)?.[1];
  if (!road) return null;
  const q = `${road}, ${b.district}, ${b.city}`;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&countrycodes=tw&limit=1&q=${encodeURIComponent(q)}`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j?.[0]) return null;
    return { lat: Number(j[0].lat), lon: Number(j[0].lon) };
  } catch {
    return null;
  }
}
