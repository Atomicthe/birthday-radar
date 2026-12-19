import { bearerOk } from "@/lib/safe-equal";
import { after } from "next/server";
import { runDaily } from "@/lib/agents/run";

// 每日流程入口：Vercel Cron 每天呼叫一次（自動帶 Authorization: Bearer CRON_SECRET）
// ?wait=1 會等流程跑完才回應（手動測試用）；?force=1 不管今天偵察過沒都再偵察一次
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!bearerOk(req, secret)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  if (url.searchParams.get("wait") === "1") return Response.json(await runDaily({ force }));
  after(() => runDaily({ force }).then((log) => console.log("[refresh]", JSON.stringify({ read: log.read, changes: log.changes, errors: log.errors }))));
  return Response.json({ started: true }, { status: 202 });
}
