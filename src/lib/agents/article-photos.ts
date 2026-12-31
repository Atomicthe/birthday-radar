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
 * - 是非判斷（Decision 2，額度另計）：每張圖再單獨看一次「是不是在講這一項」。說不是的拿掉；很有把握、但前面漏掉的補上。
 *   2026-12-30 用人工核對過的 31 張、501 個配錯的組合考過：配錯卻超過 0.4 的 9 個，逐一看都是同一個活動的不同寫法或同一波活動。
 *   弱點：圖上沒寫店名的集團共用海報、餐點照分數很低，所以餐點照只問「是不是餐點照」，壽星海報問「是不是這個月的壽星禮」。
 * - 很多家的文章（每週整理、壽星準備）活動圖常常不夠：官網上只有餐點、沒有促銷字的照片也可以配那一家的優惠，圖說寫「餐點示意圖」。
 * - 找不到就不放，頁面自動用 emoji 封面。圖太少的文章，之後幾天會再補找。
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
  [/茶湯會|tp-? ?tea/i, [{ url: "https://tw.tp-tea.com/news/", js: true }, { url: "https://tw.tp-tea.com/", js: true }]],
  [/tea ?top|第一味/i, [{ url: "https://www.teatop.com.tw/" }]],
  [/mr\.? ?wish/i, [{ url: "https://www.mr-wish.com/" }]],
  [/大茗/, [{ url: "https://www.damingtea.com.tw/" }]],
  [/fridays/i, [{ url: "https://www.tgifridays.com.tw/news" }]],
  [/三商巧福|三商餐飲/, [{ url: "https://www.3375.com.tw/Info/News" }]],
  [/cafe ?del ?sol/i, [{ url: "https://cafedelsol.com.tw/" }]],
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

export const fingerprint = (buf: Buffer) => createHash("sha1").update(buf).digest("hex").slice(0, 12);
type Shot = { url: string; page: string; brand: string; ctx: string; buf: Buffer; info: ImageInfo; hash: string };
const MAX_SHOTS = 24;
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
export async function shotsOf(brand: string, pages: Page[], want: string, today: string, max: number, stop: () => boolean): Promise<Shot[]> {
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
    for (const l of hits.filter((x) => !seen.has(x.href) && seen.add(x.href)).slice(0, 8)) {
      if (followed++ >= 14) break;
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
    const hash = fingerprint(got.buf);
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
          dish: { type: "BOOLEAN", description: "單純的餐點照：看得到食物或飲料，圖上沒有活動名稱、價錢、折扣" },
        },
        required: ["n", "item", "text", "until", "ban", "dish"],
      },
    },
  },
  required: ["images"],
};
export type Seen = { n: number; item: number; text: string; until: string; ban: boolean; dish?: boolean };
const PROMPT = (shots: Pick<Shot, "brand" | "ctx">[], items: PhotoItem[]) => `這 ${shots.length} 張圖來自品牌官網，依序是：
${shots.map((s, i) => `${i + 1}. ${s.brand}${s.ctx ? `（圖旁邊的字：${s.ctx.slice(0, 60)}）` : ""}`).join("\n")}

一篇文章介紹了這些優惠：
${items.map((x, i) => `${i + 1}. ${x.text}`).join("\n")}

每一張圖都回答：它在宣傳文章裡的哪一項？要圖上的商品、活動名稱或文字明確是同一個活動才算；只是同品牌的其他商品、其他檔期、一般形象圖，item 都填 0。最後一項是整篇文章的主題，圖在講同一個主題（例如同一個月的壽星禮）但對不到前面任何一項時才填它。
對不到任何一項、但畫面主要是食物或飲料的照片（只印了店名或祝賀語也算），dish 填 true；海報、折價券、有價錢或折扣字樣的填 false。`;

const askLook = (ai: GeminiSession, shots: Shot[], items: PhotoItem[]) => ai.json<{ images: Seen[] }>(PROMPT(shots, items), SCHEMA, { images: shots.map((s) => ({ mimeType: s.info.type, data: s.buf.toString("base64") })), job: "look", timeoutMs: 90_000 });
/** 看圖：每張圖上寫什麼、對到哪一項（節慶專區用） */
export const lookAt = async (ai: GeminiSession, shots: Shot[], items: PhotoItem[]): Promise<Seen[] | null> => (await askLook(ai, shots, items)).data?.images ?? null;
/** 圖上寫的結束日 → YYYY-MM-DD；沒寫或看不懂就沒有 */
export const endOfPhoto = (until: string | undefined, today: string): string | undefined => (until && endOf(until, today)) || undefined;

/** 核對 AI 的配對：圖上的字或活動標題要跟那一項至少有兩個共同線索（只有一個字詞碰巧一樣不算）；結束了的、菸酒類、別家的、別的月份的不用 */
export function matchShots(shots: Pick<Shot, "brand" | "ctx" | "hash">[], items: PhotoItem[], seen: Seen[], date: string, brands: string[]): { shot: number; item: number; dish?: true }[] {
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
  const picked: { shot: number; item: number; dish?: true }[] = out
    .sort((a, b) => b.n - a.n || a.shot - b.shot)
    .filter((x) => !used.has(1000 + x.item) && !used.has(x.shot) && used.add(1000 + x.item) && used.add(x.shot))
    .map(({ shot, item }) => ({ shot, item }));
  // 很多家的文章：還沒有圖的那一家，用它官網的餐點照（一家一張；圖上有價錢、折扣的不算餐點照）
  if (many)
    for (const s of seen) {
      const shot = shots[s.n - 1];
      if (!shot || !s.dish || s.ban || used.has(s.n - 1) || /\d|折|元|送|免費|優惠/.test(s.text)) continue;
      const mine = items.flatMap((x, i) => (!x.theme && mentions(x.text, shot.brand) ? [i] : []));
      if (!mine.length || mine.some((i) => used.has(1000 + i))) continue;
      used.add(1000 + mine[0]).add(s.n - 1);
      picked.push({ shot: s.n - 1, item: mine[0], dish: true });
    }
  return picked.sort((a, b) => a.item - b.item);
}

/* ───────── 是非判斷：每張圖單獨再看一次 ───────── */

/** 每一題都是「是」的機率；fit 跟 items 同順序 */
export type Verdict = { fit: number[]; dish: number; ban: number; over: number };
/** 確認配對：低於這個就拿掉 */
export const KEEP = 0.4;
/** 前面沒配到、只憑是非判斷就補上：要很有把握 */
const ADD = 0.6;
/** 已經登出去的照片：明顯不對才拿掉（同一張圖每次的分數會差一點） */
const DROP = 0.2;

export async function judgePhoto(ai: Pick<GeminiSession, "decide">, shot: { brand: string; ctx: string; buf: Buffer; info: Pick<ImageInfo, "type"> }, items: Pick<PhotoItem, "text" | "theme">[], date: string): Promise<Verdict | null> {
  const [y, m, d] = date.split("-").map(Number);
  const what = (x: Pick<PhotoItem, "text" | "theme">) => {
    const t = x.text.split("｜")[0];
    const month = birthMonth(x.text);
    if (x.theme) return month ? `這張圖是不是在宣傳 ${month} 月壽星的生日優惠或生日禮？` : `這張圖是不是在宣傳這篇文章的主題：「${t}」？`;
    return `這張圖是不是在宣傳或呈現「${t}」這個優惠或商品？`;
  };
  const criteria = { true_description: "圖上的文字或畫面看得出就是這個活動、這個商品，或這個優惠裡的東西。", false_description: "圖講的是別的活動、別的商品、別的月份或別的品牌，或看不出跟它有關。" };
  const a = await ai.decide(
    `這是「${shot.brand}」官網上的圖。${shot.ctx ? `官網寫在圖旁邊的字：${shot.ctx.slice(0, 120)}` : ""}`,
    {
      ...Object.fromEntries(items.map((x, i) => [`i${i}`, { type: "noul" as const, instructions: what(x), criteria }])),
      dish: { type: "noul", instructions: "這張圖是不是單純的餐點或飲料照片，圖上沒有促銷文字、價錢或折扣？" },
      ban: { type: "noul", instructions: "這張圖是不是酒類或菸品廣告、徵才、店休公告、純商標，或沒有任何食物、飲料、商品與活動內容的圖？" },
      over: { type: "noul", instructions: `圖上有沒有寫活動期間，而且最後一天早於 ${y} 年 ${m} 月 ${d} 日（那天之前就結束了）？只寫開始日、沒寫日期，都算沒有。` },
    },
    { mimeType: shot.info.type, data: shot.buf.toString("base64") },
  );
  if (!a || items.some((_, i) => a[`i${i}`]?.noul === undefined)) return null;
  return { fit: items.map((_, i) => a[`i${i}`]!.noul!), dish: a.dish?.noul ?? 0, ban: a.ban?.noul ?? 0, over: a.over?.noul ?? 0 };
}

type Pair = { shot: number; item: number; dish?: true };
/** 拿是非判斷的結果核對配對：說不對的拿掉、很有把握的補上。沒有結果（額度用完、連不上）的那張維持原樣 */
export function confirmPairs(pairs: Pair[], verdicts: (Verdict | null | undefined)[], shots: Pick<Shot, "brand" | "ctx">[], items: PhotoItem[], seen: Seen[], date: string, brands: string[]): Pair[] {
  const many = brands.length > 1;
  const bad = (v: Verdict) => v.ban >= 0.6 || v.over >= 0.6;
  const ok = (p: Pair) => {
    const v = verdicts[p.shot];
    return !v || (!bad(v) && (p.dish ? v.dish >= 0.5 : v.fit[p.item] >= KEEP));
  };
  const kept: Pair[] = [];
  const free = (p: Pair) => !kept.some((x) => x.shot === p.shot || x.item === p.item);
  /** 這張圖能不能配第 i 項：別家的、別的月份的不行；整篇主題只認同一個月的壽星禮 */
  const mine = (i: number, shot: Pick<Shot, "brand" | "ctx">, text: string) => {
    const [a, b] = [birthMonth(items[i].text), birthMonth(`${text} ${shot.ctx}`)];
    if (items[i].theme) return Boolean(a) && a === b;
    return !(a && b && a !== b) && (!many || mentions(items[i].text, shot.brand));
  };
  const look = (s: number) => seen.find((x) => x.n === s + 1);
  // ① 活動圖：確認過的 → 很有把握、前面漏掉的
  kept.push(...pairs.filter((p) => !p.dish && ok(p)));
  const more = verdicts.flatMap((v, s) => {
    const l = look(s);
    const end = l?.until && endOf(l.until, date);
    if (!v || bad(v) || l?.ban || (end && end < date)) return [];
    return v.fit.flatMap((n, item) => (n >= ADD && mine(item, shots[s], l?.text ?? "") ? [{ shot: s, item, n }] : []));
  });
  for (const { shot, item } of more.sort((a, b) => b.n - a.n)) if (free({ shot, item })) kept.push({ shot, item });
  // ② 很多家的文章：還沒有圖的那一家，才用它的餐點照（一家一張，最像那一項的先）
  if (many) {
    const own = (s: number) => items.flatMap((x, i) => (!x.theme && mine(i, shots[s], "") ? [i] : []));
    const dishes = shots.flatMap((_, s) => {
      const v = verdicts[s];
      const was = pairs.find((p) => p.dish && p.shot === s);
      if (was ? !ok(was) : !v || bad(v) || look(s)?.ban || v.dish < 0.8 || /\d|折|元|送|免費|優惠/.test(look(s)?.text ?? "")) return [];
      const best = was?.item ?? own(s).sort((a, b) => v!.fit[b] - v!.fit[a])[0];
      return best === undefined ? [] : [{ shot: s, item: best, n: v ? v.fit[best] + v.dish / 10 : 0 }];
    });
    for (const { shot, item } of dishes.sort((a, b) => b.n - a.n)) if (free({ shot, item }) && !own(shot).some((i) => kept.some((x) => x.item === i))) kept.push({ shot, item, dish: true });
  }
  return kept.sort((a, b) => a.item - b.item);
}

type Ctx = { drinks: DrinkState; offers: Offer[]; timeLeft?: () => number };
const MAX_BODY = 8;

const photosOf = (a: Pick<Article, "image" | "photos">) => [a.image, ...(a.photos ?? [])].filter((p): p is ArticleImage => Boolean(p));
/** 已經有照片的那幾項不用再找 */
const covered = (x: PhotoItem, have: ArticleImage[]) => have.some((p) => p.about === x.label);

export async function findPhotos(ai: GeminiSession, a: Article, ctx: Ctx): Promise<{ image?: ArticleImage; photos: ArticleImage[]; note: string }> {
  const have = photosOf(a);
  const items = photoItems(a).filter((x) => !covered(x, have));
  if (!items.some((x) => !x.theme) || !a.brands.length) return { photos: [], note: "文章沒有可以配圖的項目" };
  const stop = () => (ctx.timeLeft?.() ?? Infinity) < 70_000;
  // 標題寫到的品牌先找，再來是講得最具體的（「5 層 BBQ 犇牛堡回歸」比「買一送一」容易對到圖）；很多家的文章每家最多 4 張
  const detail = (name: string) => Math.max(0, ...items.filter((x) => mentions(x.text, name)).map((x) => Math.min(6, shared(x.text.split("｜")[0], x.text, name))));
  // 每週文章的新品寫成「漢堡王：5 層 BBQ 犇牛堡回歸」，不一定在「文中品牌」裡
  const extraBrands = items.flatMap((x) => x.label.match(/^([^：:]{2,14})[：:]/)?.[1] ?? []).filter((n) => PAGES.some(([re]) => re.test(n)) && !a.brands.some((b) => mentions(n, b.name)));
  const brands: Article["brands"] = [...a.brands, ...[...new Set(extraBrands)].map((name) => ({ name }))];
  const weight = new Map(brands.map((b) => [b.name, (mentions(a.title, b.name) ? 10 : 0) + (PAGES.some(([re]) => re.test(b.name)) ? 3 : 0) + detail(b.name)]));
  const order = [...brands].sort((x, y) => weight.get(y.name)! - weight.get(x.name)!);
  const each = order.length > 1 ? 4 : MAX_SHOTS;
  const shots: Shot[] = [];
  let tried = 0;
  for (const b of order) {
    if (shots.length >= MAX_SHOTS || tried >= 12 || stop()) break;
    const offer = b.slug ? ctx.offers.find((o) => o.slug === b.slug) : undefined;
    const pages = pagesFor(b.name, [b.key ? ctx.drinks.brands[b.key]?.site : undefined, offer?.website, marketOf(b.name)?.site]);
    if (!pages.length) continue;
    tried++;
    const mine = order.length > 1 ? items.filter((x) => mentions(x.text, b.name)) : items;
    const want = [a.title, ...(mine.length ? mine : items).map((x) => x.text)].join(" ");
    const got = await shotsOf(b.name, pages, want, a.date, Math.min(each, MAX_SHOTS - shots.length), stop).catch(() => []);
    for (const s of got) if (!have.some((p) => p.url === s.url) && !shots.some((x) => x.hash === s.hash) && shots.reduce((n, x) => n + x.buf.length, s.buf.length) <= MAX_BYTES) shots.push(s);
  }
  if (!shots.length) return { photos: [], note: `${tried} 個官網都沒有可用的圖` };
  const r = await askLook(ai, shots, items);
  if (!r.data) return { photos: [], note: `看圖沒有回應（${r.error ?? ""}）` };
  const seen = r.data.images ?? [];
  const names = brands.map((b) => b.name);
  const first = matchShots(shots, items, seen, a.date, names);
  // 配到的先問，時間或額度不夠時至少這些有問到
  const verdicts: (Verdict | null)[] = shots.map(() => null);
  for (const i of [...new Set([...first.map((p) => p.shot), ...shots.keys()])]) {
    if (stop()) break;
    if (seen.find((x) => x.n === i + 1)?.ban) continue;
    verdicts[i] = await judgePhoto(ai, shots[i], items, a.date);
  }
  const pairs = confirmPairs(first, verdicts, shots, items, seen, a.date, names);
  const cut = first.filter((p) => !pairs.some((x) => x.shot === p.shot && x.item === p.item)).length;
  const extra = pairs.length - (first.length - cut);
  const list = pairs.map(({ shot, item, dish }): ArticleImage => {
    const s = shots[shot];
    const site = new URL(s.page).hostname.replace(/^www\./, "");
    const { label, theme } = items[item];
    const by = byOf(s.brand, site);
    return { url: s.url, page: s.page, site, ...(by && { by }), alt: (dish ? `${s.brand.split(/[／/]/)[0]}的餐點` : theme ? r.data!.images.find((x) => x.n === shot + 1)?.text || s.ctx || label : mentions(label, s.brand) ? label : `${s.brand.split(/[／/]/)[0]}：${label}`).slice(0, 60), about: label, w: s.info.w, h: s.info.h, ...(dish && { dish }), ...(verdicts[shot] && { sure: a.date }), hash: s.hash };
  });
  // 封面：標題講的那一項優先
  const lead = list.map((p, i) => ({ p, n: shared(p.alt, a.title) + (mentions(a.title, shots[pairs[i].shot].brand) ? 1 : 0) + (items[pairs[i].item].theme ? 5 : 0) - (p.dish ? 3 : 0) })).sort((x, y) => y.n - x.n)[0]?.p;
  return { image: lead, photos: list.filter((p) => p !== lead).slice(0, MAX_BODY), note: `${list.length ? `配了 ${list.length} 張活動照片` : `看了 ${shots.length} 張官網圖，沒有對得上的`}${cut || extra ? `（是非判斷拿掉 ${cut} 張、補上 ${extra} 張）` : ""}` };
}
/** 出處寫的名字：「星巴克官網」；品牌名太長或查得到媒體名稱就用網域 */
export const byOf = (brand: string, site: string) => {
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
/** 原本的照片留著（封面不換），新找到的接在後面；同一張圖、同一項優惠不重複 */
export function mergePhotos(a: Pick<Article, "image" | "photos">, r: { image?: ArticleImage; photos: ArticleImage[] }): { image?: ArticleImage; photos: ArticleImage[] } {
  const all = photosOf(a);
  if (!all.length) return r;
  for (const p of photosOf(r)) if (!all.some((x) => x.url === p.url || (p.about && x.about === p.about))) all.push(p);
  return { image: all[0], photos: all.slice(1, 1 + MAX_BODY) };
}
/** 照片夠不夠：優惠多的文章至少 5 張，優惠少的有幾項就幾張 */
export const wantsMore = (a: Pick<Article, "title" | "layout" | "sections" | "image" | "photos">) => photosOf(a).length < Math.min(5, photoItems(a).filter((x) => !x.theme).length);
/** 新文章寫好就找圖；不夠的之後幾天再補（活動頁常常晚一兩天才上） */
export async function addPhotos(ai: GeminiSession, a: Article, today: string, ctx: Ctx): Promise<string> {
  const r = await findPhotos(ai, a, ctx);
  apply(a, mergePhotos(a, r));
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
 * 已經登出去的照片再看一次：沒經過是非判斷的、或官網把同一個網址換成別張圖的才問。
 * 回傳 false＝不是在講這件事，拿掉；true＝可以留；null＝這次沒看成，下次再說。
 */
export async function recheckPhoto(ai: Pick<GeminiSession, "decide">, a: Article, p: ArticleImage, today: string): Promise<boolean | null> {
  const got = await fetchPhoto(p.url).catch(() => null);
  if (!got) return null;
  const hash = fingerprint(got.buf);
  if (p.sure && p.hash === hash) return true;
  const item = photoItems(a).find((x) => x.label === p.about) ?? { text: p.about ?? p.alt };
  const v = await judgePhoto(ai, { brand: p.by ?? p.site, ctx: "", ...got }, [item], a.date);
  if (!v) return null;
  if (v.ban >= 0.8 || (p.dish ? v.dish : v.fit[0]) < DROP) return false;
  p.sure = today;
  p.hash = hash;
  return true;
}

/**
 * 每輪：① 一週檢查一次舊照片，官網撤下的、換成別張圖的拿掉（封面沒了就由內文的遞補）② 替還沒有照片、或照片太少的新文章再找一次（一輪 1 篇，完全沒有的先）。
 * packed：照片由人工選好、寫在 src/data/articles.json 的，不用找。回傳有變動的文章（頁面要更新）。
 */
export async function photoRound(ai: GeminiSession, state: ArticleState, today: string, ctx: Ctx, packed: (slug: string) => boolean, alive = photoAlive, again = recheckPhoto): Promise<{ changed: string[]; notes: string[] }> {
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
  // 一週一次；還沒經過是非判斷的新文章，隔天就看
  const wait = (a: Article) => (!packed(a.slug) && days(today, a.date) <= RECENT && photosOf(a).some((p) => !p.sure) ? 1 : 7);
  const due = state.list.filter((a) => photosOf(a).length && days(today, a.date) <= 120 && days(today, a.photo?.checked ?? "2000-01-01") >= wait(a)).slice(0, 5);
  for (const a of due) {
    if ((ctx.timeLeft?.() ?? Infinity) < 90_000) break;
    const all = photosOf(a);
    const ok = await Promise.all(all.map((p) => alive(p.url)));
    let wrong = 0;
    if (!packed(a.slug))
      for (const [i, p] of all.entries()) {
        if (ok[i] !== true || (ctx.timeLeft?.() ?? Infinity) < 90_000) continue;
        if ((await again(ai, a, p, today)) === false) {
          ok[i] = false;
          wrong++;
        }
      }
    a.photo = { tries: a.photo?.tries ?? 0, at: a.photo?.at ?? a.date, checked: today };
    if (!ok.includes(false)) continue;
    const kept = all.filter((_, i) => ok[i] !== false);
    apply(a, { image: kept[0], photos: kept.slice(1) });
    if (!kept.length) a.photo.tries = 0;
    changed.push(a.slug);
    notes.push(`照片：「${a.title.slice(0, 14)}…」拿掉 ${[all.length - kept.length - wrong && `${all.length - kept.length - wrong} 張官網已撤下的`, wrong && `${wrong} 張跟內容對不上的`].filter(Boolean).join("、")}`);
  }
  const open = state.list.filter((a) => !packed(a.slug) && days(today, a.date) <= RECENT && (a.photo?.tries ?? 0) < TRIES && a.photo?.at !== today);
  const next = open.find((a) => !a.image) ?? open.find(wantsMore);
  if (next && (ctx.timeLeft?.() ?? Infinity) > 150_000) {
    const before = photosOf(next).length;
    const note = await addPhotos(ai, next, today, ctx);
    notes.push(`照片：「${next.title.slice(0, 14)}…」${before ? "補圖：" : ""}${note}`);
    if (photosOf(next).length > before && !changed.includes(next.slug)) changed.push(next.slug);
  }
  return { changed, notes };
}
