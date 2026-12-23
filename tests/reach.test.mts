import assert from "node:assert/strict";
import { test } from "node:test";
import { activeMedia, countBranches, mediaName } from "../src/lib/reach";

test("網站數：同一家媒體的頻道算一個，壞掉的不算", () => {
  assert.equal(mediaName("ETtoday 旅遊雲"), "ETtoday");
  assert.equal(mediaName("自由時報生活"), "自由時報");
  const built = [{ id: "a", name: "ETtoday 消費" }, { id: "b", name: "ETtoday 旅遊雲" }, { id: "c", name: "食尚玩家" }, { id: "d", name: "中央社" }];
  assert.deepEqual(activeMedia(built, [{ id: "x", name: "輕旅行", fails: 0 }, { id: "y", name: "壞掉的站", fails: 5 }, { id: "z", name: "ettoday" }], { d: { since: "2026-12-20" } }), ["ettoday", "食尚玩家", "輕旅行"].map((n) => (n === "ettoday" ? "ettoday" : n)));
});

test("分店數：同一個品牌出現在兩份資料只算一次", () => {
  assert.equal(countBranches({ a: [1, 2], b: [] }, { a: [1, 2, 3], c: [1] }, null), 3);
});
