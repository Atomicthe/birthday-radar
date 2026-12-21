import "server-only";
import { readJson, writeJson } from "../store";
import { dailyCap, type Usage } from "./gemini";
import { plannedMinutes } from "./neon-budget";

/**
 * 調度員 agent（不用 AI，規則判斷）：每輪開始前看各種額度和最近幾輪的狀況，決定這一輪怎麼跑。
 * 原則：搜尋新增優先，驗證其次；額度照時間平均用到八成以上；Google 忙線時放慢、順的時候加快。
 */
export type Plan = {
  at: string;
  minutes: number; // 這輪最多跑幾分鐘
  gapFactor: number; // Gemini 呼叫間隔倍數（>1 放慢、<1 加快）
  paceBoost: number; // 次要工作額度倍數（用量落後時 >1 追上）
  backfillPages: number; // 這輪最多翻幾頁標籤頁
  verifyMax: number; // 這輪最多讀幾個官網（驗證）
  chainMax: number; // 這輪最多讀幾個連鎖品牌官網（新增品牌）
  reasons: string[];
};

type RunLite = { at: string; ms: number; read: number; discovered: number; queueLeft: number; aiCalls: number; runner?: string };

const quotaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
const quotaHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(new Date()));

export async function makePlan(): Promise<Plan> {
  const reasons: string[] = [];
  const [neon, runs, queue, usage] = await Promise.all([
    plannedMinutes(),
    readJson<RunLite[]>("runs").catch(() => null),
    readJson<unknown[]>("queue").catch(() => null),
    readJson<Usage>("gemini-usage").catch(() => null),
  ]);
  const backlog = queue?.length ?? 0;
  const recent = (runs ?? []).filter((r) => r.runner === "github").slice(0, 3);
  const idle = recent.length === 3 && recent.every((r) => !r.read && !r.discovered && r.ms < 180_000);

  // ① 時間：Neon 預算給的上限；沒事做就短跑，有存貨就跑滿
  let minutes = neon.minutes;
  reasons.push(`Neon 本月估計已用 ${neon.used.toFixed(1)} CU-hours，預算允許 ${neon.minutes} 分鐘`);
  if (idle && backlog === 0) {
    minutes = Math.min(minutes, 6);
    reasons.push("最近 3 輪都沒新東西 → 只跑 6 分鐘（找新來源、回補、驗證）");
  } else if (backlog > 0) reasons.push(`待讀 ${backlog} 篇 → 用滿時間`);

  // ② Gemini 節奏：忙線多就放慢，順就加快
  const today = usage?.[quotaDay()];
  const calls = today ? Object.values(today.calls).reduce((a, b) => a + b, 0) : 0;
  const fails = today?.failures ?? 0;
  const failRate = calls + fails ? fails / (calls + fails) : 0;
  let gapFactor = 1;
  if (calls + fails >= 10 && failRate > 0.3) {
    gapFactor = 1.6;
    reasons.push(`今天 Gemini 失敗率 ${(failRate * 100).toFixed(0)}%（多半是忙線）→ 呼叫間隔拉長 1.6 倍`);
  } else if (calls + fails >= 10 && failRate < 0.05) {
    gapFactor = 0.85;
    reasons.push(`今天 Gemini 很順（失敗率 ${(failRate * 100).toFixed(0)}%）→ 稍微加快`);
  }

  // ③ 額度進度：落後就讓次要工作追上，超前就放慢
  const expected = (dailyCap() * (quotaHour() + 1)) / 24;
  let paceBoost = 1;
  if (calls < expected * 0.5 && quotaHour() >= 4) {
    paceBoost = 1.5;
    reasons.push(`今天才用 ${calls} 次，落後進度（約 ${Math.round(expected)}）→ 次要工作額度放寬 1.5 倍`);
  } else if (calls > expected * 1.2) {
    paceBoost = 0.7;
    reasons.push(`今天已用 ${calls} 次，超前進度 → 次要工作放慢`);
  }

  // ④ 新增優先：待讀太多就先消化、少翻頁、少驗證
  // 連鎖品牌實測約 27 家才 1 家在官網寫壽星優惠 → 平常少讀，時間留給讀文章和回補
  let backfillPages = 120;
  let verifyMax = 20;
  let chainMax = 4;
  if (idle && backlog === 0) {
    chainMax = 6;
    backfillPages = 200;
    reasons.push("沒有新文章 → 多翻標籤頁（200 頁）、多讀幾個連鎖品牌官網（6 個）");
  }
  if (backlog > 100) {
    backfillPages = 20;
    verifyMax = 3;
    chainMax = 1;
    reasons.push(`待讀堆了 ${backlog} 篇 → 先讀文章，少翻標籤頁、少驗證`);
  } else if (backlog > 20) {
    verifyMax = 8;
    reasons.push("待讀還有一些 → 驗證先做 8 個就好");
  }

  const plan: Plan = { at: new Date().toISOString(), minutes, gapFactor, paceBoost, backfillPages, verifyMax, chainMax, reasons };
  await writeJson("governor", plan).catch(() => {});
  return plan;
}
