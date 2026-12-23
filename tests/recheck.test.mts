// 舊資料補查：錯的期限拿掉、對的留著、判斷服務掛掉不算查過；有丟過東西的文章重讀一次
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { recheckUntil, requeueDropped } from "../src/lib/agents/recheck";
import { untilQuestion } from "../src/lib/agents/review";
import type { Offer } from "../src/lib/offers";

const realFetch = globalThis.fetch;
let fetched: string[] = [];
const ARTICLE = `<html><body><article>${"千葉火鍋壽星本人5折起。黑卡申辦期間：2027年1月1日至2月28日。小明鍋物生日送肉盤，即日起至12月31日。".repeat(30)}</article></body></html>`;
before(() => {
  globalThis.fetch = (async (u: string | URL) => {
    if (String(u).endsWith("/robots.txt")) return new Response("", { status: 404 });
    fetched.push(String(u));
    return new Response(ARTICLE, { status: 200, headers: { "content-type": "text/html" } });
  }) as never;
});
after(() => {
  globalThis.fetch = realFetch;
});

const offer = (brand: string, validUntil: string | undefined, more: Partial<Offer> = {}): Offer => ({
  slug: brand,
  brand,
  category: "hotpot",
  tags: [],
  perks: [{ period: "month", text: "送肉盤" }],
  conditions: [],
  sources: [{ title: "媒體〈x〉", url: "https://news.test/a/1", date: "2026-12-16", type: "media" }],
  lastSeen: "2026-12-16",
  verifiedAt: null,
  validUntil,
  ...more,
});
const ai = (score: (q: string) => number | null) => {
  const asked: string[] = [];
  return {
    asked,
    decide: async (_: string, q: Record<string, { instructions: string }>) => {
      asked.push(q.u.instructions);
      const v = score(q.u.instructions);
      return v === null ? null : { u: { noul: v } };
    },
  };
};

test("期限補查：錯的拿掉、對的留著，同一篇只抓一次；官網查證的和沒期限的不問", async () => {
  fetched = [];
  const list = [offer("千葉火鍋", "2027-02-28"), offer("小明鍋物", "2026-12-31"), offer("官網鍋", "2026-12-31", { verifiedAt: "2026-12-20" }), offer("沒期限鍋", undefined), offer("找不到日期鍋", "2026-10-10")];
  const a = ai((q) => (q.includes("千葉") ? 0.04 : 0.98));
  const r = await recheckUntil(a as never, list, () => 9e9);
  assert.deepEqual(r.removed.map((o) => o.brand), ["千葉火鍋"]);
  assert.deepEqual(list.map((o) => o.validUntil), [undefined, "2026-12-31", "2026-12-31", undefined, "2026-10-10"]);
  assert.equal(a.asked.length, 2, "原文沒有那個日期就不問，也不亂動");
  assert.equal(fetched.length, 1);
  assert.equal((await recheckUntil(a as never, list, () => 9e9)).checked, 0, "每家只查一次");
});

test("期限補查：判斷服務不能用就停下來，下一輪再查；一輪有上限", async () => {
  const list = [offer("甲", "2026-12-31"), offer("乙", "2026-12-31"), offer("丙", "2026-12-31")];
  await recheckUntil(ai(() => null) as never, list, () => 9e9);
  assert.ok(list.every((o) => !o.untilV && o.validUntil));
  assert.equal((await recheckUntil(ai(() => 1) as never, list, () => 9e9, 2)).checked, 2);
  assert.equal((await recheckUntil(ai(() => 1) as never, list, () => 9e9, 2)).checked, 1);
});

test("期限的問法要帶優惠內容和月日", () => {
  assert.match(untilQuestion("福勝亭", [{ text: "送脆薯" }], "2026-12-06"), /福勝亭.*送脆薯.*12 月 6 日/);
});

test("重讀：只挑「找到的比收錄的多」的文章，列表頁和已在清單的不排", () => {
  const seen = {
    "https://www.storm.mg/lifestyle/1": { at: "2026-12-21", result: "收錄 32／AI 找到 43" },
    "https://x.test/2": { at: "2026-12-21", result: "收錄 1／AI 找到 1，延伸 2 篇" },
    "https://x.test/3": { at: "2026-12-21", result: "略過：文章太舊" },
    "https://www.storm.mg/keyword/%E7%94%9F": { at: "2026-12-21", result: "收錄 0／AI 找到 2" },
    "https://x.test/4": { at: "2026-12-21", result: "收錄 0／AI 找到 1" },
  };
  const skipped = { "https://x.test/5": { at: "2026-12-21", result: "略過：判斷不是壽星優惠文章（0.05）" } };
  assert.equal(requeueDropped(skipped, [], "2026-12-23"), 1);
  const queue = [{ url: "https://x.test/4", title: "", source: "x", addedAt: "2026-12-23" }];
  assert.equal(requeueDropped(seen, queue, "2026-12-23"), 1);
  assert.deepEqual([queue[1].url, queue[1].source], ["https://www.storm.mg/lifestyle/1", "風傳媒"]);
  assert.ok(!("https://www.storm.mg/lifestyle/1" in seen), "要從已讀拿掉才會真的重讀");
});
