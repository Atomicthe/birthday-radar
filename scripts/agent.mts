// GitHub Actions 每天執行：跑完整的 agent 流程，直到時間或 Gemini 免費額度用完
// 執行：node --conditions=react-server --import tsx scripts/agent.mts
import { runDaily, type PageRefresh } from "../src/lib/agents/run.ts";
import { makePlan } from "../src/lib/agents/governor.ts";
import { quietWork } from "../src/lib/agents/quiet.ts";
import { recordAwake } from "../src/lib/agents/neon-budget.ts";
import { collectTraffic } from "../src/lib/agents/traffic.ts";
import { maybeBackup } from "../src/lib/agents/backup.ts";
import { sendMail } from "../src/lib/agents/alert.ts";
import { maybeMonthlyMail } from "../src/lib/agents/monthly.ts";
import { readJson, writeJson } from "../src/lib/store.ts";

// 在 GitHub 上沒有資料庫設定就直接失敗，避免跑了半天只存在暫存檔
if (process.env.GITHUB_ACTIONS && !process.env.DATABASE_URL) {
  console.error("缺少 DATABASE_URL（GitHub Secrets），停止執行");
  process.exit(1);
}

const site = (process.env.SITE_URL || "").replace(/\/$/, "");
const secret = process.env.CRON_SECRET || "";

/** 只讓有變動的品牌頁重新產生；列表頁由網站那邊限制最多每 6 小時一次 */
async function revalidate(body: PageRefresh) {
  if (!site || !secret) return;
  const r = await fetch(`${site}/api/revalidate`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`revalidate ${r.status}`);
  console.log("[revalidate]", await r.text());
  // 更新後第一次打開拿到的還是舊頁面（背景才換新）→ 自己先開一次，讀者就會看到新的
  if (body.articles?.length) {
    const pages = ["/news", ...body.articles.map((s) => `/news/${s}`)];
    await Promise.all(pages.map((p) => fetch(site + p, { signal: AbortSignal.timeout(20_000) }).then((x) => x.arrayBuffer()).catch(() => {})));
  }
}

/**
 * GitHub 的每小時排程常被略過（實測 3～6 小時才跑一次），所以排程觸發後在同一個工作裡每小時跑一輪，
 * 最多 LOOP_HOURS 小時（公開 repo 的 GitHub Actions 免費）。輪與輪之間資料庫會自動休眠，不多花 Neon 額度。
 * 手動執行（LOOP_HOURS=0）只跑一輪。
 */
/** 測試警示信（手動執行時勾「寄測試信」）：結果存資料庫，後台看得到 */
if (process.env.TEST_MAIL === "1") {
  const r = await sendMail("✅ 壽星雷達：警示信測試", `這是一封測試信。之後每日流程出問題（資料庫連不上、來源全掛、AI 連續失敗、備份失敗）會寄到這個信箱，24 小時內最多一封。\n時間：${new Date().toISOString()}`);
  console.log(r.ok ? "測試信已寄出" : `測試信沒寄出：${r.why}`);
  await writeJson("mail-test", { at: new Date().toISOString(), ...r }).catch(() => {});
}

/** 每天一次加密備份（存成 GitHub Actions 成品）；失敗寄信，24 小時內最多一封 */
async function backup() {
  try {
    console.log(await maybeBackup("backup-out", process.env.FORCE_BACKUP === "1"));
  } catch (e) {
    const msg = (e as Error).message;
    console.error("[backup]", msg);
    const st = (await readJson<{ lastSent?: string }>("backup-alert").catch(() => null)) ?? {};
    if (!st.lastSent || Date.now() - Date.parse(st.lastSent) > 24 * 3600_000) {
      const r = await sendMail("⚠️ 壽星雷達備份失敗", `${msg}\n時間：${new Date().toISOString()}\n資料庫本身沒有被動到；請到 GitHub Actions 看 daily-agent 的紀錄。`);
      if (r.ok) await writeJson("backup-alert", { lastSent: new Date().toISOString() }).catch(() => {});
    }
  }
}

const loopMs = Number(process.env.LOOP_HOURS || 0) * 3600_000;
const begun = Date.now();
let failed = false;
for (let pass = 1; ; pass++) {
  const passStart = Date.now();
  // 調度員：看 Neon、Gemini 用量和最近幾輪狀況，決定這輪跑多久、多快、先做什麼
  const plan = await makePlan();
  const minutes = process.env.RUN_MINUTES === "auto" || !process.env.RUN_MINUTES ? plan.minutes : Number(process.env.RUN_MINUTES);
  console.log(`\n=== 第 ${pass} 輪（${new Date().toISOString()}）調度員：最多 ${minutes} 分鐘\n- ${plan.reasons.join("\n- ")}`);
  // 後台的流量觀察（Vercel Web Analytics、額度）：每輪抓一次，存資料庫
  console.log(await collectTraffic().catch((e) => `流量：${(e as Error).message}`));
  const log = await runDaily({ force: pass === 1 && process.env.FORCE === "1", timeBudgetMs: minutes * 60_000, runner: "github", onSaved: revalidate, plan });
  console.log(JSON.stringify({ ...log, feeds: log.feeds.map((f) => `${f.id}:${f.ok ? f.hits : f.error}`) }, null, 2));
  if (log.errors.some((e) => e.startsWith("流程中斷"))) failed = true;
  else {
    await backup(); // 資料庫正醒著，順便備份（一天一次）
    // 每月 1 號寄月報（也讓 Brevo 金鑰保持有效）
    const m = await maybeMonthlyMail(site).catch((e) => `月報失敗：${(e as Error).message}`);
    if (m) console.log(m);
  }
  const next = passStart + 60 * 60_000;
  // 安靜時段：到下一輪之前的空檔，用今天剩下的額度對原文（中間不碰資料庫）。手動執行最多 15 分鐘
  const until = loopMs ? Math.min(next - 3 * 60_000, begun + loopMs - 2 * 60_000) : Date.now() + Number(process.env.QUIET_MINUTES || 15) * 60_000;
  if (!log.errors.some((e) => e.startsWith("流程中斷"))) {
    try {
      const w = await quietWork({ timeBudgetMs: until - Date.now(), onSaved: revalidate });
      console.log(`[安靜時段] ${w.text}\n- ${w.notes.join("\n- ")}`);
      await recordAwake();
    } catch (e) {
      console.error("[安靜時段] 出錯", (e as Error).message);
    }
  }
  // 下一輪若會超過總時間（再留 50 分鐘給那一輪），就結束
  if (!loopMs || next + 50 * 60_000 > begun + loopMs) break;
  console.log(`休息到 ${new Date(next).toISOString()} 再跑下一輪`);
  await new Promise((r) => setTimeout(r, Math.max(0, next - Date.now())));
}
if (failed) process.exit(1);
