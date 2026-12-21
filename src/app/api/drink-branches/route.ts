import { getDrinkRows } from "@/lib/data";

// 手搖分頁的「附近」用：[品牌 key, 分店名, 縣市, 行政區, 緯度, 經度]；一天最多重新產生一次
export const revalidate = 86400;

export async function GET() {
  return Response.json({ rows: await getDrinkRows() });
}
