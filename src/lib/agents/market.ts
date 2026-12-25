import "server-only";
import { createHash } from "node:crypto";
import { groupOfCategory, isAlcohol, marketOf, MARKETS, PLAZA, type ItemKind, type MarketBook, type MarketEvent, type MarketItem } from "../market";
import type { Deal } from "../deals";
import type { Branch } from "../offers";
import { drinkBranches } from "./drinks";
import { CARD } from "./guard";
import { renderEnabled, renderHtml } from "./render";
import { allowedByRobots, getText } from "./web";

/**
 * 超市・超商的本檔優惠：讀各家官網，照固定規則抄，不用 AI。
 * - 全聯：「生活誌」每個分區的商品（品名、價格、買一送一、日期），整檔約 1,300 項
 * - 其他：官網公布的 DM、活動名稱和日期，附連結；DM 是圖片的不抄裡面的價格
 * - 不收：酒類、嬰兒奶粉（廣告有法規限制）、信用卡、抽獎公告、徵才這類不是優惠的
 * - 官網一時讀不到先留舊的；過期的自動不顯示
 * 楓康的 DM 圖片放在不准程式讀取的主機，所以只列檔期、日期和官網連結。
 * 資料：kv "market"
 */
export type MarketEntry = Omit<MarketBook, "key"> & { /** 全聯的預購、集點活動另外讀 */ evAt?: string; checkAt?: string; miss?: number; note?: string; /** 地圖補分店的日期、規則版本 */ osmAt?: string; osmV?: number; /** 線上購物價格：每一類的進度（見 prices.ts） */ cats?: Record<string, import("./prices").CatState>; /** 線上購物首頁的熱門搜尋 */ hot?: string[]; /** 價格記錄做到哪一天（見 price-log.ts） */ logAt?: string };
export type MarketState = Record<string, Partial<MarketEntry>>;

const DAY = 86400_000;
const pad = (n: string | number) => String(n).padStart(2, "0");
const isoOk = (d: string) => !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
const year = (y: string) => (Number(y) < 1000 ? Number(y) + 1911 : Number(y));
const ENT: Record<string, string> = { amp: "&", quot: '"', nbsp: " ", lt: "<", gt: ">", "#39": "'", "#34": '"' };
const plain = (h: string) => h.replace(/<(style|script|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&(#?\w+);/g, (m, e: string) => ENT[e] ?? " ").replace(/\s+/g, " ").trim();

/**
 * 活動期間：「2026/12/11~12/24」「2026/12/11~01/14」「115/12/23~116/2/2」「2026-12-23-2027-01-05」。
 * 沒寫第二個年份、又比開始日早，就是跨年。
 */
export function period(s: string): { from: string; until: string } | null {
  const m = s.match(/(20\d\d|1[12]\d)\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\s*(?:[~～–—-]|至|到)\s*(?:(20\d\d|1[12]\d)\s*[./-]\s*)?(\d{1,2})\s*[./-]\s*(\d{1,2})(?!\d)/);
  if (!m) return null;
  const y = year(m[1]);
  const from = `${y}-${pad(m[2])}-${pad(m[3])}`;
  let until = `${m[4] ? year(m[4]) : y}-${pad(m[5])}-${pad(m[6])}`;
  if (!m[4] && until < from) until = `${y + 1}${until.slice(4)}`;
  return isoOk(from) && isoOk(until) && until >= from ? { from, until } : null;
}

/* ───────── 全聯：商品 ───────── */

const PX = "https://www.pxmart.com.tw/campaign/life-will";
type PxItem = { code?: string; name?: string; promotionTag?: string; priceRemarks?: string; price?: number | string; category?: string; startDate?: string; endDate?: string };
type PxPage = { parentCategories?: { attributes?: { name?: string; startDate?: string; endDate?: string } }[]; categories?: { category?: string; group?: PxItem[] }[] };
export function pxPage(html: string): PxPage | null {
  try {
    return JSON.parse(html.match(/__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)![1]).props.pageProps;
  } catch {
    return null;
  }
}
/** 官網的時間是 UTC：「12/17 16:00」＝台灣 12/18 */
const tpDay = (s?: string) => (s && !Number.isNaN(Date.parse(s)) ? new Date(Date.parse(s) + 8 * 3600_000).toISOString().slice(0, 10) : "");
/** 酒類、嬰兒奶粉的廣告有法規限制，不收 */
const notListed = (s: string) => isAlcohol(s) || /嬰兒(?:配方|奶粉)/.test(s);

export function pxItem(x: PxItem, member: boolean): (MarketItem & { code: string; from: string; until: string }) | null {
  const name = (x.name ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  const p = Number(x.price);
  const unit = (x.priceRemarks ?? "").replace(/\s/g, "");
  if (!x.code || name.length < 2 || !(p > 0) || !unit || notListed(`${x.category} ${name}`)) return null;
  const tag = (x.promotionTag ?? "").normalize("NFKC");
  const k: ItemKind = /買一送一/.test(tag) ? "bogo" : /第[二2]件[五5]折/.test(tag) ? "second" : "off";
  // 「單包55元  買一送一,2包55元」：逗號後面是組合價
  const pack = tag.match(/,\s*(任)?\s*(\d+)\s*([^\d\s,]{1,2})\s*([\d,]+)\s*元/);
  const t = pack && Number(pack[2]) > 1 ? `${pack[1] ? "任 " : ""}${pack[2]} ${pack[3]} ${pack[4]} 元` : "";
  const until = tpDay(x.endDate);
  if (!until) return null;
  return {
    code: x.code,
    from: tpDay(x.startDate),
    until,
    n: name.slice(0, 60),
    k,
    ...(t && { t }),
    p: Math.round(p),
    u: unit.replace(/^(?:平均一|平均|每|單)/, "") || "件",
    ...(/^平均/.test(unit) && { a: 1 as const }),
    c: groupOfCategory(x.category ?? ""),
    ...((member || /卡友|憑卡/.test(tag)) && { m: 1 as const }),
  };
}

/** 讀完整份生活誌。任何一頁讀不到就整份不採用（少一半的清單會讓人以為沒有特價） */
async function readPx(get: typeof getText, gap: number, timeLeft: () => number, today: string): Promise<{ from: string; until: string; items: MarketItem[] }> {
  const open = async (path: string) => {
    if (timeLeft() < 60_000) throw new Error("時間不夠，下一輪再讀");
    const r = await get(`${PX}/${path.split("/").map(encodeURIComponent).join("/")}`);
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const p = pxPage(r.text);
    if (!p) throw new Error("官網格式改了，讀不出商品");
    await new Promise((s) => setTimeout(s, gap));
    return p;
  };
  const all = new Map<string, NonNullable<ReturnType<typeof pxItem>>>();
  for (const area of ["best-buy", "classification", "topic", "brand"]) {
    const names = ((await open(area)).parentCategories ?? []).map((c) => c.attributes?.name ?? "").filter((n) => n && n !== "猜你喜歡");
    for (const n of names) {
      const member = /憑卡|卡友|會員/.test(n);
      for (const g of (await open(`${area}/${n}`)).categories ?? [])
        for (const x of g.group ?? []) {
          const i = pxItem(x, member);
          if (!i || i.until < today) continue;
          const old = all.get(i.code);
          if (!old) all.set(i.code, i);
          else if (old.m && !i.m) delete old.m; // 一般分區也有：不用會員卡
        }
    }
  }
  const list = [...all.values()];
  // 整檔的期間＝最多商品的那一段；提早結束的個別標
  const most = (k: "from" | "until") => [...list.reduce((m, i) => m.set(i[k], (m.get(i[k]) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  const [from, until] = [most("from"), most("until")];
  return { from, until, items: list.map(({ code, from: f, until: u, ...i }) => (void code, void f, { ...i, ...(u !== until && { e: u }) })) };
}

/** 全聯「最新活動」「預購」「印花積分」三頁：名稱和日期。福利任務、發票登錄這類不是大家都能用的優惠，不列 */
const PX_EVENTS: [string, string][] = [["latest", ""], ["pre-order/list", "預購："], ["point", "集點換購："]];
type PxCampaign = { attributes?: { title?: string; openDate?: string; closeDate?: string } };
export function pxEvents(html: string, path: string, label: string, today: string): MarketEvent[] | null {
  const list = (pxPage(html) as { campaigns?: PxCampaign[] } | null)?.campaigns;
  if (!Array.isArray(list)) return null;
  return list.flatMap(({ attributes: a }) => {
    const [t, from, until] = [(a?.title ?? "").replace(/\s+/g, " ").trim(), a?.openDate ?? "", a?.closeDate ?? ""];
    if (!t || !isoOk(from) || !isoOk(until) || until < today || /任務|發票|登錄|記帳|抽/.test(t)) return [];
    return [{ t: `${label}${label ? t.replace(/\s*(?:超值)?(?:預購|換購)$/, "") : t}`.slice(0, 60), from, until, url: `https://www.pxmart.com.tw/campaign/${path}/${encodeURIComponent(a!.title!)}` }];
  });
}

/* ───────── 其他家：檔期活動 ───────── */

/** 不是優惠的公告；壽星優惠在另一邊 */
const NOT_EVENT = /聯名卡|徵才|招募|招聘|中獎|得獎|開獎|公告|開幕|店休|營業時間|會員計畫|社群|粉絲團|點燈|公益|詐騙|鮮[奶乳](?:週報|幸福)|生生喝|壽星|生日|預付卡|儲值|上網卡|發票|購物金|好鄰居|門市主題|寄件|食譜|線上購物|會員卡體驗/;
const tidy = (t: string) => t.replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").replace(/【([^】]*)】/g, "$1 ").replace(/\s+/g, " ").trim().slice(0, 60);
export const eventOk = (e: MarketEvent, today: string) => e.t.length >= 2 && !isAlcohol(e.t) && !NOT_EVENT.test(e.t) && !CARD.test(e.t) && (!e.until || e.until >= today);

type Reader = (html: string, base: string, today: string) => MarketEvent[];
const abs = (href: string, base: string) => new URL(href.replace(/&amp;/g, "&"), base).href;
const fengkang: Reader = (html, base) =>
  [...html.matchAll(/<a href="(\/promotions\/\d+)"[^>]*>([\s\S]*?)<\/a>/g)].flatMap((m) => {
    const t = plain(m[2]);
    const p = period(t);
    // 「(2026)1211-1224特攻DM」「1151211-1160114廠商週」：前面是檔案編號，不是名稱
    const name = t.replace(/^\S*?\d{1,2}\/\d{1,2}~\S+\s*/, "").replace(/^\(?\d{4}\)?\s*/, "").replace(/^\d{3,7}\s*[-~]\s*\d{3,7}\s*/, "").trim();
    return p ? [{ t: `當期 DM：${name || "本檔特價"}`, ...p, url: abs(m[1], base) }] : [];
  });
const okmart: Reader = (html, base) =>
  [...html.matchAll(/<dl class="purchaseList2">([\s\S]*?)<\/dl>/g)].flatMap((m) => {
    const name = plain(m[1].match(/class="name2">([\s\S]*?)<\/dd>/)?.[1] ?? "");
    const href = m[1].match(/href="([^"]+)"/)?.[1];
    const p = period(plain(m[1]));
    return name && href && p ? [{ t: tidy(name), ...p, url: abs(href, base) }] : [];
  });
const citysuper: Reader = (html, base) =>
  [...html.matchAll(/newsCardStartDate" value="(\d{4}-\d\d-\d\d)[^"]*">\s*<input[^>]*newsCardEndDate" value="(\d{4}-\d\d-\d\d)[\s\S]*?newsCardTitle[^>]*>([\s\S]*?)<\/p>/g)].flatMap((m) =>
    // 掛整年的多半是會員制度、常態公告
    Date.parse(m[2]) - Date.parse(m[1]) > 200 * DAY ? [] : [{ t: tidy(plain(m[3])), from: m[1], until: m[2], url: base }],
  );
const uniCards: Reader = (html, base) =>
  [
    ...[...html.matchAll(/<a class="market-news-card" href="([^"]+)"[\s\S]*?market-news-title">([\s\S]*?)<\/h3>[\s\S]*?market-news-date">([^<]+)/g)].map((m) => [m[1], m[2], m[3]]),
    ...[...html.matchAll(/<a class="catalog-item[^"]*"[^>]*href="([^"]+)"[\s\S]*?<h6[^>]*>([\s\S]*?)<\/h6>[\s\S]*?<p[^>]*>([^<]+)/g)].map((m) => [m[1], m[2], m[3]]),
  ].flatMap(([href, t, when]) => {
    const p = period(when);
    // 只收促銷目錄；?p= 是公告文章
    return p && /catalogue/.test(href) && Date.parse(p.until) > Date.parse(p.from) ? [{ t: `促銷目錄：${tidy(plain(t))}`, ...p, url: abs(href, base) }] : [];
  });
const hilife: Reader = (html, base) =>
  [...html.matchAll(/<div class="article-item noti-item"([^>]*)>[\s\S]*?class="date">([^<]*)<\/div>\s*<div class="title">([\s\S]*?)<\/div>/g)].map((m) => {
    const url = m[1].match(/data-url="(https?:[^"]+)"/)?.[1];
    const d = m[2].trim().match(/^(20\d\d)\.(\d\d)\.(\d\d)$/);
    return { t: tidy(plain(m[3])), ...(d && { from: `${d[1]}-${d[2]}-${d[3]}` }), url: url ? abs(url, base) : base };
  });
/** 7-11 的清單有一半是門市介紹、服務說明：有寫活動期間、又看得出是折扣的才收 */
const seven: Reader = (html, base) =>
  [...html.matchAll(/<a class="m-listblock([\s\S]*?)<\/a>/g)].flatMap((m) => {
    const title = plain(m[1].match(/class="listitle">([\s\S]*?)<\/div>/)?.[1] ?? "");
    const note = plain(m[1].match(/<p>([\s\S]*?)<\/p>/)?.[1] ?? "");
    const when = plain(m[1].match(/class="time">([\s\S]*?)<\/p>/)?.[1] ?? "");
    const p = period(when);
    if (!p || !/折|元|買一送一|特價|省|優惠/.test(`${title}${note}`)) return [];
    const dow = when.match(/每週([日一二三四五六])/)?.[1];
    return [{ t: tidy(`${title}：${note.replace(/[~～!！。]+$/, "")}`), ...p, ...(dow && { days: ["日一二三四五六".indexOf(dow)] }), url: base }];
  });

/** 「(1223-0207)」「12/22 至 12/27」沒寫年份：選離今天最近的那一年 */
export function shortPeriod(s: string, today: string): { from: string; until: string } | null {
  const m = s.match(/(?<!\d)(\d{2})(\d{2})\s*[-~～–]\s*(\d{2})(\d{2})(?!\d)/) ?? s.match(/(?<![\d/])(\d{1,2})\/(\d{1,2})\s*(?:[-~～–]|至|到)\s*(\d{1,2})\/(\d{1,2})(?![\d/])/);
  if (!m) return null;
  const y0 = Number(today.slice(0, 4));
  return (
    [y0 - 1, y0, y0 + 1]
      .flatMap((y) => {
        const from = `${y}-${pad(m[1])}-${pad(m[2])}`;
        const until = `${`${pad(m[3])}${pad(m[4])}` < `${pad(m[1])}${pad(m[2])}` ? y + 1 : y}-${pad(m[3])}-${pad(m[4])}`;
        return isoOk(from) && isoOk(until) ? [{ from, until, d: Math.abs(Date.parse(from) - Date.parse(today)) }] : [];
      })
      .sort((a, b) => a.d - b.d)
      .map(({ from, until }) => ({ from, until }))[0] ?? null
  );
}
/** 愛買「最新資訊」：講座、公益、得獎都在同一頁，有寫活動期間、又是優惠的才收 */
export const amart: Reader = (html, base) =>
  [...html.matchAll(/<a href="([^"]+)" class="news-item"[\s\S]*?<h2>([\s\S]*?)<\/h2>([\s\S]*?)<\/a>/g)].flatMap((m) => {
    const p = period(plain(m[3]));
    const t = plain(m[2]);
    if (!p || !/優惠|特價|折|送|特賞|購/.test(t)) return [];
    return [{ t: tidy(t.replace(/【本期主題】/, "本檔主題：").replace(/[,，]\s*多樣商品.*$/, "").replace(/[!！]+$/, "")), ...p, url: abs(m[1], base) }];
  });
/** Mia C'bon 首頁：當期型錄＋最新消息。聯名卡、住宿、公益不是大家都能用的優惠，不收 */
export const miacbon: Reader = (html, base, today) => [
  ...[...html.matchAll(/(?:<div class="title">|<a href="catalog\.php\?id=\d+"[^>]*>)([^<>]*\(\d{4}-\d{4}\))</g)].flatMap((m) => {
    const p = shortPeriod(m[1], today);
    return p ? [{ t: `當期型錄：${tidy(plain(m[1]).replace(/\(.*$/, ""))}`, ...p, url: abs("catalog_list.php", base) }] : [];
  }),
  ...[...html.matchAll(/<a href="(news\.php\?id=\d+)"[\s\S]*?<span class="title">([\s\S]*?)<\/span>\s*<p>([\s\S]*?)<\/p>/g)].flatMap((m) => {
    const [t, note] = [plain(m[2]).replace(/^Mia C.bon\s*/i, ""), plain(m[3])];
    if (!/折|[%％]|買.{1,2}送|特價|優惠/.test(`${t}${note}`) || /卡友|聯名|持指定|住宿|禮遇|認捐/.test(`${t}${note}`)) return [];
    const p = shortPeriod(note, today);
    const dow = `${t}${note}`.match(/(?:每週|每周|週)([日一二三四五六])(?!末)/)?.[1];
    return [{ t: tidy(`${t}：${note.replace(/\d{1,2}\/\d{1,2}\s*(?:[-~～–]|至|到)\s*\d{1,2}\/\d{1,2}/, "").trim()}`), ...(p ?? {}), ...(dow && { days: ["日一二三四五六".indexOf(dow)] }), url: abs(m[1], base) }];
  }),
];
/** 美廉社：首頁只有標題，期間在內頁（「活動時間:20261111-20270105」） */
export const simplemart: Reader = (html, base) => {
  const p = plain(html).match(/活動(?:時間|期間)\s*[:：]\s*(20\d\d)[/.]?(\d\d)[/.]?(\d\d)\s*[-~～–]\s*(20\d\d)[/.]?(\d\d)[/.]?(\d\d)/);
  const t = plain(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").split(/\s-\s/)[0].replace(/simple ?mart|美廉社/gi, "").trim();
  if (!p || !t) return [];
  const [from, until] = [`${p[1]}-${p[2]}-${p[3]}`, `${p[4]}-${p[5]}-${p[6]}`];
  return isoOk(from) && isoOk(until) && until >= from ? [{ t: tidy(t), from, until, url: base }] : [];
};
export const simplemartLinks = (html: string, base: string): string[] =>
  [...new Map([...html.matchAll(/<a[^>]*href=["']?([^"'>\s]*newsno=(\d+))["']?[^>]*>([\s\S]*?)<\/a>/gi)].filter((m) => /集點|換購|優惠|特價|折|買.送/.test(plain(m[3])) && !/指定門市|抽獎|中獎|服務|說明/.test(plain(m[3]))).map((m) => [Number(m[2]), abs(m[1], base)] as const))]
    .sort((a, b) => b[0] - a[0])
    .slice(0, 2)
    .map(([, u]) => u);

/** 聖德科斯「好康快報」：標題多半是口號，從內文抓那一句折扣。沒寫日期的是公告 */
export const santacruz: Reader = (html, base) =>
  [...html.matchAll(/<h3 class="text-2xl[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)<\/li>/g)].flatMap((m) => {
    const [t, body] = [plain(m[1]).replace(/[【】]/g, "").trim(), plain(m[2])];
    const p = period(body);
    if (!p || /排外|注意事項|防詐騙|會員權益|公告/.test(t)) return [];
    const deal = body.match(/(?:[^\s，。、：]*\s?指定[^，。]{0,24}\d折|[^\s，。]{0,16}(?:買.送.|第[二2]件\S{1,4}折|特價[^，。]{0,14}折))/)?.[0] ?? (/點數/.test(t + body.slice(0, 80)) ? "點數兌換抵用金" : "");
    if (!deal) return [];
    const href = m[2].match(/href="(\/event\/\d+)"/)?.[1];
    return [{ t: tidy(`${t}：${deal.replace(/^\d{4}\/\d{1,2}\/\d{1,2}前\s*/, "").trim()}`), ...p, url: href ? abs(href, base) : base }];
  });
/** 棉花田：清單只有標題，期間在內頁（「● 2026/12/10 ~ 2027/2/23 - 金羊賀禮」） */
export const sunorganic: Reader = (html, base) => {
  const body = plain(html);
  const p = period(body);
  const t = plain(html.match(/class="title_02a">[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? "") || body.match(/➤\s*(.{4,40}?)\s*●/)?.[1] || "";
  return p && t ? [{ t: tidy(t.replace(/^[➤\s]+|^棉花田[｜|]/g, "").replace(/^棉花田[｜|]/, "").replace(/【([^】]*)】\s*/, "$1 ").trim()), ...p, url: base }] : [];
};
export const sunorganicLinks = (html: string, base: string): string[] =>
  [...html.matchAll(/<h2><a[^>]*>([\s\S]*?)<\/a><\/h2>[\s\S]*?href="(article_detail\.php\?id=\d+)"/g)].filter((m) => /年菜|賀禮|歡聚|優惠|特價|折|買.送|週年|周年/.test(plain(m[1])) && !/禮券|行動支付|得獎|公告|開幕|講座/.test(plain(m[1]))).slice(0, 4).map((m) => abs(m[2], base));
/** 裕毛屋「好康報報」：標題有寫日期，或內文有期間的才收；講座不收 */
export const yumaowu: Reader = (html, base, today) => {
  const t = plain(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F]/gu, "").replace(/[【】]/g, " ").replace(/裕毛屋(?!VIP)/g, "").replace(/\s+/g, " ").trim();
  // 選單、頁尾也有字，只看最後一次出現標題以後的內文；「（六）」這種星期先拿掉
  const body = plain(html).split("回上一頁")[0];
  const near = body.slice(Math.max(0, body.lastIndexOf("最新消息"))).replace(/\s*[（(][日一二三四五六][)）]/g, "");
  const only = near.match(/(?:預購|活動|即日起?|優惠)\S{0,4}至\s*(20\d\d)\/(\d{1,2})\/(\d{1,2})/);
  const until = only ? `${only[1]}-${pad(only[2])}-${pad(only[3])}` : "";
  const p = period(near) ?? (isoOk(until) && until ? { until } : null) ?? shortPeriod(near, today);
  const off = near.match(/([^\s｜|]{2,12})[｜|]([^\s｜|]{0,8}[1-9１-９]折)/);
  const name = t.replace(/[｜|]\s*\d{1,2}\/\d{1,2}.*$/, "");
  return p && t ? [{ t: tidy(off ? `${name}：${off[1]}${off[2]}`.replace(/[１-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) : name), ...p, url: base }] : [];
};
export const yumaowuLinks = (html: string, base: string): string[] =>
  [...html.matchAll(/href="(NewsInfo\?key=\w+&(?:amp;)?cont=\d+)"[\s\S]*?ellipsis">\s*<span>([\s\S]*?)<\/span>/g)].filter((m) => /優惠|預購|贈點|特價|折|聖誕|物產展|年菜/.test(plain(m[2])) && !/講座|AI/.test(plain(m[2]))).slice(0, 4).map((m) => abs(m[1].replace("&amp;", "&"), base));

const EVENT_SOURCES: { key: string; page: string; /** 給人看的網址（跟讀取的不同時） */ show?: string; read: Reader; js?: true; /** 期間寫在內頁的：從這一頁找出要再讀哪幾頁 */ follow?: (html: string, base: string) => string[] }[] = [
  { key: "fengkang", page: "https://www.supermarket.com.tw/promotions", read: fengkang },
  { key: "okmart", page: "https://www.okmart.com.tw/promotion_reference", read: okmart },
  { key: "citysuper", page: "https://www.citysuper.com.tw/", read: citysuper },
  { key: "unipro", page: "https://www.uni-prosperity.com.tw/market/", read: uniCards, js: true },
  { key: "plaza", page: "https://www.uni-prosperity.com.tw/catalogues/", read: uniCards, js: true },
  { key: "hilife", page: "https://www.hilife.com.tw/page/activity", read: hilife, js: true },
  { key: "seven", page: "https://www.7-11.com.tw/special/newsList.aspx", read: seven, js: true },
  { key: "amart", page: "https://www.fe-amart.com.tw/index.php/news/new-info", read: amart },
  { key: "miacbon", page: "https://www.miacbon.com.tw/index.php", read: miacbon },
  { key: "simplemart", page: "https://www.simplemart.com.tw/ec99/ushop20097/default.asp", read: simplemart, follow: simplemartLinks },
  { key: "santacruz", page: "https://www.santacruz.com.tw/event/type/1", read: santacruz },
  { key: "sunorganic", page: "https://www.sun-organism.com.tw/article_list.php?t=4", read: sunorganic, follow: sunorganicLinks },
  { key: "yumaowu", page: "https://www.yumaowu.com.tw/h/News?key=3k4ve&set=5&cat=122084", read: yumaowu, follow: yumaowuLinks },
];

/** 同名同期間只留一筆 */
export function cleanEvents(list: MarketEvent[], today: string): MarketEvent[] {
  const seen = new Set<string>();
  return list.filter((e) => eventOk(e, today) && !seen.has(`${e.t}|${e.until}`) && seen.add(`${e.t}|${e.until}`)).slice(0, 12);
}

const daysSince = (from: string | undefined, today: string) => (from ? (Date.parse(today) - Date.parse(from)) / DAY : 99);
export type MarketDeps = { get: typeof getText; robots: typeof allowedByRobots; render: (url: string) => Promise<string | null>; canRender: () => boolean; gap: number };
const DEPS: MarketDeps = { get: getText, robots: allowedByRobots, render: renderHtml, canRender: renderEnabled, gap: 1_000 };

/** 每家每天看一次；全聯同一檔期內 3 天讀一次，換檔那天馬上重讀 */
export async function checkMarkets(state: MarketState, today: string, timeLeft: () => number, deps: Partial<MarketDeps> = {}) {
  const { get, robots, render, canRender, gap } = { ...DEPS, ...deps };
  const failed: string[] = [];
  const changed: string[] = [];
  let checked = 0;
  const put = (key: string, next: Omit<MarketEntry, "at" | "checkAt">) => {
    const old = state[key] ?? {};
    const sig = (x: Partial<MarketEntry>) => createHash("sha1").update(JSON.stringify([x.from, x.until, x.items, x.events])).digest("hex");
    if (sig(old) !== sig(next)) changed.push(key);
    state[key] = { ...next, at: today, checkAt: today, ...(old.osmAt && { osmAt: old.osmAt, osmV: old.osmV }), ...(old.cats && { cats: old.cats }), ...(old.hot && { hot: old.hot }), ...(old.logAt && { logAt: old.logAt }), ...(old.evAt && { evAt: old.evAt, events: next.events ?? old.events }) };
  };
  const miss = (key: string, why: string) => {
    const e = (state[key] ??= {});
    e.miss = (e.miss ?? 0) + 1;
    // 連不上多半是一時的：下一輪（一小時後）再試，連三次都不行才等明天
    if (/不允許讀取|HTTP 5|fetch failed|time|abort/i.test(why) && e.miss % 3) delete e.checkAt;
    else e.checkAt = today;
    e.note = why.slice(0, 60);
    failed.push(key);
  };

  const px = state.pxmart;
  const pxDue = px?.checkAt !== today && (!px?.items || !px.until || px.until < today || daysSince(px.at, today) >= 3);
  if (pxDue && timeLeft() > 150_000) {
    checked++;
    try {
      if (!(await robots(PX))) throw new Error("網站不允許讀取，或暫時連不上");
      const r = await readPx(get, gap, timeLeft, today);
      const before = px?.until && px.until >= today ? (px.items?.length ?? 0) : 0;
      if (r.items.length < 50) throw new Error(`只讀到 ${r.items.length} 項`);
      // 檔期中突然少一半：多半是官網只載到一半，先留舊的；連續兩次都這樣才換
      if (r.items.length < before / 2 && (px?.miss ?? 0) < 1) throw new Error(`商品從 ${before} 變 ${r.items.length}`);
      put("pxmart", { page: PX, from: r.from, until: r.until, items: r.items });
    } catch (e) {
      miss("pxmart", (e as Error).message);
    }
  }
  // 全聯的預購、集點：跟商品清單分開讀，三頁都讀到才換
  if (state.pxmart?.items && state.pxmart.evAt !== today && timeLeft() > 90_000) {
    try {
      const events: MarketEvent[] = [];
      for (const [path, label] of PX_EVENTS) {
        const r = await get(`https://www.pxmart.com.tw/campaign/${path}`);
        const list = r.status === 200 ? pxEvents(r.text, path, label, today) : null;
        if (!list) throw new Error("讀不到活動頁");
        events.push(...list);
        await new Promise((x) => setTimeout(x, gap));
      }
      const next = cleanEvents(events, today);
      if (JSON.stringify(next) !== JSON.stringify(state.pxmart.events ?? [])) changed.push("pxmart");
      Object.assign(state.pxmart, { events: next, evAt: today });
    } catch {
      state.pxmart.evAt = today; // 明天再讀；商品清單不受影響
    }
  }
  for (const s of EVENT_SOURCES) {
    if (state[s.key]?.checkAt === today || timeLeft() < 60_000 || (s.js && !canRender())) continue;
    checked++;
    try {
      if (!(await robots(s.page))) throw new Error("網站不允許讀取，或暫時連不上");
      let html: string | null;
      if (s.js) html = await render(s.page);
      else {
        const r = await get(s.page);
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        html = r.text;
      }
      const raw: MarketEvent[] = [];
      if (html && s.follow) {
        for (const u of s.follow(html, s.page)) {
          await new Promise((x) => setTimeout(x, gap));
          const r = await get(u);
          if (r.status === 200) raw.push(...s.read(r.text, u, today));
        }
      } else if (html) raw.push(...s.read(html, s.page, today));
      // 一筆都讀不出來＝改版或沒載完，不是「沒有活動」
      if (!raw.length) throw new Error("讀不到活動（官網可能改版）");
      put(s.key, { page: s.page, events: cleanEvents(raw, today) });
    } catch (e) {
      miss(s.key, (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, gap));
  }
  return { checked, changed, failed };
}

/** 分店不是到處都有的（楓康、LOPIA、唐吉訶德…）從地圖補分店，才能依距離找；只補目前有優惠的 */
export async function marketBranches(state: MarketState, branches: Record<string, Branch[]>, deals: Pick<Deal, "brand">[], today: string, timeLeft: () => number): Promise<number> {
  const named = new Set(deals.map((d) => marketOf(d.brand)?.key));
  const list = MARKETS.filter((m) => !m.everywhere && (named.has(m.key) || state[m.key]?.events?.length || state[m.key]?.items?.length));
  const brands = Object.fromEntries(list.map((m) => [m.key, { name: m.name, aliases: m.aliases, osmAt: state[m.key]?.osmAt, osmV: state[m.key]?.osmV }]));
  // 「家樂福超市」是樂家康、「家樂福」是萬家福：名字再對一次
  const n = await drinkBranches({ brands }, branches, today, timeLeft, () => "shopping", (key, name) => marketOf(name)?.key === key);
  for (const [k, b] of Object.entries(brands)) if (b.osmAt) Object.assign((state[k] ??= {}), { osmAt: b.osmAt, osmV: b.osmV });
  return n;
}

/** 給頁面用：只送還在檔期內的；沒寫結束日的活動，7 天沒讀成功就不列。plaza＝萬家福線上購物的特價（另外讀） */
export function marketBooks(state: MarketState, today: string, plaza?: { items: MarketItem[]; at: string } | null): MarketBook[] {
  return MARKETS.flatMap(({ key }): MarketBook[] => {
    const e = state[key];
    if (key === "plaza" && plaza?.items.length) {
      const events = (e?.events ?? []).filter((x) => eventOk(x, today) && (x.until || daysSince(e?.at, today) <= 7));
      return [{ key, page: PLAZA, at: plaza.at, online: 1 as const, items: plaza.items, ...(events.length && { events }) }];
    }
    if (!e?.at || !e.page) return [];
    const items = e.until && e.until >= today ? (e.items ?? []).filter((i) => !i.e || i.e >= today) : [];
    const events = (e.events ?? []).filter((x) => eventOk(x, today) && (x.until || daysSince(e.at, today) <= 7));
    if (!items.length && !events.length) return [];
    return [{ key, page: e.page, at: e.at, ...(items.length && { from: e.from, until: e.until, items }), ...(events.length && { events }) }];
  });
}
