// 附近的蛋糕店：開放地圖（OpenStreetMap）在使用者的瀏覽器直接查；整個分頁共用一條排隊，不管點開幾張卡片都遵守每秒最多 1 次
import { cakeBrandOf, type CakeData } from "./cakes";
import { distance } from "./geo";
import type { Row } from "./where";

export type ShopKind = "cake" | "bread" | "sweet";
export type Shop = { id: string; name: string; lat: number; lon: number; kind: ShopKind; /** 對得上的蛋糕品牌（cakes.ts） */ brand?: string; /** 本站有收錄的品牌 */ slug?: string; addr?: string; hours?: string; phone?: string; web?: string };
export type NearShop = Shop & { m: number };
export const KIND_LABEL: Record<ShopKind, { label: string; emoji: string }> = {
  cake: { label: "蛋糕・甜點", emoji: "🍰" },
  bread: { label: "麵包・烘焙", emoji: "🥐" },
  sweet: { label: "巧克力・糖果", emoji: "🍫" },
};
const CAKE_NAME = /蛋糕|甜點|甜品|cake|pâtisserie|patisserie|pastry|sweets|dessert|塔|泡芙|千層/i;

/** 地圖資料的類型 → 我們的分類；不是賣甜點的回 null */
export function kindOf(e: { category: string; type: string; name: string }): ShopKind | null {
  if (/雞蛋糕/.test(e.name)) return null; // 路邊雞蛋糕不是生日蛋糕
  if (cakeBrandOf(e.name) && /^(shop|amenity)$/.test(e.category)) return "cake"; // 85度C 在地圖上多半標成咖啡店
  if (e.type === "pastry") return "cake";
  if (e.type === "bakery") return CAKE_NAME.test(e.name) ? "cake" : "bread";
  if (e.type === "confectionery" || e.type === "chocolate") return CAKE_NAME.test(e.name) ? "cake" : "sweet";
  if (e.category === "amenity" && e.type === "cafe" && CAKE_NAME.test(e.name)) return "cake";
  return null;
}

/** 營業時間的標準寫法 → 中文；太長或太複雜就不顯示 */
export function hoursText(v: string | undefined): string | undefined {
  if (!v || v.length > 90) return undefined;
  if (v.trim() === "24/7") return "24 小時";
  const day: Record<string, string> = { Mo: "週一", Tu: "週二", We: "週三", Th: "週四", Fr: "週五", Sa: "週六", Su: "週日", PH: "國定假日" };
  const t = v
    .replace(/Mo\s*-\s*Su/g, "每天")
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (d) => day[d])
    .replace(/\b(off|closed)\b/gi, "休")
    .replace(/\s*;\s*/g, "；")
    .replace(/\s*,\s*/g, "、")
    .replace(/(週.|國定假日)\s*-\s*(週.)/g, "$1到$2");
  return /[A-Za-z"]/.test(t) ? undefined : t;
}
const safeUrl = (u: string | undefined) => (u && /^https?:\/\/[^\s"'<>]+$/i.test(u) && !/facebook\.com|instagram\.com|threads\.net/i.test(u) ? u : undefined);
const safePhone = (p: string | undefined) => {
  const t = p?.split(/[;,]/)[0].replace(/^\+886[\s-]*/, "0").trim();
  return t && /^[\d\s\-()#]{7,20}$/.test(t) ? t : undefined;
};

let gate: Promise<unknown> = Promise.resolve();
let last = 0;
/** 排隊等輪到自己；已經關掉的查詢不佔位子 */
function turn(signal?: AbortSignal): Promise<void> {
  const p = gate.then(async () => {
    if (signal?.aborted) return;
    const wait = 1100 - (Date.now() - last);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (!signal?.aborted) last = Date.now();
  });
  gate = p;
  return p;
}

type Osm = { osm_type: string; osm_id: number; lat: string; lon: string; name: string; category: string; type: string; extratags?: Record<string, string> | null; address?: Record<string, string> };

/**
 * 查中心點附近 r 公尺的蛋糕店，查到一批就先回報。full：蛋糕頁用，切 4 塊查得更完整；卡片裡用精簡版。
 * 結果在這個分頁存 1 天，再點開不用重查。
 */
export async function bakeriesNear(lat: number, lon: number, r: number, onBatch: (list: Shop[]) => void, { full = false, signal }: { full?: boolean; signal?: AbortSignal } = {}): Promise<void> {
  const cacheKey = `br:cake2:${lat.toFixed(3)},${lon.toFixed(3)},${r}${full ? "f" : ""}`;
  try {
    const c = JSON.parse(sessionStorage.getItem(cacheKey) ?? "null") as { at: number; list: Shop[] } | null;
    if (c && Date.now() - c.at < 86400_000) return onBatch(c.list);
  } catch {}
  const dLat = r / 111_000;
  const dLon = r / (111_000 * Math.cos((lat * Math.PI) / 180));
  const box = (x0: number, y0: number, x1: number, y1: number) => `${x0},${y1},${x1},${y0}`;
  const [W, E, S, N] = [lon - dLon, lon + dLon, lat - dLat, lat + dLat];
  const all = box(W, S, E, N);
  // 每次查詢最多回 50 筆，範圍大時把「bakery」切成 4 塊
  const quads = [box(W, lat, lon, N), box(lon, lat, E, N), box(W, S, lon, lat), box(lon, S, E, lat)];
  const plan: [string, string][] = full
    ? [...quads.map((b): [string, string] => ["bakery", b]), ["85度C", all], ["蛋糕", all], ["甜點", all], ["烘焙", all], ["cake", all], ["麵包", all]]
    : [["bakery", all], ["85度C", all], ["蛋糕", all], ["甜點", all], ["cake", all]];
  const out = new Map<string, Shop>();
  let ok = 0;
  for (const [q, vb] of plan) {
    await turn(signal);
    if (signal?.aborted) return;
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=50&bounded=1&extratags=1&addressdetails=1&accept-language=zh-TW&viewbox=${vb}&q=${encodeURIComponent(q)}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      ok++;
      for (const e of (await res.json()) as Osm[]) {
        const kind = e.name ? kindOf(e) : null;
        if (!kind) continue;
        const x = e.extratags ?? {};
        const a = e.address ?? {};
        const s: Shop = { id: `${e.osm_type}${e.osm_id}`, name: e.name, lat: Number(e.lat), lon: Number(e.lon), kind };
        const extra = { brand: cakeBrandOf(e.name), addr: a.road ? `${a.road}${a.house_number ? `${a.house_number.replace(/號$/, "")} 號` : ""}` : undefined, hours: hoursText(x.opening_hours), phone: safePhone(x.phone ?? x["contact:phone"]), web: safeUrl(x.website ?? x["contact:website"]) };
        for (const [k, v] of Object.entries(extra)) if (v) Object.assign(s, { [k]: v });
        out.set(s.id, s);
      }
      onBatch([...out.values()]);
    } catch {
      if (signal?.aborted) return;
    }
  }
  if (!ok) throw new Error("地圖資料暫時查不到，請稍後再試");
  if (ok < plan.length) return; // 有幾次沒查到：這次先顯示，不存起來，下次重查
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), list: [...out.values()] }));
  } catch {}
}

let cakesPromise: Promise<CakeData> | null = null;
/** 招牌・口味・價格：整頁共用一份，第一次點開才下載 */
export function loadCakes(): Promise<CakeData> {
  cakesPromise ??= fetch("/api/cakes")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("蛋糕資料載入失敗"))))
    .catch((e) => {
      cakesPromise = null;
      throw e;
    });
  return cakesPromise;
}

/** 本站收錄的甜點分店（有座標的）＋開放地圖查到的店：同品牌相距 120 公尺內算同一間，留本站的 */
export function mergeShops(center: { lat: number; lon: number }, r: number, osm: Shop[], rows: Row[] | null, cakes: CakeData | null): NearShop[] {
  const sweet = new Map((cakes?.sweet ?? []).map((x) => [x[0], x[1]]));
  const own = (rows ?? []).flatMap((x): NearShop[] => {
    if (x[4] == null || x[5] == null || !sweet.has(x[0])) return [];
    const at = { lat: x[4], lon: x[5] };
    const m = distance(center, at);
    if (m > r) return [];
    const name = sweet.get(x[0])!;
    return [{ id: `own${x[0]}${x[4]},${x[5]}` /* 分店名會重複（兩間「松山區店」），用座標分 */, name: x[1].includes(name) ? x[1] : `${name} ${x[1]}`, ...at, m, kind: "cake", slug: x[0], ...(cakeBrandOf(name) && { brand: cakeBrandOf(name) }), ...(x[7] && { addr: x[7] }) }];
  });
  const rest = osm
    .map((s) => ({ ...s, m: distance(center, s) }))
    .filter((s) => s.m <= r)
    .filter((s) => !own.some((o) => ((o.brand && o.brand === s.brand) || s.name.includes(sweet.get(o.slug!) ?? "\0")) && distance(o, s) < 120));
  return [...own, ...rest].sort((a, b) => a.m - b.m);
}
