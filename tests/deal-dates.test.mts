import assert from "node:assert/strict";
import test from "node:test";
import { fixDates, newsDays, onlyDay } from "../src/lib/deal-dates";
import { dealFact } from "../src/lib/agents/writer";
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

test("新聞寫的「今（22）日」換成日期，隔幾天才讀到也不會當成沒寫期限", () => {
  assert.equal(newsDays("星巴克今（22）日推出買一送一", "2026-12-27"), "星巴克 12/22 推出買一送一");
  assert.equal(newsDays("今天（28日）最後一天", "2026-12-28"), " 12/28 最後一天");
  assert.equal(newsDays("明（1）日開賣", "2026-12-31"), " 1/1 開賣", "跨年");
  assert.equal(newsDays("昨(30)日開跑", "2027-01-01"), " 12/30 開跑");
  assert.equal(newsDays("今年（2026）最後一波、星期四（24日）平安夜", "2026-12-22"), "今年（2026）最後一波、星期四（24日）平安夜");
});

test("推測的期限不能當成真的交給寫文章的 AI", () => {
  const d = { id: "x", brand: "星巴克", key: "星巴克", text: "大杯以上買一送一", kind: "bogo", until: "2027-01-06", channel: "store", src: src("2026-12-27"), at: "2026-12-28" } as const;
  assert.equal(dealFact({ ...d }).結束, "2027-01-06");
  assert.doesNotMatch(JSON.stringify(dealFact({ ...d, guess: true })), /2027-01-06/);
});

test("人工查過早就結束的：不再掛著", () => {
  const from = { ...src("2026-12-27"), url: "https://news.tvbs.com.tw/travel/4071087" };
  assert.equal(fixDates<Part>({ text: "大杯以上同品項飲品買一送一", until: "2027-01-06", guess: true, src: from }).until, "2026-12-24");
  assert.equal(fixDates<Part>({ text: "別的優惠", until: "2027-01-10", src: from }).until, "2027-01-10", "原文有寫期限的不動");
});
