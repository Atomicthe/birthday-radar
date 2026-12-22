// 規則的回歸測試：改規則時跑 `npm test`，改 A 壞 B 馬上知道（不連網路、不花 AI）
import { test } from "node:test";
import assert from "node:assert/strict";
import { claimWays, costOf, isZeroBar, periodFromText, reqOf, TIER_RE, type Offer } from "../src/lib/offers";
import { catOf } from "../src/lib/menu";
import { findSame } from "../src/lib/agents/merge";
import { guardOffer } from "../src/lib/agents/guard";
import type { Extracted } from "../src/lib/agents/extract";

const offer = (p: Partial<Offer>): Offer => ({ slug: "x", brand: "測試", category: "hotpot", tags: [], perks: [{ period: "month", text: "送甜點" }], conditions: [], sources: [], lastSeen: "2026-12-01", verifiedAt: null, ...p });

test("門檻：要消費、要會員、要預約", () => {
  const r = reqOf(offer({ conditions: ["需加入LINE官方帳號", "限內用", "需事先訂位"] }))!;
  assert.deepEqual([r.spend, r.member, r.booking], [true, true, true]);
});

test("零門檻：只要出示證件", () => {
  const o = offer({ conditions: ["出示身分證"], perks: [{ period: "day", text: "免費招待霜淇淋" }] });
  assert.equal(isZeroBar(o), true);
  assert.equal(costOf(o), "free");
});

test("條件沒寫的不算零門檻", () => {
  assert.equal(reqOf(offer({})), null);
  assert.equal(isZeroBar(offer({})), false);
});

test("會員等級：金卡、VIP、依等級算；飯店「視房況升等」不算", () => {
  for (const t of ["限紅卡、金卡會員", "優惠依會員等級而定", "限VIP會員", "過去一年累積消費滿 5000 元"]) assert.ok(TIER_RE.test(t), t);
  for (const t of ["視房況升等", "當月壽星", "需加入會員"]) assert.ok(!TIER_RE.test(t), t);
  const r = reqOf(offer({ conditions: ["限金卡會員"] }))!;
  assert.equal(r.tier, true);
  assert.equal(r.member, true);
});

test("期間：前後幾天、當天、當月", () => {
  assert.deepEqual(periodFromText("生日前後7天"), { period: "window", before: 7, after: 7 });
  assert.deepEqual(periodFromText("生日前三天至後七天"), { period: "window", before: 3, after: 7 });
  assert.deepEqual(periodFromText("生日當天"), { period: "day" });
  assert.deepEqual(periodFromText("當月壽星"), { period: "month" });
});

test("怎麼領", () => {
  assert.deepEqual(claimWays(offer({ conditions: ["至APP領取", "出示證件"] })), ["app", "store"]);
});

test("合併品牌：千葉火鍋 ≠ 極千葉火鍋；兩個以上候選不猜", () => {
  const list = [offer({ slug: "a", brand: "極千葉火鍋" }), offer({ slug: "b", brand: "王品牛排" }), offer({ slug: "c", brand: "王品集團" })];
  assert.equal(findSame(list, { brand: "千葉火鍋" }), undefined);
  assert.equal(findSame(list, { brand: "極千葉火鍋" })?.slug, "a");
  assert.equal(findSame(list, { brand: "王品" }), undefined);
});

const ext = (p: Partial<Extracted>): Extracted => ({ brand: "瓦城", aliases: [], slug: "", group: "", category: "thai", tags: [], perks: [], diet: "unknown", conditions: [], advance: [], minSpend: 0, minPeople: 0, maxPeople: 0, serviceFee: 0, room: "unknown", roomMinSpend: "", roomPeople: "", validUntil: "", ended: false, details: [], website: "", cities: [], ...p });

test("查核：數字對不上的優惠丟掉、品牌找不到整筆丟掉", () => {
  const text = "瓦城壽星當月用餐送椰汁西米露，4人同行享9折。";
  const r = guardOffer(ext({ perks: [{ period: "month", text: "4人同行享9折", before: 0, after: 0 }, { period: "month", text: "送 2 份甜點", before: 0, after: 0 }] }), text);
  assert.equal(r.offer?.perks.length, 1);
  assert.equal(guardOffer(ext({ brand: "鼎泰豐", perks: [{ period: "month", text: "送甜點", before: 0, after: 0 }] }), text).offer, undefined);
});

test("查核：信用卡優惠不收", () => {
  const text = "瓦城 持星展信用卡壽星享 8 折";
  assert.equal(guardOffer(ext({ perks: [{ period: "month", text: "持星展信用卡享8折", before: 0, after: 0 }] }), text).offer, undefined);
});

test("手搖分類：飲料名稱裡的甜點字不會被當成點心", () => {
  assert.equal(catOf("布丁奶茶"), "奶茶");
  assert.equal(catOf("抹茶蛋糕"), "點心・輕食");
  assert.equal(catOf("耶加雪菲手沖"), "咖啡");
  assert.equal(catOf("茉莉綠茶"), "純茶");
});
