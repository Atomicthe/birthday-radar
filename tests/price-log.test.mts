import assert from "node:assert/strict";
import test from "node:test";
import { addPrices, withHistory, type PriceLog } from "../src/lib/agents/price-log";
import { priceTrouble } from "../src/lib/agents/prices";
import type { MarketItem } from "../src/lib/market";

const it = (p: number, more: Partial<MarketItem> = {}): MarketItem => ({ n: "舒潔衛生紙", p, u: "包", k: "off", c: "home", id: "1", ...more });
const see = (days: [string, number][]) => {
  const log: PriceLog = { from: days[0][0], rows: {} };
  for (const [d, p] of days) addPrices(log, [it(p)], d);
  return log;
};
const at = (log: PriceLog, d: string, p: number, more: Partial<MarketItem> = {}) => {
  const { w, b } = withHistory([it(p, more)], log, d)[0];
  return [w, b];
};

test("價格記錄：比上次便宜、記錄滿 21 天才說最低", () => {
  const log = see([["2026-12-26", 199], ["2026-12-29", 199], ["2027-01-05", 179]]);
  assert.deepEqual(at(log, "2027-01-05", 179), [199, undefined]); // 才記 10 天，不敢說最低
  assert.deepEqual(at(log, "2027-01-20", 179), [199, 1]);
  addPrices(log, [it(209)], "2027-01-21");
  assert.deepEqual(at(log, "2027-01-21", 209), [179, undefined]); // 漲價：寫得出上次，不是最低
  assert.deepEqual(at(log, "2027-01-22", 169), [209, 1]); // 今天剛變、還沒記到的也算得出來
});
test("價格記錄：一直沒變的不寫；太久以前的、單位換了的不比；很久沒看到的清掉", () => {
  const flat = see([["2026-12-26", 99], ["2027-02-01", 99]]);
  assert.deepEqual(at(flat, "2027-02-01", 99), [undefined, undefined]);
  const old = see([["2026-12-26", 120], ["2027-01-10", 99]]);
  assert.deepEqual(at(old, "2027-04-01", 99), [undefined, 1]); // 最低還是最低，但 80 天前的價錢不拿來比
  assert.deepEqual(at(old, "2027-01-12", 99, { u: "組" }), [undefined, undefined]);
  addPrices(old, [it(5, { id: "2" })], "2027-10-01");
  assert.deepEqual(Object.keys(old.rows), ["p:2|包"]);
  assert.deepEqual(at({ from: "", rows: {} }, "2027-01-01", 9), [undefined, undefined]);
  assert.deepEqual(withHistory([it(9)], null, "2027-01-01"), [it(9)]);
});
test("價格讀不到：檔期過 2 天、超過 6 天沒讀成功才通知", () => {
  const st = (until: string, at: string) => ({ pxmart: { until }, plaza: { cats: { dairy: { at }, meat: { at: "2026-12-30" } } } });
  assert.deepEqual(priceTrouble(st("2026-12-30", "2026-12-28"), "2027-01-01"), []);
  assert.deepEqual(priceTrouble(st("2026-12-30", "2026-12-30"), "2027-01-02").map((x) => x.id), ["pxmart"]);
  assert.deepEqual(priceTrouble(st("2027-01-12", "2026-12-25"), "2027-01-01").map((x) => x.id), ["plaza"]);
  assert.deepEqual(priceTrouble({}, "2027-01-01"), []);
});
