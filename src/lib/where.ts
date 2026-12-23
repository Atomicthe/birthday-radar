"use client";

// 使用者位置（只存在這台裝置的瀏覽器，7 天後失效）＋分店清單（整個頁面共用一份）
import { distance } from "./geo";
import { local } from "./local";

export type Pos = { lat: number; lon: number; at: number };
// [品牌, 店名, 縣市, 行政區, 緯度, 經度, 精度(1 官網座標 2 路段推算 3 OpenStreetMap 0 無), 地址]
export type Row = [string, string, string, string, number | null, number | null, 0 | 1 | 2 | 3, string];

const KEY = "br:pos";
const TTL = 7 * 86400_000;

export function loadPos(): Pos | null {
  try {
    const p = JSON.parse(local.getItem(KEY) ?? "null") as Pos | null;
    return p && Date.now() - p.at < TTL ? p : null;
  } catch {
    return null;
  }
}

export function savePos(lat: number, lon: number) {
  const p = { lat, lon, at: Date.now() };
  try {
    local.setItem(KEY, JSON.stringify(p));
  } catch {}
  window.dispatchEvent(new Event("br:pos"));
  return p;
}

export function clearPos() {
  try {
    local.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event("br:pos"));
}

/** 跟瀏覽器要定位 */
export function askPos(): Promise<Pos> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("這個瀏覽器不支援定位"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(savePos(p.coords.latitude, p.coords.longitude)),
      (e) => reject(new Error(e.code === 1 ? "你沒有允許定位，可以到瀏覽器設定開啟" : "定位失敗，請稍後再試")),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 300_000 },
    );
  });
}

let rowsPromise: Promise<Row[]> | null = null;
export function loadRows(): Promise<Row[]> {
  rowsPromise ??= fetch("/api/branches")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("分店資料載入失敗"))))
    .then((j) => j.rows as Row[])
    .catch((e) => {
      rowsPromise = null;
      throw e;
    });
  return rowsPromise;
}

export const fmtDist = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} 公尺` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} 公里`);

/** 某品牌離使用者最近的幾間分店（只算有座標的） */
export function nearest(rows: Row[], slug: string, pos: Pos, n = 3) {
  return rows
    .filter((r) => r[0] === slug && r[4] != null && r[5] != null)
    .map((r) => ({ row: r, m: distance(pos, { lat: r[4]!, lon: r[5]! }) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, n);
}
