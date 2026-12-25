import type { MarketItem } from "../market";
import { itemKey } from "../my-items";
import { readJson, writeMany } from "../store";
import { marketBooks, type MarketState } from "./market";
import { loadPlaza } from "./prices";

/**
 * 價格記錄：每天把超市看到的價錢跟之前比一次，才說得出「比上次便宜」「記錄以來最低」。
 * 固定規則、不用 AI；一天只做一次。資料：kv "price-log"
 */
export const LOG_KEY = "price-log";
/** 最低價、最低那天、現在價、現在價從哪天開始、上一個價錢、上一個價錢最後看到那天、第一次看到、最後看到（日期是 2026-01-01 起第幾天） */
type Row = [low: number, lowDay: number, now: number, since: number, prev: number, prevDay: number, first: number, seen: number];
export type PriceLog = { from: string; rows: Record<string, Row> };

const DAY0 = Date.parse("2026-01-01");
const dayNo = (d: string) => Math.round((Date.parse(d) - DAY0) / 86400_000);
/** 這麼久沒再看到的就不留了 */
const KEEP = 240;
/** 記錄滿這麼多天，才敢說「最低」 */
const SURE = 21;
/** 上一個價錢太久以前的就不拿來比 */
const RECENT = 60;
/** 單位換了（瓶 → 組）就不是同一個價錢 */
const keyOf = (i: MarketItem) => `${itemKey(i)}|${i.u}`;

export function addPrices(log: PriceLog, items: MarketItem[], today: string): number {
  const d = dayNo(today);
  let changed = 0;
  for (const i of items) {
    if (!(i.p > 0)) continue;
    const k = keyOf(i);
    const r = log.rows[k];
    if (!r) {
      log.rows[k] = [i.p, d, i.p, d, 0, 0, d, d];
      continue;
    }
    if (i.p !== r[2]) {
      [r[4], r[5]] = [r[2], r[7]];
      [r[2], r[3]] = [i.p, d];
      changed += 1;
    }
    if (i.p < r[0]) [r[0], r[1]] = [i.p, d];
    r[7] = d;
  }
  for (const [k, r] of Object.entries(log.rows)) if (d - r[7] > KEEP) delete log.rows[k];
  return changed;
}

/** 給頁面：was＝上次看到的價錢（跟現在不同才有）、low＝記錄以來最低 */
export function withHistory<T extends MarketItem>(items: T[], log: PriceLog | null, today: string): T[] {
  if (!log) return items;
  const d = dayNo(today);
  return items.map((i) => {
    const r = log.rows[keyOf(i)];
    if (!r) return i;
    // 記錄是一天一次，剛剛才變的價錢記錄裡還沒有
    const [prev, prevDay] = r[2] !== i.p ? [r[2], r[7]] : [r[4], r[5]];
    const was = prev && prev !== i.p && d - prevDay <= RECENT ? prev : undefined;
    const low = d - r[6] >= SURE && i.p <= r[0] && prev > i.p;
    return was || low ? { ...i, ...(was && { w: was }), ...(low && { b: 1 as const }) } : i;
  });
}

/** 今天還沒記就記一次；回傳有幾項變價（null＝今天記過了，或還沒有資料） */
export async function logPrices(state: MarketState, today: string): Promise<number | null> {
  if (!state.plaza || state.plaza.logAt === today) return null;
  const plaza = await loadPlaza(state, today);
  const items = marketBooks(state, today, plaza).flatMap((b) => b.items ?? []);
  if (!items.length) return null;
  const log = (await readJson<PriceLog>(LOG_KEY)) ?? { from: today, rows: {} };
  const n = addPrices(log, items, today);
  await writeMany([{ key: LOG_KEY, text: JSON.stringify(log) }]);
  state.plaza.logAt = today;
  return n;
}
