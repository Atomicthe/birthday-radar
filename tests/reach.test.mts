import assert from "node:assert/strict";
import { test } from "node:test";
import { activeMedia, countBranches, mediaName } from "../src/lib/reach";

test("網站數：同一家媒體的頻道算一個，壞掉的不算", () => {
  assert.equal(mediaName("ETtoday 旅遊雲"), "ETtoday");
  assert.equal(mediaName("自由時報生活"), "自由時報");
  const built = [{ id: "a", name: "ETtoday 消費" }, { id: "b", name: "ETtoday 旅遊雲" }, { id: "c", name: "食尚玩家" }, { id: "d", name: "中央社" }];
  assert.deepEqual(activeMedia(built, [{ id: "x", name: "輕旅行", fails: 0 }, { id: "y", name: "壞掉的站", fails: 5 }, { id: "z", name: "ettoday" }], { d: { since: "2026-12-20" } }), ["ETtoday", "食尚玩家", "輕旅行"]);
});

test("分店數：同一個品牌出現在兩份資料只算一次", () => {
  assert.equal(countBranches({ a: [1, 2], b: [] }, { a: [1, 2, 3], c: [1] }, null), 3);
});

test("媒體名稱：標語拿掉、只有網址的寫成那一家，同一家只算一個", () => {
  assert.deepEqual(["LIFE 生活網 — 每日新聞、生活、健", ">經濟日報：不僅新聞速度 更有脈絡深度", "首頁 - 輕旅行", "ETtoday星光雲 | ETtoday", "TVBS新聞網 - 最受信任的台灣新聞媒", "travel.udn.com", "city.gvm.com.tw", "聯合新聞網", "Yahoo 新聞", "ET Fashion | ETtoday"].map(mediaName), ["LIFE 生活網", "經濟日報", "輕旅行", "ETtoday", "TVBS", "聯合新聞網", "遠見雜誌", "聯合新聞網", "Yahoo", "ET Fashion"]);
  assert.deepEqual(activeMedia([{ id: "a", name: "聯合新聞網 消費" }], [{ id: "b", name: "travel.udn.com" }, { id: "c", name: "woman.udn.com" }, { id: "d", name: "gvm.com.tw" }]), ["聯合新聞網", "遠見雜誌"]);
});
