import assert from "node:assert/strict";
import test from "node:test";
import { gateDue, gateStep, type Gate } from "../src/lib/revalidate-gate";

const at = (h: number) => new Date(Date.parse("2026-12-25T06:00:00Z") + h * 3600_000);
const GAP = 6 * 3600_000;

test("列表頁更新：6 小時內略過的會記著，時間到了沒有新變動也會補", () => {
  let g: Gate | null = null;
  const run = (h: number, changed: boolean) => {
    const owed = !changed && gateDue(g, at(h), GAP);
    if (!changed && !owed) return "沒事";
    const r = gateStep(g, at(h), GAP);
    if (r.save) g = r.save;
    return r.ok ? "更新" : "略過";
  };
  // 12/25 實際發生的：14:00 更新過，18:30 起的五輪只有第一輪有新資料 → 以前要等到隔天
  assert.deepEqual([run(0, true), run(4.5, true), run(5.5, false), run(6.5, false), run(7.5, false), run(8.5, false)], ["更新", "略過", "沒事", "更新", "沒事", "沒事"]);
  assert.deepEqual([run(9, true), run(10, true), run(12.4, false), run(12.6, true), run(13, false)], ["略過", "略過", "沒事", "更新", "沒事"]);
});
test("列表頁更新：沒有紀錄、紀錄壞掉都放行；已經記過欠的不重複寫資料庫", () => {
  assert.equal(gateStep(null, at(0), GAP).ok, true);
  assert.equal(gateStep({ at: "壞掉" }, at(0), GAP).ok, true);
  assert.equal(gateStep({ at: at(0).toISOString(), owed: at(1).toISOString() }, at(2), GAP).save, null);
  assert.equal(gateDue(null, at(0), GAP), false);
  assert.equal(gateDue({ at: at(0).toISOString() }, at(9), GAP), false);
});
