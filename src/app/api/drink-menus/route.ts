import { getMenuMeta, getMenuRows } from "@/lib/data";

// 手搖菜單價錢（分地區）：[品牌 key, 地區, 品名, 中杯, 大杯, 單一杯型, 熱飲, 分類, 菜單分區]＋各品牌糖冰規定；一天最多重新產生一次
export const revalidate = 86400;

export async function GET() {
  const [rows, meta] = await Promise.all([getMenuRows(), getMenuMeta()]);
  return Response.json({ rows, meta });
}
