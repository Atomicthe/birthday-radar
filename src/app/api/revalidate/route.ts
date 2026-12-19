import { bearerOk } from "@/lib/safe-equal";
import { revalidateTag } from "next/cache";

// GitHub Actions 跑完每日流程後呼叫：讓頁面在背景換成新資料（舊頁面先照常顯示）
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!bearerOk(req, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });
  revalidateTag("offers", "max");
  return Response.json({ ok: true });
}
