import assert from "node:assert/strict";
import test from "node:test";
import { coverLines, coverText, fullDesc, widthOf } from "../src/lib/cover";

test("封面兩行：照標點和詞斷開，不會出現半個字", () => {
  assert.deepEqual(coverLines("7-ELEVEN新品！GODIVA開心果飲、草莓季開跑"), ["7-ELEVEN新品！", "GODIVA開心果飲"]);
  assert.deepEqual(coverLines("7-ELEVEN優惠！買一送一與全新和牛火鍋登場"), ["7-ELEVEN優惠！", "買一送一"]);
  assert.deepEqual(coverLines("1月壽星必看！月底前先加入會員領券，千葉5折、王品9折"), ["1月壽星必看！", "月底前先加入會員領券"]);
  assert.deepEqual(coverLines("買 2 送 2 只有一天"), ["買 2 送 2", "只有一天"]);
  assert.deepEqual(coverLines("短標題"), ["短標題"]);
  assert.deepEqual(coverLines(""), []);
  const two = coverLines("星巴克買一送一優惠整理");
  assert.equal(two.join(""), "星巴克買一送一優惠整理");
  assert.ok(two.every((l) => widthOf(l) <= 8) && two.some((l) => l.includes("買一送一")));
  for (const t of ["全台超過三十家餐廳從一月一號開始推出壽星當月免費招待活動一次看懂", "McDonald's BIG BREAKFAST DELUXE COMBO", "！！！", "12/26必喝必吃：路易莎、CoCo、85度C、迷客夏、五桐號"]) assert.ok(coverLines(t).length <= 2 && coverLines(t).every((l) => widthOf(l) <= 11.6), t);
});
test("封面：標語只是標題切一半時改用標題；摘要太短接上重點", () => {
  assert.equal(coverText("7-ELEVEN新品！G", "7-ELEVEN新品！GODIVA開心果飲"), "7-ELEVEN新品！GODIVA開心果飲");
  assert.equal(coverText("買 2 送 2 只有一天", "7-ELEVEN 聖誕優惠"), "買 2 送 2 只有一天");
  assert.equal(fullDesc("7-ELEVEN 推出新品", ["☕️ 12/25 咖啡買2送2"]), "7-ELEVEN 推出新品：12/25 咖啡買2送2");
  assert.equal(fullDesc("1 月壽星注意！", ["🎂 1月壽星必看！月底前先入會"], "x"), "1 月壽星注意：1月壽星必看！月底前先入會");
  assert.equal(fullDesc("1 月壽星注意！", ["🎂 1月壽星必看！月底前先入會"], "1月壽星必看！月底前先加入會員領券"), "1 月壽星注意！");
  const long = "冠軍美式、拿鐵 12/25 買 2 送 2；一般門市到 12/27";
  assert.equal(fullDesc(long, ["☕ 別的"]), long);
  assert.equal(fullDesc("短", []), "短");
});
