import assert from "node:assert/strict";
import test from "node:test";
import { showConditions } from "../src/lib/conditions";

test("條件：等於沒說的不列，太短的補成看得懂的話，同一件事只寫一次", () => {
  assert.deepEqual(showConditions(["壽星", "當月壽星", "當日壽星", "當月或當日壽星", "當日生日壽星", "生日當月", "生日當月/當天"]), []);
  assert.deepEqual(showConditions(["會員", "內用"]), ["限會員", "限內用"]);
  assert.deepEqual(showConditions(["iEAT會員", "漢來美食會員", "LINE會員"]), ["限 iEAT 會員", "限漢來美食會員", "限 LINE 會員"]);
  assert.deepEqual(showConditions(["需出示證件", "出示有效證件", "出示證件"]), ["需出示證件"]);
});
test("條件：有內容的一個字都不改", () => {
  const keep = ["限10月份壽星", "限壽星本人", "壽星本人須入住", "生日當天用餐", "加入會員", "需為會員", "限會員", "4人同行", "限1月1日生日", "需申辦黑卡會員", "無低消", "需出示身分證"];
  assert.deepEqual(showConditions(keep), keep);
});
