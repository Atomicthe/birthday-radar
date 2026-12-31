import "server-only";
import { fixDates } from "../deal-dates";
import { dedupeDeals } from "../deal-dedupe";
import { isLive, type DealBrand } from "../deals";
import { addDays, DEFS, zoneCards, zoneOf, type Holidays, type Zone, type ZoneDeal } from "../festivals";
import { bookOf, sameBrand, type FestPhoto, type FestPhotoBook, type FestPhotos } from "../festival-photos";
import { byOf, confirmPairs, endOfPhoto, fetchPhoto, fingerprint, judgePhoto, lookAt, matchShots, pagesFor, shotsOf, type PhotoItem, type Verdict } from "./article-photos";
import { bookDeals, isAlcohol, marketByKey, marketOf } from "../market";
import type { Offer } from "../offers";
import { isWrong } from "./deal-sense";
import type { DrinkDeal, DrinkState } from "./drinks";
import type { FoodDealState } from "./food-deals";
import type { GeminiSession } from "./gemini";
import { marketBooks, type MarketState } from "./market";

/**
 * 節慶專區自動配圖（春節、情人節… 開張後 agent 自己找）：
 * - 只看專區裡有優惠的品牌，去它的官網找活動圖；圖要對得上專區裡的某一則優惠，或圖上就寫著這個節慶。
 * - 核對跟文章照片同一套：AI 看圖 → 程式比對共同的商品名、價錢 → 是非判斷再看一次；結束的、酒類、舊年份的不用。
 * - 用量：一輪最多 2 個品牌（1 次看圖＋每張圖 1 次是非判斷），一個品牌 3 天內不重找；一個專區最多 24 張。
 */
export const FEST_PHOTO_KEY = "festival-photos";
export type FestPhotoState = { books: FestPhotoBook; /** 「專區|品牌」→ 哪天找過 */ tried: Record<string, string>; /** 官網撤下或換成別張的 */ gone?: string[]; /** 哪天檢查過 */ checked?: string };
export const emptyFestPhotos = (): FestPhotoState => ({ books: {}, tried: {} });

const PER_ROUND = 2;
const PER_BRAND = 2;
const MAX = 24;
const AGAIN = 3;

/** 圖上或旁邊的字最新只到以前的年份（「2024/12/3～2025/1/6」「2025 跨年派對」）：官網忘了撤的舊活動 */
export function isOldYear(text: string, today: string): boolean {
  const years = [...text.matchAll(/(?<!\d)(20[2-4]\d)(?!\d)/g)].map((m) => Number(m[1]));
  return years.length > 0 && Math.max(...years) < Number(today.slice(0, 4));
}

type Finder = (ai: GeminiSession, brand: { name: string; site?: string }, z: Zone, deals: ZoneDeal[], today: string, stop: () => boolean) => Promise<FestPhoto[]>;

/** 去一個品牌的官網找這個節慶的活動圖 */
export const findFestPhotos: Finder = async (ai, brand, z, deals, today, stop) => {
  const def = DEFS.find((x) => x.id === z.f.id)!;
  const pages = pagesFor(brand.name, [brand.site]);
  const list = deals.slice(0, 8);
  const items: PhotoItem[] = list.map((d) => ({ label: d.text, text: `${d.text}｜${brand.name}` }));
  items.push({ label: z.f.name, text: `${brand.name}的${z.f.name}活動`, theme: true });
  const want = [z.f.name, ...deals.map((d) => d.text)].join(" ");
  const shots = (await shotsOf(brand.name, pages, want, today, 10, stop).catch(() => [])).filter((s) => !isOldYear(s.ctx, today));
  if (!shots.length) return [];
  const seen = await lookAt(ai, shots, items);
  if (!seen) return [];
  const old = new Set(seen.filter((s) => isOldYear(s.text, today)).map((s) => s.n));
  const good = seen.filter((s) => !old.has(s.n));
  const first = matchShots(shots, items, good, today, [brand.name]);
  const verdicts: (Verdict | null)[] = [];
  for (const [i, s] of shots.entries()) verdicts.push(stop() || !good.some((x) => x.n === i + 1 && !x.ban) ? null : await judgePhoto(ai, s, items, today));
  const make = (n: number, deal?: ZoneDeal, dish?: true): FestPhoto => {
    const s = shots[n];
    const site = new URL(s.page).hostname.replace(/^www\./, "");
    const by = byOf(brand.name, site);
    const until = deal?.until ?? endOfPhoto(good.find((x) => x.n === n + 1)?.until, today);
    return {
      url: s.url, page: s.page, site, ...(by && { by }), alt: deal ? `${brand.name}：${deal.text}`.slice(0, 60) : `${brand.name}的${z.f.name}活動`, w: s.info.w, h: s.info.h, hash: s.hash, ...(verdicts[n] && { sure: today }), ...(dish && { dish }),
      brand: brand.name, g: (deal ?? deals[0]).g, ...(deal && { deal: deal.id, say: deal.text }), ...(until && { until }),
    };
  };
  const out: FestPhoto[] = [];
  const used = new Set<number>();
  // ① 對得上某一則優惠的。沒有問到是非判斷的不放：專區的圖比文章顯眼，寧可少
  for (const p of confirmPairs(first, verdicts, shots, items, good, today, [brand.name])) {
    const deal = list[p.item];
    if (!deal || !verdicts[p.shot] || used.has(p.shot)) continue;
    used.add(p.shot);
    out.push(make(p.shot, deal, p.dish));
  }
  // ② 沒有對到優惠、但圖上寫著這個節慶的海報：不寫內容（看錯價錢會誤導），只寫是哪一家的節慶活動
  for (const s of good) {
    const n = s.n - 1;
    const v = verdicts[n];
    if (!v || used.has(n) || s.ban || v.ban >= 0.5 || v.over >= 0.5 || v.fit[items.length - 1] < 0.7) continue;
    const end = endOfPhoto(s.until, today);
    if (end && end < today) continue;
    if (!def.re.test(s.text) || def.not?.test(s.text)) continue;
    used.add(n);
    out.push(make(n));
  }
  return out.slice(0, PER_BRAND);
};

type Ctx = { deals: DrinkDeal[]; brands: (DealBrand & { site?: string })[]; holidays: Holidays; packed: FestPhotos; timeLeft?: () => number };
/** 專區要用的優惠和品牌：跟網站一樣，餐廳、手搖、超市超商官網三邊合起來 */
export function festivalData({ drinks, food, market, offers }: { drinks: DrinkState; food: FoodDealState; market: MarketState; offers: Offer[] }, today: string): Pick<Ctx, "deals" | "brands"> {
  const brands = new Map<string, DealBrand & { site?: string }>();
  const site = new Map(offers.map((o) => [o.slug, o.website] as const));
  const add = (key: string, b: { name: string; slug?: string; site?: string; cat: DealBrand["cat"] }) => {
    const m = marketOf(b.name);
    const url = b.site ?? (b.slug && site.get(b.slug)) ?? m?.site;
    brands.set(key, { key, name: m?.name ?? b.name, cat: m?.cat ?? b.cat, ...(b.slug && { slug: b.slug }), ...(url && { site: url }) });
  };
  for (const [k, b] of Object.entries(food.brands)) add(k, { name: b.name, slug: b.slug, cat: b.cat as DealBrand["cat"] });
  for (const [k, b] of Object.entries(drinks.brands)) add(k, { name: b.name, slug: b.slug, site: b.site, cat: "drinks" });
  const live = (list: DrinkDeal[], ended: DrinkState["ended"]) => list.map(fixDates).filter((d) => isLive(d, today) && !isWrong(d, ended, today) && !isAlcohol(d.text)) as DrinkDeal[];
  const shops = marketBooks(market, today).flatMap((b) => {
    const m = marketByKey(b.key);
    if (m) brands.set(b.key, { key: b.key, name: m.name, cat: m.cat, site: m.site });
    return m ? (bookDeals(b, today) as DrinkDeal[]) : [];
  });
  return { deals: dedupeDeals([...live(food.deals as DrinkDeal[], food.ended), ...live(drinks.deals, drinks.ended), ...shops]) as DrinkDeal[], brands: [...brands.values()] };
}

/** 每輪一次：檢查舊的還在不在 → 替還沒有照片的品牌找。回傳有沒有變動（專區頁要更新） */
export async function festivalPhotoRound(ai: GeminiSession, state: FestPhotoState, today: string, ctx: Ctx, find: Finder = findFestPhotos, load: typeof fetchPhoto = fetchPhoto): Promise<{ changed: boolean; notes: string[] }> {
  const left = () => ctx.timeLeft?.() ?? Infinity;
  const notes: string[] = [];
  let changed = false;
  const zones = zoneCards(ctx, today, ctx.holidays).map((c) => zoneOf(c.f, ctx, today, ctx.holidays));
  // 過完兩週的節慶：照片和紀錄都不用留
  const open = new Set(zones.map((z) => bookOf(z.f)));
  for (const k of Object.keys(state.books)) if (!open.has(k) && !state.books[k].some((p) => (p.until ?? p.sure ?? "") >= addDays(today, -14))) delete state.books[k];
  for (const [k, at] of Object.entries(state.tried)) if (at < addDays(today, -60)) delete state.tried[k];
  if (!zones.length) return { changed, notes };

  // ① 一天檢查一次：官網把同一個網址換成別張圖的拿掉（連不上的不算，下次再看；撤下的頁面會自己變回 emoji）
  if (state.checked !== today && left() > 150_000) {
    state.checked = today;
    for (const z of zones)
      for (const p of [...(ctx.packed.books[bookOf(z.f)] ?? []), ...(state.books[bookOf(z.f)] ?? [])].filter((x) => x.hash && !state.gone?.includes(x.url)).slice(0, 30)) {
        if (left() < 120_000) break;
        const got = await load(p.url).catch(() => null);
        if (!got || fingerprint(got.buf) === p.hash) continue;
        (state.gone ??= []).push(p.url);
        changed = true;
        notes.push(`節慶照片：${p.brand} 的圖官網換掉了，拿掉`);
      }
    state.gone = state.gone?.slice(-60);
  }

  // ② 還沒有照片的品牌：優惠多的先
  let n = 0;
  for (const z of zones) {
    const book = bookOf(z.f);
    const have = [...(ctx.packed.books[book] ?? []), ...(state.books[book] ?? [])].filter((p) => !state.gone?.includes(p.url));
    const rows = [...new Set(z.deals.map((d) => d.key))]
      .map((key) => ({ key, name: z.brands[key]?.name ?? key, site: ctx.brands.find((b) => b.key === key)?.site, deals: z.deals.filter((d) => d.key === key) }))
      .filter((b) => !have.some((p) => sameBrand(p.brand, b.name)) && (state.tried[`${book}|${b.key}`] ?? "") <= addDays(today, -AGAIN) && pagesFor(b.name, [b.site]).length)
      .sort((a, b) => b.deals.filter((d) => d.named).length - a.deals.filter((d) => d.named).length || b.deals.length - a.deals.length);
    for (const b of rows) {
      if (n >= PER_ROUND || have.length >= MAX || left() < 180_000 || ai.remaining() <= 0) break;
      n++;
      state.tried[`${book}|${b.key}`] = today;
      const got = (await find(ai, b, z, b.deals, today, () => left() < 90_000)).filter((p) => !have.some((x) => x.url === p.url));
      notes.push(`節慶照片：${z.f.name} ${b.name}${got.length ? ` 找到 ${got.length} 張` : " 官網沒有對得上的圖"}`);
      if (!got.length) continue;
      (state.books[book] ??= []).push(...got);
      have.push(...got);
      changed = true;
    }
  }
  return { changed, notes };
}
