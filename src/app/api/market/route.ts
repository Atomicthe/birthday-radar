import { getMarketItems } from "@/lib/data";

// 超市本檔的逐項特價（搜尋商品、點開超市卡片才下載）；一天最多重新產生一次
export const revalidate = 86400;

export async function GET() {
  return Response.json(await getMarketItems());
}
