import "server-only";
import type { Deal } from "../deals";
import type { Offer, Source } from "../offers";
import { findBrand, keyOf, mergeDeals, type DealItem, type DrinkState } from "./drinks";
import type { Extracted } from "./extract";
import { linkFood, mergeFoodDeals, splitDeals, type FoodDealState } from "./food-deals";
import { menuItems, MENU_V, type BrandMenu, type MenuState } from "./menus";
import { dropBorrowedAliases, findSame, mergeOffers, type Change } from "./merge";
import type { OfficialState } from "./official";
import { absorb, moveRefs, type SlugRefs } from "./quality";

/**
 * 一次補齊的資料包（人工整理、已經用 guardOffer 逐字對過原文）：放在 src/data/backfill/，每個版本只併一次。
 * 走平常的合併規則：比現有資料舊的只加來源，不會蓋掉後來更新的內容。
 */
export type PackSource = { source: Source; /** 官網壽星頁的內容指紋：頁面沒變，之後就不用再花 AI 讀 */ hash?: string; offers: (Partial<Extracted> & Pick<Extracted, "brand" | "slug" | "category" | "perks">)[] };
/** 換新的資料包時改這個（每小時的流程看到沒併過的版本才會併） */
export const PACK_V = "2026-12-24";
export type OfferPack = { /** 被掛在別家當別名、其實是獨立品牌的 */ own?: string[]; /** 掛錯的別名：[網址代稱, 別名]（飯店的住房優惠和館內餐廳的優惠是兩回事） */ unalias?: [string, string][]; /** 官網配錯的（同名的外國網站）：[網址代稱, 正確的網址]；還不確定正確網址的寫 ""，交給找官網 agent */ sites?: [string, string][]; /** 確認是同一家的重複品牌：[要拿掉的, 留下的]（網址代稱） */ dups?: [string, string][]; sources: PackSource[] };

const EMPTY: Omit<Extracted, "brand" | "slug" | "category" | "perks"> = { aliases: [], group: "", tags: [], diet: "unknown", conditions: [], advance: [], minSpend: 0, minPeople: 0, maxPeople: 0, serviceFee: 0, room: "unknown", roomMinSpend: "", roomPeople: "", validUntil: "", ended: false, details: [], website: "", cities: [] };

export function applyOfferPack(pack: OfferPack, offers: Offer[], refs: SlugRefs, today: string): { changes: Change[]; merged: string[] } {
  const merged: string[] = [];
  for (const [from, to] of pack.dups ?? []) {
    const drop = offers.find((o) => o.slug === from);
    const keep = offers.find((o) => o.slug === to);
    if (!drop || !keep) continue;
    absorb(keep, drop);
    moveRefs(from, to, refs);
    offers.splice(offers.indexOf(drop), 1);
    merged.push(`${drop.brand} → ${keep.brand}`);
  }
  dropBorrowedAliases(offers, pack.own);
  for (const [slug, alias] of pack.unalias ?? []) {
    const o = offers.find((x) => x.slug === slug);
    if (o?.aliases) o.aliases = o.aliases.filter((a) => a !== alias);
  }

  for (const [slug, url] of pack.sites ?? []) {
    const o = offers.find((x) => x.slug === slug);
    if (!o || (o.website && /\.tw(?:\/|$)|\/tw\//.test(o.website))) continue; // 已經改成台灣的就不動
    if (url) o.website = url;
    else delete o.website;
    delete o.join; // 從錯的網站找到的「加入會員」也不要
    refs.official[slug] = { wikiAt: today }; // 重新讀官網；維基數據先別再查（就是它配錯的）
  }

  const changes: Change[] = [];
  for (const { source, hash, offers: list } of pack.sources) {
    for (const x of list) {
      const e: Extracted = { ...EMPTY, ...x };
      if (e.validUntil && e.validUntil < today) continue; // 拖到過期才併：不收
      const hit = findSame(offers, e);
      // 之後官網 agent 已經讀過更新的，就不要動
      if (hit?.verifiedAt && hit.verifiedAt > source.date) continue;
      changes.push(...mergeOffers(offers, [e], source, source.type === "official" ? source.date : today));
      if (source.type !== "official" || !hash) continue;
      const o = findSame(offers, e);
      if (o) refs.official[o.slug] = { ...refs.official[o.slug], birthdayUrl: source.url, bdHash: hash, crawlAt: source.date } satisfies OfficialState[string];
    }
  }
  return { changes, merged };
}

/** 一般優惠（不限壽星）的資料包：一篇來源一組，已經用 guardDeal 對過原文 */
export type DealPack = { src: Deal["src"]; items: (Partial<DealItem> & Pick<DealItem, "brand" | "cat" | "text" | "kind">)[] }[];
export function applyDealPack(pack: DealPack, drinks: DrinkState, food: FoodDealState, offers: Offer[], today: string): { food: number; drinks: number; slugs: string[] } {
  const out = { food: 0, drinks: 0, slugs: [] as string[] };
  for (const { src, items } of pack) {
    const full = items.map((x): DealItem => ({ from: "", until: "", days: [], channel: "any", conditions: "", ...x }));
    const s = splitDeals(full);
    out.drinks += mergeDeals(drinks, s.drinks, src, full.map((x) => x.brand).join("\n"), today);
    const m = mergeFoodDeals(food, s.food, src, today);
    out.food += m.n;
    out.slugs.push(...linkFood(food, offers, m.keys));
    for (const e of s.drinks) {
      const slug = drinks.brands[findBrand(drinks, e.brand) ?? ""]?.slug;
      if (slug) out.slugs.push(slug);
    }
  }
  return out;
}

/** 飲料價目的資料包：從官網菜單逐字抄下來的；附圖片指紋，菜單沒換就不用再花 AI 讀 */
export type MenuPack = { name: string; site: string; menu: BrandMenu }[];
export function applyMenuPack(pack: MenuPack, drinks: DrinkState, menus: MenuState, today: string): string[] {
  const done: string[] = [];
  for (const { name, site, menu } of pack) {
    const key = findBrand(drinks, name) ?? keyOf(name);
    const b = (drinks.brands[key] ??= { name });
    b.site ??= site;
    if (menus[key] && menuItems(menus[key]).length) continue; // 機器人自己讀到的比較新，不蓋掉
    menus[key] = { ...menu, v: MENU_V, changedAt: today };
    done.push(b.name);
  }
  return done;
}
