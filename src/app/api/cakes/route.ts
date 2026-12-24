import { getCakes } from "@/lib/data";

// 蛋糕品牌的招牌、口味、價格（使用者點開「附近蛋糕」或蛋糕店卡片才下載）；一天最多重新產生一次
export const revalidate = 86400;

export async function GET() {
  return Response.json(await getCakes());
}
