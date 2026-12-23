// 文章日期：「今天」換成實際日期、活動結束日
import { test } from "node:test";
import assert from "node:assert/strict";
import { absoluteDays, dealEnds, endOf, fixArticleDays, lastEnd } from "../src/lib/article-dates";
import type { Article } from "../src/lib/agents/writer";

const D = "2026-12-22";

test("相對日期換成實際日期，重複跑結果一樣", () => {
  const cases: [string, string][] = [
    ["今天（12/22）星巴克推出買一送一", "12/22 星巴克推出買一送一"],
    ["優惠整理：今天怎麼領、限制", "優惠整理：12/22 怎麼領、限制"],
    ["✨ 今天限定！星巴克", "✨ 12/22 限定！星巴克"],
    ["12/22（今天）買一送一", "12/22 買一送一"],
    ["除了今天的買一送一", "除了 12/22 的買一送一"],
    ["明天開賣", "12/23 開賣"],
    ["今日限定", "12/22 限定"],
    ["今日蜜麻花之家", "今日蜜麻花之家"],
    ["每天 1 杯，到 12/28", "每天 1 杯，到 12/28"],
  ];
  for (const [a, b] of cases) {
    assert.equal(absoluteDays(a, D), b);
    assert.equal(absoluteDays(b, D), b);
  }
  assert.equal(absoluteDays("明天開賣", "2026-12-31"), "1/1 開賣");
});

test("結束日：各種寫法、跨年、沒有結束日", () => {
  assert.equal(endOf("只有 12/22", D), "2026-12-22");
  assert.equal(endOf("到 01/30", D), "2027-01-30");
  assert.equal(endOf("12/24～12/26", D), "2026-12-26");
  assert.equal(endOf("到 2027-01-01", D), "2027-01-01");
  assert.equal(endOf("12 月 28 日止", D), "2026-12-28");
  assert.equal(endOf("12/20", D), "2026-12-20");
  for (const x of ["", "每週二", "12/25 起", "到 13/40", "2/30"]) assert.equal(endOf(x, D), undefined);
});

test("文章：每個優惠的結束日；有一個沒寫就不算全部結束", () => {
  const deal = (name: string, until: string) => ({ name, offer: "半價", until, tags: [], note: "" });
  const a = { slug: "x", kind: "daily", topic: "t", sig: "s", title: "今天買一送一", desc: "", date: D, at: "", cover: { emoji: "☕", kicker: "", headline: "今天買一送一今天買一送一好", sub: "" }, sections: [{ h: "h", p: [], items: ["美式：半價（活動至 2026-12-31，限門市）", "其他說明"] }], brands: [], sources: [] } satisfies Article;
  assert.equal(lastEnd(dealEnds(a)), "2026-12-31");
  const b: Article = { ...a, layout: [{ t: "deals", deals: [deal("甲", "只有 12/22"), deal("乙", "到 1/30")] }] };
  assert.equal(lastEnd(dealEnds(b)), "2027-01-30");
  assert.equal(lastEnd(dealEnds({ ...b, layout: [{ t: "deals", deals: [deal("甲", "只有 12/22"), deal("乙", "")] }] })), undefined);
  assert.equal(lastEnd([]), undefined);
  const f = fixArticleDays(a);
  assert.equal(f.title, "12/22 買一送一");
  assert.ok([...f.cover.headline].length <= 16 && !f.cover.headline.includes("今天"));
});
