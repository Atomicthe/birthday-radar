import "server-only";
import { createHash } from "node:crypto";
import { siteLabel, mentions } from "../article-sources";
import { shared, clues } from "../article-photo";
import { endOf } from "../article-dates";
import { imageInfo, type ImageInfo } from "../image-size";
import { marketOf } from "../market";
import type { Offer } from "../offers";
import type { DrinkState } from "./drinks";
import type { GeminiSession } from "./gemini";
import { needsRender, renderEnabled, renderHtml } from "./render";
import { UA } from "./sources";
import { allowedByRobots, getText, linksOf } from "./web";
import type { Article, ArticleImage, ArticleState } from "./writer";

/**
 * 替文章找「對應的活動照片」：
 * - 只用品牌自己官網上的圖（網址引用，不下載、不轉存），註明出處並連回那個活動頁。媒體的新聞照片有著作權，不用。
 * - 找法：品牌的活動頁 → 標題跟文章優惠對得上的那幾則 → 裡面的主圖；再加上首頁輪播圖。
 * - 核對：AI（Lite，一篇一次）看圖說它在宣傳文章裡的哪一項、圖上寫什麼；
 *   程式再查一次——圖上的字或活動標題要跟那一項有共同的商品名或價錢，活動已經結束的、菸酒廣告不用。
 * - 找不到就不放，頁面自動用 emoji 封面。
 */

/** 活動圖放在哪一頁（首頁看不到、或首頁是舊圖的）。js：要跑程式才看得到 */
type Page = { url: string; js?: true };
const PAGES: [RegExp, Page[]][] = [
  [/星巴克|starbucks/i, [{ url: "https://www.starbucks.com.tw/stores/allevent.jspx" }, { url: "https://www.starbucks.com.tw/home/index.jspx" }]],
  [/7-?eleven|7-?11|小七|city ?cafe/i, [{ url: "https://www.citycafe.com.tw/notice.aspx" }, { url: "https://www.citycafe.com.tw/event/24reservecafe/index.html" }, { url: "https://www.7-11.com.tw/", js: true }]],
  [/萊爾富|hi-?life/i, [{ url: "https://www.hilife.com.tw/page/activity", js: true }]],
  [/ok ?(?:mart|超商)/i, [{ url: "https://www.okmart.com.tw/promotion_reference" }]],
  [/必勝客|pizza ?hut/i, [{ url: "https://www.pizzahut.com.tw/" }]],
  [/漢堡王|burger ?king/i, [{ url: "https://www.burgerking.com.tw/" }]],
  [/肯德基|kfc/i, [{ url: "https://www.kfcclub.com.tw/", js: true }]],
  [/85 ?(?:度|℃) ?c/i, [{ url: "https://www.85cafe.com/" }]],
  [/路易莎|louisa/i, [{ url: "https://www.louisacoffee.co/" }]],
  [/cama/i, [{ url: "https://www.camacafe.com/" }]],
  [/coco/i, [{ url: "https://www.coco-tea.com/news" }, { url: "https://www.coco-tea.com/" }]],
  [/可不可/, [{ url: "https://kebuke.com/" }]],
  [/功夫茶/, [{ url: "https://www.kungfutea.com.tw/" }]],
  [/cafe ?!? ?n(?![a-z])/i, [{ url: "https://www.cafein.com.tw/" }]],
  [/茶湯會|tp ?tea/i, [{ url: "https://www.tptea.com.tw/" }]],
  [/王品|原燒|西堤|陶板屋|夏慕尼|藝奇|^聚|石二鍋|品田|青花驕|和牛涮|肉次方|尬鍋|享鴨|莆田|丰禾|就饗|阪前|12mini/, [{ url: "https://www.wowfms.com/news.php" }]],
];
/** 這個品牌的官網頁面（先活動頁，再用我們查過的官網首頁） */
export function pagesFor(brand: string, sites: (string | undefined)[]): Page[] {
  const known = PAGES.filter(([re]) => re.test(brand)).flatMap(([, p]) => p);
  const seen = new Set(known.map((p) => new URL(p.url).hostname.replace(/^www\./, "")));
  const more = sites.flatMap((s): Page[] => {
    if (!s || !/^https?:\/\//.test(s)) return [];
    const h = new URL(s).hostname.replace(/^www\./, "");
    if (seen.has(h) || /facebook|instagram|threads|line\.me|linktr/.test(h)) return [];
    seen.add(h);
    return [{ url: s }];
  });
  return [...known, ...more].slice(0, 4);
}

/* ───────── 從網頁挑出可能的圖 ───────── */

/** 商標、按鈕、分享用的通用圖；只看檔名和資料夾，不看網域（online 裡面有 line） */
const GENERIC = /(?:^|[/_.-])(?:logo\w*|icons?|fb|facebook|ig|instagram|youtube|share|social|line|qr|qr-?code|btn|button|arrow\w*|favicon\S*|default|no-?image|not-found|placeholder|blank|loading|mask|sprite|nav\w*|footer\w*|header\w*|bg|gotop|appstore|googleplay|app_icon)(?=[/_.\d-]|$)/i;
const URL_RE = /\.(?:jpe?g|png|webp)(?:[?#]|$)/i;
export type PageImage = { url: string; ctx: string };

const attrs = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1].toLowerCase(), (m[2] ?? m[3] ?? "").replace(/&amp;/g, "&").trim()]));
/** 只留看得到的字；切到一半的標籤（結尾的「<img src=…」）也拿掉 */
const strip = (h: string) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/<[^<]*$/, " ").replace(/&(?:[a-z]+|#\d+);/gi, " ").replace(/\s+/g, " ").trim();
const biggest = (srcset?: string) => srcset?.split(/,\s+/).map((x) => x.trim().split(/\s+/)).sort((a, b) => parseFloat(b[1] ?? "0") - parseFloat(a[1] ?? "0"))[0]?.[0];

/** 頁面上的圖，附上旁邊的說明文字（圖說、連到同一頁的標題、後面接著的字） */
export function pageImages(html: string, base: string): PageImage[] {
  const body = html
    .replace(/<(header|footer|nav|script|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    // 同一張圖的手機版、電腦版只留一張（橫的優先），不然會佔掉好幾個名額
    .replace(/<picture\b[^>]*>([\s\S]*?)<\/picture>/gi, (all, inner: string) => {
      const wide = inner.match(/<source\b[^>]*(?:landscape|min-width)[^>]*>/i)?.[0];
      const img = inner.match(/<img\b[^>]*>/i)?.[0] ?? "";
      const alt = attrs(img).alt?.replace(/"/g, "");
      return wide ? wide.replace(/^<source/i, `<source alt="${alt ?? ""}"`) : img || all;
    });
  // 同一個連結常常拆成「圖」和「標題」兩個 <a>：先記下每個網址的標題
  const titles = new Map<string, string>();
  for (const l of linksOf(body, base)) if (l.text.length > (titles.get(l.href)?.length ?? 0)) titles.set(l.href, l.text);
  const out = new Map<string, PageImage>();
  const add = (src: string | undefined, ctx: string) => {
    if (!src || !URL_RE.test(src)) return;
    let u: URL;
    try {
      u = new URL(src, base);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol) || GENERIC.test(u.pathname)) return;
    u.protocol = "https:"; // http 的圖放在 https 頁面會被瀏覽器擋；能不能用 https 打開，下載時就知道
    const had = out.get(u.href);
    const text = ctx.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!had) out.set(u.href, { url: u.href, ctx: text });
    else if (text.length > had.ctx.length) had.ctx = text;
  };
  for (const m of body.matchAll(/<(img|source)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const w = Number(a.width ?? 0);
    if (w && w < 200) continue;
    const before = body.slice(Math.max(0, m.index - 600), m.index);
    const open = before.lastIndexOf("<a ");
    let link = "";
    if (open >= 0 && !before.slice(open).includes("</a>")) {
      try {
        link = titles.get(new URL(attrs(before.slice(open)).href ?? "", base).href) ?? "";
      } catch {}
    }
    const after = strip(body.slice(m.index + m[0].length, m.index + m[0].length + 500)).slice(0, 80);
    const ctx = [a.alt, a.title, link, after].filter(Boolean).join(" ");
    const src = [a["data-src"], a["data-original"], a["data-lazy-src"], a["data-lazy"], biggest(a["data-srcset"]), biggest(a.srcset), a.src].find((x) => x && URL_RE.test(x));
    add(src, ctx);
  }
  for (const m of body.matchAll(/<[^<>]+url\(\s*(?:&quot;|["'])?([^"')&]+)[^<>]*>/gi)) add(m[1], strip(body.slice(m.index, m.index + 600)).slice(0, 80));
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]*>/i)?.[0];
  if (og) add(attrs(og).content, strip(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? ""));
  return [...out.values()];
}

/** 檔名或路徑裡的日期（20261218…、/261223/）：品牌官網常把舊圖留在頁面上 */
export function urlDay(url: string): string | undefined {
  const p = decodeURI(new URL(url).pathname);
  const m = p.match(/(?<!\d)(20[2-3]\d)[-/]?(0[1-9]|1[0-2])[-/]?(0[1-9]|[12]\d|3[01])/) ?? p.match(/(?<!\d)(2\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/);
  return m ? `${m[1].length === 2 ? `20${m[1]}` : m[1]}-${m[2]}-${m[3]}` : undefined;
}
const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400_000;

/* ───────── 文章裡可以配圖的項目 ───────── */

export type PhotoItem = { label: string; text: string; /** 整篇文章的主題（只用來選封面） */ theme?: true };
export function photoItems(a: Pick<Article, "title" | "layout" | "sections">): PhotoItem[] {
  const out: PhotoItem[] = [];
  const bare = (s: string) => s.replace(/^[^\p{L}\p{N}「『《【]+/u, "").trim();
  const line = (x: string, head: string) => {
    const t = bare(x);
    if (clues(t).size) out.push({ label: [...t].slice(0, 30).join(""), text: `${t}｜${bare(head)}` });
  };
  let head = "";
  if (a.layout?.length)
    for (const b of a.layout) {
      if (b.t === "h") head = b.text;
      else if (b.t === "deals") for (const d of b.deals) out.push({ label: d.name, text: `${d.name} ${d.offer} ${d.note}｜${bare(head)}` });
      else if (b.t === "list") for (const x of b.items) line(x, head);
    }
  else for (const s of a.sections) for (const x of s.items) line(x, s.h);
  return out.length ? [...out.slice(0, 36), { label: a.title, text: a.title, theme: true }] : [];
}

/* ───────── 下載、看圖、配對 ───────── */

type Shot = { url: string; page: string; brand: string; ctx: string; buf: Buffer; info: ImageInfo; hash: string };
const MAX_SHOTS = 18;
/** 一次送給 AI 看的圖加起來最多這麼大（Gemini 一次請求上限 20 MB，base64 會變大三分之一） */
const MAX_BYTES = 13_000_000;

async function load(p: Page): Promise<{ html: string; url: string } | null> {
  if (!(await allowedByRobots(p.url))) return null;
  if (p.js && renderEnabled()) {
    const html = await renderHtml(p.url);
    if (html) return { html, url: p.url };
  }
  const r = await getText(p.url).catch(() => null);
  if (!r || r.status !== 200) return null;
  if (needsRender(r.text) && renderEnabled()) {
    const html = await renderHtml(r.finalUrl);
    if (html) return { html, url: r.finalUrl };
  }
  return { html: r.text, url: r.finalUrl };
}
/** 圖檔還在、尺寸夠大、比例正常才用 */
export async function fetchPhoto(url: string): Promise<{ buf: Buffer; info: ImageInfo } | null> {
  if (!url.startsWith("https://") || !(await allowedByRobots(url))) return null;
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000), cache: "no-store" }).catch(() => null);
  if (!r || r.status !== 200) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  const info = imageInfo(buf);
  if (!info || buf.length < 15_000 || buf.length > 2_500_000) return null;
  const ratio = info.w / info.h;
  return info.w >= 320 && info.h >= 180 && ratio >= 0.6 && ratio <= 3 ? { buf, info } : null;
}

/** 「1 月壽星」「12月份…生日禮」講的是哪個月 */
const birthMonth = (s: string) => s.match(/(\d{1,2})\s*月份?[^\d]{0,6}(?:壽星|生日)/)?.[1];
const LIST_PAGE = /最新消息|最新活動|活動訊息|優惠活動|好康|當期優惠|檔期優惠|限時|新聞|news|event|promo|campaign/i;
/** 一個品牌最多拿幾張候選圖 */
async function shotsOf(brand: string, pages: Page[], want: string, today: string, max: number, stop: () => boolean): Promise<Shot[]> {
  const cands: (PageImage & { page: string; from: string; score: number })[] = [];
  const host = (u: string) => new URL(u).hostname.split(".").slice(-3).join(".");
  let followed = 0;
  // 有幾個共同線索；同一個月的壽星禮（「1 月份壽星專屬生日禮」）一定要點進去看
  const month = birthMonth(want);
  const near = (t: string) => shared(want, t, brand) + (month && birthMonth(t) === month ? 5 : 0);
  const visit = async (p: Page, bonus: number, depth: number, from: string) => {
    if (stop()) return;
    const got = await load(p);
    if (!got) return;
    pageImages(got.html, got.url).forEach((im, n) => {
      const d = urlDay(im.url);
      const age = d ? days(today, d) : undefined;
      // 檔名寫著半年多以前的：舊活動，不用
      if (age !== undefined && age > 200) return;
      const fresh = age === undefined ? 0 : age > 100 ? -4 : age > -30 && age <= 45 ? 2 : 0;
      cands.push({ ...im, page: got.url, from, score: bonus + fresh + Math.min(5, near(im.ctx)) * 2 - n * 0.05 });
    });
    if (depth <= 0) return;
    const links = linksOf(got.html, got.url).filter((l) => l.text && host(l.href) === host(got.url) && l.href !== got.url);
    const hits = links.map((l) => ({ ...l, n: near(l.text) })).filter((l) => l.n >= 2).sort((a, b) => b.n - a.n);
    const seen = new Set<string>();
    for (const l of hits.filter((x) => !seen.has(x.href) && seen.add(x.href)).slice(0, 7)) {
      if (followed++ >= 10) break;
      await visit({ url: l.href }, 3 + Math.min(4, l.n), 0, l.href);
    }
    // 首頁上沒有對得上的標題：再看一頁「最新消息／優惠活動」
    if (!hits.length && depth > 1) {
      const list = links.find((l) => LIST_PAGE.test(l.text));
      if (list) await visit({ url: list.href }, 1, 1, from);
    }
  };
  for (const p of pages) await visit(p, 0, 2, p.url);
  const out: Shot[] = [];
  const tried = new Set<string>();
  // 每一頁輪流拿最好的一張：不要整批都是同一頁的圖（咖啡活動、麵包活動常常在不同頁）
  const rank = new Map<string, number>();
  const turn = cands.sort((a, b) => b.score - a.score).map((c) => {
    const n = rank.get(c.from) ?? 0;
    rank.set(c.from, n + 1);
    return { ...c, turn: c.score - n };
  });
  for (const c of turn.sort((a, b) => b.turn - a.turn)) {
    if (out.length >= max || tried.size >= max * 3 || stop()) break;
    if (tried.has(c.url)) continue;
    tried.add(c.url);
    const got = await fetchPhoto(c.url).catch(() => null);
    if (!got) continue;
    const hash = createHash("sha1").update(got.buf).digest("hex").slice(0, 12);
    if (!out.some((s) => s.hash === hash)) out.push({ ...got, hash, url: c.url, page: c.page, brand, ctx: c.ctx });
  }
  return out;
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    images: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          n: { type: "INTEGER", description: "第幾張圖" },
          item: { type: "INTEGER", description: "對到文章的第幾項；都不是就 0" },
          text: { type: "STRING", description: "圖上最大的活動名稱、商品名稱和價錢，照抄，40 字內；沒有字就空字串" },
          until: { type: "STRING", description: "圖上寫的活動結束日，照抄（例如「12/28」「2027/1/5」；圖上沒寫年份就不要自己加）；沒寫就空字串" },
          ban: { type: "BOOLEAN", description: "菸酒廣告、徵才、公告、純商標、門市外觀" },
        },
        required: ["n", "item", "text", "until", "ban"],
      },
    },
  },
  required: ["images"],
};
export type Seen = { n: number; item: number; text: string; until: string; ban: boolean };
const PROMPT = (shots: Pick<Shot, "brand" | "ctx">[], items: PhotoItem[]) => `這 ${shots.length} 張圖來自品牌官網，依序是：
${shots.map((s, i) => `${i + 1}. ${s.brand}${s.ctx ? `（圖旁邊的字：${s.ctx.slice(0, 60)}）` : ""}`).join("\n")}

一篇文章介紹了這些優惠：
${items.map((x, i) => `${i + 1}. ${x.text}`).join("\n")}

每一張圖都回答：它在宣傳文章裡的哪一項？要圖上的商品、活動名稱或文字明確是同一個活動才算；只是同品牌的其他商品、其他檔期、一般形象圖，item 都填 0。最後一項是整篇文章的主題，圖在講同一個主題（例如同一個月的壽星禮）但對不到前面任何一項時才填它。`;

/** 核對 AI 的配對：圖上的字或活動標題要跟那一項至少有兩個共同線索（只有一個字詞碰巧一樣不算）；結束了的、菸酒類、別家的、別的月份的不用 */
export function matchShots(shots: Pick<Shot, "brand" | "ctx" | "hash">[], items: PhotoItem[], seen: Seen[], date: string, brands: string[]): { shot: number; item: number }[] {
  const many = brands.length > 1;
  const used = new Set<number>();
  const out: { shot: number; item: number; n: number }[] = [];
  const theme = items.findIndex((x) => x.theme);
  for (const s of seen) {
    const shot = shots[s.n - 1];
    if (!shot || s.ban) continue;
    const end = s.until && endOf(s.until, date);
    if (end && end < date) continue;
    const said = `${s.text} ${shot.ctx}`;
    const month = birthMonth(said);
    /** 圖和第 i 項有幾個共同線索；別家的、別的月份的是 0 */
    const score = (i: number, text = items[i].text.split("｜")[0]) => {
      if (items[i].theme) return 0;
      const m = birthMonth(items[i].text);
      if (m && month && m !== month) return 0;
      // 很多家的文章：圖是哪一家的，就只能配那一家的優惠
      return many && !mentions(items[i].text, shot.brand) ? 0 : shared(text, said, shot.brand);
    };
    const pick = s.item - 1;
    if (items[pick] && score(pick) >= 2) {
      out.push({ shot: s.n - 1, item: pick, n: score(pick) });
      continue;
    }
    // AI 讀對了字、編號卻填錯或填 0（同一張圖每次回答會不同）：圖上的字和某一項的名稱明顯是同一個、而且只像那一項，就用那一項
    const best = items.map((x, i) => ({ i, n: score(i, x.label) })).sort((a, b) => b.n - a.n);
    // 第二名如果只是同一款的不同組合（「花圈比薩」和「花圈比薩＋QQ 球」），放哪一項都對
    const rival = best.slice(1).find((x) => x.n * 2 > best[0].n && shared(items[x.i].label, items[best[0].i].label) < 4);
    if (best[0]?.n >= 4 && !rival) out.push({ shot: s.n - 1, item: best[0].i, n: best[0].n });
    // 整篇主題：只認「同一個月的壽星禮」，其他的一定要對到某一項優惠
    else if (theme >= 0 && month && birthMonth(items[theme].text) === month) out.push({ shot: s.n - 1, item: theme, n: 1 });
  }
  // 一項只配一張（最對得上的），一張也只用一次
  return out
    .sort((a, b) => b.n - a.n || a.shot - b.shot)
    .filter((x) => !used.has(1000 + x.item) && !used.has(x.shot) && used.add(1000 + x.item) && used.add(x.shot))
    .sort((a, b) => a.item - b.item)
    .map(({ shot, item }) => ({ shot, item }));
}

type Ctx = { drinks: DrinkState; offers: Offer[]; timeLeft?: () => number };
const MAX_BODY = 4;

export async function findPhotos(ai: GeminiSession, a: Article, ctx: Ctx): Promise<{ image?: ArticleImage; photos: ArticleImage[]; note: string }> {
  const items = photoItems(a);
  if (!items.length || !a.brands.length) return { photos: [], note: "文章沒有可以配圖的項目" };
  const stop = () => (ctx.timeLeft?.() ?? Infinity) < 70_000;
  // 標題寫到的品牌先找，再來是講得最具體的（「5 層 BBQ 犇牛堡回歸」比「買一送一」容易對到圖）；很多家的文章每家最多 3 張
  const detail = (name: string) => Math.max(0, ...items.filter((x) => mentions(x.text, name)).map((x) => Math.min(6, shared(x.text.split("｜")[0], x.text, name))));
  // 每週文章的新品寫成「漢堡王：5 層 BBQ 犇牛堡回歸」，不一定在「文中品牌」裡
  const extraBrands = items.flatMap((x) => x.label.match(/^([^：:]{2,14})[：:]/)?.[1] ?? []).filter((n) => PAGES.some(([re]) => re.test(n)) && !a.brands.some((b) => mentions(n, b.name)));
  const brands: Article["brands"] = [...a.brands, ...[...new Set(extraBrands)].map((name) => ({ name }))];
  const weight = new Map(brands.map((b) => [b.name, (mentions(a.title, b.name) ? 10 : 0) + (PAGES.some(([re]) => re.test(b.name)) ? 3 : 0) + detail(b.name)]));
  const order = [...brands].sort((x, y) => weight.get(y.name)! - weight.get(x.name)!);
  const each = order.length > 1 ? 3 : MAX_SHOTS;
  const shots: Shot[] = [];
  let tried = 0;
  for (const b of order) {
    if (shots.length >= MAX_SHOTS || tried >= 9 || stop()) break;
    const offer = b.slug ? ctx.offers.find((o) => o.slug === b.slug) : undefined;
    const pages = pagesFor(b.name, [b.key ? ctx.drinks.brands[b.key]?.site : undefined, offer?.website, marketOf(b.name)?.site]);
    if (!pages.length) continue;
    tried++;
    const mine = order.length > 1 ? items.filter((x) => mentions(x.text, b.name)) : items;
    const want = [a.title, ...(mine.length ? mine : items).map((x) => x.text)].join(" ");
    const got = await shotsOf(b.name, pages, want, a.date, Math.min(each, MAX_SHOTS - shots.length), stop).catch(() => []);
    for (const s of got) if (!shots.some((x) => x.hash === s.hash) && shots.reduce((n, x) => n + x.buf.length, s.buf.length) <= MAX_BYTES) shots.push(s);
  }
  if (!shots.length) return { photos: [], note: `${tried} 個官網都沒有可用的圖` };
  const r = await ai.json<{ images: Seen[] }>(PROMPT(shots, items), SCHEMA, { images: shots.map((s) => ({ mimeType: s.info.type, data: s.buf.toString("base64") })), job: "look", timeoutMs: 60_000 });
  if (!r.data) return { photos: [], note: `看圖沒有回應（${r.error ?? ""}）` };
  const pairs = matchShots(shots, items, r.data.images ?? [], a.date, brands.map((b) => b.name));
  const list = pairs.map(({ shot, item }): ArticleImage => {
    const s = shots[shot];
    const site = new URL(s.page).hostname.replace(/^www\./, "");
    const { label, theme } = items[item];
    const by = byOf(s.brand, site);
    return { url: s.url, page: s.page, site, ...(by && { by }), alt: (theme ? r.data!.images.find((x) => x.n === shot + 1)?.text || s.ctx || label : mentions(label, s.brand) ? label : `${s.brand.split(/[／/]/)[0]}：${label}`).slice(0, 60), about: label, w: s.info.w, h: s.info.h };
  });
  // 封面：標題講的那一項優先
  const lead = list.map((p, i) => ({ p, n: shared(p.alt, a.title) + (mentions(a.title, shots[pairs[i].shot].brand) ? 1 : 0) + (items[pairs[i].item].theme ? 5 : 0) })).sort((x, y) => y.n - x.n)[0]?.p;
  return { image: lead, photos: list.filter((p) => p !== lead).slice(0, MAX_BODY), note: list.length ? `配了 ${list.length} 張活動照片` : `看了 ${shots.length} 張官網圖，沒有對得上的` };
}
/** 出處寫的名字：「星巴克官網」；品牌名太長或查得到媒體名稱就用網域 */
const byOf = (brand: string, site: string) => {
  const b = brand.split(/[／/（(]/)[0].trim();
  return /wowfms/.test(site) ? "王品瘋美食" : siteLabel(site) !== site ? siteLabel(site) : b.length <= 12 ? b : undefined;
};

/* ───────── 每輪補圖、檢查舊圖 ───────── */

const TRIES = 4;
const RECENT = 14;
const apply = (a: Article, r: { image?: ArticleImage; photos: ArticleImage[] }) => {
  if (r.image) a.image = r.image;
  else delete a.image;
  if (r.photos.length) a.photos = r.photos;
  else delete a.photos;
};
/** 新文章寫好就找圖；找不到記一次，之後幾天再試（活動頁常常晚一兩天才上） */
export async function addPhotos(ai: GeminiSession, a: Article, today: string, ctx: Ctx): Promise<string> {
  const r = await findPhotos(ai, a, ctx);
  apply(a, r);
  a.photo = { tries: (a.photo?.tries ?? 0) + 1, at: today, checked: today };
  return r.note;
}

/** 圖還在不在：true＝在、false＝確定不見了或不是圖、null＝這次連不上，下次再看 */
export async function photoAlive(url: string): Promise<boolean | null> {
  const r = await fetch(url, { headers: { "user-agent": UA, range: "bytes=0-65535" }, signal: AbortSignal.timeout(12_000), cache: "no-store" }).catch(() => null);
  if (!r) return null;
  if (r.status === 404 || r.status === 410) return false;
  if (r.status !== 200 && r.status !== 206) return null;
  const reader = r.body?.getReader();
  const first = await reader?.read().catch(() => undefined);
  await reader?.cancel().catch(() => {});
  if (!first?.value) return null;
  const b = first.value;
  return (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0x52 && b[1] === 0x49);
}

/**
 * 每輪：① 一週檢查一次舊照片，官網撤下的拿掉（封面沒了就由內文的遞補）② 替還沒有照片的新文章再找一次（一輪 1 篇）。
 * packed：照片由人工選好、寫在 src/data/articles.json 的，不用找。回傳有變動的文章（頁面要更新）。
 */
export async function photoRound(ai: GeminiSession, state: ArticleState, today: string, ctx: Ctx, packed: (slug: string) => boolean, alive = photoAlive): Promise<{ changed: string[]; notes: string[] }> {
  const changed: string[] = [];
  const notes: string[] = [];
  // 舊程式挑的（沒記是哪一項活動）：沒核對過，拿掉重找。12/28 星巴克新品那篇配到上一檔的聯名照
  for (const a of state.list) {
    if (!a.image || a.image.about || packed(a.slug)) continue;
    apply(a, { photos: [] });
    a.photo = undefined;
    changed.push(a.slug);
    notes.push(`照片：「${a.title.slice(0, 14)}…」的舊照片沒有核對過，拿掉重找`);
  }
  const due = state.list.filter((a) => (a.image || a.photos?.length) && days(today, a.date) <= 120 && days(today, a.photo?.checked ?? "2000-01-01") >= 7).slice(0, 5);
  for (const a of due) {
    if ((ctx.timeLeft?.() ?? Infinity) < 90_000) break;
    const all = [a.image, ...(a.photos ?? [])].filter((p): p is ArticleImage => Boolean(p));
    const ok = await Promise.all(all.map((p) => alive(p.url)));
    a.photo = { tries: a.photo?.tries ?? 0, at: a.photo?.at ?? a.date, checked: today };
    if (!ok.includes(false)) continue;
    const kept = all.filter((_, i) => ok[i] !== false);
    apply(a, { image: kept[0], photos: kept.slice(1) });
    if (!kept.length) a.photo.tries = 0;
    changed.push(a.slug);
    notes.push(`照片：「${a.title.slice(0, 14)}…」有 ${all.length - kept.length} 張官網已撤下，拿掉`);
  }
  const next = state.list.find((a) => !a.image && !packed(a.slug) && days(today, a.date) <= RECENT && (a.photo?.tries ?? 0) < TRIES && a.photo?.at !== today);
  if (next && (ctx.timeLeft?.() ?? Infinity) > 150_000) {
    const note = await addPhotos(ai, next, today, ctx);
    notes.push(`照片：「${next.title.slice(0, 14)}…」${note}`);
    if (next.image && !changed.includes(next.slug)) changed.push(next.slug);
  }
  return { changed, notes };
}
