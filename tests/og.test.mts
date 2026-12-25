import assert from "node:assert/strict";
import test from "node:test";
import { brandOg, categoryOg, monthOg, ogHash, ogMeta, ogPath } from "../src/lib/og-url";

test("分享縮圖網址：內容變了網址才變，一樣就一樣（CDN 才能一直存著）", () => {
  const o = { brand: "千葉火鍋", category: "hotpot" as const, perks: [{ period: "month" as const, text: "本人餐費5折" }] };
  assert.equal(ogHash(brandOg(o)), ogHash(brandOg({ ...o, perks: [{ ...o.perks[0] }] })));
  assert.notEqual(ogHash(brandOg(o)), ogHash(brandOg({ ...o, perks: [{ ...o.perks[0], text: "本人餐費6折" }] })));
  assert.match(ogPath("brand", "chiba", brandOg(o)), /^\/og\/brand\/chiba\?v=[0-9a-f]{8}$/);
  assert.equal(brandOg(o).sub, "生日當月：本人餐費5折");
});
test("分享縮圖：類別有幾家、月份提醒前一個月（1 月→12 月）；沒有優惠內容也不會壞", () => {
  assert.equal(categoryOg("hotpot", 40).title, "火鍋 40 家");
  assert.equal(categoryOg("hotpot", 0).title, "火鍋");
  assert.match(monthOg(1).sub, /^12 月就要/);
  assert.equal(brandOg({ brand: "甲", category: "bbq", perks: [] }).sub, "燒肉壽星優惠");
  const m = ogMeta("month", "1", monthOg(1), { title: "t", description: "d" });
  assert.deepEqual([m.title, m.images[0].width, m.siteName], ["t", 1200, "壽星雷達"]);
});
