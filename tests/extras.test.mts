import assert from "node:assert/strict";
import test from "node:test";
import { mergeBackup, readBackup, describeBackup, makeBackup } from "../src/lib/backup";
import { addWords, MAX_EXTRA, packWords, parseExtras, splitWords } from "../src/lib/extras-list";
import { shoppingCardSpec } from "../src/lib/share-market";

test("自己加的：一次打好幾樣、重複的不加、買過的再加一次＝又要買", () => {
  assert.deepEqual(splitWords("蔥、蛋，垃圾袋\n蔥 , 三星  蔥;;"), ["蔥", "蛋", "垃圾袋", "三星 蔥"]);
  assert.deepEqual(splitWords("  "), []);
  assert.deepEqual(splitWords("<b>蔥</b> https://a.example/x"), ["b蔥/b"]);
  const a = addWords([{ t: "蔥", got: 1 }, { t: "蛋" }], "蔥、蛋、薑");
  assert.deepEqual(a.list, [{ t: "蔥" }, { t: "蛋" }, { t: "薑" }]);
  assert.deepEqual(a.added, ["薑", "蔥"]);
  assert.equal(addWords([], Array.from({ length: 99 }, (_, i) => `東西${i}`).join("、")).list.length, MAX_EXTRA);
});
test("自己加的：存壞掉的不會讓頁面壞掉", () => {
  for (const x of [null, "", "{", "{}", "5", '[1,null,{"t":5}]']) assert.deepEqual(parseExtras(x), []);
  assert.deepEqual(parseExtras('[{"t":"蔥","got":true},{"t":"蔥"},{"t":"蛋","x":1}]'), [{ t: "蔥", got: 1 }, { t: "蛋" }]);
});
test("分享：自己加的寫在文字裡，也放進網址；網址不會太長", () => {
  const s = shoppingCardSpec([], ["蔥", "垃圾袋"]);
  assert.match(s.message!.join("\n"), /買菜清單｜2 項\n\n✏️ 其他（2 項）\n▫️ 蔥、垃圾袋/);
  assert.equal(new URLSearchParams(s.path!.split("?")[1]).get("more"), "蔥、垃圾袋");
  assert.ok(packWords(Array.from({ length: 40 }, (_, i) => `很長很長很長的東西名稱${i}`)).length < 1600);
});
test("換手機：自己加的也帶過去，兩邊合起來", () => {
  const get = (o: Record<string, string>) => (k: string) => o[k] ?? null;
  const b = readBackup(JSON.stringify(makeBackup(get({ "br:extra": '[{"t":"蔥"},{"t":"蛋","got":1}]' }), "2026-12-26")))!;
  assert.equal(describeBackup(b), "自己加的 2 項");
  assert.deepEqual(JSON.parse(mergeBackup(get({ "br:extra": '[{"t":"蛋"}]' }), b)["br:extra"]), [{ t: "蛋" }, { t: "蔥" }]);
});
