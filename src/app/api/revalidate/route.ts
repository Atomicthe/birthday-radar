import { bearerOk } from "@/lib/safe-equal";
import { revalidateTag } from "next/cache";
import { brandTag } from "@/lib/data";
import { mayRevalidate } from "@/lib/revalidate-gate";

// GitHub Actions 跑完每日流程後呼叫：讓頁面在背景換成新資料（舊頁面先照常顯示）
export const dynamic = "force-dynamic";

/**
 * body：{ slugs: 有變動的品牌, lists: 列表頁（首頁、類別、地區…）要不要更新 }
 * - 品牌頁：只更新有變動的那幾頁（不受 6 小時限制，一次最多 200 個）
 * - 列表頁：最多每 6 小時更新一次（Vercel 免費 ISR 寫入額度整個團隊共用）
 * 沒有 body（舊版呼叫）＝只更新列表頁。
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!bearerOk(req, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { slugs?: unknown; lists?: unknown; articles?: unknown };
  const slugs = Array.isArray(body.slugs) ? body.slugs.filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)).slice(0, 200) : [];
  for (const s of slugs) revalidateTag(brandTag(s), "max");
  // 新文章：文章列表和首頁的「最新文章」（一天 1～2 篇，不受 6 小時限制）
  const articles = Array.isArray(body.articles) && body.articles.length > 0;
  if (articles) revalidateTag("articles", "max");
  let lists: string = "不需要";
  if (body.lists !== false) {
    if (await mayRevalidate()) {
      revalidateTag("offers", "max");
      lists = "已更新";
    } else lists = "6 小時內更新過，略過";
  }
  return Response.json({ ok: true, brands: slugs.length, lists, articles });
}
