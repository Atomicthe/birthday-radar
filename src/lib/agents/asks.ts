import "server-only";
import type { Offer } from "../offers";
import type { Ask } from "../store";
import { checkChains, findChainSites, type Chain, type ChainState } from "./chains";
import type { GeminiSession } from "./gemini";
import { normalize } from "./guard";
import { findSame, type Change } from "./merge";
import type { OfficialState } from "./official";

/**
 * 「幫我找這家」：使用者搜尋不到、請網站找的店。
 * ① 是不是店名（決策服務，不花 Gemini）→ ② 找官網並實際打開確認 → ③ 讀官網壽星頁，有寫才新增品牌。
 * ②③ 沿用連鎖品牌 agent 的流程，結果也記在同一份清單，90 天後會自動再看一次。
 * 找不到能確認的資料就回「查不到」，不會自己編。
 */
export type AskDone = Pick<Ask, "key" | "status" | "note" | "slug" | "site">;

const GIVE_UP_DAYS = 2;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400_000;
const keyOf = (s: string) => normalize(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export async function processAsks(
  ai: GeminiSession,
  asks: Ask[],
  offers: Offer[],
  chains: ChainState,
  official: OfficialState,
  today: string,
  timeLeft: () => number,
  canAi: () => boolean,
  steps = { findChainSites, checkChains },
): Promise<{ done: AskDone[]; changes: Change[]; added: string[]; aiFailed: number }> {
  const done: AskDone[] = [];
  const end = (a: Ask, status: Ask["status"], note = "", slug = "", site = "") => done.push({ key: a.key, status, note, slug, site });
  const todo: { a: Ask; c: Chain; k: string }[] = [];
  for (const a of asks) {
    const o = findSame(offers, { brand: a.name });
    if (o) {
      end(a, "found", "", o.slug);
      continue;
    }
    const k = keyOf(a.name);
    let c = chains.items[k] ?? Object.values(chains.items).find((x) => x.aliases?.some((n) => keyOf(n) === k));
    if (!c) {
      const score = await ai.yes(`「${a.name}」`, "這是一家店或一個品牌的名字嗎（餐廳、飲料、甜點、飯店、樂園、商店等）？人名、罵人的話、廣告、亂打的字、只有類別（例如「火鍋」「好吃的餐廳」）都不算。");
      if (score === null) {
        // 判斷服務暫時不能用：下一輪再看；兩天都這樣就老實說，不要讓人一直等
        if (days(a.day, today) >= GIVE_UP_DAYS) end(a, "none", "這兩天系統忙不過來，沒查成");
        continue;
      }
      if (score < 0.5) {
        end(a, "bad", "看起來不是店名");
        continue;
      }
      c = chains.items[k] = { name: a.name, count: 0, from: "ask" };
    }
    // 有人在等：排最前面；之前被分成「不是吃的」也照樣查（藥妝、樂園也有壽星優惠）
    c.food = true;
    c.boost = Math.max(c.boost ?? 0, 100);
    todo.push({ a, c, k });
  }
  if (!todo.length) return { done, changes: [], added: [], aiFailed: 0 };

  const sub: ChainState = { items: Object.fromEntries(todo.map(({ c, k }) => [k, c])), sites: chains.sites };
  await steps.findChainSites(ai, sub, today, timeLeft, canAi());
  const r = await steps.checkChains(ai, offers, sub, official, today, timeLeft, todo.length, canAi);

  for (const { a, c } of todo) {
    const old = days(a.day, today) >= GIVE_UP_DAYS;
    if (c.result === "offer" && c.slug) end(a, "found", "", c.slug, c.site);
    else if (c.result === "none") end(a, "none", "官網目前沒有寫壽星優惠", "", c.site);
    else if (c.result === "nosite" || (old && !c.site)) end(a, "none", "找不到能確認的官網");
    else if (old) end(a, "none", "官網現在打不開或讀不到", "", c.site);
    // 其他：這一輪還沒查完，下一輪繼續
  }
  return { done, changes: r.changes, added: r.added, aiFailed: r.aiFailed };
}
