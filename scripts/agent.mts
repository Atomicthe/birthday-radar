// GitHub Actions 每天執行：跑完整的 agent 流程，直到時間或 Gemini 免費額度用完
// 執行：node --conditions=react-server --import tsx scripts/agent.mts
import { runDaily } from "../src/lib/agents/run.ts";
import { makePlan } from "../src/lib/agents/governor.ts";

// 在 GitHub 上沒有資料庫設定就直接失敗，避免跑了半天只存在暫存檔
if (process.env.GITHUB_ACTIONS && !process.env.DATABASE_URL) {
  console.error("缺少 DATABASE_URL（GitHub Secrets），停止執行");
  process.exit(1);
}

// 調度員：看 Neon、Gemini 用量和最近幾輪狀況，決定這輪跑多久、多快、先做什麼
const plan = await makePlan();
const minutes = process.env.RUN_MINUTES === "auto" || !process.env.RUN_MINUTES ? plan.minutes : Number(process.env.RUN_MINUTES);
console.log(`調度員：這輪最多 ${minutes} 分鐘\n- ${plan.reasons.join("\n- ")}`);
const site = (process.env.SITE_URL || "").replace(/\/$/, "");
const secret = process.env.CRON_SECRET || "";

async function revalidate() {
  if (!site || !secret) return;
  const r = await fetch(`${site}/api/revalidate`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
  if (!r.ok) throw new Error(`revalidate ${r.status}`);
}

const log = await runDaily({ force: process.env.FORCE === "1", timeBudgetMs: minutes * 60_000, runner: "github", onSaved: revalidate, plan });
console.log(JSON.stringify({ ...log, feeds: log.feeds.map((f) => `${f.id}:${f.ok ? f.hits : f.error}`) }, null, 2));
if (log.errors.some((e) => e.startsWith("流程中斷"))) process.exit(1);
