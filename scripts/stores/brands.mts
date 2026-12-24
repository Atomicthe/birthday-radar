/**
 * 餐廳、飲料、飯店等品牌的分店位置：用整份台灣地圖一次比對（平常由 agent 每輪查一點，新品牌要等好幾天才輪到）。
 *   node --conditions=react-server --import tsx scripts/stores/brands.mts 工作資料夾 品牌清單.json
 * 工作資料夾要先有 pbf.mjs 產生的 shops.json、addr.ndjson；品牌清單＝[{slug, brand, aliases?, category, cities?, have（現在有幾間有座標）, side（含「壽星」＝有壽星優惠）}]。
 * MAP_DATE＝地圖檔的日期（預設今天）。
 * places.json＝招牌寫法跟網站上的品牌名對不起來、人工看過確認是同一家的：{add: {品牌: [地圖編號 或 "=招牌全名"]}, drop: [地圖編號]}。
 * 只寫出「目前沒有任何分店座標」的品牌 → src/data/backfill/branches.json；資料庫有了以後以資料庫為準。
 */
import fs from "node:fs";
import readline from "node:readline";
import { cutBrand, matcherOf, matchPlace } from "../../src/lib/agents/osm";
import { distance } from "../../src/lib/geo";
import { marketOf } from "../../src/lib/market";
import type { Offer } from "../../src/lib/offers";

type Shop = { type: string; id: number; lat: number; lon: number; tags: Record<string, string> };
type Item = Pick<Offer, "slug" | "brand" | "aliases" | "category" | "cities"> & { have: number; side?: string };
const [dir, listFile] = process.argv.slice(2);
// 整棟建築的座標放在 center
const shops = (JSON.parse(fs.readFileSync(`${dir}/shops.json`, "utf8")) as (Shop & { center?: { lat: number; lon: number } })[]).map((s) => ({ ...s, ...s.center }));
const list = JSON.parse(fs.readFileSync(listFile, "utf8")) as Item[];

const picks = JSON.parse(fs.readFileSync(new URL("places.json", import.meta.url), "utf8")) as { add: Record<string, string[]>; drop: string[] };
const drop = new Set(picks.drop);
const wanted = Object.entries(picks.add).flatMap(([slug, ids]) => ids.map((id) => [id, slug] as const));
const byPick = new Map(wanted);
const idOf = (s: Shop) => `${s.type}/${s.id}`;

const hits = new Map<string, Shop[]>();
// 超市、超商類別的（新東陽）：任何商店都算
const ms = list.map((o) => ({ o, m: matcherOf({ ...o, category: (["store", "market"] as string[]).includes(o.category) ? "shopping" : o.category }) }));
const hit = (slug: string, s: Shop) => (hits.get(slug) ?? hits.set(slug, []).get(slug)!).push(s);
for (const s of shops) {
  if (drop.has(idOf(s))) continue;
  const pick = byPick.get(idOf(s)) ?? byPick.get(`=${s.tags.name}`);
  if (pick) hit(pick, s);
  for (const { o, m } of ms) if (m && o.slug !== pick && matchPlace(m, s.tags)) hit(o.slug, s);
}

// 縣市、行政區、路名：最近的門牌
const need = new Set(list.filter((o) => !o.have).flatMap((o) => hits.get(o.slug) ?? []));
const ck = (la: number, lo: number) => `${Math.round(la * 200)}_${Math.round(lo * 200)}`;
const cell = new Map<string, Shop[]>();
for (const s of need) for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
  const k = ck(s.lat + x / 200, s.lon + y / 200);
  (cell.get(k) ?? cell.set(k, []).get(k)!).push(s);
}
const best = new Map<Shop, { m: number; city: string; district: string; street: string; no: string }>();
for await (const l of readline.createInterface({ input: fs.createReadStream(`${dir}/addr.ndjson`) })) {
  const [city, district, street, no, , la, lo] = JSON.parse(l) as [string, string, string, string, string, number, number];
  if (!city || !district) continue;
  for (const s of cell.get(ck(la, lo)) ?? []) {
    const m = distance({ lat: s.lat, lon: s.lon }, { lat: la, lon: lo });
    if (m < (best.get(s)?.m ?? 700)) best.set(s, { m, city: city.replace(/台/g, "臺"), district, street, no });
  }
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const pack: Record<string, [string, string, string, string, number, number, string][]> = {};
for (const { o, m } of ms) {
  if (o.have || !m || marketOf(o.brand)) continue; // 超市、超商另外有完整的分店檔
  const out: Shop[] = [];
  for (const s of hits.get(o.slug) ?? []) {
    const w = best.get(s);
    if (!w || (m.city && !w.city.startsWith(m.city))) continue; // 品牌寫了縣市（台南轉角餐廳）就要在那個縣市
    // 飯店：優惠只寫了哪個縣市的那一家（圓山大飯店＝台北，不是高雄圓山）
    if (o.category === "hotel" && o.cities?.length && !o.cities.includes(w.city)) continue;
    if (out.some((x) => distance(x, s) < 150)) continue; // 同一間在地圖上畫了兩次
    out.push(s);
    const t = s.tags;
    const street = t["addr:street"] ?? (w.m < 60 ? w.street : "");
    const no = t["addr:housenumber"] && t["addr:street"] ? `${t["addr:housenumber"].replace(/號.*$/, "")}號` : "";
    const name = (t.branch ?? t["branch:zh"] ?? "").trim() || cutBrand(t.name ?? "", [...m.names, ...m.bare]) || `${w.district}店`;
    (pack[o.slug] ??= []).push([name.slice(0, 40), `${w.city}${w.district}${street}${no}`, w.city, w.district, r5(s.lat), r5(s.lon), `${s.type}/${s.id}`]);
  }
}
const sideOf = (slug: string) => (list.find((o) => o.slug === slug)!.side?.includes("壽星") ? "main" : "deal");
const part = (side: string) => `{\n${Object.entries(pack).filter(([k]) => sideOf(k) === side).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}`;
const at = process.env.MAP_DATE ?? new Date().toISOString().slice(0, 10);
fs.writeFileSync(new URL("../../src/data/backfill/branches.json", import.meta.url), `{"at":"${at}","main":${part("main")},"deal":${part("deal")}}\n`);
const none = list.filter((o) => !o.have);
console.log(`品牌 ${list.length}；原本沒有座標 ${none.length} → 補到 ${Object.keys(pack).length} 個品牌、${Object.values(pack).flat().length} 間`);
if (process.env.SHOW) {
  for (const [k, v] of Object.entries(pack)) { const o = list.find((x) => x.slug === k)!; console.log(`${o.category} ${o.brand} ${v.length}：${v.slice(0, 3).map((x) => `${x[0]}(${x[3]})`).join("、")}｜地圖名：${[...new Set((hits.get(k) ?? []).map((s) => s.tags.name))].slice(0, 4).join("、")}`); }
  console.log("還是沒有：", none.filter((o) => !pack[o.slug]).map((o) => `${o.category}:${o.brand}`).join("、"));
}
