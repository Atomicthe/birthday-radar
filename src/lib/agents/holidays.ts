import "server-only";
import { UA } from "./sources";
import type { Holidays } from "../festivals";

/**
 * 每年的放假日：政府公布的「辦公日曆表」（data.gov.tw 資料集 14718），用 ruyut/TaiwanCalendar 整理好的 JSON。
 * 人事行政總處的下載主機 robots.txt 不讓一般程式抓，所以不直接去那邊拿。
 * 通常 5～7 月公布下一年：每月檢查一次，還沒有就等下個月；不花 AI。
 */
export type HolidayState = { years: Holidays; at: string };
export const HOLIDAY_KEY = "holidays";
const SOURCE = (year: number) => `https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${year}.json`;

type Row = { date?: unknown; isHoliday?: unknown; description?: unknown };
/** 別人整理的資料：日子不齊、放假天數怪怪的、固定的國定假日對不上，就整份不收 */
export function parseCalendar(rows: unknown, year: number): Record<string, string> | undefined {
  if (!Array.isArray(rows)) return undefined;
  const list = (rows as Row[]).flatMap((r) => (typeof r?.date === "string" && /^\d{8}$/.test(r.date) && r.date.startsWith(String(year)) ? [{ day: `${r.date.slice(0, 4)}-${r.date.slice(4, 6)}-${r.date.slice(6)}`, off: r.isHoliday === true, name: typeof r.description === "string" ? r.description.trim().slice(0, 30) : "" }] : []));
  const days = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400_000;
  if (new Set(list.map((r) => r.day)).size !== days) return undefined;
  const off = list.filter((r) => r.off);
  if (off.length < 100 || off.length > 150) return undefined;
  if (["01-01", "02-28", "04-04", "05-01", "10-10", "12-25"].some((d) => !off.some((r) => r.day === `${year}-${d}`))) return undefined;
  const named = Object.fromEntries(off.filter((r) => r.name).map((r) => [r.day, r.name]));
  const all = Object.values(named).join();
  return ["除夕", "春節", "端午", "中秋"].every((x) => all.includes(x)) ? named : undefined;
}

/** 這個月該不該檢查、還缺哪一年（今年和明年） */
export const missingYear = (known: Holidays, state: HolidayState | null, today: string): number | undefined => {
  if (state?.at.slice(0, 7) === today.slice(0, 7)) return undefined;
  const y = Number(today.slice(0, 4));
  return [y, y + 1].find((x) => !known[x] && !state?.years[x]);
};
export async function fetchCalendar(year: number, get: typeof fetch = fetch): Promise<Record<string, string> | undefined> {
  const r = await get(SOURCE(year), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
  return r.ok ? parseCalendar(await r.json(), year) : undefined; // 404＝還沒公布
}
