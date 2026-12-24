import type { Row } from "./where";

/**
 * 超市、超商的分店位置（全台一萬多間）。
 * 太多了不能整包下載：分店多的連鎖切成 0.1 度一格的小檔，只抓附近九格（至少涵蓋方圓 10 公里）；
 * 分店少的連鎖（好市多、愛買…）全部放一個檔。都是固定檔案，不經過資料庫，也不花伺服器運算額度。
 * 檔案由 scripts/stores.mts 產生：開放地圖（© OpenStreetMap 貢獻者）＋經濟部「全國 5 大超商資料集」。
 */

/** [分店名, 地址（不含縣市）, 緯度, 經度, 1＝位置由地址推算] */
export type Store = [string, string, number, number, 1?];
/** few＝分店少的連鎖，全部的分店；many＝切成小格的連鎖；tiles＝有檔案的格子 */
export type StoreIndex = { at: string; few: Record<string, Store[]>; many: string[]; tiles: string[] };
/** 每個縣市、行政區各有幾間（只選地區、沒有定位時用） */
export type StoreAreas = Record<string, Record<string, Record<string, number>>>;

export const TILE = 10; // 一度切 10 格
export const tileOf = (lat: number, lon: number) => `${Math.floor(lat * TILE)}_${Math.floor(lon * TILE)}`;
/** 自己這一格和周圍八格 */
export const tilesNear = (lat: number, lon: number) => {
  const a = Math.floor(lat * TILE), o = Math.floor(lon * TILE);
  return [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => `${a + x}_${o + y}`));
};

const rowOf = (key: string, s: Store): Row => {
  const m = s[1].match(/^(.{2,3}?[縣市])?(.{1,3}?[鄉鎮市區])/);
  return [key, s[0], "", m?.[2] ?? "", s[2], s[3], s[4] ? 2 : 3, s[1]];
};
export const storeRows = (set: Record<string, Store[]>): Row[] => Object.entries(set).flatMap(([k, list]) => list.map((s) => rowOf(k, s)));
/** 選的縣市裡每一間各一列（只有地區，沒有座標） */
export const areaRows = (areas: StoreAreas, city: string): Row[] =>
  Object.entries(areas).flatMap(([k, c]) => Object.entries(c[city] ?? {}).flatMap(([d, n]) => Array.from({ length: n }, (): Row => [k, "", city, d, null, null, 0, ""])));

const get = <T>(f: string) => fetch(`/stores/${f}.json`).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error("分店資料載入失敗"))));
const memo = new Map<string, Promise<unknown>>();
/** 同一個檔案一頁只抓一次；失敗的不記，下次再試 */
const once = <T>(f: string): Promise<T> => {
  const p = memo.get(f) ?? get<T>(f).catch((e) => {
    memo.delete(f);
    throw e;
  });
  memo.set(f, p);
  return p as Promise<T>;
};

/** 附近（或選的縣市）的超市、超商分店；known＝有完整分店資料的連鎖，附近沒列到就是附近真的沒有 */
export async function loadStores(w: { pos: { lat: number; lon: number } | null; area: { city: string } | null }): Promise<{ rows: Row[]; known: Set<string> }> {
  const ix = await once<StoreIndex>("index");
  const known = new Set([...ix.many, ...Object.keys(ix.few)]);
  if (w.pos) {
    const have = new Set(ix.tiles);
    const parts = await Promise.all(tilesNear(w.pos.lat, w.pos.lon).filter((t) => have.has(t)).map((t) => once<Record<string, Store[]>>(t)));
    return { rows: [...storeRows(ix.few), ...parts.flatMap(storeRows)], known };
  }
  if (w.area) return { rows: areaRows(await once<StoreAreas>("areas"), w.area.city), known };
  return { rows: [], known };
}
