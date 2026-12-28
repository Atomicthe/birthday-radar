import "server-only";
import { BOT_TOKEN, UA } from "./sources";

/** 一頁最多讀這麼多（超大頁面多半不是文章，讀完只會吃記憶體和時間） */
export const MAX_BYTES = 3_000_000;
/** 429／503 時，對方要我們等的時間在這以內才原地等（再久就這輪先放棄，下一輪再來） */
const MAX_WAIT_MS = 5_000;
/** 同一個網站連續失敗幾次就先停一陣子（斷路器）：不要一直敲已經擋我們或掛掉的網站 */
const TRIP_AFTER = 3;
const TRIP_MS = 10 * 60_000;
const TRIP_MAX_MS = 6 * 3600_000;
const breaker = new Map<string, { fails: number; until: number }>();
/** 斷路器開著（這個網站先不打）時回的狀態碼 */
export const BREAKER_OPEN = 599;

/** 對方的 Retry-After（秒數或日期）→ 毫秒；看不懂就 null */
export function retryAfterMs(v: string | null, now = Date.now()): number | null {
  if (!v) return null;
  if (/^\d+$/.test(v.trim())) return Number(v) * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

/** 從 Content-Type 或 <meta charset> 找編碼（台灣老網站常是 Big5）；預設 UTF-8 */
export function charsetOf(contentType: string | null, head: Uint8Array): string {
  const fromHeader = contentType?.match(/charset=["']?([\w-]+)/i)?.[1];
  const sniff = new TextDecoder("latin1").decode(head.subarray(0, 4096));
  const fromMeta = sniff.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? sniff.match(/<\?xml[^>]+encoding=["']([\w-]+)/i)?.[1];
  const label = (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
  const norm = /^(big5|big5-hkscs|x-x-big5|cp950|ms950)$/.test(label) ? "big5" : label;
  try {
    new TextDecoder(norm);
    return norm;
  } catch {
    return "utf-8";
  }
}

/** 讀回應內容，最多 MAX_BYTES，超過就截斷並關掉連線 */
async function readCapped(res: Response): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    if (n >= MAX_BYTES) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return Buffer.concat(parts).subarray(0, MAX_BYTES);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type GetOpts = {
  /** 條件式請求：上次的 ETag／Last-Modified；沒變的話對方回 304、不傳內容 */
  etag?: string;
  lastModified?: string;
};
export type GetResult = { status: number; text: string; finalUrl: string; type?: string /* 檔案類型，例 text/html、image/jpeg */; etag?: string; lastModified?: string };

/**
 * 抓網頁（不經 Next 快取），逾時算失敗。
 * - 依網頁宣告的編碼解碼（Big5 也讀得懂）
 * - 429／503：照對方的 Retry-After 等（5 秒內），最多重試 2 次
 * - 同一個網站連續失敗 3 次 → 先停 10 分鐘（對方要更久就照對方，最多 6 小時），期間直接回 599
 * - 內容最多讀 3 MB
 */
export async function getText(url: string, timeoutMs = 15_000, opts: GetOpts = {}): Promise<GetResult> {
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  })();
  const b = breaker.get(host);
  if (b && b.until > Date.now()) return { status: BREAKER_OPEN, text: "", finalUrl: url };
  const fail = (wait?: number | null) => {
    const x = breaker.get(host) ?? { fails: 0, until: 0 };
    x.fails++;
    if (x.fails >= TRIP_AFTER) x.until = Date.now() + Math.min(TRIP_MAX_MS, Math.max(TRIP_MS, wait ?? 0));
    breaker.set(host, x);
  };
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          "user-agent": UA,
          accept: "text/html,application/xml,application/rss+xml;q=0.9,*/*;q=0.8",
          "accept-language": "zh-TW,zh;q=0.9",
          ...(opts.etag && { "if-none-match": opts.etag }),
          ...(opts.lastModified && { "if-modified-since": opts.lastModified }),
        },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
        redirect: "follow",
      });
    } catch (e) {
      fail();
      throw e;
    }
    if ((res.status === 429 || res.status === 503) && attempt < 2) {
      const wait = retryAfterMs(res.headers.get("retry-after"));
      await res.body?.cancel().catch(() => {});
      if (wait == null || wait <= MAX_WAIT_MS) {
        await sleep(Math.max(wait ?? 0, 500 * 2 ** attempt));
        continue;
      }
      fail(wait);
      return { status: res.status, text: "", finalUrl: res.url || url };
    }
    if (res.status === 429 || res.status >= 500) fail(retryAfterMs(res.headers.get("retry-after")));
    else breaker.delete(host);
    const buf = res.status === 304 ? new Uint8Array() : await readCapped(res);
    const text = new TextDecoder(charsetOf(res.headers.get("content-type"), buf)).decode(buf);
    return { status: res.status, text, finalUrl: res.url || url, type: res.headers.get("content-type")?.split(";")[0].trim().toLowerCase(), etag: res.headers.get("etag") ?? undefined, lastModified: res.headers.get("last-modified") ?? undefined };
  }
}

/** 合理的日期才收：早於 2000 年、晚於現在 7 天以後的（RSS 偶爾給錯）當成沒寫 */
export function saneDate(d: string | undefined | null, now = Date.now()): string | undefined {
  if (!d) return undefined;
  const t = Date.parse(d.trim());
  if (Number.isNaN(t) || t < Date.UTC(2000, 0, 1) || t > now + 7 * 86400_000) return undefined;
  return d.trim();
}

const ymd = (y: string, m: string, d: string) => (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}T00:00:00+08:00` : undefined);
const YMD = "(20[0-2]\\d)\\s*[年/.-]\\s*(\\d{1,2})\\s*[月/.-]\\s*(\\d{1,2})";

/** 網頁沒有標準的日期標記時，找頁面上看得到的發布日（class 有 date/time/publish 的欄位、「發布時間：」、網址裡的日期） */
export function visibleDate(html: string, url = ""): string | undefined {
  const now = Date.now();
  const ok = (d?: string) => (saneDate(d) && Date.parse(d!) <= now + 86400_000 ? d : undefined);
  const inUrl = url.match(/\/(20[0-2]\d)[/-]?(0[1-9]|1[0-2])[/-]?(0[1-9]|[12]\d|3[01])(?:\/|-|_|$)/);
  if (inUrl) return ok(ymd(inUrl[1], inUrl[2], inUrl[3]));
  // 只看標題附近：側欄「熱門文章」也有日期，不是這一篇的
  const h1 = html.search(/<h1[\s>]/i);
  if (h1 >= 0) {
    const near = html.slice(Math.max(0, h1 - 3_000), h1 + 8_000);
    const m = near.match(new RegExp(`class=["'][^"']*(?:date|time|publish)[^"']*["'][^>]*>\\s*(?:<[^>]+>\\s*)*${YMD}`, "i"));
    const d = m && ok(ymd(m[1], m[2], m[3]));
    if (d) return d;
  }
  const p = html.match(new RegExp(`(?:發布|發佈|刊登|上稿|出刊)(?:時間|日期|於)?\\s*[：:]?\\s*(?:<[^>]+>\\s*)*${YMD}`));
  return (p && ok(ymd(p[1], p[2], p[3]))) || undefined;
}

/** 搜尋結果頁、標籤頁：只拿來找文章連結，不能當成一篇文章讀（內容是很多篇的摘要，日期也不對） */
export const isListing = (url: string) => /[?&](?:q|s|k|keyword|query)=|\/search(?:[/?]|$)|\/(?:tags?|hashtag|keyword|topics?|label)\//i.test(url);

const DAY = 86400_000;
const taipei = (t: number) => new Date(t + 8 * 3600_000).toISOString().slice(0, 10);
/**
 * 這篇文章是哪一天的：來源清單給的 → 網頁標的 → 看得到的發布日 → 內文寫的最後日期（一個月前就結束＝舊文章）。
 * 都沒有就是「日期不明」：先用今天，但不能拿來蓋掉有日期的資料（2019 年的舊文曾經因此變成最新的）。
 */
export function articleDay(given: string | undefined, html: string, text: string, url: string, today: string): { day: string; undated?: true } {
  if (given) return { day: given };
  const d = htmlDate(html) ?? visibleDate(html, url);
  if (d) return { day: taipei(Date.parse(d)) };
  const all = [...text.matchAll(new RegExp(YMD, "g"))].flatMap((m) => ymd(m[1], m[2], m[3]) ?? []).map((x) => taipei(Date.parse(x))).sort();
  const last = all.at(-1);
  if (last && Date.parse(last) < Date.parse(today) - 30 * DAY) return { day: last };
  return { day: today, undated: true };
}

/* ───────── robots.txt ───────── */

type Rules = { allow: string[]; disallow: string[] };
const robotsCache = new Map<string, Rules>();

function parseRobots(txt: string): Rules {
  // 取「針對我們」的群組；沒有就用 User-agent: *
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, k, v] = m;
    const key = k.toLowerCase();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], allow: [], disallow: [] }));
      cur.agents.push(v.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "allow" && v) cur.allow.push(v);
    if (key === "disallow" && v) cur.disallow.push(v);
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== "*" && BOT_TOKEN.includes(a)));
  const star = groups.filter((g) => g.agents.includes("*"));
  const g = mine ?? { allow: star.flatMap((s) => s.allow), disallow: star.flatMap((s) => s.disallow) };
  return { allow: g.allow, disallow: g.disallow };
}

const toRe = (p: string) => new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));

/** robots.txt 允許才讀；robots.txt 讀不到（404）視為允許，連線失敗視為不允許 */
export async function allowedByRobots(url: string): Promise<boolean> {
  const u = new URL(url);
  let rules = robotsCache.get(u.origin);
  if (!rules) {
    try {
      const r = await getText(`${u.origin}/robots.txt`, 8_000);
      rules = r.status >= 400 && r.status < 500 ? { allow: [], disallow: [] } : r.status === 200 ? parseRobots(r.text) : { allow: [], disallow: ["/"] };
      // 確定的答案（200／4xx）才記住；網站暫時掛掉或斷路器開著時這次先當不允許，之後再問
      if (r.status === 200 || (r.status >= 400 && r.status < 500)) robotsCache.set(u.origin, rules);
    } catch {
      rules = { allow: [], disallow: ["/"] };
    }
  }
  const p = u.pathname + u.search;
  // 最長規則優先
  let best = { len: -1, allow: true };
  for (const a of rules.allow) if (toRe(a).test(p) && a.length > best.len) best = { len: a.length, allow: true };
  for (const d of rules.disallow) if (toRe(d).test(p) && d.length > best.len) best = { len: d.length, allow: false };
  return best.allow;
}

/* ───────── RSS / sitemap ───────── */

export type FeedItem = { title: string; url: string; date?: string };

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();

const pick = (b: string, tags: string[]) => {
  for (const t of tags) {
    const m = b.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`));
    if (m) return decode(m[1]);
  }
  return "";
};

/** 解析 RSS／Atom／sitemap，回傳標題、網址、日期 */
export function parseFeed(xml: string): { items: FeedItem[]; children: string[] } {
  const children = [...xml.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)].map((m) => pick(m[1], ["loc"])).filter(Boolean);
  const blocks = [...xml.matchAll(/<(item|url|entry)>([\s\S]*?)<\/\1>/g)].map((m) => m[2]);
  const items = blocks
    .map((b) => {
      const link = pick(b, ["link", "loc"]) || (b.match(/<link[^>]+href="([^"]+)"/)?.[1] ?? "");
      return {
        title: pick(b, ["news:title", "title", "image:title"]),
        url: decode(link),
        date: saneDate(pick(b, ["news:publication_date", "pubDate", "lastmod", "published", "updated", "dc:date"])),
      };
    })
    .filter((i) => i.url.startsWith("http"));
  return { items, children };
}

/** 日期字串 → 台灣的那一天 */
export const dayOf = (d?: string) => {
  const t = d ? Date.parse(d) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t + 8 * 3600_000).toISOString().slice(0, 10);
};

/** 這份清單裡最新一篇的日期（台灣時間）；都沒寫日期就 undefined */
export const newestDay = (items: FeedItem[]) =>
  items.map((i) => dayOf(i.date)).reduce<string | undefined>((a, d) => (d && (!a || d > a) ? d : a), undefined);

/* ───────── 文章內文 ───────── */

const metaOf = (html: string, name: string) =>
  html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*content=["']([^"']+)`, "i"))?.[1] ??
  html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["']${name}["']`, "i"))?.[1];
/** 網頁標準標記的發布日 */
export const htmlDate = (html: string) => saneDate(metaOf(html, "article:published_time") ?? metaOf(html, "datePublished") ?? metaOf(html, "pubdate") ?? html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1]);

/** HTML → 純文字（只保留內文區塊；用來給 Gemini 讀和查核，不存檔不發布） */
/** 新聞中間夾的廣告連結（「➤好評延長！某某年菜 $3,899➔【立即訂購】」）：不是報導內容 */
const AD_LINE = /^[^\n]{0,80}【\s*立即(?:訂購|購買|搶購|選購|下單)\s*】[ ]*$/gm;
export function htmlToText(html: string): { text: string; title: string; date?: string } {
  const title = decode(metaOf(html, "og:title") ?? html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const date = htmlDate(html);
  let body = html.replace(/<(script|style|noscript|svg|iframe|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, " ");
  const article = body.match(/<article[\s\S]*?<\/article>/i)?.[0];
  if (article && article.length > 2000) body = article;
  const text = decode(
    body
      .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))),
  )
    .replace(/[ \t]+/g, " ")
    .replace(AD_LINE, "")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  return { text: text.slice(0, 60_000), title, date };
}

/** 頁面上的連結（官網探索用）：回傳絕對網址與連結文字 */
export function linksOf(html: string, base: string): { href: string; text: string }[] {
  const out: { href: string; text: string }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const href = new URL(decode(m[1]), base).toString();
      if (!href.startsWith("http")) continue;
      const text = decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 60);
      out.push({ href, text });
    } catch {}
  }
  return out;
}

/** 從 HTML 裡找地圖座標（Google 地圖連結、JSON 的 lat/lng），讓 AI 能對應到分店 */
export function coordsHints(html: string): string[] {
  const out = new Set<string>();
  const add = (lat: number, lon: number) => {
    if (lat > 21.8 && lat < 26.5 && lon > 118 && lon < 122.5) out.add(`${lat.toFixed(6)},${lon.toFixed(6)}`);
  };
  for (const m of html.matchAll(/[@=](\d{2}\.\d{4,}),\s*(\d{3}\.\d{4,})/g)) add(Number(m[1]), Number(m[2]));
  for (const m of html.matchAll(/"lat(?:itude)?"\s*:\s*"?(\d{2}\.\d{4,})"?\s*,\s*"(?:lng|lon|longitude)"\s*:\s*"?(\d{3}\.\d{4,})/gi)) add(Number(m[1]), Number(m[2]));
  return [...out].slice(0, 400);
}
