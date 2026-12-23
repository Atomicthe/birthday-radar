import { getDealRows } from "@/lib/data";

// 「沒有壽星」頁的附近用：[品牌 key, 分店名, 縣市, 行政區, 緯度, 經度]，只含目前有優惠的品牌；一天最多重新產生一次
export const revalidate = 86400;

export async function GET() {
  return Response.json({ rows: await getDealRows() });
}
