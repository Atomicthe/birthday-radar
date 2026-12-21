import "server-only";
import { readJson, writeJson } from "./store";

/**
 * Vercel 免費方案的 ISR 寫入額度（每月 20 萬次，整個團隊共用，用完所有網站都會暫停）。
 * 每次 revalidateTag("offers") 都會讓全站約 300 頁在有人看時重新產生，所以限制最多每 6 小時一次。
 */
const KEY = "revalidated-at";
const MIN_GAP_MS = Number(process.env.REVALIDATE_MIN_HOURS || 6) * 3600_000;

export async function mayRevalidate(): Promise<boolean> {
  const last = await readJson<{ at: string }>(KEY).catch(() => null);
  if (last && Date.now() - Date.parse(last.at) < MIN_GAP_MS) return false;
  await writeJson(KEY, { at: new Date().toISOString() });
  return true;
}
