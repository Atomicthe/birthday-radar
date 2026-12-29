import "server-only";
import { readJson, writeJson } from "./store";

/**
 * Vercel 免費方案的 ISR 寫入額度（每月 20 萬次，整個團隊共用，用完所有網站都會暫停）。
 * 每次 revalidateTag("offers") 都會讓全站約 300 頁在有人看時重新產生，所以限制最多每 4 小時一次（agent 一天約 4 輪，每輪結束更新一次）。
 * 時間沒到就記著「還欠一次」：之後的輪次就算沒有新變動，時間到了也會補上，新資料不會卡到隔天。
 */
const KEY = "revalidated-at";
const MIN_GAP_MS = Number(process.env.REVALIDATE_MIN_HOURS || 4) * 3600_000;

export type Gate = { at: string; /** 時間沒到時略過的更新，從什麼時候開始欠的 */ owed?: string };

/** 現在能不能更新；save＝要存回去的紀錄（null＝不用寫） */
export function gateStep(last: Gate | null, now: Date, gap = MIN_GAP_MS): { ok: boolean; save: Gate | null } {
  if (!last || !(now.getTime() - Date.parse(last.at) < gap)) return { ok: true, save: { at: now.toISOString() } };
  return { ok: false, save: last.owed ? null : { ...last, owed: now.toISOString() } };
}
/** 有欠的，而且時間到了 */
export const gateDue = (last: Gate | null, now: Date, gap = MIN_GAP_MS) => Boolean(last?.owed) && now.getTime() - Date.parse(last!.at) >= gap;

export async function mayRevalidate(): Promise<boolean> {
  const { ok, save } = gateStep(await readJson<Gate>(KEY).catch(() => null), new Date());
  if (save) await writeJson(KEY, save);
  return ok;
}
/** 通知網站失敗（網站剛好連不上）：也記著，下一輪再試 */
export async function markOwed(): Promise<void> {
  const last = await readJson<Gate>(KEY).catch(() => null);
  if (last && !last.owed) await writeJson(KEY, { ...last, owed: new Date().toISOString() });
}
/** 每輪結束時問一次：上次略過的列表頁更新，現在可以補了嗎 */
export const listsOwed = async () => gateDue(await readJson<Gate>(KEY).catch(() => null), new Date());
