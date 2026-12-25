import assert from "node:assert/strict";
import test from "node:test";
import { describeBackup, makeBackup, mergeBackup, readBackup } from "../src/lib/backup";

const saved = (k: string) => ({ k, shop: "pxmart", n: k, u: "包", c: "home", p: 10, on: "2026-12-26", fav: 1 });
const store = (o: Record<string, unknown>) => {
  const m = new Map(Object.entries(o).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return (k: string) => m.get(k) ?? null;
};
test("換手機：備份再讀回來一樣，兩邊的清單加在一起，不帶定位", () => {
  const old = store({ "br:birthday": { m: 1, d: 19 }, "br:members": ["a", "b"], "br:items": [saved("x:1"), saved("x:2")], "br:pos": { lat: 25, lon: 121 }, "br:area": { city: "臺中市", district: "西屯區" }, "br:plan-dates": { a: "2027-01-19" } });
  const b = readBackup(JSON.stringify(makeBackup(old, "2026-12-26")))!;
  assert.ok(!("br:pos" in b.data));
  assert.equal(describeBackup(b), "生日、我的會員 2 家、超市收藏・追蹤 2 項");
  const now = store({ "br:birthday": { m: 5, d: 5 }, "br:members": ["b", "c"], "br:items": [{ ...saved("x:2"), p: 99 }, saved("x:3")] });
  const r = mergeBackup(now, b);
  assert.deepEqual(JSON.parse(r["br:birthday"]), { m: 1, d: 19 });
  assert.deepEqual(JSON.parse(r["br:members"]), ["b", "c", "a"]);
  assert.deepEqual(JSON.parse(r["br:items"]).map((x: { k: string; p: number }) => [x.k, x.p]), [["x:2", 99], ["x:3", 10], ["x:1", 10]]); // 這台原本的不蓋掉
  assert.deepEqual(JSON.parse(r["br:area"]), { city: "臺中市", district: "西屯區" });
});
test("換手機：別的檔案、被改過的檔案不會把這台弄壞", () => {
  for (const x of ["", "[]", "{}", "null", '{"app":"other","data":{}}', "x".repeat(600_000)]) assert.equal(readBackup(x), null);
  const b = readBackup(JSON.stringify({ app: "birthday-radar", v: 9, data: { "br:birthday": '{"m":13,"d":99}', "br:members": '{"a":1}', "br:items": "壞掉", "br:evil": "1", "br:theme": 5, "br:plan-dates": '{"a":"<b>","b":"2027-01-01"}' } }))!;
  assert.deepEqual(mergeBackup(() => null, b), { "br:plan-dates": '{"b":"2027-01-01"}' });
});
