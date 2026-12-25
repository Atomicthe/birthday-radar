import type { Deal } from "./deals";

/**
 * 讀資料時再校正一次期限（不改資料庫）：
 * - 原文沒寫結束日、但條件寫「限平安夜當天」：那天過了就結束，不要再掛 10 天
 * - 開始日比結束日還晚（還沒開始的活動，結束日是用報導日推估的）：從開始日重新推估
 */
const DAYS: [RegExp, string][] = [
  [/平安夜/, "12-24"],
  [/(?:聖誕|耶誕)節?/, "12-25"],
  [/跨年夜|跨年當/, "12-31"],
  [/元旦/, "01-01"],
  [/冬至/, "12-22"],
];
const GUESS = 10;
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** 「限平安夜當天」「聖誕節當日」→ 報導日之後最近的那一天；不是單日活動就回 undefined */
export function onlyDay(text: string, reported: string): string | undefined {
  for (const [re, md] of DAYS) {
    if (!new RegExp(`(?:${re.source})(?:當天|當日|限定一天)`).test(text)) continue;
    const y = Number(reported.slice(0, 4));
    const day = [y, y + 1].map((n) => `${n}-${md}`).find((d) => d >= plus(reported, -2))!;
    return day <= plus(reported, 45) ? day : undefined;
  }
  return undefined;
}

export function fixDates<T extends Pick<Deal, "text" | "conditions" | "from" | "until" | "guess" | "src">>(d: T): T {
  if (d.guess) {
    const day = onlyDay(`${d.text}；${d.conditions ?? ""}`, d.src.date);
    if (day) {
      const one = { ...d, from: day, until: day };
      delete one.guess;
      return one;
    }
  }
  if (d.from && d.until && d.from > d.until) return { ...d, until: plus(d.from, GUESS), guess: true };
  return d;
}
