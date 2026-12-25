import assert from "node:assert/strict";
import test from "node:test";
import { DRINK_BASE, readDrink, writeDrink, type DrinkF } from "../src/lib/drink-url";

const K = { kinds: ["bogo", "off"], channels: ["store", "app"], whens: ["day"], flavors: ["鮮奶茶", "水果茶"], caps: [25, 100] as [number, number], stops: [1, 3, 5, 10, 0] };
test("手搖條件寫進網址再讀回來一樣；預設的不寫；亂打的不理", () => {
  const f: DrinkF = { kind: "bogo", channel: "app", when: "day", noMember: true, flavors: ["鮮奶茶", "水果茶"], q: " 冬瓜 ", cap: 50, radius: 0, today: false };
  const url = writeDrink(f, "deal=deals&view=menu");
  assert.match(url, /^deal=deals&view=menu&kind=bogo/);
  assert.deepEqual({ ...DRINK_BASE, ...readDrink(url, K) }, { ...f, q: "冬瓜" });
  assert.equal(writeDrink(DRINK_BASE, "b=x&km=5&cap=50"), "b=x");
  assert.deepEqual(readDrink("kind=zz&ch=1&when=x&flavor=咖哩&cap=9999&km=7&any=0", K), {});
  assert.deepEqual(readDrink("km=&cap=", K), {}); // 空的不是「不限」
});
