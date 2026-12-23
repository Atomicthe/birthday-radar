import { createHash } from "node:crypto";
import { getOffers } from "@/lib/data";
import { addReport } from "@/lib/store";

/**
 * 網友回報：👍 還有／👎 好像沒有了／📱 App 裡另有優惠（附一句說明）
 * - 不存 IP：只存「IP＋當天日期＋密鑰」的雜湊，用來算「幾個不同的人」回報，隔天就對不起來
 * - 防灌水：只收本站送來的、蜜罐欄位要空白、同一個來源 10 分鐘內最多 6 次（盡力而為，每台伺服器各自算）
 * - 網站只負責收；統計、判斷、要不要顯示，交給每小時的 agent 和後台（站長確認後才會公開文字）
 */
export const dynamic = "force-dynamic";

const recent = new Map<string, number[]>();
const LIMIT = 6;
const WINDOW_MS = 10 * 60_000;

export async function POST(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  const host = req.headers.get("host") ?? "";
  // Origin 可能是字串 "null"（隱私模式、內嵌頁）：當成不是本站，不要噴錯
  if (!URL.canParse(origin) || new URL(origin).host !== host) return Response.json({ error: "forbidden" }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > 2_000) return Response.json({ error: "too large" }, { status: 413 });

  const body = (await req.json().catch(() => null)) as { slug?: unknown; kind?: unknown; text?: unknown; website?: unknown } | null;
  if (!body || body.website) return Response.json({ ok: true }); // 蜜罐：機器人才會填，假裝成功
  const slug = typeof body.slug === "string" && /^[a-z0-9-]{1,80}$/.test(body.slug) ? body.slug : "";
  const kind = body.kind === "ok" || body.kind === "gone" || body.kind === "app" ? body.kind : "";
  const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!slug || !kind || (kind === "app" && text.length < 4)) return Response.json({ error: "bad request" }, { status: 400 });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "?";
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const who = createHash("sha256").update(`${ip}|${day}|${process.env.CRON_SECRET ?? ""}`).digest("hex").slice(0, 16);
  const now = Date.now();
  const times = (recent.get(who) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= LIMIT) return Response.json({ error: "too many" }, { status: 429 });
  times.push(now);
  recent.set(who, times);
  if (recent.size > 5_000) recent.clear();

  // 品牌要真的存在（讀的是快取，不會叫醒資料庫）
  // 合併過的舊網址也算（還停在舊頁面的人），agent 統計時會對應到新的品牌
  if (!(await getOffers()).some((o) => o.slug === slug || o.oldSlugs?.includes(slug))) return Response.json({ error: "unknown brand" }, { status: 404 });
  try {
    await addReport({ slug, kind, text: kind === "app" ? text : "", who });
  } catch {
    return Response.json({ error: "暫時存不了，請稍後再試" }, { status: 503 });
  }
  return Response.json({ ok: true });
}
