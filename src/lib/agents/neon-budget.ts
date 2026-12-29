import "server-only";
import { awakeMs, readJson, writeJson } from "../store";
import { ROUND_HOURS } from "./pace";

/**
 * Neon 免費額度（每月 100 CU-hours）預算：估計每次執行用了多少，決定下一輪最多能跑多久。
 * 估法：資料庫最小 0.25 CU；從每一次查詢算起，再閒置 5 分鐘才休眠（store.ts 的 awakeMs）。目標用到八成（80 CU-hours），其餘留給網頁讀取。
 * 省法：中間很少存檔（saveEvery），兩次存檔之間資料庫會睡著 → 同樣的額度可以跑久一點，把 AI 額度用在有用的事。
 */
const KEY = "neon-budget";
const CU = 0.25;
const TARGET = Number(process.env.NEON_TARGET_CU_HOURS || 80);
const SITE_RESERVE = 15; // 網頁換新資料、後台等另外用的估計值

type Budget = { month: string; cuHours: number; runs: number };
const monthOf = (d = new Date()) => d.toISOString().slice(0, 7);

let counted = 0; // 這個程序已經記過的部分
/** 記下上次之後資料庫又醒了多久（跑完一輪、安靜時段結束各記一次） */
export async function recordAwake() {
  const total = awakeMs() + 60_000; // 下面這次讀寫多半還在同一段醒著的時間裡，抓寬一點
  const ms = total - counted;
  counted = total;
  const b = ((await readJson<Budget>(KEY)) ?? { month: monthOf(), cuHours: 0, runs: 0 }) as Budget;
  const cur = b.month === monthOf() ? b : { month: monthOf(), cuHours: 0, runs: 0 };
  cur.cuHours += (ms / 3600_000) * CU;
  cur.runs++;
  await writeJson(KEY, cur);
  return cur;
}

/**
 * 這一輪可以讓資料庫醒幾分鐘 → 跑幾分鐘、隔多久存一次檔。
 * 開頭讀一次、結尾存一次約醒 11 分鐘；剩下的每 5.5 分鐘換一次中途存檔（中斷時少做白工）。
 */
export function shape(awake: number): { minutes: number; saveEvery: number } {
  if (awake < 11) return { minutes: Math.max(4, Math.min(20, Math.floor(awake * 2 - 5))), saveEvery: 60 };
  const extra = Math.min(6, Math.floor((awake - 11) / 5.5));
  const minutes = 30;
  return { minutes, saveEvery: Math.max(5, Math.ceil(minutes / (extra + 1))) };
}

/** 這一輪最多跑幾分鐘（4～30）、隔幾分鐘存檔 */
export async function plannedMinutes(): Promise<{ minutes: number; saveEvery: number; used: number; perHour: number }> {
  const b = await readJson<Budget>(KEY).catch(() => null);
  const used = b?.month === monthOf() ? b.cuHours : 0;
  const now = new Date();
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const hoursLeft = Math.max(1, (end - now.getTime()) / 3600_000);
  const perHour = Math.max(0, TARGET - SITE_RESERVE - used) / hoursLeft; // 每小時能用的 CU-hours
  // 安靜時段結束還要再醒一次（約 6 分鐘），先扣掉
  return { ...shape(((perHour * ROUND_HOURS) / CU) * 60 - 6), used, perHour };
}
