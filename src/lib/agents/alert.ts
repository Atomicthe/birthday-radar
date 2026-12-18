import "server-only";
import { readJson, writeJson } from "../store";
import type { RunLog } from "./run";

/**
 * 監控 agent：出問題寄 email（Brevo 免費方案，同 DTA）。
 * 需要環境變數 BREVO_API_KEY、BREVO_SENDER_EMAIL、ALERT_EMAIL；沒設定就只記在後台。
 * 24 小時內最多寄一封，恢復正常時寄一封通知。
 */
type AlertState = { lastSent?: string; failing?: boolean };

function problem(log: RunLog, prev: RunLog[]): string | null {
  if (log.errors.some((e) => e.startsWith("流程中斷"))) return log.errors.join("\n");
  if (log.feeds.length && log.feeds.every((f) => !f.ok)) return "所有媒體來源都讀取失敗";
  // 連續 3 天有待讀文章卻一篇都沒讀成功（多半是 Gemini 金鑰或額度問題）
  const recent = [log, ...prev].slice(0, 3);
  if (recent.length === 3 && recent.every((r) => r.queueLeft > 0 && r.offersFound === 0 && r.errors.some((e) => e.startsWith("AI")))) return `連續 3 次 AI 整理失敗：${log.errors.slice(0, 3).join("；")}`;
  return null;
}

export async function sendAlert(log: RunLog, prev: RunLog[]) {
  const issue = problem(log, prev);
  // 資料庫連不上時讀不到上次寄信時間，就直接寄（排程一天只跑一次，不會洗信箱）
  const state: AlertState = (await readJson<AlertState>("alert").catch(() => null)) ?? {};
  const key = process.env.BREVO_API_KEY;
  const to = process.env.ALERT_EMAIL;
  const from = process.env.BREVO_SENDER_EMAIL;
  const send = async (subject: string, text: string) => {
    if (!key || !to || !from) return false;
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ sender: { email: from, name: "壽星雷達監控" }, to: [{ email: to }], subject, textContent: text }),
      cache: "no-store",
    });
    return r.ok;
  };
  if (issue) {
    const recent = state.lastSent && Date.now() - Date.parse(state.lastSent) < 24 * 3600_000;
    if (!recent && (await send("⚠️ 壽星雷達每日流程出問題", `${issue}\n\n時間：${log.at}\n請到後台 /admin 查看。`))) state.lastSent = new Date().toISOString();
    state.failing = true;
  } else if (state.failing) {
    await send("✅ 壽星雷達已恢復正常", `每日流程恢復正常。\n時間：${log.at}`);
    state.failing = false;
  }
  await writeJson("alert", state).catch(() => {});
}
