import "server-only";
import { unstable_cache } from "next/cache";
import { trustOf, type Branch, type Offer } from "./offers";
import { SEED_OFFERS } from "./seed";
import { readJson, StorageError } from "./store";

export const OFFERS_KEY = "offers";
export const OFFERS_TAG = "offers";

/**
 * 讀全部優惠。
 * - 資料庫還沒有資料 → 用種子資料（第一次每日流程會把它寫進去）
 * - build 時資料庫連不上 → 用種子資料，讓部署不會失敗
 * - 執行中連不上 → 丟錯：ISR 會保留上一版頁面，不會變成空白
 */
async function loadOffers(): Promise<Offer[]> {
  try {
    const list = await readJson<Offer[]>(OFFERS_KEY);
    return list?.length ? list : SEED_OFFERS;
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") {
      console.warn("[data] build 時資料庫連不上，改用種子資料：", e.message);
      return SEED_OFFERS;
    }
    throw e;
  }
}

// 所有頁面共用同一份快取（每 6 小時最多讀一次資料庫）；每日流程有新資料時用 revalidateTag(…, "max") 讓它在背景更新
export const getOffers = unstable_cache(loadOffers, ["offers-v1"], { revalidate: 21600, tags: [OFFERS_TAG] });

export async function getOffer(slug: string) {
  return (await getOffers()).find((o) => o.slug === slug);
}

/** 列表排序：可信度高、最近有人提到的在前 */
export function sortOffers(list: Offer[]) {
  const stale = (o: Offer) => Number(trustOf(o) === "stale");
  return [...list].sort((a, b) => stale(a) - stale(b) || Number(Boolean(b.verifiedAt)) - Number(Boolean(a.verifiedAt)) || b.sources.length - a.sources.length || b.lastSeen.localeCompare(a.lastSeen));
}

/** 分店（品牌 → 分店清單）；沒有資料就是空的 */
async function loadBranches(): Promise<Record<string, Branch[]>> {
  try {
    return (await readJson<Record<string, Branch[]>>("branches")) ?? {};
  } catch (e) {
    if (e instanceof StorageError && process.env.NEXT_PHASE === "phase-production-build") return {};
    throw e;
  }
}
export const getBranches = unstable_cache(loadBranches, ["branches-v1"], { revalidate: 21600, tags: [OFFERS_TAG] });
