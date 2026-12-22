import "server-only";
import { trustOf, type Offer } from "../offers";
import { readJson, writeJson } from "../store";
import { mailReady, sendMail } from "./alert";
import type { BackupState } from "./backup";
import type { GscState } from "./gsc";
import type { ReportsState } from "./reports";
import type { RunLog } from "./run";
import type { ArticleState } from "./writer";

/**
 * 每月 1 號的月報信：
 * - 讓 Brevo 金鑰一直有在用（連續 90 天沒用會自動失效，警示信只在出事時寄，可能很久才寄一次）
 * - 每個月確認一次「監控還活著」：收不到月報就表示寄信或排程出問題了
 * 寄成功才記下這個月寄過；失敗下一輪再試。
 */
const taipeiNow = () => new Date(Date.now() + 8 * 3600_000);

export async function maybeMonthlyMail(siteUrl: string): Promise<string> {
  if (!mailReady()) return "";
  const now = taipeiNow();
  const month = now.toISOString().slice(0, 7);
  const sent = await readJson<{ month: string }>("monthly-mail");
  if (sent?.month === month) return "";
  // 第一次上線：這個月不寄（上個月網站還沒開始），從下個月 1 號開始
  if (!sent) {
    await writeJson("monthly-mail", { month, at: new Date().toISOString(), first: true });
    return "月報：下個月 1 號開始寄";
  }

  // 上個月的範圍（台灣日期）
  const first = `${month}-01`;
  const prevFirst = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const prevLabel = `${Number(prevFirst.slice(5, 7))} 月`;
  const inPrev = (d?: string) => Boolean(d && d >= prevFirst && d < first);

  const [offers, runs, backup, reports, articles, gsc, budget] = await Promise.all([
    readJson<Offer[]>("offers"),
    readJson<RunLog[]>("runs"),
    readJson<BackupState>("backup-at"),
    readJson<ReportsState>("reports-state"),
    readJson<ArticleState>("articles"),
    readJson<GscState>("gsc"),
    readJson<{ month: string; cuHours: number }>("neon-budget"),
  ]);
  const list = offers ?? [];
  const trust = { official: 0, multi: 0, single: 0, stale: 0 };
  for (const o of list) trust[trustOf(o)]++;
  const added = list.filter((o) => inPrev(o.createdAt));
  const prevRuns = (runs ?? []).filter((r) => inPrev(new Date(Date.parse(r.at) + 8 * 3600_000).toISOString().slice(0, 10)));
  const broken = prevRuns.filter((r) => r.errors.some((e) => e.startsWith("流程中斷"))).length;
  const backupHours = backup ? (Date.now() - Date.parse(backup.at)) / 3600_000 : Infinity;
  const pending = reports?.pending.length ?? 0;
  const doubted = list.filter((o) => o.doubtAt);
  const posts = (articles?.list ?? []).filter((a) => inPrev(a.date)).length;

  const lines = [
    `壽星雷達 ${prevLabel}月報`,
    "",
    `■ 資料`,
    `・收錄品牌 ${list.length} 個（${prevLabel}新增 ${added.length} 個${added.length ? `：${added.slice(0, 10).map((o) => o.brand).join("、")}${added.length > 10 ? " 等" : ""}` : ""}）`,
    `・官方查證 ${trust.official}、多個來源 ${trust.multi}、單一來源 ${trust.single}、可能過期 ${trust.stale}`,
    `・寫了 ${posts} 篇文章`,
    "",
    `■ 自動流程`,
    `・最近紀錄裡 ${prevLabel}跑了 ${prevRuns.length} 輪${broken ? `，其中 ${broken} 輪中斷 ⚠️` : "，沒有中斷"}（紀錄只留最近 60 輪）`,
    `・加密備份：${backup ? `最後一次 ${new Date(Date.parse(backup.at) + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ")}（${backup.keys} 筆）${backupHours > 30 ? " ⚠️ 超過 30 小時沒有新備份" : " ✅"}` : "還沒有 ⚠️"}`,
    `・Neon 用量：${budget ? `${budget.month} 約 ${budget.cuHours.toFixed(1)} CU-小時（免費 100）` : "沒有紀錄"}`,
    "",
    `■ 網友回報`,
    `・等你確認的 App 補充：${pending} 則${pending ? `（到後台 ${siteUrl}/admin 處理）` : ""}`,
    `・標示「可能已經沒有了」的品牌：${doubted.length ? doubted.map((o) => o.brand).join("、") : "沒有"}`,
    ...(gsc && !gsc.error ? ["", `■ Google 搜尋（${gsc.range}）`, `・曝光 ${gsc.totals.impressions}、點擊 ${gsc.totals.clicks}`] : []),
    "",
    "這封信每月 1 號自動寄出，也順便讓寄信金鑰保持有效（Brevo 金鑰連續 90 天沒用會失效）。",
    "哪個月沒收到，表示寄信或自動排程出問題了，請到 GitHub Actions 看看。",
  ];
  const r = await sendMail(`📊 壽星雷達 ${prevLabel}月報`, lines.join("\n"));
  if (!r.ok) return `月報沒寄出：${r.why}`;
  await writeJson("monthly-mail", { month, at: new Date().toISOString() });
  return `月報已寄出（${prevLabel}）`;
}
