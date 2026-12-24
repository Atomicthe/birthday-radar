import pack from "@/data/backfill/branches.json";
import type { Branch } from "./offers";

/** 用整份台灣地圖一次比對出來的分店（scripts/stores/brands.mts）；main＝有壽星優惠的品牌，deal＝只有一般優惠的品牌 */
type Row = [name: string, address: string, city: string, district: string, lat: number, lon: number, osm: string];
const PACK = pack as unknown as { at: string; main: Record<string, Row[]>; deal: Record<string, Row[]> };

const located = (b: Branch) => b.lat != null && b.lon != null;
const branchOf = (slug: string, r: Row): Branch => ({ slug, name: r[0], address: r[1], city: r[2], district: r[3], lat: r[4], lon: r[5], precision: "osm", source: `https://www.openstreetmap.org/${r[6]}`, at: PACK.at });

/**
 * agent 還沒查到位置的品牌，先用地圖資料補上；agent 查到了就以 agent 的為準（會持續更新）。
 * 原本只有地址、沒有座標的分店：同一區地圖上有的就換成有座標的，其他的留著。
 */
export function withPack(have: Record<string, Branch[]>, side: "main" | "deal" = "main"): Record<string, Branch[]> {
  const out = { ...have };
  for (const [slug, rows] of Object.entries(PACK[side])) {
    const old = have[slug] ?? [];
    if (old.some(located)) continue;
    out[slug] = [...old.filter((b) => !rows.some((r) => r[2] === b.city && r[3] === b.district)), ...rows.map((r) => branchOf(slug, r))];
  }
  return out;
}
