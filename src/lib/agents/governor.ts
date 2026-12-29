import "server-only";
import { readJson, writeJson } from "../store";
import { dailyCap, decisionCap, QUOTA_KEY, quotaDay, quotaHour, type Usage } from "./gemini";
import { plannedMinutes } from "./neon-budget";
import { allowance, capacity, fitBook, plus, short, usedOf, type QuotaBook } from "./quota";
import { ROUND_HOURS } from "./pace";
import type { QuietLog } from "./quiet";

/**
 * 調度員 agent（不用 AI，規則判斷）：每輪開始前看各種額度和最近幾輪的狀況，決定這一輪怎麼跑。
 * 原則：搜尋新增優先，驗證其次；Google 忙線時放慢、順的時候加快。
 * 額度：每天能用幾次由額度管理員從 Google 的回應學（quota.ts）。昨天沒用完就加班（多讀官網、菜單、連鎖品牌），
 * 用太快就收斂；對照原文的安靜時段另外留份量。
 */
export type Plan = {
  at: string;
  minutes: number; // 這輪最多跑幾分鐘
  saveEvery: number; // 隔幾分鐘存一次檔（少存，資料庫才睡得著）
  gapFactor: number; // Gemini 呼叫間隔倍數（>1 放慢、<1 加快）
  paceBoost: number; // 次要工作額度倍數（用量落後時 >1 追上）
  backfillPages: number; // 這輪最多翻幾頁標籤頁
  verifyMax: number; // 這輪最多讀幾個官網（驗證）
  chainMax: number; // 這輪最多讀幾個連鎖品牌官網（新增品牌）
  menuMax: number; // 這輪最多檢查幾個菜單
  level: number; // 加班程度 0～3：前一天額度剩很多就加一級，用太快就減一級
  levelDay?: string; // 哪一天調整的（一天最多調一次）
  keep: number; // 替安靜時段留幾次
  budget?: { cap: number; used: number; hour: number; decisionCap: number; decisions: number }; // 今天的額度：上限、已用、到這個小時可以用多少
  reasons: string[];
};

type RunLite = { at: string; ms: number; read: number; discovered: number; queueLeft: number; aiCalls: number; runner?: string };

/** 加班程度：看昨天用了幾成。用不到七成就多做一點；不到最後四小時就用光就少做一點 */
export function nextLevel(level: number, y: Usage[string] | undefined, cap: number): number {
  if (!y || !cap) return level;
  const rate = usedOf(y) / (y.cap || cap);
  return Math.max(0, Math.min(3, rate < 0.7 ? level + 1 : rate > 0.97 ? level - 1 : level));
}
const MORE = [1, 1.5, 2, 3];

export async function makePlan(): Promise<Plan> {
  const reasons: string[] = [];
  const [neon, runs, queue, usage, saved, last, quiet] = await Promise.all([
    plannedMinutes(),
    readJson<RunLite[]>("runs").catch(() => null),
    readJson<unknown[]>("queue").catch(() => null),
    readJson<Usage>("gemini-usage").catch(() => null),
    readJson<QuotaBook>(QUOTA_KEY).catch(() => null),
    readJson<Plan>("governor").catch(() => null),
    readJson<QuietLog[]>("quiet").catch(() => null),
  ]);
  const book = fitBook(saved);
  const cap = dailyCap(book);
  const hour = quotaHour();
  const backlog = queue?.length ?? 0;
  const recent = (runs ?? []).filter((r) => r.runner === "github").slice(0, 3);
  const idle = recent.length === 3 && recent.every((r) => !r.read && !r.discovered && r.ms < 180_000);

  // ① 時間：Neon 預算給的上限；沒事做就短跑，有存貨就跑滿
  let minutes = neon.minutes;
  reasons.push(`Neon 本月估計已用 ${neon.used.toFixed(1)} CU-hours，預算允許 ${neon.minutes} 分鐘、每 ${neon.saveEvery} 分鐘存檔`);
  if (idle && backlog === 0) {
    minutes = Math.min(minutes, 6);
    reasons.push("最近 3 輪都沒新東西 → 只跑 6 分鐘（找新來源、回補、驗證）");
  } else if (backlog > 0) reasons.push(`待讀 ${backlog} 篇 → 用滿時間`);

  // ② Gemini 節奏：忙線多就放慢，順就加快
  const today = usage?.[quotaDay()];
  const calls = usedOf(today);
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

  // ③ 額度進度：落後就讓次要工作追上，超前就放慢；昨天沒用完，今天多做一點
  const day = quotaDay();
  const known = Object.entries(book.models).filter(([, q]) => q.state === "ok" && q.src !== "guess").length;
  reasons.push(`今天的免費額度 ${cap} 次（Lite ${capacity(book, ["lite"])}、Flash ${capacity(book, ["flash"])}${capacity(book, ["extra"]) ? `、其他 ${capacity(book, ["extra"])}` : ""}；${known} 個模型的上限是 Google 說的或實測的），已用 ${calls} 次`);
  let level = last?.level ?? 0;
  if (last?.levelDay !== day) {
    level = nextLevel(level, usage?.[plus(day, -1)], cap);
    if (level !== (last?.level ?? 0)) reasons.push(`昨天用了 ${usedOf(usage?.[plus(day, -1)])} 次 → ${level > (last?.level ?? 0) ? "多" : "少"}做一點（加班程度 ${level}）`);
  }
  const expected = allowance(cap, hour);
  let paceBoost = 1;
  if (calls < expected * 0.5 && hour >= 4) {
    paceBoost = 1.5;
    reasons.push(`才用 ${calls} 次，落後進度（約 ${expected}）→ 次要工作額度放寬 1.5 倍`);
  } else if (calls > expected * 1.2) {
    paceBoost = 0.7;
    reasons.push(`已用 ${calls} 次，超前進度 → 次要工作放慢`);
  }
  // 對照原文還有很多頁沒查：每輪的份量留三分之一給安靜時段
  const left = quiet?.[0]?.left ?? 1;
  const keep = left > 0 ? Math.round((cap / 24) * ROUND_HOURS * 0.35) : 0;
  if (keep) reasons.push(`留 ${keep} 次給安靜時段對照原文${quiet?.[0] ? `（還有 ${left} 頁）` : ""}`);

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

  verifyMax = Math.round(verifyMax * MORE[level]);
  chainMax = Math.round(chainMax * MORE[level]);
  const menuMax = Math.round(10 * MORE[level] * Math.min(2.5, ROUND_HOURS)); // 每個品牌一天看一次：輪數少，一輪就多看幾個
  if (level) reasons.push(`加班程度 ${level} → 官網 ${verifyMax} 個、連鎖品牌 ${chainMax} 個、菜單 ${menuMax} 份`);
  const off = Object.entries(book.models).filter(([, q]) => q.state === "weak" || q.state === "nofree").map(([m]) => short(m));
  if (off.length) reasons.push(`不用的模型：${off.join("、")}`);

  const plan: Plan = {
    at: new Date().toISOString(),
    minutes,
    saveEvery: neon.saveEvery,
    gapFactor,
    paceBoost,
    backfillPages,
    verifyMax,
    chainMax,
    menuMax,
    level,
    levelDay: day,
    keep,
    budget: { cap, used: calls, hour: allowance(cap, hour, paceBoost, ROUND_HOURS), decisionCap: decisionCap(book), decisions: today?.decisions ?? 0 },
    reasons,
  };
  await writeJson("governor", plan).catch(() => {});
  return plan;
}
