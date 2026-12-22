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
export type GetResult = { status: number; text: string; finalUrl: string; etag?: string; lastModified?: string };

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
    return { status: res.status, text, finalUrl: res.url || url, etag: res.headers.get("etag") ?? undefined, lastModified: res.headers.get("last-modified") ?? undefined };
  }
}

/** 合理的日期才收：早於 2000 年、晚於現在 7 天以後的（RSS 偶爾給錯）當成沒寫 */
export function saneDate(d: string | undefined | null, now = Date.now()): string | undefined {
  if (!d) return undefined;
  const t = Date.parse(d.trim());
  if (Number.isNaN(t) || t < Date.UTC(2000, 0, 1) || t > now + 7 * 86400_000) return undefined;
  return d.trim();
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

/* ───────── 文章內文 ───────── */

/** HTML → 純文字（只保留內文區塊；用來給 Gemini 讀和查核，不存檔不發布） */
export function htmlToText(html: string): { text: string; title: string; date?: string } {
  const meta = (name: string) =>
    html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*content=["']([^"']+)`, "i"))?.[1] ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["']${name}["']`, "i"))?.[1];
  const title = decode(meta("og:title") ?? html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const date = saneDate(meta("article:published_time") ?? meta("datePublished") ?? meta("pubdate") ?? html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1]);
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
