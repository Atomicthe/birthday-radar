import { bearerOk } from "@/lib/safe-equal";
import { revalidateTag } from "next/cache";
import { mayRevalidate } from "@/lib/revalidate-gate";

// GitHub Actions 跑完每日流程後呼叫：讓頁面在背景換成新資料（舊頁面先照常顯示）
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!bearerOk(req, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });
  // 最多每 6 小時更新一次頁面（Vercel 免費 ISR 寫入額度整個團隊共用）
  if (!(await mayRevalidate())) return Response.json({ ok: true, skipped: "6 小時內更新過" });
  revalidateTag("offers", "max");
  return Response.json({ ok: true });
}
