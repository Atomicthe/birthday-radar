import assert from "node:assert/strict";
import test from "node:test";
import { fixDates, onlyDay } from "../src/lib/deal-dates";
import type { Deal } from "../src/lib/deals";

type Part = Pick<Deal, "text" | "conditions" | "from" | "until" | "guess" | "src">;

const src = (date: string) => ({ url: "https://a.example/1", title: "t", date, site: "a.example" });

test("只有節日當天的優惠：那天過了就結束，不再多掛 10 天", () => {
  const d = fixDates<Part>({ text: "生甜甜圈買3送1", conditions: "限平安夜當天", until: "2027-01-01", guess: true as const, src: src("2026-12-22") });
  assert.deepEqual([d.from, d.until, "guess" in d], ["2026-12-24", "2026-12-24", false]);
  assert.equal(onlyDay("元旦當天每人送一杯", "2026-12-28"), "2027-01-01", "跨年度");
  assert.equal(onlyDay("聖誕節當日買一送一", "2026-12-26"), "2026-12-25", "隔天才報導的");
});
test("不是單日活動、或原文寫了結束日：不動", () => {
  assert.equal(onlyDay("聖誕雙人餐359元", "2026-12-22"), undefined);
  assert.equal(onlyDay("12月31日跨年夜20時至隔日4時不適用", "2026-12-24"), undefined);
  assert.equal(onlyDay("元旦當天公休", "2026-06-01"), undefined, "隔太久，不是這次的");
  const d = { text: "第2杯10元", conditions: "限平安夜當天", until: "2026-12-26", src: src("2026-12-22") };
  assert.equal(fixDates(d), d);
});
test("開始日比結束日晚：從開始日推估", () => {
  const d = fixDates<Part>({ text: "滿100元送春聯", from: "2027-01-15", until: "2026-12-27", src: src("2026-12-17") });
  assert.deepEqual([d.from, d.until, d.guess], ["2027-01-15", "2027-01-25", true]);
});
