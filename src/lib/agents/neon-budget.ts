import "server-only";
import { readJson, writeJson } from "../store";

/**
 * Neon 免費額度（每月 100 CU-hours）預算：估計每次執行用了多少，決定下一輪最多能跑多久。
 * 估法：資料庫最小 0.25 CU；執行時間＋閒置 5 分鐘才休眠。目標用到八成（80 CU-hours），其餘留給網頁讀取。
 * 有事做才會跑滿；沒事做的小時 1～2 分鐘就結束，不會白白讓資料庫醒著。
 */
const KEY = "neon-budget";
const CU = 0.25;
const TARGET = Number(process.env.NEON_TARGET_CU_HOURS || 80);
const SITE_RESERVE = 15; // 網頁換新資料、後台等另外用的估計值

type Budget = { month: string; cuHours: number; runs: number };
const monthOf = (d = new Date()) => d.toISOString().slice(0, 7);

export async function recordRun(ms: number) {
  const b = ((await readJson<Budget>(KEY)) ?? { month: monthOf(), cuHours: 0, runs: 0 }) as Budget;
  const cur = b.month === monthOf() ? b : { month: monthOf(), cuHours: 0, runs: 0 };
  cur.cuHours += ((ms / 60_000 + 5) / 60) * CU;
  cur.runs++;
  await writeJson(KEY, cur);
  return cur;
}

/** 這一輪最多跑幾分鐘（4～45） */
export async function plannedMinutes(): Promise<{ minutes: number; used: number; perHour: number }> {
  const b = await readJson<Budget>(KEY).catch(() => null);
  const used = b?.month === monthOf() ? b.cuHours : 0;
  const now = new Date();
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const hoursLeft = Math.max(1, (end - now.getTime()) / 3600_000);
  const perHour = Math.max(0, TARGET - SITE_RESERVE - used) / hoursLeft; // 每小時能用的 CU-hours
  const minutes = Math.floor((perHour / CU) * 60 - 5);
  return { minutes: Math.max(4, Math.min(45, minutes)), used, perHour };
}
