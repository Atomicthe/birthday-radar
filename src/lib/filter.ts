// 找優惠的篩選條件與篩選函式（篩選器與「幫我選」共用）
import { searchKey } from "./drink-rules";
import { distance } from "./geo";
import { CATEGORIES, mayBeIn, costOf, GIFTS, giftKinds, isFood, isZeroBar, needsJoin, reqOf, scoreOf, STYLES, TAGS, type Category, type GiftKind, type Offer, type Tag } from "./offers";
import type { Row } from "./where";

/** 優惠期間：day＝只限生日當天；near＝生日前後幾天（含當週）；month＝整個生日月都能用 */
export type When = "day" | "near" | "month";
/**
 * 類別、類型、優惠種類、送什麼、期間都可以多選：同一組裡「符合其中一個就算」，不同組之間「都要符合」。
 * 空的＝不限。
 */
export type F = {
  q: string;
  cats: Category[];
  /** 「類別:類型」，例如 hotpot:麻辣鍋；只限制那個類別，不影響一起選的其他類別 */
  styles: string[];
  tags: Tag[];
  gifts: GiftKind[];
  whens: When[];
  diet: "" | "meat" | "veg";
  noAdvance: boolean;
  /** 零門檻：不用消費、不用先當會員、不用預約 */
  zero: boolean;
  radius: number; // 公里；0＝不限
  people: number;
  budget: number;
  room: "any" | "need";
  hasBirthday: boolean;
  /** 只看我標記過「已經是會員」的品牌（清單是空的就不作用） */
  mine: boolean;
  /** 排除要達到會員等級（金卡、VIP、累積消費）才有的 */
  noTier: boolean;
  /** 排序：""＝推薦（有定位時由近到遠）；free＝免消費優先；new＝最新收錄 */
  sort: Sort;
};
export type Sort = "" | "free" | "new";
export const SORT_LABEL: Record<Sort, string> = { "": "推薦", free: "免消費優先", new: "最新收錄" };

export const EMPTY: F = { q: "", cats: [], styles: [], tags: [], gifts: [], whens: [], diet: "", noAdvance: false, zero: false, radius: 5, people: 0, budget: 0, room: "any", hasBirthday: true, mine: false, noTier: false, sort: "" };

/** 多選的開關：選了就拿掉，沒選就加上 */
export const toggled = <T,>(list: readonly T[], x: T): T[] => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
export const styleKey = (c: Category, s: string) => `${c}:${s}`;
/** 拿掉某個類別時，它的類型也要一起拿掉，不然會留下看不見的條件 */
export const withCats = (f: F, cats: Category[]): Pick<F, "cats" | "styles"> => ({ cats, styles: f.styles.filter((s) => cats.some((c) => s.startsWith(`${c}:`))) });

/** 選了兩類以上：依類別分開列，順序照選的順序；0 家的也留著，才能告訴使用者「這一帶沒有」 */
export function byCats<T, C extends string>(list: T[], cats: C[], of: (x: T) => C): { cat: C; items: T[] }[] {
  return cats.map((cat) => ({ cat, items: list.filter((x) => of(x) === cat) }));
}

/** 地點相關：每個品牌離使用者多遠（公尺），或在不在選的地區 */
export type Ctx = {
  hasPos: boolean;
  hasArea: boolean;
  dist: Map<string, number>; // 最近分店距離
  area: Map<string, { n: number; confirmed: boolean }>; // 選的地區裡有幾間分店；confirmed=false 表示只知道有分店在那個縣市
  /** 不知道附近有沒有店的品牌（還沒收錄分店位置）：不混進附近清單，另外列出來 */
  unknown?: Set<string>;
  party: boolean;
  /** 我已經是會員的品牌（只存在這台裝置） */
  members?: Set<string>;
};

/** 依地點算出每個品牌的最近分店、在不在選的地區、哪些還不知道分店位置（純計算，畫面和測試共用） */
export function buildCtx(offers: Offer[], rows: Row[] | null, w: { pos: { lat: number; lon: number } | null; area: { city: string; district?: string } | null }, party = false, /** 分店資料完整的連鎖：附近沒列到就是沒有，不算「不知道」 */ known?: Set<string>): Ctx {
  const dist = new Map<string, number>();
  const area = new Map<string, { n: number; confirmed: boolean }>();
  const unknown = new Set<string>();
  const norm = (c: string) => c.replace(/台/g, "臺");
  if (rows && w.pos) {
    for (const r of rows) {
      if (r[4] == null || r[5] == null) continue;
      const m = distance(w.pos, { lat: r[4], lon: r[5] });
      if (m < (dist.get(r[0]) ?? Infinity)) dist.set(r[0], m);
    }
  }
  if (rows && w.area) {
    const { city, district } = w.area;
    for (const r of rows) if (r[2] === city && (!district || r[3] === district)) area.set(r[0], { n: (area.get(r[0])?.n ?? 0) + 1, confirmed: true });
    // 沒有這個縣市的分店資料、但文章或官網提到有店的品牌：列進來但標「位置未確認」
    const withBranches = new Set(rows.map((r) => r[0]));
    const inCity = new Set(rows.filter((r) => r[2] === city).map((r) => r[0])); // 已經知道在這個縣市的哪一區
    for (const o of offers) if (!inCity.has(o.slug) && mayBeIn(o, city, withBranches.has(o.slug))) area.set(o.slug, { n: 0, confirmed: false });
  }
  if (rows && (w.pos || w.area)) {
    const located = new Set(rows.filter((r) => !w.pos || (r[4] != null && r[5] != null)).map((r) => r[0]));
    const city = w.area?.city;
    for (const o of offers) {
      if (located.has(o.slug) || known?.has(o.slug) || (!w.pos && area.has(o.slug))) continue;
      // 知道只在別的縣市有店，就不用列了
      if (city && o.cities?.length && !o.cities.some((c) => norm(c) === city)) continue;
      unknown.add(o.slug);
    }
  }
  return { hasPos: Boolean(w.pos && rows), hasArea: Boolean(w.area && rows), dist, area, unknown, party };
}

/** 搜尋用寫法：全半形、大小寫、台臺統一，不管空白 */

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

/** 「零門檻」的品牌至少這麼多才顯示按鈕：太少時點了幾乎一定沒結果 */
export const ZERO_MIN = 5;
export const hasZeroBar = (offers: Offer[]) => offers.filter((o) => !o.expired && isZeroBar(o)).length >= ZERO_MIN;

/** 搜尋：2＝品牌名（集團、別名）對得上；1＝打的是類別、類型或優惠內容（「火鍋」「蛋糕」「壽喜燒」）；0＝都沒有 */
export function searchHit(o: Offer, q: string): 0 | 1 | 2 {
  const kw = searchKey(q);
  if (!kw || [o.brand, o.group ?? "", ...(o.aliases ?? [])].some((n) => searchKey(n).includes(kw))) return 2;
  if ([...kw].length < 2) return 0;
  return [CATEGORIES[o.category]?.label ?? "", CATEGORIES[o.category]?.seo ?? "", ...(o.styles ?? []), ...o.perks.map((p) => p.text)].some((t) => searchKey(t).includes(kw)) ? 1 : 0;
}
/** 打錯字（響食天堂、築肩）：找字最像的品牌名，最多 3 個。要有一半以上的字一樣，而且至少 2 個字、順序也對 */
export function nearNames(offers: Offer[], q: string): string[] {
  const kw = [...searchKey(q)];
  const han = /\p{Script=Han}/u.test(q);
  if (kw.length < (han ? 2 : 4)) return [];
  const common = (name: string) => {
    // 最長共同子序列
    const b = [...searchKey(name)];
    let row = new Array<number>(b.length + 1).fill(0);
    for (const x of kw) {
      const next = [0];
      for (let j = 0; j < b.length; j++) next.push(x === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
      row = next;
    }
    return row[b.length];
  };
  const need = Math.max(2, Math.ceil(kw.length * (han ? 0.6 : 0.8)));
  return offers
    .map((o) => ({ b: o.brand, n: Math.max(...[o.brand, ...(o.aliases ?? [])].map(common)) }))
    .filter((x) => x.n >= need)
    .sort((a, b) => b.n - a.n || a.b.length - b.b.length)
    .slice(0, 3)
    .map((x) => x.b);
}
/** 名字對得上、但活動已經結束的品牌：搜尋時要告訴使用者「有這家，只是這一檔結束了」 */
export const endedHits = (offers: Offer[], q: string) => (searchKey(q) ? offers.filter((o) => o.expired && searchHit(o, q) === 2) : []);

/** 除了「包廂」以外的條件都符合 */
export function baseMatch(o: Offer, f: F, c: Ctx, place: "near" | "unknown" = "near"): boolean {
  if (o.expired) return false; // 活動期限已過：不列（品牌頁還看得到）
  if (!searchHit(o, f.q)) return false;
  if (f.cats.length && !f.cats.includes(o.category)) return false;
  const styles = f.styles.filter((s) => s.startsWith(`${o.category}:`));
  if (styles.length && !styles.some((s) => o.styles?.includes(s.slice(o.category.length + 1)))) return false;
  if (f.tags.length && !f.tags.some((t) => o.tags.includes(t))) return false;
  if (f.gifts.length) {
    const have = giftKinds(o);
    if (!f.gifts.some((g) => have.includes(g))) return false;
  }
  if (f.whens.length && !f.whens.some((w) => o.perks.some((p) => (w === "near" ? p.period === "window" || p.period === "week" : p.period === w)))) return false;
  if (f.diet === "veg" && o.diet !== "veg" && o.diet !== "veg-option") return false;
  if (f.diet === "meat" && (!isFood(o) || o.diet === "veg")) return false;
  if (f.noAdvance && needsJoin(o)) return false;
  if (f.zero && !isZeroBar(o)) return false;
  if (f.noTier && reqOf(o)?.tier) return false;
  if (f.mine && c.members?.size && ![o.slug, ...(o.oldSlugs ?? [])].some((s) => c.members!.has(s))) return false;
  if (c.party && !f.hasBirthday && !isFood(o)) return false;
  // 人數、低消是「壽星優惠」的條件：沒有壽星就不適用，不能拿來擋餐廳
  if (c.party && f.hasBirthday && !matchesParty(o, f.people, f.budget)) return false;
  // 地點：有定位就看距離；只有選地區就看那裡有沒有分店
  if (place === "unknown") return Boolean(c.unknown?.has(o.slug)) && (c.hasPos ? f.radius > 0 : c.hasArea);
  if (c.hasPos && f.radius) {
    const m = c.dist.get(o.slug);
    if (m == null || m > f.radius * 1000) return false;
  } else if (!c.hasPos && c.hasArea && !c.area.has(o.slug)) return false;
  return true;
}

export function filterOffers(offers: Offer[], f: F, c: Ctx): Offer[] {
  const out = offers.filter((o) => baseMatch(o, f, c) && (f.room !== "need" || hasRoom(o)));
  const today = new Date();
  const score = new Map(out.map((o) => [o.slug, scoreOf(o, today)]));
  const byScore = (a: Offer, b: Offer) => (score.get(b.slug) ?? 0) - (score.get(a.slug) ?? 0);
  const byDist = (a: Offer, b: Offer) => (c.dist.get(a.slug) ?? 1e12) - (c.dist.get(b.slug) ?? 1e12);
  const free = (o: Offer) => (costOf(o) === "free" ? (isZeroBar(o) ? 2 : 1) : 0);
  if (f.sort === "free") out.sort((a, b) => free(b) - free(a) || byScore(a, b));
  else if (f.sort === "new") out.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || byScore(a, b));
  else if (c.hasPos) out.sort(byDist);
  else if (c.hasArea) out.sort((a, b) => Number(c.area.get(b.slug)?.confirmed ?? 0) - Number(c.area.get(a.slug)?.confirmed ?? 0) || byScore(a, b));
  else out.sort(byScore);
  if (c.party && !f.hasBirthday) {
    const score = (o: Offer) => Object.values(o.party ?? {}).filter(Boolean).length;
    out.sort((a, b) => score(b) - score(a));
  }
  // 搜尋時，品牌名對得上的排在「類別或內容有提到」的前面
  if (f.q.trim()) {
    const hit = new Map(out.map((o) => [o.slug, searchHit(o, f.q)]));
    out.sort((a, b) => hit.get(b.slug)! - hit.get(a.slug)!);
  }
  return out;
}

/** 要包廂時：其他條件符合、但包廂還沒確認的（給「打電話問問看」的備選清單） */
export const roomUnknown = (offers: Offer[], f: F, c: Ctx) => offers.filter((o) => !o.party?.room && baseMatch(o, f, c));

/** 其他條件都符合、只是還沒收錄分店位置的品牌（附近可能也有） */
export const placeUnknown = (offers: Offer[], f: F, c: Ctx) => offers.filter((o) => baseMatch(o, f, c, "unknown") && (f.room !== "need" || hasRoom(o)));

/** 每種「送什麼」在目前其他條件下有幾家：按鈕上的數字＝點下去會看到的家數 */
export function giftCounts(offers: Offer[], f: F, c: Ctx): Map<GiftKind, number> {
  const m = new Map<GiftKind, number>();
  for (const o of filterOffers(offers, { ...f, gifts: [] }, c)) for (const g of giftKinds(o)) m.set(g, (m.get(g) ?? 0) + 1);
  return m;
}

export const WHEN_LABEL: Record<When, string> = { day: "只限生日當天", near: "生日前後幾天", month: "整個生日月" };
export type Relax = { label: string; patch: Partial<F>; n: number; /** 連地點一起拿掉（看全台灣） */ anywhere?: true };
/**
 * 一家都沒有時的建議，附上會有幾家：
 * ① 拿掉哪一個條件（或把距離放大到多少）就有 ② 都不行 → 拿掉哪兩個 ③ 再不行 → 只留地點 ④ 這一帶真的沒有 → 看全台灣
 * 保證只要全台灣有收錄，就一定給得出下一步，不會走到死路。lockCat＝類別頁，類別不能拿掉。
 */
export function relaxOptions(offers: Offer[], f: F, c: Ctx, radii: number[] = [], lockCat = false): Relax[] {
  const n = (patch: Partial<F>, ctx = c) => filterOffers(offers, { ...f, ...patch }, ctx).length;
  const knobs: { name: string; label: string; patch: Partial<F> }[] = [];
  const drop = (name: string, patch: Partial<F>, label = `拿掉「${name}」`) => knobs.push({ name, label, patch });
  if (f.q.trim()) drop(`搜尋「${f.q.trim()}」`, { q: "" }, `清掉搜尋「${f.q.trim()}」`);
  if (f.styles.length) drop(f.styles.map((s) => s.slice(s.indexOf(":") + 1)).join("、"), { styles: [] });
  if (f.cats.length && !lockCat) drop("類別", { cats: [], styles: [] }, "不限類別");
  if (f.tags.length) drop(f.tags.map((t) => TAGS[t].label).join("、"), { tags: [] });
  if (f.gifts.length) drop(f.gifts.map((g) => GIFTS[g].label).join("、"), { gifts: [] });
  if (f.whens.length) drop(f.whens.map((w) => WHEN_LABEL[w]).join("、"), { whens: [] });
  if (f.diet) drop(f.diet === "veg" ? "素食可" : "葷食", { diet: "" });
  if (f.noAdvance) drop("不用先加入會員", { noAdvance: false });
  if (f.zero) drop("零門檻", { zero: false });
  if (f.noTier) drop("不要等級門檻", { noTier: false });
  if (f.mine) drop("我的會員能用", { mine: false });
  if (c.party && f.hasBirthday && f.people) drop("人數", { people: 0 }, "不限人數");
  if (c.party && f.hasBirthday && f.budget) drop("低消", { budget: 0 }, "不限低消");
  if (f.room === "need") drop("要包廂", { room: "any" });

  const out: Relax[] = [];
  const near = Boolean(c.hasPos && f.radius);
  if (near) {
    // 最近的那個有結果的距離就好
    const r = radii.filter((x) => x === 0 || x > f.radius).find((x) => n({ radius: x }));
    if (r !== undefined) out.push({ label: r ? `放大到 ${r} 公里` : "不限距離", patch: { radius: r }, n: n({ radius: r }) });
  }
  for (const k of knobs) {
    const x = n(k.patch);
    if (x) out.push({ label: k.label, patch: k.patch, n: x });
  }
  if (out.length) return out;

  // 一個不夠：兩個一起放寬，挑家數最多的 3 組
  const all = [...(near ? [{ name: "距離", label: "不限距離", patch: { radius: 0 } as Partial<F> }] : []), ...knobs];
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const patch = { ...all[i].patch, ...all[j].patch };
      const x = n(patch);
      if (x) out.push({ label: `${all[i].label}＋${all[j].label}`, patch, n: x });
    }
  if (out.length) return out.sort((a, b) => b.n - a.n).slice(0, 3);

  const bare = Object.assign({}, ...knobs.map((k) => k.patch)) as Partial<F>;
  const x = n(bare);
  if (x && knobs.length) return [{ label: "只看地點，其他條件都拿掉", patch: bare, n: x }];
  if (!c.hasPos && !c.hasArea) return [];
  // 這一帶真的還沒有收錄：看全台灣（先保留其他條件）
  const free: Ctx = { ...c, hasPos: false, hasArea: false };
  const y = n({}, free);
  if (y) return [{ label: "看全台灣", patch: {}, n: y, anywhere: true }];
  const z = n(bare, free);
  return z ? [{ label: "清除條件，看全台灣", patch: bare, n: z, anywhere: true }] : [];
}

/** 沒有壽星時看不到的優惠條件：一起清掉，不然會被看不見的條件擋住 */
export const NO_BIRTHDAY: Partial<F> = { hasBirthday: false, tags: [], gifts: [], whens: [], noAdvance: false, zero: false, noTier: false, mine: false };

/* ───────── 篩選條件 ↔ 網址：重新整理、按上一頁、把網址傳給朋友，條件都還在 ───────── */

const list = <T extends string>(v: string | null, ok: (x: string) => boolean) => [...new Set((v ?? "").split(",").filter(ok))] as T[];
/** 網址（?cat=hotpot,japanese&tag=gift&gift=cake&diet=veg&q=…）→ 條件；看不懂的忽略 */
export function readUrl(search: string): Partial<F> {
  const u = new URLSearchParams(search);
  const out: Partial<F> = {};
  const cats = list<Category>(u.get("cat"), (c) => Object.hasOwn(CATEGORIES, c));
  if (cats.length) out.cats = cats;
  const styles = list<string>(u.get("style"), (s) => {
    const [c, ...r] = s.split(":");
    return (!u.get("cat") || cats.includes(c as Category)) && Boolean(STYLES[c as Category]?.includes(r.join(":")));
  });
  if (styles.length) out.styles = styles;
  const tags = list<Tag>(u.get("tag"), (t) => Object.hasOwn(TAGS, t));
  if (tags.length) out.tags = tags;
  const gifts = list<GiftKind>(u.get("gift"), (g) => Object.hasOwn(GIFTS, g));
  if (gifts.length) out.gifts = gifts;
  const whens = list<When>(u.get("when"), (w) => Object.hasOwn(WHEN_LABEL, w));
  if (whens.length) out.whens = whens;
  const diet = u.get("diet");
  if (diet === "veg" || diet === "meat") out.diet = diet;
  for (const [k, p] of FLAGS) if (u.get(p) === "1") out[k] = true;
  const sort = u.get("sort");
  if (sort === "free" || sort === "new") out.sort = sort;
  const km = Number(u.get("km") ?? "x");
  if (Number.isInteger(km) && km >= 0 && km <= 100) out.radius = km;
  if (u.get("q")) out.q = u.get("q")!.slice(0, 60);
  return out;
}
const FLAGS = [["zero", "zero"], ["noAdvance", "nojoin"], ["noTier", "notier"], ["mine", "mine"]] as const;
/** 條件 → 網址；只寫跟預設不一樣的，網址才短。認得的參數以外（utm 之類）原樣留著 */
export function writeUrl(f: F, base: F, search = ""): string {
  const u = new URLSearchParams(search);
  const put = (k: string, v: string) => (v ? u.set(k, v) : u.delete(k));
  const diff = <T,>(a: T[], b: T[]) => (JSON.stringify(a) === JSON.stringify(b) ? "" : a.join(","));
  put("cat", diff(f.cats, base.cats));
  put("style", diff(f.styles, base.styles));
  put("tag", diff(f.tags, base.tags));
  put("gift", diff(f.gifts, base.gifts));
  put("when", diff(f.whens, base.whens));
  put("diet", f.diet);
  for (const [k, p] of FLAGS) put(p, f[k] ? "1" : "");
  put("sort", f.sort === base.sort ? "" : f.sort);
  put("km", f.radius === base.radius ? "" : String(f.radius));
  put("q", f.q.trim());
  return u.toString().replace(/%2C/g, ",").replace(/%3A/g, ":");
}
