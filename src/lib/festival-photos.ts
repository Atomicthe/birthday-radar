import type { ArticleImage } from "./agents/writer";
import { usableOn } from "./deals";
import type { Festival, Group, Zone, ZoneDeal } from "./festivals";

/**
 * 節慶專區的照片（純函式，畫面和 agent 共用）：
 * - 品牌照只用官網上的活動圖，用網址引用、註明出處、連回那個活動頁；媒體的新聞照片不用。
 * - 主視覺用維基共享資源（Wikimedia Commons）的自由授權照片，寫明攝影者和授權。
 * - 照片跟著優惠走：優惠過期、那天不能用，照片也一起收起來。
 */
export type FestPhoto = ArticleImage & {
  brand: string;
  g: Group;
  /** 宣傳的是哪一則優惠（優惠的 id）：日期跟著它 */
  deal?: string;
  /** 海報上的重點。只有人工看過圖才寫；agent 找的不寫，免得看錯價錢 */
  say?: string;
  from?: string;
  until?: string;
  /** 只有星期幾（每週五儲值送券） */
  days?: number[];
};
/** 專區代號（new-year-2027）→ 照片 */
export type FestPhotoBook = Record<string, FestPhoto[]>;
export type FestHero = { url: string; page: string; by: string; lic: string; alt: string; /** 裁切時留哪一邊（object-position） */ pos?: string };
export type FestPhotos = { heroes: Record<string, FestHero>; books: FestPhotoBook };

export const bookOf = (f: Pick<Festival, "id" | "to">) => `${f.id}-${f.to.slice(0, 4)}`;
export const sameBrand = (a: string, b: string) => {
  const k = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return k(a) === k(b);
};

/**
 * 這張照片現在能不能放：
 * - 配著優惠的：那則優惠還在專區裡、選的那天能用
 * - 自己有日期的：照自己的日期
 * - 都沒有（官網首頁的海報沒寫到哪天）：只在「全部」和今天出現，不說明天也有
 */
export function photoOn(p: FestPhoto, deals: Pick<ZoneDeal, "id" | "on" | "until">[], day: string, on?: string): boolean {
  const at = on ?? day;
  const d = p.deal ? deals.find((x) => x.id === p.deal) : undefined;
  if (d) return on ? d.on.includes(on) : !d.until || d.until >= day;
  if (p.until) return on ? usableOn(p, on) : p.until >= day;
  return !p.deal && at === day;
}
/** 海報區：一個品牌先放一張，輪完再放第二張，才不會前面幾張都是同一家 */
export function postersOf(list: FestPhoto[], z: Pick<Zone, "deals">, day: string, on?: string, g?: Group): FestPhoto[] {
  const turn = new Map<string, number>();
  return list
    .filter((p) => (!g || p.g === g) && photoOn(p, z.deals, day, on))
    .map((p, i) => {
      const n = turn.get(p.brand) ?? 0;
      turn.set(p.brand, n + 1);
      return { p, i, n };
    })
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .map((x) => x.p);
}
/** 品牌卡片上的縮圖：配著這幾則優惠的優先，沒有就用同一家的 */
export const photoOfBrand = (list: FestPhoto[], name: string, deals: Pick<ZoneDeal, "id">[]): FestPhoto | undefined =>
  list.find((p) => p.deal && deals.some((d) => d.id === p.deal)) ?? list.find((p) => sameBrand(p.brand, name));

/** 專區上面的快速篩選：點一下只看那一種 */
export type Quick = "bogo" | "free" | "one";
export const QUICK: Record<Quick, { emoji: string; label: string; test: (d: Pick<ZoneDeal, "kind" | "from" | "until" | "guess">) => boolean }> = {
  bogo: { emoji: "2️⃣", label: "買一送一", test: (d) => d.kind === "bogo" },
  free: { emoji: "🎁", label: "免費送", test: (d) => d.kind === "free" },
  one: { emoji: "⏰", label: "只有一天", test: (d) => Boolean(d.from && d.from === d.until && !d.guess) },
};

/** 程式裡帶的（人工看過）在前，agent 找到的接在後面；同一張不重複，官網已經換掉的（gone）不放 */
export function mergeFestPhotos(packed: FestPhotos, books: FestPhotoBook, gone: string[] = []): FestPhotos {
  const no = new Set(gone);
  const out: FestPhotoBook = {};
  for (const k of new Set([...Object.keys(packed.books), ...Object.keys(books)])) {
    const seen = new Set<string>();
    out[k] = [...(packed.books[k] ?? []), ...(books[k] ?? [])].filter((p) => !no.has(p.url) && !seen.has(p.url) && seen.add(p.url));
  }
  return { heroes: packed.heroes, books: out };
}
