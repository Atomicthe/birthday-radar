// GitHub Actions 每天執行：跑完整的 agent 流程，直到時間或 Gemini 免費額度用完
// 執行：node --conditions=react-server --import tsx scripts/agent.mts
import { runDaily } from "../src/lib/agents/run.ts";

// 在 GitHub 上沒有資料庫設定就直接失敗，避免跑了半天只存在暫存檔
if (process.env.GITHUB_ACTIONS && !process.env.DATABASE_URL) {
  console.error("缺少 DATABASE_URL（GitHub Secrets），停止執行");
  process.exit(1);
}

const minutes = Number(process.env.RUN_MINUTES || 300);
const site = (process.env.SITE_URL || "").replace(/\/$/, "");
const secret = process.env.CRON_SECRET || "";

async function revalidate() {
  if (!site || !secret) return;
  const r = await fetch(`${site}/api/revalidate`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
  if (!r.ok) throw new Error(`revalidate ${r.status}`);
}

const log = await runDaily({ force: process.env.FORCE === "1", timeBudgetMs: minutes * 60_000, runner: "github", onSaved: revalidate });
console.log(JSON.stringify({ ...log, feeds: log.feeds.map((f) => `${f.id}:${f.ok ? f.hits : f.error}`) }, null, 2));
if (log.errors.some((e) => e.startsWith("流程中斷"))) process.exit(1);
