import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { AUTO_RADIUS, EMPTY_DEAL, radiusOf } from "../src/lib/deals";
import { buildCtx } from "../src/lib/filter";
import { CITIES, parseAddress } from "../src/lib/geo";
import { marketByKey, MARKETS } from "../src/lib/market";
import type { Offer } from "../src/lib/offers";
import { areaRows, storeRows, tileOf, tilesNear, type Store, type StoreAreas, type StoreIndex } from "../src/lib/stores";

const read = <T,>(f: string) => JSON.parse(fs.readFileSync(new URL(`../public/stores/${f}.json`, import.meta.url), "utf8")) as T;
const ix = read<StoreIndex>("index");

test("超市、超商的距離預設不限，其他 5 公里；自己拉過就照拉的", () => {
  assert.equal(radiusOf(EMPTY_DEAL), 5);
  assert.equal(radiusOf({ ...EMPTY_DEAL, cats: ["hotpot"] }), 5);
  assert.equal(radiusOf({ ...EMPTY_DEAL, cats: ["market"] }), 0);
  assert.equal(radiusOf({ ...EMPTY_DEAL, cats: ["store"] }), 0);
  assert.equal(radiusOf({ cats: ["market"], radius: 3 }), 3);
  assert.equal(radiusOf({ cats: [], radius: 0 }), 0);
  assert.notEqual(AUTO_RADIUS, 0);
});

test("附近九格一定涵蓋方圓 9 公里", () => {
  for (const [la, lo] of [[25.0999, 121.5001], [22.0, 120.7], [24.45, 118.3]]) {
    const near = new Set(tilesNear(la, lo));
    assert.equal(near.size, 9);
    // 0.08 度約 8～9 公里
    for (const [a, o] of [[0.08, 0], [-0.08, 0], [0, 0.08], [0, -0.08], [0.08, 0.08]]) assert.ok(near.has(tileOf(la + a, lo + o)), `${la},${lo} ${a},${o}`);
  }
});

test("分店檔：每一家都認得、座標在台灣、放在對的格子、沒有重複", () => {
  const seen = new Map<string, number>();
  const check = (key: string, list: Store[], tile?: string) => {
    assert.ok(marketByKey(key), key);
    seen.set(key, (seen.get(key) ?? 0) + list.length);
    const at = new Set<string>();
    for (const [name, addr, lat, lon] of list) {
      assert.ok(lat > 21.8 && lat < 26.5 && lon > 118.1 && lon < 122.2, `${key} ${name} ${lat},${lon}`);
      assert.ok(name.length <= 16 && addr.length <= 40, `${name} ${addr}`);
      if (tile) assert.equal(tileOf(lat, lon), tile);
      at.add(`${lat},${lon}`);
    }
    // 同一棟樓登記兩家的很少；大量同座標代表合併壞了
    assert.ok(list.length < 20 || at.size > list.length * 0.97, `${key} 重複太多 ${at.size}/${list.length}`);
  };
  for (const [k, list] of Object.entries(ix.few)) check(k, list);
  for (const t of ix.tiles) for (const [k, list] of Object.entries(read<Record<string, Store[]>>(t))) {
    assert.ok(ix.many.includes(k));
    check(k, list, t);
  }
  assert.equal(fs.readdirSync(new URL("../public/stores/", import.meta.url)).length, ix.tiles.length + 2);
  for (const [k, min] of [["seven", 7000], ["family", 4000], ["hilife", 1500], ["okmart", 500], ["pxmart", 1200], ["simplemart", 450]] as const) assert.ok(seen.get(k)! >= min, `${k} 只有 ${seen.get(k)}`);
  assert.deepEqual(MARKETS.filter((m) => !seen.has(m.key)).map((m) => m.name), []);
});

test("只選縣市：每一區的間數都有，縣市名稱對得上", () => {
  const areas = read<StoreAreas>("areas");
  const names = new Set(CITIES.map((c) => c.name));
  for (const c of Object.values(areas)) for (const city of Object.keys(c)) assert.ok(names.has(city), city);
  assert.ok(Object.values(areas.seven).length === 22, "22 縣市都有 7-ELEVEN");
  const rows = areaRows(areas, "臺中市");
  const ctx = buildCtx([{ slug: "seven" }, { slug: "lopia" }] as unknown as Offer[], rows, { pos: null, area: { city: "臺中市", district: "西屯區" } }, false, new Set(["seven", "lopia"]));
  assert.ok(ctx.area.get("seven")!.n > 50);
});

test("分店資料完整的連鎖，附近沒有就是沒有，不算「位置未收錄」", () => {
  const rows = storeRows({ seven: [["北捷門市", "中正區許昌街17號", 25.0462, 121.5165]] });
  assert.deepEqual(rows[0].slice(0, 4), ["seven", "北捷門市", "", "中正區"]);
  const offers = [{ slug: "seven" }, { slug: "costco" }, { slug: "mystery" }] as unknown as Offer[];
  const w = { pos: { lat: 25.0478, lon: 121.517 }, area: null };
  assert.deepEqual([...buildCtx(offers, rows, w).unknown!], ["costco", "mystery"]);
  const ctx = buildCtx(offers, rows, w, false, new Set(["seven", "costco"]));
  assert.deepEqual([...ctx.unknown!], ["mystery"]);
  assert.ok(ctx.dist.get("seven")! < 300);
});

test("高雄路竹區認得出來（名字裡有「路」）", () => {
  assert.deepEqual(parseAddress("高雄市路竹區中山南路221號"), { city: "高雄市", district: "路竹區" });
  assert.deepEqual(parseAddress("高雄市三民區建國路1號"), { city: "高雄市", district: "三民區" });
});
