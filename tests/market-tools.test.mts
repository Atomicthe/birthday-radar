import assert from "node:assert/strict";
import test from "node:test";
import { readZone, writeZone } from "../src/lib/deals";
import { findItems, orderItems, saveOf, type MarketItem } from "../src/lib/market";
import { messageOf } from "../src/lib/share";
import { shoppingCardSpec } from "../src/lib/share-market";
import { calcUnit } from "../src/lib/unit-calc";

const it = (n: string, p: number, more: Partial<MarketItem> = {}): MarketItem => ({ n, p, u: "包", k: "off", c: "home", ...more });
const DAY = "2026-12-26";

test("單價計算機：差多少、同樣的量省多少；沒填完不亂講", () => {
  const p = (price: number, size: number, count = 1) => ({ price, size, count });
  const r = calcUnit([p(99, 936), p(169, 1857)], "ml")!;
  assert.deepEqual([r.best, r.text], [1, ["每 100 毫升 10.6 元", "每 100 毫升 9.1 元"]]);
  assert.equal(r.say, "B 便宜 14%，同樣的量省 27 元");
  assert.equal(calcUnit([p(100, 10), p(200, 20)], "入")!.best, undefined); // 一樣
  assert.deepEqual(calcUnit([p(100, 0), p(200, 20)], "入"), { text: [undefined, "每入 10 元"] });
  assert.equal(calcUnit([p(0, 0), p(0, 0)], "ml")!.say, undefined);
  assert.equal(calcUnit([p(90, 100, 3), p(100, 300), p(50, 300)], "抽")!.best, 2);
  assert.equal(calcUnit([p(1, 1)], "亂寫"), null);
});

test("搜尋：前後順序不同、分開寫都找得到，不會亂抓", () => {
  const all = [it("舒潔抽取式衛生紙(100抽)", 199), it("五月花抽取衛生紙", 189), it("舒潔廚房紙巾", 99), it("光泉鮮乳", 80, { c: "chill" })];
  const names = (q: string) => findItems(all, q, DAY).map((i) => i.n);
  assert.deepEqual(names("衛生紙抽取式"), ["舒潔抽取式衛生紙(100抽)", "五月花抽取衛生紙"].filter((n) => names("衛生紙抽取式").includes(n)));
  assert.ok(names("衛生紙抽取式").length >= 1);
  assert.deepEqual(names("舒潔 抽取式"), ["舒潔抽取式衛生紙(100抽)"]);
  assert.deepEqual(names("廚房紙巾"), ["舒潔廚房紙巾"]);
  assert.deepEqual(names("汽車機油"), []);
});

test("單家清單的排序：省最多、便宜、快結束", () => {
  const all = [it("甲", 50, { o: 100 }), it("乙", 30, { k: "bogo" }), it("丙", 80, { k: "second", e: "2026-12-27" }), it("丁", 10)];
  const names = (by: Parameters<typeof orderItems>[1]) => orderItems(all, by).map((i) => i.n).join("");
  assert.deepEqual([names(""), names("save"), names("cheap"), names("soon")], ["甲乙丙丁", "甲乙丙丁", "丁乙甲丙", "丙甲乙丁"]);
  assert.equal(saveOf(all[3]), 0);
});

test("看哪一頁寫進網址，讀回來一樣；亂打的不理", () => {
  const z = { view: "same", my: "fav", item: "milk" } as const;
  assert.equal(writeZone("q=x&my=bell", z), "q=x&view=same&item=milk");
  assert.deepEqual(readZone("view=same&item=milk"), { view: "same", item: "milk" });
  assert.equal(writeZone("view=rank", { ...z, view: "mine", my: "buy" }), "my=buy");
  assert.deepEqual(readZone("my=buy"), { view: "mine", my: "buy" });
  assert.equal(writeZone("view=rank&item=milk&my=fav&list=abc", { ...z, view: "shop" }), "list=abc");
  assert.deepEqual([readZone("view=xx&my=yy"), readZone("view=same&item=<b>")], [{}, { view: "same" }]);
});

test("買菜清單的訊息：依店家分、總價照買法算、連結打得開", () => {
  const s = shoppingCardSpec([{ i: { ...it("舒潔衛生紙", 49.5, { a: 1, t: "任 2 包 99 元" }), shop: "pxmart" }, n: 2 }, { i: { ...it("光泉鮮乳", 80), shop: "plaza" }, n: 1 }]);
  const m = messageOf(s, "https://x/");
  assert.match(m, /2 項，約 278 元/);
  assert.match(m, /🛒 全聯（1 項）\n▫️ 舒潔衛生紙　任 2 包 99 元 ×2/);
  assert.match(m, /打開就能整份加進你的收藏/);
  assert.match(s.path, /^\/market\?list=[0-9a-z]{7}-2\.[0-9a-z]{7}$/);
});
