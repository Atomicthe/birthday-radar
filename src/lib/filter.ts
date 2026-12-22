// 找優惠的篩選條件與篩選函式（篩選器與「幫我選」共用）
import { giftKinds, isFood, isZeroBar, type Category, type GiftKind, type Offer, type Tag } from "./offers";

/** 優惠期間：""＝不限；day＝只限生日當天；near＝生日前後幾天（含當週）；month＝整個生日月都能用 */
export type When = "" | "day" | "near" | "month";
export type F = {
  q: string;
  cat: Category | "";
  style: string;
  tag: Tag | "";
  gift: GiftKind | "";
  when: When;
  diet: "" | "meat" | "veg";
  noAdvance: boolean;
  /** 零門檻：不用消費、不用先當會員、不用預約 */
  zero: boolean;
  radius: number; // 公里；0＝不限
  people: number;
  budget: number;
  room: "any" | "need";
  hasBirthday: boolean;
};

export const EMPTY: F = { q: "", cat: "", style: "", tag: "", gift: "", when: "", diet: "", noAdvance: false, zero: false, radius: 5, people: 0, budget: 0, room: "any", hasBirthday: true };

/** 地點相關：每個品牌離使用者多遠（公尺），或在不在選的地區 */
export type Ctx = {
  hasPos: boolean;
  hasArea: boolean;
  dist: Map<string, number>; // 最近分店距離
  area: Map<string, { n: number; confirmed: boolean }>; // 選的地區裡有幾間分店；confirmed=false 表示只知道有分店在那個縣市
  party: boolean;
};

export function matchesParty(o: Offer, people: number, budget: number) {
  const p = o.party ?? {};
  if (people && p.minPeople && p.minPeople > people) return false;
  if (people && p.maxPeople && p.maxPeople < people) return false;
  if (budget && p.minSpend && p.minSpend > budget) return false;
  return true;
}

const hasRoom = (o: Offer) => o.party?.room === "yes" || o.party?.room === "some";
/** 有沒有任何品牌查到包廂資料；一個都沒有就不顯示包廂篩選 */
/** 確定「有包廂」的品牌至少這麼多，才顯示「要包廂」篩選；太少時選了幾乎沒結果，不如先藏起來 */
export const ROOM_MIN = 15;
export const hasRoomData = (offers: Offer[]) => offers.filter(hasRoom).length >= ROOM_MIN;

/** 除了「包廂」以外的條件都符合 */
export function baseMatch(o: Offer, f: F, c: Ctx): boolean {
  const kw = f.q.trim().toLowerCase();
  if (kw && !`${o.brand} ${o.group ?? ""} ${(o.aliases ?? []).join(" ")}`.toLowerCase().includes(kw)) return false;
  if (f.cat && o.category !== f.cat) return false;
  if (f.style && !(o.styles ?? []).includes(f.style)) return false;
  if (f.tag && !o.tags.includes(f.tag)) return false;
  if (f.gift && !giftKinds(o).includes(f.gift)) return false;
  if (f.when === "day" && !o.perks.some((p) => p.period === "day")) return false;
  if (f.when === "near" && !o.perks.some((p) => p.period === "window" || p.period === "week")) return false;
  if (f.when === "month" && !o.perks.some((p) => p.period === "month")) return false;
  if (f.diet === "veg" && o.diet !== "veg" && o.diet !== "veg-option") return false;
  if (f.diet === "meat" && (!isFood(o) || o.diet === "veg")) return false;
  if (f.noAdvance && o.advance?.some((a) => a.kind !== "daysBefore")) return false;
  if (f.zero && !isZeroBar(o)) return false;
  if (c.party && !f.hasBirthday && !isFood(o)) return false;
  if (c.party && !matchesParty(o, f.people, f.budget)) return false;
  // 地點：有定位就看距離；只有選地區就看那裡有沒有分店
  if (c.hasPos && f.radius) {
    const m = c.dist.get(o.slug);
    if (m == null || m > f.radius * 1000) return false;
  } else if (!c.hasPos && c.hasArea && !c.area.has(o.slug)) return false;
  return true;
}

export function filterOffers(offers: Offer[], f: F, c: Ctx): Offer[] {
  const out = offers.filter((o) => baseMatch(o, f, c) && (f.room !== "need" || hasRoom(o)));
  if (c.hasPos) out.sort((a, b) => (c.dist.get(a.slug) ?? 1e12) - (c.dist.get(b.slug) ?? 1e12));
  else if (c.hasArea) out.sort((a, b) => Number(c.area.get(b.slug)?.confirmed ?? 0) - Number(c.area.get(a.slug)?.confirmed ?? 0));
  if (c.party && !f.hasBirthday) {
    const score = (o: Offer) => Object.values(o.party ?? {}).filter(Boolean).length;
    out.sort((a, b) => score(b) - score(a));
  }
  return out;
}

/** 要包廂時：其他條件符合、但包廂還沒確認的（給「打電話問問看」的備選清單） */
export const roomUnknown = (offers: Offer[], f: F, c: Ctx) => offers.filter((o) => !o.party?.room && baseMatch(o, f, c));
