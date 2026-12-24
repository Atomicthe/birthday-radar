import { getMarketPrices } from "@/lib/data";

// 比價用的平常價（點開商品比價、依商品比價才下載）；一天最多重新產生一次
export const revalidate = 86400;

export async function GET() {
  return Response.json(await getMarketPrices());
}
