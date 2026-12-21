import { getBranches } from "@/lib/data";

// 「附近」頁用：所有分店的精簡清單（品牌、店名、縣市、行政區、座標、精度）
// 每 6 小時重新產生一次，資料庫連不上時保留上一版
export const revalidate = 21600;

export async function GET() {
  const all = await getBranches();
  const rows = Object.values(all)
    .flat()
    .map((b) => [b.slug, b.name, b.city, b.district, b.lat ?? null, b.lon ?? null, b.precision === "exact" ? 1 : b.precision === "road" ? 2 : b.precision === "osm" ? 3 : 0, b.address]);
  return Response.json({ v: 1, rows });
}
