import "server-only";
import { normalizeOffer, unifyGroups } from "../normalize";
import { createHash } from "node:crypto";
import { brandsIn, factCount, fillThin, hasFix, hollow, overlap, pastDeadline, rebuild, sectionsOf, thinHeads } from "../article-check";
import { fixArticleDays } from "../article-dates";
import { CATEGORIES, periodLabel, usableIn, type Offer } from "../offers";
import { catOf } from "../menu";
import type { BrandNews, DrinkDeal, DrinkState } from "./drinks";
import { findBrand } from "./drinks";
import { isWrong } from "./deal-sense";
import { dedupeDeals } from "../deal-dedupe";
import { fixDates } from "../deal-dates";
import { isAbroad } from "../drink-rules";
import { between, dayName, festivals, isOpen, rowsOf, tooLate, zoneOf, type Festival, type Group, type Holidays } from "../festivals";
import type { FoodDealState } from "./food-deals";
import { isLive, lastDay } from "../deals";
import type { GeminiSession } from "./gemini";
import { menuItems, type MenuState } from "./menus";
import { addPhotos } from "./article-photos";
import type { VerifyNote } from "./article-verify";
import type { AuditState } from "./audit";

/**
 * 寫文章 agent（像部落客，但只寫我們手上有來源的事）：
 * - 每天挑「今天最值得寫」的 1 篇：品牌新品、新優惠、跟進之前寫過的（延長、提早結束、又出新口味）。
 * - 固定專題：每週一「本週必喝必吃優惠」、每月 1～3 日「本月壽星必吃優惠」、每月 24 日後「下個月壽星：月底前要先做的事」。
 * - 節慶特輯（festivals.ts 的日曆）：大節日專區開張時一篇「先準備什麼」，連假前幾天一篇「這幾天怎麼吃」。
 * - 題目分數都用規則算（不花 AI）；寫稿用 Flash（品質比 Lite 好）。
 * - 查核不花 AI：文章裡的每個數字（價錢、日期）都要出現在提供的資料裡，對不上的段落刪掉；刪太多就不發。
 * - 照片：品牌官網上對應的活動圖（article-photos.ts）；找不到就用程式畫的 emoji 封面。
 */

/** 編輯排好的版面積木（手機上好讀：重點、優惠卡片、步驟、提醒） */
export type Deal = { name: string; offer: string; until: string; tags: string[]; note: string };
export type Block =
  | { t: "tldr" | "list" | "steps"; items: string[] }
  | { t: "h" | "p" | "tip" | "warn"; text: string }
  | { t: "deals"; deals: Deal[] };
export type ArticleKind = "daily" | "followup" | "weekly" | "monthly" | "prep" | "festival";
/** 官網活動照片：引用網址，不轉存。about＝在講文章的哪一項（決定放在哪一段）、by＝出處寫的名字、w/h＝先留好位置，載入時畫面不跳 */
export type ArticleImage = { url: string; page: string; site: string; alt: string; about?: string; by?: string; w?: number; h?: number; /** 品牌的餐點照，不是這個活動的宣傳圖（圖說要寫「示意」） */ dish?: true; /** 是非判斷確認過的日期 */ sure?: string; /** 圖檔的指紋：官網把同一個網址換成別張圖時看得出來 */ hash?: string };
export type Article = {
  slug: string;
  kind: ArticleKind;
  topic: string; // 題目 key（同一題目再寫＝跟進）
  sig: string; // 題目資料的指紋（變了才值得跟進）
  title: string;
  desc: string;
  date: string; // YYYY-MM-DD（台灣）
  at: string;
  cover: { emoji: string; kicker: string; headline: string; sub: string };
  /** 封面照片；沒有就用 emoji 封面 */
  image?: ArticleImage;
  /** 內文照片 */
  photos?: ArticleImage[];
  /** 找照片的紀錄：找過幾次、哪天找的、哪天檢查過圖還在 */
  photo?: { tries: number; at: string; checked?: string };
  sections: { h: string; p: string[]; items: string[] }[];
  brands: { name: string; slug?: string; key?: string }[];
  sources: { title: string; url: string; site: string }[];
  prev?: string; // 跟進的上一篇
  model?: string;
  /** 編輯排好的版面；沒有就用原本的段落顯示 */
  layout?: Block[];
  /** 人工改寫過的時間 */
  updated?: string;
  /** 編輯紀錄：版本、試過幾次 */
  edit?: { v: number; tries: number; model?: string; at?: string };
  /** 文章驗證員的紀錄（article-verify.ts） */
  check?: VerifyNote;
  /** 先不發：還沒驗證完 */
  hold?: string;
};
export type ArticleState = { list: Article[]; tries?: Record<string, string>; /** 驗證沒過、沒發出去的（題目 key → 幾次、為什麼）：同一題目最多重寫一次 */ held?: Record<string, { n: number; at: string; title: string; why: string[] }> };
export const emptyArticles = (): ArticleState => ({ list: [] });

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const sha = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 10);
const dow = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** 週次 key：那一週的星期一 */
const weekOf = (day: string) => addDays(day, -((dow(day) + 6) % 7));
const KIND_LABEL: Record<DrinkDeal["kind"], string> = { bogo: "買一送一", second: "第二杯優惠", off: "折扣特價", free: "免費", points: "集點加購", other: "優惠" };
const NEWS_LABEL: Record<BrandNews["kind"], string> = { new: "新品", collab: "聯名", limited: "期間限定", return: "回歸" };

type Topic = { key: string; kind: ArticleKind; score: number; angle: string; facts: Record<string, unknown>; brands: Article["brands"]; sources: (Article["sources"][number] & { /** 這個來源提供了什麼：寫完只留真的用到的 */ about?: string })[]; prev?: Article };

/* ───────── 題目：每個候選都附上「只能用這些資料」的事實包 ───────── */

export function dealFact(d: DrinkDeal) {
  // guess＝系統暫定「報導日＋10 天」下架，不是活動真的期限：12/28 就這樣把只有一天的買一送一寫成「到 1/6」
  return { 品牌: d.brand, 優惠: d.text, 方式: KIND_LABEL[d.kind], ...(d.from && { 開始: d.from }), ...(d.until && { 結束: d.guess ? "原文沒寫結束日，不要寫期限，也不要說還在進行" : lastDay(d) }), ...(d.days?.length && { 限星期: d.days.map((x) => "日一二三四五六"[x]).join("、") }), ...(d.channel !== "any" && { 通路: { store: "限門市", delivery: "限外送平台", app: "限 App／會員" }[d.channel] }), ...(d.conditions && { 條件: d.conditions }), 來源: d.src.site };
}
/** 生日月 ym（YYYY-MM）的前一個月 */
const monthBefore = (ym: string) => addDays(`${ym}-01`, -1).slice(0, 7);
/** 這件事最晚哪天要做；過了就回傳 past，文章不能寫成「還來得及」 */
export function advanceBy(a: { kind: string; day?: number }, ym: string, today: string): { by?: string; past?: true } {
  const prev = monthBefore(ym);
  const by = a.kind === "beforeMonth" ? addDays(`${ym}-01`, -1) : a.kind === "prevMonthDay" && a.day ? `${prev}-${String(a.day).padStart(2, "0")}` : undefined;
  return by ? { by, ...(by < today && { past: true as const }) } : {};
}
const advanceText = (a: NonNullable<Offer["advance"]>[number], when?: { ym: string; today: string }) => {
  const d = when ? advanceBy(a, when.ym, when.today) : {};
  if (d.by) return `${a.what}（${d.past ? `${md(d.by)} 已經過了，不要寫成還來得及` : `${md(d.by)} 前`}）`;
  return a.kind === "beforeMonth" ? `${a.what}（生日月開始前）` : a.kind === "prevMonthDay" ? `${a.what}（生日前一個月 ${a.day} 日前）` : `${a.what}（${a.days} 天前）`;
};
function offerFact(o: Offer, when?: { ym: string; today: string }) {
  return {
    品牌: o.brand,
    類別: CATEGORIES[o.category]?.label,
    壽星優惠: o.perks.map((p) => `${periodLabel(p)}：${p.text}`),
    ...(o.conditions.length && { 條件: o.conditions }),
    ...(o.advance?.length && { 要先準備: o.advance.map((a) => advanceText(a, when)) }),
    ...(o.party?.minSpend && { 低消: `${o.party.minSpend} 元` }),
    ...(o.party?.minPeople && { 人數: `${o.party.minPeople} 人以上` }),
    ...(o.validUntil && { 活動到: o.validUntil }),
    ...(o.verifiedAt && { 官網查證: o.verifiedAt }),
  };
}
function menuFact(menus: MenuState, key: string | undefined, keywords: string[] = []) {
  const m = key ? menus[key] : undefined;
  if (!m) return undefined;
  const items = menuItems(m).filter((i) => i.region === "north" || i.region === "all" || i.region === "unknown");
  const pick = [...items.filter((i) => keywords.some((k) => i.name.includes(k))), ...items].slice(0, 12);
  if (!pick.length) return undefined;
  return pick.map((i) => `${i.name}（${i.cat ?? catOf(i.name)}）${i.m ? ` 中杯 ${i.m} 元` : ""}${i.l ? ` 大杯 ${i.l} 元` : ""}${i.one ? ` ${i.one} 元` : ""}`);
}
const srcOf = (s: { title: string; url: string; site: string }) => ({ title: s.title.slice(0, 80), url: s.url, site: s.site });
/** 新品文字裡的關鍵字（找菜單品項用）：2～4 個字的中文詞 */
const keywordsOf = (s: string) => [...new Set((s.match(/[\p{Script=Han}]{2,6}/gu) ?? []).filter((w) => !/新品|限定|聯名|推出|上市|開賣|回歸|系列|期間|優惠|品牌/.test(w)))].slice(0, 6);

/** 節慶特輯現在該寫哪一篇：early＝專區剛開（提前 3 週以上的大節才有），eve＝前 5 天到倒數第二天 */
export function festivalPhase(f: Festival, today: string): "early" | "eve" | undefined {
  if (!isOpen(f, today)) return undefined;
  const left = between(today, f.from);
  if (left <= 5) return today < f.to || f.from === f.to ? "eve" : undefined;
  return between(f.open, f.from) >= 21 && left > 10 ? "early" : undefined;
}
/** 官網清單上的活動名稱（「活動：2027 福袋發財卡」）：沒有內容，寫進文章只會變成空話 */
const TITLE_ONLY = /^(?:活動|預購|本檔主題)：/;
/** 一篇裡每一類最多幾則：快到了以「去哪吃」為主，剛開張以「先買什麼」為主 */
const FEST_MAX: Record<"early" | "eve", Record<Group, number>> = { eve: { eat: 9, drink: 3, store: 4, market: 1, gift: 2 }, early: { eat: 4, drink: 1, store: 1, market: 2, gift: 10 } };
/** 節慶特輯的題目：用專區同一套規則挑優惠，每家最多 2 則 */
function festivalTopics(ctx: { deals: DrinkDeal[]; brands: Map<string, { name: string; slug?: string; cat: string }>; written: Map<string, Article>; today: string; holidays: Holidays }): Topic[] {
  const { today, holidays, written } = ctx;
  return festivals(holidays, today).flatMap((f): Topic[] => {
    const phase = festivalPhase(f, today);
    const key = `festival:${f.id}:${f.day.slice(0, 4)}:${phase}`;
    if (!phase || written.has(key)) return [];
    const brands = [...ctx.brands].map(([k, b]) => ({ key: k, name: b.name, cat: b.cat as never, ...(b.slug && { slug: b.slug }) }));
    const z = zoneOf(f, { deals: ctx.deals, brands }, today, holidays);
    // 快到了：只寫那幾天真的能用、還來得及訂的。剛開張：寫明是這個節慶的（年菜預購、早鳥）
    const deals = z.deals.filter((d) => !d.guess && !TITLE_ONLY.test(d.text) && (phase === "eve" ? d.on.some((x) => x >= today) && !tooLate(d, undefined, today) : d.named));
    const pick = rowsOf({ ...z, deals }, today).flatMap((g) => g.rows.flatMap((r) => r.deals.slice(0, 2)).slice(0, FEST_MAX[phase][g.g]));
    if (pick.length < 6) return [];
    // 連假過到一半才寫：從今天算起，過了的那幾天不提
    const start = f.from < today ? today : f.from;
    const show = (d: string) => `${md(d)}${dayName(d, holidays) && `（${dayName(d, holidays)}）`}`;
    return [
      {
        key,
        kind: "festival",
        score: 95,
        angle:
          phase === "eve"
            ? `${f.name}特輯：${start === f.to ? md(f.to) : `${md(start)}～${md(f.to)}`}哪一天有什麼優惠。照日期或照「聚餐／外帶／超商」整理，要先訂位、限量的先講。標題要有「${f.name.replace(/・.*/, "")}」。`
            : `${f.name}提前準備：現在就能預購、早鳥、先搶的優惠，依截止日排，先講最快結束的。標題要有「${f.name.replace(/・.*/, "")}」。`,
        facts: {
          節慶: f.name,
          日期: start === f.to ? show(f.to) : `${show(start)} 到 ${show(f.to)}`,
          ...(f.off && { 放假: `${f.off.from} 到 ${f.off.to}，共 ${f.off.days} 天` }),
          優惠: pick.map((d) => ({ ...dealFact(d), ...(d.on.length && d.on.length < z.days.length && { 這個節慶能用的日子: d.on.filter((x) => x >= today).map(show).join("、") }), ...(d.ahead && { 要提前幾天訂: d.ahead }) })),
        },
        brands: pick.map((d) => ({ name: z.brands[d.key]?.name ?? d.brand, ...(ctx.brands.get(d.key)?.cat === "drinks" && { key: d.key }), ...(z.brands[d.key]?.slug && { slug: z.brands[d.key].slug }) })),
        sources: pick.map((d) => ({ ...srcOf(d.src), about: `${d.brand}${d.text}` })),
      },
    ];
  });
}

export function candidates({ drinks, offers, menus, state, today, hour, food, holidays }: { drinks: DrinkState; offers: Offer[]; menus: MenuState; state: ArticleState; today: string; hour: number; food?: FoodDealState; holidays?: Holidays }): Topic[] {
  const out: Topic[] = [];
  // 跟網站顯示的一樣：先用規則校正（標籤、只限某幾月的活動過期），再挑還有效的
  const live = unifyGroups(offers.map((o) => normalizeOffer(o, today))).filter((o) => !o.expired);
  const written = new Map<string, Article>();
  for (const a of state.list) if (!written.has(a.topic)) written.set(a.topic, a);
  const usable = dedupeDeals(drinks.deals.map(fixDates).filter((d) => isLive(d, today) && !isWrong(d, drinks.ended, today))) as DrinkDeal[];
  const freshNews = (drinks.news ?? []).filter((n) => !isAbroad(n.src.title, n.brand));
  const dealsActive = (from: string, to: string) => usable.filter((d) => (!d.from || d.from <= to) && isLive(d, from));
  const byPop = (a: DrinkDeal, b: DrinkDeal) => Number(b.kind === "bogo") - Number(a.kind === "bogo") || (drinks.brands[b.key]?.count ?? 0) - (drinks.brands[a.key]?.count ?? 0);

  // 固定專題：週一（當週還沒寫）
  const wk = weekOf(today);
  if (!written.has(`weekly:${wk}`) && dow(today) === 1 && hour >= 7) {
    const end = addDays(wk, 6);
    const deals = dealsActive(today, end).sort(byPop).slice(0, 20);
    const fresh = live.filter((o) => o.createdAt && o.createdAt >= addDays(today, -7)).slice(0, 10);
    const news = freshNews.filter((n) => n.at >= addDays(today, -7)).slice(0, 8);
    if (deals.length + fresh.length + news.length >= 5)
      out.push({
        key: `weekly:${wk}`,
        kind: "weekly",
        score: 100,
        angle: `本週（${md(wk)}～${md(end)}）必喝必吃優惠整理：先挑最划算、最多人能用的，再補新品和新收錄的壽星優惠。`,
        facts: { 這週: `${wk} 到 ${end}`, 手搖與咖啡優惠: deals.map(dealFact), 新品: news.map((n) => ({ 品牌: n.brand, 內容: n.what, 類型: NEWS_LABEL[n.kind], ...(n.price && { 價錢: n.price }), ...(n.until && { 到: n.until }) })), 這週新收錄的壽星優惠: fresh.map((o) => offerFact(o)) },
        // 新品的品牌也要列：不然「文中品牌」和照片會漏掉（12/28 那篇的漢堡王）
        brands: [
          ...deals.map((d) => ({ name: d.brand, key: d.key })),
          ...news.map((n) => {
            const key = findBrand(drinks, n.brand);
            const slug = live.find((o) => o.brand === n.brand || o.aliases?.includes(n.brand))?.slug;
            return { name: n.brand, ...(key && { key }), ...(slug && { slug }) };
          }),
          ...fresh.map((o) => ({ name: o.brand, slug: o.slug })),
        ],
        sources: [...deals.map((d) => ({ ...srcOf(d.src), about: `${d.brand}${d.text}` })), ...news.map((n) => ({ ...srcOf(n.src), about: `${n.brand}${n.what}` }))],
      });
  }
  // 每月 1～3 日：本月壽星必吃
  const ym = today.slice(0, 7);
  const month = Number(today.slice(5, 7));
  if (!written.has(`monthly:${ym}`) && Number(today.slice(8, 10)) <= 3 && hour >= 7) {
    const top = live.filter((o) => usableIn(o, ym) && o.perks.some((p) => /免費|招待|送|贈/.test(p.text))).sort((a, b) => Number(Boolean(b.verifiedAt)) - Number(Boolean(a.verifiedAt)) || b.sources.length - a.sources.length).slice(0, 18);
    const deals = dealsActive(today, addDays(today, 30)).sort(byPop).slice(0, 8);
    if (top.length >= 6)
      out.push({
        key: `monthly:${ym}`,
        kind: "monthly",
        score: 100,
        angle: `${month} 月壽星必吃優惠：免費、招待的先講，標出哪些要先加入會員、要提前訂位；最後附上這個月的手搖優惠。`,
        facts: { 月份: `${month} 月`, 壽星優惠: top.map((o) => offerFact(o)), 本月手搖優惠: deals.map(dealFact) },
        brands: [...top.map((o) => ({ name: o.brand, slug: o.slug })), ...deals.map((d) => ({ name: d.brand, key: d.key }))],
        sources: top.flatMap((o) => o.sources.slice(0, 1).map((s) => ({ ...srcOf({ title: s.title, url: s.url, site: s.site ?? new URL(s.url).hostname }), about: o.brand }))),
      });
  }
  // 每月 24 日後：下個月壽星，月底前要先做的事
  const next = new Date(Date.UTC(Number(today.slice(0, 4)), month, 1)).toISOString().slice(0, 7);
  if (!written.has(`prep:${next}`) && Number(today.slice(8, 10)) >= 24 && hour >= 7) {
    const prep = live.filter((o) => usableIn(o, next) && o.advance?.some((a) => a.kind !== "daysBefore" && !advanceBy(a, next, today).past)).slice(0, 20);
    if (prep.length >= 5)
      out.push({
        key: `prep:${next}`,
        kind: "prep",
        score: 90,
        angle: `${Number(next.slice(5, 7))} 月壽星注意：這些品牌要在生日月開始前或指定日期前加入會員、領券，月底前先做好。依截止時間排序，最後提醒訂位。`,
        facts: { 下個月: `${Number(next.slice(5, 7))} 月`, 要先準備的品牌: prep.map((o) => offerFact(o, { ym: next, today })) },
        brands: prep.map((o) => ({ name: o.brand, slug: o.slug })),
        sources: prep.flatMap((o) => o.sources.slice(0, 1).map((s) => ({ ...srcOf({ title: s.title, url: s.url, site: s.site ?? new URL(s.url).hostname }), about: o.brand }))),
      });
  }

  // 節慶特輯
  if (holidays && hour >= 7) {
    const meals = (food?.deals ?? []).map(fixDates).filter((d) => isLive(d, today) && !isWrong(d, food?.ended, today));
    const brands = new Map([...Object.entries(drinks.brands).map(([k, b]) => [k, { name: b.name, slug: b.slug, cat: "drinks" }] as const), ...Object.entries(food?.brands ?? {}).map(([k, b]) => [k, { name: b.name, slug: b.slug, cat: b.cat }] as const)]);
    out.push(...festivalTopics({ deals: dedupeDeals([...meals, ...usable]), brands, written, today, holidays }));
  }

  // 每日：品牌新品（3 天內）——幾家媒體報同一品牌、品牌越大，分數越高
  const recentNews = freshNews.filter((n) => n.at >= addDays(today, -3));
  const byBrand = new Map<string, BrandNews[]>();
  for (const n of recentNews) (byBrand.get(n.brand) ?? byBrand.set(n.brand, []).get(n.brand)!).push(n);
  for (const [brand, list] of byBrand) {
    const key = findBrand(drinks, brand);
    const offer = live.find((o) => o.brand === brand || o.aliases?.includes(brand));
    const sites = new Set(list.map((n) => n.src.site)).size;
    const kw = keywordsOf(list.map((n) => n.what).join(" "));
    const deals = key ? usable.filter((d) => d.key === key) : [];
    const facts = {
      品牌: brand,
      新品: list.map((n) => ({ 內容: n.what, 類型: NEWS_LABEL[n.kind], ...(n.from && { 開賣: n.from }), ...(n.until && { 到: n.until }), ...(n.price && { 價錢: n.price }), 來源: n.src.site })),
      ...(deals.length && { 這個品牌現在的優惠: deals.map(dealFact) }),
      ...(menuFact(menus, key, kw) && { 官網菜單價錢: menuFact(menus, key, kw) }),
      ...(offer && { 壽星優惠: offerFact(offer) }),
    };
    const topicKey = `news:${sha(brand)}:${sha(list.map((n) => n.id).sort().join())}`;
    const prev = [...written.values()].find((a) => a.topic.startsWith(`news:${sha(brand)}:`));
    if (written.has(topicKey)) continue;
    const pop = Math.min(4, Math.log10(1 + (key ? (drinks.brands[key]?.count ?? 0) : 0) + (offer ? 20 : 0)));
    out.push({
      key: topicKey,
      kind: prev ? "followup" : "daily",
      score: 3 + sites * 2 + pop + (list.some((n) => n.price) ? 1 : 0) + (deals.length ? 1 : 0) - (prev && prev.date >= addDays(today, -3) ? 4 : 0),
      angle: prev ? `跟進：${brand} 又有新消息（上一篇 ${md(prev.date)}「${prev.title}」）。先講這次新的，再簡短回顧上次。` : `${brand} ${list.map((n) => NEWS_LABEL[n.kind]).join("、")}：推出什麼、什麼時候開賣、多少錢，搭配現有優惠怎麼點最划算。`,
      facts: { ...facts, ...(prev && { 上一篇: { 標題: prev.title, 日期: prev.date } }) },
      brands: [{ name: brand, ...(key && { key }), ...(offer && { slug: offer.slug }) }],
      sources: [...list.map((n) => ({ ...srcOf(n.src), about: n.what })), ...deals.map((d) => ({ ...srcOf(d.src), about: d.text }))],
      prev,
    });
  }
  // 每日：品牌新優惠（2 天內新增；買一送一優先）
  const newDeals = usable.filter((d) => d.at >= addDays(today, -2));
  const dealBrands = new Map<string, DrinkDeal[]>();
  for (const d of newDeals) (dealBrands.get(d.key) ?? dealBrands.set(d.key, []).get(d.key)!).push(d);
  for (const [key, list] of dealBrands) {
    const b = drinks.brands[key];
    if (!b) continue;
    const sig = sha(list.map((d) => `${d.text}|${d.until}`).sort().join());
    const topicKey = `deal:${key}`;
    const prev = written.get(topicKey);
    if (prev && (prev.sig === sig || prev.date >= addDays(today, -5))) continue;
    const offer = b.slug ? live.find((o) => o.slug === b.slug) : undefined;
    const sites = new Set(list.map((d) => d.src.site)).size;
    out.push({
      key: topicKey,
      kind: prev ? "followup" : "daily",
      score: 2 + (list.some((d) => d.kind === "bogo") ? 3 : list.some((d) => d.kind === "second") ? 2 : 1) + sites + Math.min(3, Math.log10(1 + (b.count ?? 0))),
      angle: prev ? `跟進：${b.name} 優惠有更新（上一篇 ${md(prev.date)}「${prev.title}」），講清楚哪裡變了。` : `${b.name} ${KIND_LABEL[list[0].kind]}：哪天、怎麼領、限制是什麼，點哪杯最划算。`,
      facts: { 品牌: b.name, 優惠: list.map(dealFact), ...(menuFact(menus, key) && { 官網菜單價錢: menuFact(menus, key) }), ...(offer && { 壽星優惠: offerFact(offer) }), ...(prev && { 上一篇: { 標題: prev.title, 日期: prev.date } }) },
      brands: [{ name: b.name, key, ...(b.slug && { slug: b.slug }) }],
      sources: list.map((d) => ({ ...srcOf(d.src), about: d.text })),
      prev,
    });
  }
  return out.map((t) => ({ ...t, brands: dedupe(t.brands, (b) => b.name).slice(0, 30), sources: t.sources })).sort((a, b) => b.score - a.score);
}
/** 資料來源只留文章真的用到的（一篇懶人包會提到很多家，沒寫進文章的不列） */
export function sourcesIn(sources: Topic["sources"], text: string): Article["sources"] {
  const used = sources.filter((s) => !s.about || overlap(s.about, text) >= 0.5);
  return dedupe(used.length ? used : sources, (s) => s.url)
    .slice(0, 12)
    .map(({ title, url, site }) => ({ title, url, site }));
}
function dedupe<T>(l: T[], k: (x: T) => string) {
  const seen = new Set<string>();
  return l.filter((x) => !seen.has(k(x)) && seen.add(k(x)));
}

/* ───────── 寫稿＋查核 ───────── */

const SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING", description: "文章標題，32 字以內，含品牌名和重點（例如價錢、買一送一、月份）" },
    desc: { type: "STRING", description: "摘要，80 字以內" },
    emoji: { type: "STRING", description: "代表這篇的一個 emoji" },
    kicker: { type: "STRING", description: "封面小標，8 字以內：每日新品寫「新品速報」、優惠寫「優惠快報」、跟進寫「後續追蹤」、每週寫「本週必喝必吃」、每月寫「本月壽星」、節慶寫「節慶特輯」" },
    headline: { type: "STRING", description: "封面大字，14 字以內" },
    sub: { type: "STRING", description: "封面副標，24 字以內" },
    sections: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { h: { type: "STRING", description: "小標題，開頭放一個貼切的 emoji" }, p: { type: "ARRAY", items: { type: "STRING" } }, items: { type: "ARRAY", items: { type: "STRING" }, description: "條列（沒有就空陣列）" } },
        required: ["h", "p", "items"],
      },
    },
  },
  required: ["title", "desc", "emoji", "kicker", "headline", "sub", "sections"],
};
type Draft = { title: string; desc: string; emoji: string; kicker: string; headline: string; sub: string; sections: { h: string; p: string[]; items: string[] }[] };

const PROMPT = (t: Topic, today: string) => `你是台灣美食優惠部落格「壽星雷達」的作者。今天是 ${today}。請用繁體中文、台灣用語，寫一篇部落格文章。

主題與角度：${t.angle}

寫法：
- 口吻親切、像熟悉優惠的朋友在整理重點；開頭兩三句就講結論（最划算的是什麼、什麼時候），不要寒暄。
- 3～6 個段落，每段有小標題；適合條列的（品牌清單、步驟、注意事項）放 items。全文約 900～1600 字。
- 每一段都要有具體內容：講到優惠就把品項、價錢或折數、到哪一天、限制寫出來，不要只寫「多款優惠」「好康登場」「抓緊機會」這種空話。資料裡有的優惠至少寫進 6 則（不到 6 則就全寫）。
- 資料標了「已經過了」的截止日，不能寫成還來得及。
- 給實用建議：怎麼點最划算、哪些要先加入會員或下載 App、哪些限門市、什麼時候截止。
- 只能用下面「資料」裡有的事實。價錢、日期、優惠內容、條件一個字都不能自己編；資料沒寫的就不要提。
- 資料裡沒有的人物、角色、品牌、商品名稱都不要寫（包括你自己知道的背景知識）。
- 不可以寫成親身體驗（不要寫「我喝過」「實測」「口感很棒」這類），也不要提到 AI 或資料是怎麼整理的。
- 不要寫「出發前請以店家公告為準」以外的免責聲明（頁面已經有）。
- 日期寫成「12/25」或「12 月 25 日」，價錢寫「75 元」。
- 不要寫「今天」「明天」「昨天」「今日」，一律寫實際日期（文章之後還會有人看）。
- 多用 emoji 提高可讀性（手機上一眼看到重點）：
  - 每個小標題開頭放一個貼切的 emoji（例如 🧋 💰 📅 ⏰ 📍 📱 ✅ ⚠️ 🎁 🆕 🎂）。
  - 條列每一點開頭放一個 emoji 當項目符號（同一個清單可以統一用一種，或依內容換）。
  - 段落裡在重點（價錢、截止日、要先做的事）旁邊適度加 1～2 個 emoji，不要每句都放。
  - 不要用數字鍵帽 emoji（1️⃣ 2️⃣ 這類）。

資料：
${JSON.stringify(t.facts, null, 1).slice(0, 14000)}`;

/** 資料裡出現過的數字（含日期拆開的月、日）＝文章可以用的數字 */
function allowedNumbers(facts: unknown, today: string) {
  const s = (typeof facts === "string" ? facts : JSON.stringify(facts)) + today;
  const ok = new Set<string>((s.match(/\d+/g) ?? []).map((x) => String(Number(x))));
  for (const d of s.match(/\d{4}-\d{2}-\d{2}/g) ?? []) {
    ok.add(String(Number(d.slice(5, 7))));
    ok.add(String(Number(d.slice(8, 10))));
  }
  return ok;
}
/** 段落裡有資料沒有的數字（10 以下的小數字不算，例如「3 個重點」） */
const badNumbers = (text: string, ok: Set<string>) => (text.match(/\d+/g) ?? []).filter((x) => Number(x) > 10 && !ok.has(String(Number(x))));
/** 資料沒有的英文名字（AI 常自己補角色名、品牌名）；常見字不算 */
const COMMON_EN = /^(app|line|ok|diy|vip|tw|ig|fb|uber|eats|foodpanda|plus|go|new|cafe|coffee|tea|latte)$/i;
const badWords = (text: string, facts: string) => (text.match(/[A-Za-z][A-Za-z'’-]{2,}/g) ?? []).filter((w) => !COMMON_EN.test(w) && !facts.toLowerCase().includes(w.toLowerCase()));

/** 寫一篇；查核不過的段落刪掉，刪超過三成就放棄（回傳 null） */
export async function writeArticle(ai: GeminiSession, t: Topic, today: string): Promise<{ article?: Article; error?: string }> {
  const r = await ai.json<Draft>(PROMPT(t, today), SCHEMA, { job: "write", timeoutMs: 120_000 });
  if (!r.data) return { error: r.error ?? "AI 沒有回應" };
  const d = r.data;
  const ok = allowedNumbers(t.facts, today);
  const factText = JSON.stringify(t.facts);
  let total = 0;
  let dropped = 0;
  const sections = d.sections
    .map((s) => {
      const keep = (x: string) => {
        total++;
        const bad = [...badNumbers(x, ok), ...badWords(x, factText), ...(pastDeadline(x, today) ? ["過期的截止日"] : [])];
        if (bad.length) dropped++;
        return !bad.length && x.trim().length > 0;
      };
      return { h: s.h.slice(0, 40), p: s.p.filter(keep).map((x) => x.trim()), items: s.items.filter(keep).map((x) => x.trim()) };
    })
    .filter((s) => s.p.length || s.items.length);
  if (!total || dropped / total > 0.3 || sections.length < 2) return { error: `查核沒過：${dropped}/${total} 段有資料裡沒有的數字或名字` };
  if (factCount(sections) < 4) return { error: `內容太空：只有 ${factCount(sections)} 句有寫到價錢、日期或優惠` };
  const head = [d.title, d.desc, d.headline, d.sub].join(" ");
  const badHead = [...badNumbers(head, ok), ...badWords(head, factText)];
  if (badHead.length) return { error: `標題或摘要有資料裡沒有的數字或名字：${badHead.join("、")}` };
  const slug = `${today}-${t.kind}-${sha(t.key).slice(0, 6)}`;
  const text = [d.title, d.desc, ...sections.flatMap((s) => [s.h, ...s.p, ...s.items])].join("\n");
  return {
    article: fixArticleDays({
      slug,
      kind: t.kind,
      topic: t.key,
      sig: sha(JSON.stringify(t.facts)),
      title: d.title.slice(0, 40),
      desc: d.desc.slice(0, 120),
      date: today,
      at: new Date().toISOString(),
      cover: { emoji: [...d.emoji][0] ?? "🧋", kicker: d.kicker.slice(0, 10), headline: d.headline.slice(0, 30), sub: d.sub.slice(0, 40) },
      sections,
      brands: brandsIn(t.brands, text),
      sources: sourcesIn(t.sources, text),
      ...(t.prev && { prev: t.prev.slug }),
      model: r.model,
    }),
  };
}

/* ───────── 編輯 agent：把查核過的草稿重新編排成好讀的版面 ───────── */

export const EDIT_V = 2;
const BLOCK_SCHEMA = {
  type: "OBJECT",
  properties: {
    blocks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          t: { type: "STRING", enum: ["tldr", "h", "p", "deals", "steps", "tip", "warn", "list"] },
          text: { type: "STRING" },
          items: { type: "ARRAY", items: { type: "STRING" } },
          deals: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { name: { type: "STRING" }, offer: { type: "STRING" }, until: { type: "STRING" }, tags: { type: "ARRAY", items: { type: "STRING" } }, note: { type: "STRING" } },
              required: ["name", "offer", "until", "tags", "note"],
            },
          },
        },
        // 全部必填：只要求 t 的話，AI 會交回沒有卡片的「優惠卡片」積木（2026-12-25 的空文章）
        required: ["t", "text", "items", "deals"],
      },
    },
  },
  required: ["blocks"],
};
type RawBlock = { t: Block["t"]; text?: string; items?: string[]; deals?: Deal[] };

const EDIT_PROMPT = (draft: unknown, again = "") => `你是台灣美食優惠部落格「壽星雷達」的資深編輯兼版面設計。下面是一篇已經查核過的草稿，請重新編排成「手機上一眼就看得懂」的版面。

鐵則：
- 只能用草稿裡的事實、數字、日期、名稱；不可以新增、推測或改動任何事實。重複的可以刪。
- 不要一大段文字：每個 p 最多 2 句、60 字內。整篇讀起來要輕快。
- 日期寫「12/28」，不要寫「2026-12-28」，也不要寫「今天」「明天」。
- 有寫結束日的優惠，until 一定要填（「到 12/28」；只有一天的寫「只有 12/22」）。
- 草稿裡的每一則優惠都要留著（品項、價錢或折數、期限、限制），不可以濃縮成「多款優惠」這種空話。
- 每個小標（h）底下一定要有 deals、list 或 steps，不能只放一句話。
- 每個積木四個欄位都要寫：用不到的 text 填空字串，用不到的 items、deals 填空陣列。t 是 deals 就一定要把卡片放進 deals。
${again}
版面積木（blocks，依閱讀順序排）：
- tldr：第一個一定是它，「30 秒看重點」。items 放 2～4 點，每點 28 字內，開頭一個 emoji。
- h：小標題。text 開頭一個 emoji，14 字內。每個主題段落前放一個。
- p：短段落。
- deals：優惠卡片，一張卡一個優惠。同一段有 2 個以上優惠就一定用 deals，不要寫成條列。
  - name：商品或活動名，16 字內
  - offer：優惠本身，越短越好（例如「買一送一」「特大杯 99 元」「第二杯半價」），20 字內
  - until：期限（例如「到 12/28」「只有 12/22」），沒有就空字串
  - tags：條件標籤，每個 8 字內（例如「限門市」「需聯名卡」「限 App 會員」「每帳號 1 次」）
  - note：補充，30 字內，沒有就空字串
- steps：要照順序做的事（items，每步 30 字內，不要加編號）。
- tip：💡 小撇步（text，60 字內）。
- warn：⚠️ 注意事項（text，60 字內）。
- list：一般條列（items，每點開頭一個 emoji，30 字內）。

結構建議：tldr → （h → p → deals／steps／list）× 2～5 段 → 最後用 tip 或 warn 收尾。

草稿：
${JSON.stringify(draft, null, 1).slice(0, 14000)}`;

/** 積木放錯欄位（t 寫 deals、內容放在 items）就照內容歸位；完全空的回傳 undefined */
export function fixBlock(b: RawBlock): RawBlock | undefined {
  const items = (b.items ?? []).filter((x) => x?.trim());
  const deals = (b.deals ?? []).filter((d) => d?.name?.trim() && d.offer?.trim());
  const text = b.text?.trim() ?? "";
  if (b.t === "deals") return deals.length ? { t: "deals", deals } : items.length ? { t: "list", items } : undefined;
  if (b.t === "tldr" || b.t === "list" || b.t === "steps") return items.length ? { t: b.t, items } : deals.length ? { t: "deals", deals } : text ? { t: b.t, items: [text] } : undefined;
  return text ? { t: b.t, text } : undefined;
}

/** 編排一篇；任何一段有草稿裡沒有的數字或名字就刪掉，刪太多就不用（保留原本的段落） */
export async function editArticle(ai: GeminiSession, a: Article, facts?: unknown): Promise<{ layout?: Block[]; model?: string; error?: string }> {
  const first = await layoutOnce(ai, a, facts);
  if (!first.thin?.length) return first;
  // 有小標底下是空的：說清楚哪裡空、重排一次；還是空的就用草稿的內容補上，絕不留空殼
  const again = await layoutOnce(ai, a, facts, `- 上一次你排的這幾段底下是空的：${first.thin.join("、")}。這次一定要把草稿裡的內容放進去。\n`);
  const best = again.layout && (again.thin?.length ?? 0) < first.thin.length ? again : first;
  if (!best.thin?.length) return best;
  const filled = fillThin(best.layout!, a.sections);
  const layout = hollow(filled) || thinHeads(filled).length ? rebuild(a) : filled;
  return hollow(layout) ? { error: `編輯版面是空的：${best.thin.join("、")}` } : { layout, model: best.model };
}
async function layoutOnce(ai: GeminiSession, a: Article, facts?: unknown, again = ""): Promise<{ layout?: Block[]; model?: string; error?: string; /** 底下沒有內容的小標 */ thin?: string[] }> {
  const draft = { title: a.title, desc: a.desc, sections: a.sections };
  const r = await ai.json<{ blocks: RawBlock[] }>(EDIT_PROMPT(draft, again), BLOCK_SCHEMA, { job: "write", timeoutMs: 90_000 });
  if (!r.data?.blocks?.length) return { error: r.error ?? "編輯沒有回應" };
  const src = JSON.stringify(draft) + (facts ? JSON.stringify(facts) : "");
  const ok = allowedNumbers(src, a.date);
  let total = 0;
  let dropped = 0;
  const pass = (x: string | undefined) => {
    if (!x?.trim()) return false;
    total++;
    const bad = [...badNumbers(x, ok), ...badWords(x, src)];
    if (bad.length) dropped++;
    return !bad.length;
  };
  const clip = (s: string, n: number) => [...s.trim()].slice(0, n).join("");
  const out: Block[] = [];
  for (const raw of r.data.blocks) {
    const b = fixBlock(raw);
    if (!b) continue;
    if (b.t === "tldr" || b.t === "list" || b.t === "steps") {
      const items = (b.items ?? []).filter(pass).map((x) => clip(x, 60));
      if (items.length) out.push({ t: b.t, items: items.slice(0, 8) });
    } else if (b.t === "deals") {
      const deals = (b.deals ?? [])
        .filter((d) => pass([d.name, d.offer, d.until, d.note, ...(d.tags ?? [])].filter(Boolean).join(" ")))
        .map((d) => ({ name: clip(d.name, 24), offer: clip(d.offer, 30), until: clip(d.until ?? "", 24), tags: (d.tags ?? []).map((x) => clip(x, 12)).filter(Boolean).slice(0, 4), note: clip(d.note ?? "", 50) }));
      if (deals.length) out.push({ t: "deals", deals: deals.slice(0, 12) });
    } else if (b.text && pass(b.text)) out.push({ t: b.t, text: clip(b.text, b.t === "h" ? 24 : 140) } as Block);
  }
  if (!total || dropped / total > 0.2) return { error: `編輯版面查核沒過：${dropped}/${total} 段有草稿裡沒有的數字或名字` };
  if (out.length < 3 || out[0].t !== "tldr") return { error: "編輯版面不完整" };
  return { layout: out, model: r.model, thin: hollow(out) ? sectionsOf(out).map((s) => s.h) : thinHeads(out) };
}

/** 草稿寫完後交給編輯；失敗就先用原本的段落，下一輪再補 */
async function runEditor(ai: GeminiSession, a: Article, facts?: unknown) {
  const e = await editArticle(ai, a, facts);
  a.edit = { v: EDIT_V, tries: (a.edit?.v === EDIT_V ? a.edit.tries : 0) + 1, model: e.model, at: new Date().toISOString() };
  if (e.layout) a.layout = fixArticleDays({ ...a, layout: e.layout }).layout;
  return e;
}

/** 驗證一篇；時間不夠回傳 undefined（先不發，等安靜時段再驗） */
export type Verify = (a: Article) => Promise<{ article: Article; check: VerifyNote } | undefined>;
/** 我們自己的資料裡，跟這篇有關的價錢和壽星優惠（官網菜單、已收錄的壽星優惠）：驗證時當成另一份佐證 */
export function ownFacts(a: Article, d: { offers: Offer[]; menus: MenuState }): string {
  return a.brands
    .flatMap((b) => {
      const o = b.slug ? d.offers.find((x) => x.slug === b.slug) : undefined;
      const m = menuFact(d.menus, b.key);
      return [m && `${b.name} 官網菜單價錢：${m.join("、")}`, o && `${b.name} 壽星優惠：${[...o.perks.map((p) => p.text), ...o.conditions, ...(o.advance ?? []).map((x) => x.what)].join("；")}`].filter(Boolean);
    })
    .join("\n");
}

/**
 * 一輪最多寫 1 篇：固定專題（週一、月初、月底）優先，其次每天 1 篇（台灣時間 11 點後）。
 * 同一題目當天失敗就不再試（明天再說），避免一直花 AI。
 */
export async function writeArticles(ai: GeminiSession, given: { drinks: DrinkState; offers: Offer[]; menus: MenuState; state: ArticleState; today: string; hour: number; food?: FoodDealState; holidays?: Holidays; timeLeft?: () => number; /** 對照巡查員查過的優惠；有查過的才拿來寫 */ audit?: AuditState | null; verify?: Verify }) {
  const { state, today, hour, audit } = given;
  // 還沒對過原文的優惠先不寫（每輪結束後就會查，下一輪就能用）；巡查員停擺超過兩天就照舊
  const fresh = Boolean(audit?.done?.[0] && audit.done[0].at.slice(0, 10) >= addDays(today, -2));
  const ctx = fresh ? { ...given, drinks: { ...given.drinks, deals: given.drinks.deals.filter((d) => audit!.deals[d.id]) }, ...(given.food && { food: { ...given.food, deals: given.food.deals.filter((d) => audit!.deals[d.id]) } }) } : given;
  state.tries ??= {};
  for (const [k, d] of Object.entries(state.tries)) if (d < addDays(today, -7)) delete state.tries[k];
  const todays = state.list.filter((a) => a.date === today);
  const dailyDone = todays.some((a) => a.kind === "daily" || a.kind === "followup");
  const pool = candidates(ctx).filter((t) => state.tries![t.key] !== today && ((t.kind !== "daily" && t.kind !== "followup") || (!dailyDone && hour >= 11 && t.score >= 5)));
  const t = pool[0];
  if (!t) {
    // 沒有新題目：把還沒編排過的舊文章交給編輯（一輪 1 篇，最多試 3 次）
    // 版面有空段落的舊文章也重排（人工改寫過的不用）
    const old = state.list.find((a) => (!a.layout || thinHeads(a.layout).length > 0) && !hasFix(a.slug) && (a.edit?.v !== EDIT_V || a.edit.tries < 3));
    if (!old) return { wrote: undefined as Article | undefined, note: "" };
    const e = await runEditor(ai, old);
    return { wrote: undefined, edited: e.layout ? old.slug : undefined, note: e.layout ? `編輯重新排版：${old.title}` : `編輯排版沒成功（${old.title.slice(0, 16)}…）：${e.error}` };
  }
  state.tries[t.key] = today;
  const r = await writeArticle(ai, t, today);
  if (!r.article) return { wrote: undefined, note: `文章「${t.angle.slice(0, 20)}…」沒發：${r.error}` };
  const e = await runEditor(ai, r.article, t.facts);
  // 文章驗證員：每張優惠卡回新聞原文對一次，對不上的改掉；錯太多就不發
  const v = await given.verify?.(r.article);
  if (v?.check.state === "hold") {
    const n = (state.held?.[t.key]?.n ?? 0) + 1;
    state.held = { ...state.held, [t.key]: { n, at: today, title: r.article.title, why: v.check.notes } };
    if (n < 2) delete state.tries[t.key]; // 錯的優惠這時候也會被巡查員修掉，下一輪用對的資料再寫一次
    return { wrote: undefined, note: `文章「${r.article.title}」驗證沒過，先不發（第 ${n} 次）：${v.check.notes.slice(0, 3).join("；")}` };
  }
  if (v) Object.assign(r.article, v.article, { check: v.check });
  else if (given.verify) r.article.hold = "等待驗證";
  // 排好版再找照片（照片要對到版面上的優惠）；找不到不影響發文，之後幾天會再找
  const photo = await addPhotos(ai, r.article, today, ctx).catch((x: Error) => `找照片出錯（${x.message.slice(0, 40)}）`);
  state.list.unshift(r.article);
  state.list = state.list.slice(0, 500);
  return { wrote: r.article, note: `寫了文章：${r.article.title}（${photo}${v ? `；驗證：${v.check.ok} 個優惠都對${v.check.notes.length ? `，改了 ${v.check.notes.length} 處` : ""}` : given.verify ? "；等待驗證" : ""}）${e.layout ? "，編輯排好版面" : `，編輯排版沒成功（${e.error}），先用原段落`}` };
}
