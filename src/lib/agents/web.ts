import "server-only";
import { BOT_TOKEN, UA } from "./sources";

/** 抓網頁（不經 Next 快取），逾時算失敗 */
export async function getText(url: string, timeoutMs = 15_000): Promise<{ status: number; text: string; finalUrl: string }> {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/html,application/xml,application/rss+xml;q=0.9,*/*;q=0.8", "accept-language": "zh-TW,zh;q=0.9" },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
    redirect: "follow",
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, text: buf.toString("utf8"), finalUrl: res.url || url };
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
    } catch {
      rules = { allow: [], disallow: ["/"] };
    }
    robotsCache.set(u.origin, rules);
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
        date: pick(b, ["news:publication_date", "pubDate", "lastmod", "published", "updated", "dc:date"]) || undefined,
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
  const date = meta("article:published_time") ?? meta("datePublished") ?? meta("pubdate") ?? html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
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
