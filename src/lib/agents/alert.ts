import "server-only";
import { readJson, writeJson } from "../store";
import type { RunLog } from "./run";

/**
 * 監控 agent：出問題寄 email（Brevo 免費方案，同 DTA）。
 * 需要環境變數 BREVO_API_KEY、BREVO_SENDER_EMAIL、ALERT_EMAIL；沒設定就只記在後台。
 * 24 小時內最多寄一封，恢復正常時寄一封通知。
 */
type AlertState = { lastSent?: string; failing?: boolean; mailed?: boolean /* 這次出問題有寄過信，恢復時才需要通知 */; sources?: string[] /* 已經寄信提醒過的壞掉來源 */; prices?: string[] /* 已經寄信提醒過的超市價格 */ };

const broken = (r: RunLog) => r.errors.some((e) => e.startsWith("流程中斷"));
const aiFailed = (r: RunLog) => r.queueLeft > 0 && r.offersFound === 0 && r.errors.some((e) => e.startsWith("AI"));

/**
 * 要不要寄警告。一天會跑很多輪，偶爾一輪失敗下一輪就會自己補回來，不用吵人：
 * - 流程中斷：連續兩輪（讀不到以前的紀錄＝資料庫可能掛了，直接算）
 * - AI：連續失敗滿 24 小時（免費額度每天重置，撐過一天還是失敗，多半是金鑰有問題）
 */
export function problem(log: RunLog, prev: RunLog[]): string | null {
  if (broken(log) && (!prev.length || broken(prev[0]))) return log.errors.join("\n");
  if (log.feeds.length && log.feeds.every((f) => !f.ok)) return "所有媒體來源都讀取失敗";
  const all = [log, ...prev];
  const n = all.findIndex((r) => !aiFailed(r));
  const streak = n < 0 ? all : all.slice(0, n);
  const hours = streak.length ? (Date.parse(log.at) - Date.parse(streak[streak.length - 1].at)) / 3600_000 : 0;
  if (streak.length >= 3 && hours >= 24) return `AI 整理已經連續失敗 ${Math.round(hours)} 小時（${streak.length} 輪）：${log.errors.slice(0, 3).join("；")}`;
  return null;
}

export const mailReady = () => Boolean(process.env.BREVO_API_KEY && process.env.ALERT_EMAIL && process.env.BREVO_SENDER_EMAIL);

/** 寄一封信（Brevo）。沒設定就回傳 ok=false 和原因，不丟錯 */
export async function sendMail(subject: string, text: string): Promise<{ ok: boolean; why?: string }> {
  const key = process.env.BREVO_API_KEY;
  const to = process.env.ALERT_EMAIL;
  const from = process.env.BREVO_SENDER_EMAIL;
  if (!key || !to || !from) return { ok: false, why: `缺少 ${[!key && "BREVO_API_KEY", !from && "BREVO_SENDER_EMAIL", !to && "ALERT_EMAIL"].filter(Boolean).join("、")}` };
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ sender: { email: from, name: "壽星雷達監控" }, to: [{ email: to }], subject, textContent: text }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    return r.ok ? { ok: true } : { ok: false, why: `Brevo HTTP ${r.status}：${(await r.text().catch(() => "")).slice(0, 120)}` };
  } catch (e) {
    return { ok: false, why: (e as Error).message.slice(0, 120) };
  }
}

let sentHere = 0; // 資料庫掛掉時記不住寄信時間，至少同一個程序裡 24 小時只寄一次

export async function sendAlert(log: RunLog, prev: RunLog[], /** 沒給＝這一輪沒檢查到，不當成恢復 */ prices?: { id: string; text: string }[]) {
  const issue = problem(log, prev);
  const state: AlertState = (await readJson<AlertState>("alert").catch(() => null)) ?? {};
  const send = (subject: string, text: string) => sendMail(subject, text).then((r) => r.ok);
  if (issue) {
    const recent = Date.now() - Math.max(sentHere, Date.parse(state.lastSent ?? "") || 0) < 24 * 3600_000;
    if (!recent && (await send("⚠️ 壽星雷達每日流程出問題", `${issue}\n\n時間：${log.at}\n請到後台 /admin 查看。`))) {
      sentHere = Date.now();
      state.lastSent = new Date().toISOString();
      state.mailed = true;
    }
    state.failing = true;
  } else if (state.failing) {
    if (state.mailed) await send("✅ 壽星雷達已恢復正常", `每日流程恢復正常。\n時間：${log.at}`);
    state.failing = false;
    state.mailed = false;
  }
  // 單一來源壞掉：不急，每個來源只寄一次；恢復後再壞才會再寄
  if (log.feeds.length) {
    const down = log.down ?? [];
    const told = (state.sources ?? []).filter((id) => down.some((d) => d.id === id));
    const fresh = down.filter((d) => !told.includes(d.id));
    if (fresh.length && (await send(`壽星雷達：${fresh.length} 個新聞來源失效`, `${fresh.map((d) => `・${d.name}（${d.since} 起）：${d.why}`).join("\n")}\n\n其他來源照常運作。有空時換成新的 RSS 網址即可（src/lib/agents/sources.ts）。`))) told.push(...fresh.map((d) => d.id));
    state.sources = told;
  }
  // 超市價格讀不到：同一家只寄一次，恢復後再壞才會再寄
  if (prices) {
    const toldPrices = (state.prices ?? []).filter((id) => prices.some((p) => p.id === id));
    const freshPrices = prices.filter((p) => !toldPrices.includes(p.id));
    if (freshPrices.length && (await send("壽星雷達：超市價格讀不到", `${freshPrices.map((p) => `・${p.text}`).join("\n")}\n\n多半是官網改版。其他功能照常運作。`))) toldPrices.push(...freshPrices.map((p) => p.id));
    state.prices = toldPrices;
  }
  await writeJson("alert", state).catch(() => {});
}
