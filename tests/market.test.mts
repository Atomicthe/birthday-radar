import assert from "node:assert/strict";
import { test } from "node:test";
import { bookDeals, findItems, groupOfCategory, isAlcohol, itemDeals, itemLine, marketOf, periodText, type MarketBook, type MarketItem } from "../src/lib/market";
import { checkMarkets, cleanEvents, marketBooks, period, pxItem, type MarketState } from "../src/lib/agents/market";

const T = "2026-12-24";
const it = (n: string, x: Partial<MarketItem> = {}): MarketItem => ({ n, k: "off", p: 50, u: "包", c: "snack", ...x });

test("品牌：各種寫法認得出來；全家福鍋物這種餐廳不是超商", () => {
  const cases: [string, string | undefined][] = [["大潤發", "bigpx"], ["全聯福利中心", "pxmart"], ["家樂福超市", "unipro"], ["家樂福", "plaza"], ["興農超市", "fengkang"], ["LOPIA樂比亞", "lopia"], ["唐吉訶德", "donki"], ["Costco 好市多", "costco"], ["7-11", "seven"], ["全家便利商店", "family"], ["全家福鍋物", undefined], ["鼎泰豐", undefined]];
  for (const [n, k] of cases) assert.equal(marketOf(n)?.key, k, n);
});

test("酒類不列；酒醋、料理米酒、黑麥汁不是酒類廣告", () => {
  for (const s of ["台灣啤酒 6 入", "金門高粱", "智利紅酒", "梅酒"]) assert.ok(isAlcohol(s), s);
  for (const s of ["紅酒醋", "啤酒酵母錠", "黑麥汁", "酒精濕紙巾"]) assert.ok(!isAlcohol(s), s);
});

test("官網分類 → 我們的分類：個人清潔用品不是紙品清潔", () => {
  assert.equal(groupOfCategory("個人清潔用品"), "care");
  assert.equal(groupOfCategory("保健營養食品"), "care");
  assert.equal(groupOfCategory("清潔劑"), "home");
  assert.equal(groupOfCategory("冷藏食品"), "chill");
  assert.equal(groupOfCategory("沒看過的分類"), "other");
});

test("活動期間：跨年、民國年、沒寫第二個年份、壞日期", () => {
  assert.deepEqual(period("2026/12/11~01/14"), { from: "2026-12-11", until: "2027-01-14" });
  assert.deepEqual(period("115/12/23~116/2/2"), { from: "2026-12-23", until: "2027-02-02" });
  assert.deepEqual(period("2026-12-23-2027-01-05"), { from: "2026-12-23", until: "2027-01-05" });
  assert.equal(period("2026/13/40~2026/14/1"), null);
  assert.equal(period("即日起"), null);
});

test("全聯商品：買一送一、任 2 包組合價、平均價、會員、台灣時區、酒類和嬰兒奶粉不收", () => {
  const base = { code: "1", name: "義美豆奶", priceRemarks: "每 瓶", price: 40, category: "冷藏食品", startDate: "2026-12-17T16:00:00.000Z", endDate: "2026-12-30T15:59:59.000Z" };
  const a = pxItem({ ...base, promotionTag: "單瓶55元 買一送一,2瓶55元", priceRemarks: "平均一瓶", price: 27.5 }, false)!;
  assert.deepEqual([a.k, a.t, a.p, a.u, a.a, a.from, a.until], ["bogo", "2 瓶 55 元", 28, "瓶", 1, "2026-12-18", "2026-12-30"]);
  const b = pxItem({ ...base, promotionTag: "第二件五折,任2瓶60元" }, true)!;
  assert.deepEqual([b.k, b.t, b.m, b.u], ["second", "任 2 瓶 60 元", 1, "瓶"]);
  assert.equal(pxItem({ ...base, name: "金牌啤酒" }, false), null);
  assert.equal(pxItem({ ...base, name: "嬰兒配方奶粉" }, false), null);
  assert.equal(pxItem({ ...base, price: 0 }, false), null);
  assert.equal(pxItem({ ...base, endDate: undefined }, false), null);
});

test("找商品：鮮奶也找鮮乳、不會跑出牛奶糖；最像的排前面；過期的不列", () => {
  const list = [it("可樂果豌豆酥(57g)"), it("百事可樂(1250ml)", { c: "drink", k: "second" }), it("林鳳營鮮乳", { c: "chill" }), it("森永牛奶糖"), it("過期鮮乳", { c: "chill", e: "2026-12-20" })];
  assert.deepEqual(findItems(list, "鮮奶", T).map((i) => i.n), ["林鳳營鮮乳"]);
  assert.equal(findItems(list, "可樂", T)[0].n, "百事可樂(1250ml)");
  assert.deepEqual(findItems(list, "零食", T).map((i) => i.n), ["可樂果豌豆酥(57g)", "森永牛奶糖"]);
  assert.deepEqual(findItems(list, "  ", T), []);
});

const book: MarketBook = { key: "pxmart", page: "https://www.pxmart.com.tw/x", at: T, from: "2026-12-18", until: "2026-12-30", items: [it("洋芋片", { k: "bogo", t: "2 包 55 元", p: 28, a: 1 }), it("餅乾"), it("會員餅乾", { m: 1 })], events: [{ t: "冬季火鍋季 滿額贈", until: "2026-12-31", url: "https://www.pxmart.com.tw/y" }, { t: "已結束", until: "2026-12-20", url: "https://www.pxmart.com.tw/z" }] };
test("本檔資料變成優惠：依種類、要不要會員分開；檔期過了整份不列", () => {
  const d = bookDeals(book, T);
  assert.deepEqual(d.map((x) => [x.kind, Boolean(x.conditions)]), [["bogo", false], ["off", false], ["off", true], ["free", false]]);
  assert.deepEqual(bookDeals(book, "2026-12-31").map((x) => x.kind), ["free"]);
  assert.equal(new Set(d.map((x) => x.id)).size, d.length);
  assert.equal(itemDeals(book, "洋芋片", T).length, 1);
  assert.equal(itemDeals(book, "洋芋片", "2026-12-31").length, 0);
  assert.equal(itemLine(book.items![0]), "🥔 洋芋片買一送一，2 包 55 元（平均 28 元／包）");
  assert.equal(periodText(book), "12/18–12/30");
});

test("活動：信用卡、抽獎公告、徵才、壽星、酒類不收；同名同期間只留一筆", () => {
  const e = (t: string, until = "2026-12-31") => ({ t, until, url: "https://a.test/" });
  assert.deepEqual(cleanEvents([e("年終特賣"), e("年終特賣"), e("聯名卡刷卡禮"), e("得獎名單"), e("門市徵才"), e("壽星獨享"), e("啤酒節"), e("過期特賣", "2026-12-01")], T).map((x) => x.t), ["年終特賣"]);
});

/** 假的全聯官網：每個分區一頁 */
const px = (n: number) => {
  const next = (props: unknown) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: props } })}</script>`;
  const group = Array.from({ length: n }, (_, i) => ({ code: `c${i}`, name: `商品${i}號`, priceRemarks: "每包", price: 50, category: "零食", promotionTag: "", startDate: "2026-12-17T16:00:00.000Z", endDate: "2026-12-30T15:59:59.000Z" }));
  return async (url: string) => ({ status: 200, finalUrl: url, text: next(/life-will\/[a-z-]+$/.test(url) ? { parentCategories: [{ attributes: { name: "全部" } }] } : { categories: [{ category: "零食", group }] }) });
};
const run = (state: MarketState, today: string, n: number, robots = true) => checkMarkets(state, today, () => 9e9, { get: px(n) as never, robots: async () => robots, render: async () => null, canRender: () => false, gap: 0 });
test("讀官網：讀到才換；突然少一半先留舊的、連兩次才換；太少不採用；不准讀就不讀", async () => {
  const state: MarketState = {};
  await run(state, T, 200);
  assert.equal(state.pxmart!.items!.length, 200);
  assert.equal(marketBooks(state, T).find((b) => b.key === "pxmart")!.items!.length, 200);
  await run(state, "2026-12-27", 80);
  assert.equal(state.pxmart!.items!.length, 200);
  await run(state, "2026-12-28", 80);
  assert.equal(state.pxmart!.items!.length, 80);
  const bad: MarketState = {};
  assert.ok((await run(bad, T, 10)).failed.includes("pxmart"));
  assert.equal(bad.pxmart!.items, undefined);
  const no: MarketState = {};
  assert.ok((await run(no, T, 200, false)).failed.includes("pxmart"));
  // 連不上：同一天再試兩次，第三次還不行才等明天
  assert.equal(no.pxmart!.checkAt, undefined);
  await run(no, T, 200, false);
  await run(no, T, 200, false);
  assert.equal(no.pxmart!.checkAt, T);
  // 檔期過了就不顯示
  assert.equal(marketBooks(state, "2026-12-31").length, 0);
});
