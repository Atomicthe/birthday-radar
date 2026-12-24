import assert from "node:assert/strict";
import { test } from "node:test";
import pack from "../src/data/backfill/branches.json";
import { withPack } from "../src/lib/branch-pack";
import { CITIES } from "../src/lib/geo";
import { marketByKey } from "../src/lib/market";
import type { Branch } from "../src/lib/offers";

const b = (x: Partial<Branch>): Branch => ({ slug: "starbucks", name: "店", address: "", city: "臺北市", district: "大安區", precision: "none", source: "", at: "2026-12-25", ...x });

test("分店資料包：每一間的縣市、座標都合理，沒有重複，超市超商不在裡面", () => {
  const names = new Set(CITIES.map((c) => c.name));
  for (const side of [pack.main, pack.deal] as unknown as Record<string, [string, string, string, string, number, number, string][]>[])
    for (const [k, rows] of Object.entries(side)) {
      assert.ok(rows.length && !marketByKey(k), k);
      assert.equal(new Set(rows.map((r) => r[6])).size, rows.length, `${k} 重複`);
      for (const [name, addr, city, dist, lat, lon, id] of rows) {
        assert.ok(name && names.has(city) && addr.startsWith(city + dist), `${k} ${name} ${addr}`);
        assert.ok(lat > 21.8 && lat < 26.5 && lon > 118.1 && lon < 122.2, `${k} ${name}`);
        assert.match(id, /^(node|way)\/\d+$/);
      }
    }
});

test("分店資料包：agent 查到位置的以 agent 為準；只有地址的留著，同一區換成有座標的", () => {
  const own = withPack({ starbucks: [b({ lat: 25, lon: 121.5 })] });
  assert.equal(own.starbucks.length, 1);
  const none = withPack({});
  assert.ok(none.starbucks.length > 300 && none.starbucks.every((x) => x.precision === "osm" && x.source.startsWith("https://www.openstreetmap.org/")));
  const half = withPack({ starbucks: [b({ name: "有地圖" }), b({ name: "沒地圖", district: "不存在區" })] });
  assert.ok(!half.starbucks.some((x) => x.name === "有地圖") && half.starbucks.some((x) => x.name === "沒地圖"));
  const src = { starbucks: [b({})] };
  withPack(src);
  assert.equal(src.starbucks.length, 1); // 不改到原本的資料
});
