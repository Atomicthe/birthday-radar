import { revalidateTag } from "next/cache";

// GitHub Actions 跑完每日流程後呼叫：讓頁面在背景換成新資料（舊頁面先照常顯示）
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorized" }, { status: 401 });
  revalidateTag("offers", "max");
  return Response.json({ ok: true });
}
