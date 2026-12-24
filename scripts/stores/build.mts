/**
 * 產生 public/stores：全台超市、超商的分店位置（固定檔案，網頁只抓附近幾格）。
 *
 * 重做一次的步驟（約 10 分鐘，不花任何額度）：
 * 1. 下載整份台灣地圖：https://download.geofabrik.de/asia/taiwan-latest.osm.pbf（約 340 MB，© OpenStreetMap 貢獻者，ODbL）
 * 2. node scripts/stores/pbf.mjs 地圖檔 工作資料夾        → shops.json（商店）、addr.ndjson（全台門牌座標）
 * 3. 下載經濟部「全國 5 大超商資料集」（data.gov.tw/dataset/32086，政府資料開放授權）存成 工作資料夾/gov.csv
 * 4. node --conditions=react-server --import tsx scripts/stores/build.mts 工作資料夾
 *
 * 5. 餐廳、飯店等品牌的分店：scripts/stores/brands.mts（用同一個工作資料夾）
 *
 * official.json＝官網公開的門市清單（聖德科斯、棉花田、Mia C'bon、愛買、city'super、唐吉訶德）：[品牌, 店名, 地址]
 */
import fs from "node:fs";
import readline from "node:readline";
import { distance, hanNum, parseAddress } from "../../src/lib/geo";
import { marketOf } from "../../src/lib/market";
import { tileOf, type Store, type StoreAreas, type StoreIndex } from "../../src/lib/stores";

const dir = process.argv[2];
const OUT = new URL("../../public/stores/", import.meta.url);
type P = { key: string; name: string; addr: string; lat?: number; lon?: number; from: "map" | "gov" | "web"; near?: true; hours?: string };

/* ───────── 地址 → 縣市｜行政區｜路｜門牌 ───────── */
const HAN = "〇一二三四五六七八九";
const han2n = (s0: string) => {
  const s = s0.replace(/0/g, "〇");
  // 「二二四」是一個字一個字唸，「一百二十四」才是十進位
  if (!/[十百]/.test(s)) return Number([...s.replace(/零/g, "〇")].map((c) => HAN.indexOf(c)).join(""));
  let n = 0, cur = 0;
  for (const c of s.replace(/零/g, "〇")) {
    if (c !== "百" && c !== "十") {
      cur = HAN.indexOf(c);
      continue;
    }
    n += (cur || 1) * (c === "百" ? 100 : 10);
    cur = 0;
  }
  return n + cur;
};
type Addr = { city: string; district: string; street: string; nos: string[] };
export function cut(a: string): Addr | null {
  const s = a
    .normalize("NFKC")
    .replace(/台/g, "臺")
    .replace(/^\d{3,6}\s*/, "")
    .replace(/\s+/g, "")
    .replace(/[–—－]/g, "-")
    .replace(/臨(?=\d+號)/, "")
    // 國字門牌、巷弄：「二二四之一號」「四十七巷」「三十、三十二號」→ 數字（路名的一段、三路不動）
    .replace(/[〇零0一二三四五六七八九十百]+(?=[巷弄號之、,.-])/g, (x) => (/^0*$/.test(x) ? x : String(han2n(x))));
  const { city, district } = parseAddress(s);
  if (!city) return null;
  let r = s.startsWith(city) ? s.slice(city.length) : s;
  while (r.startsWith(city)) r = r.slice(city.length);
  if (district && r.startsWith(district)) r = r.slice(district.length);
  // 村里：多半是三個字（嘉里村、中山里）；後面接「路、街」的是路名（美村路、大里路）
  const village = (x: string) => x.replace(/^\D{2}[里村](?![路街段巷])/, "") || x;
  const v = village(r);
  r = (v !== r ? v : r.replace(/^(?:\D|\D{3})[里村](?![路街段巷])(?=.)/, "")).replace(/^[\d一二三四五六七八九十]{1,3}鄰/, "").replace(/^(?:臺中|臺北|臺南|高雄|桃園)縣\D{2}[市鄉鎮]/, "");
  const m = r.match(/^(.*?)((?:\d+(?:[-之]\d+)?[、,，;.~至和及]?)+|[〇零一二三四五六七八九十百]+)(?:號|$)(?:之(\d+))?/);
  if (!m) return { city, district: district ?? "", street: r, nos: [] };
  const street = m[1]
    .replace(/(\d+)(?=[段路街])/g, (x) => hanNum(Number(x)))
    .replace(/([〇零一二三四五六七八九十百]+)(?=[巷弄])/g, (x) => String(han2n(x)))
    .replace(/[村里]$/, "");
  const nos = /\d/.test(m[2]) ? m[2].split(/[、,，;.~至和及]/).filter(Boolean).map((x) => x.replace("之", "-")) : [String(han2n(m[2]))];
  if (m[3] && nos.length) nos[nos.length - 1] += `-${m[3]}`;
  return { city, district: district ?? "", street, nos };
}
const short = (a: string) => {
  const x = cut(a);
  return x ? `${x.district}${x.street}${x.nos.length ? `${x.nos[0]}號` : ""}`.slice(0, 40) : "";
};

/* ───────── 三個來源 ───────── */
type El = { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags: Record<string, string> };
const FOOD = /^(convenience|supermarket|wholesale|department_store|variety_store|general|health_food|organic|food|mall)$/;
const keyOf = (t: Record<string, string>): string | undefined => {
  if (!t.shop?.split(";").some((x) => FOOD.test(x))) return undefined;
  for (const n of [t.name, t["name:zh"], t.brand, t["brand:zh"], t["name:en"], t["brand:en"]].filter(Boolean)) {
    if (/^ok(?:[ -]?mart|便利|超商|$)/i.test(n)) return "okmart";
    if (/迷你站|藥局|西服/.test(n)) return undefined;
    const k = marketOf(n)?.key;
    if (k) return k;
  }
  return undefined;
};
const branchName = (t: Record<string, string>) => {
  const b = (t.branch ?? t["branch:zh"] ?? "").trim();
  if (b && b.length <= 16) return b;
  const n = (t.name ?? "").replace(/^.*?(7-?eleven|便利商店|福利中心|超商|超市|園地|美廉社|萊爾富|聖德科斯|棉花田|愛買|好市多|家樂福|萬家福|樂家康|里仁)[\s\-－]*/i, "");
  return n !== t.name && /.{2,12}(店|門市)$/.test(n) ? n : "";
};
const map: P[] = [];
for (const e of JSON.parse(fs.readFileSync(`${dir}/shops.json`, "utf8")) as El[]) {
  const key = keyOf(e.tags);
  if (!key) continue;
  const t = e.tags;
  const full = t["addr:full"] ?? `${t["addr:city"] ?? ""}${t["addr:district"] ?? ""}${t["addr:street"] ?? ""}${t["addr:housenumber"] ? `${t["addr:housenumber"].replace(/號$/, "")}號` : ""}`;
  map.push({ key, name: branchName(t), addr: /\d/.test(full) ? full : "", lat: e.lat ?? e.center!.lat, lon: e.lon ?? e.center!.lon, from: "map" });
}
const GOV: Record<string, string> = { "22555003": "seven", "23060248": "family", "23285582": "hilife", "22853565": "okmart", "16740494": "pxmart" };
const gov: P[] = fs.readFileSync(`${dir}/gov.csv`, "utf8").split(/\r?\n/).slice(1).flatMap((l): P[] => {
  const r = [...l.matchAll(/"([^"]*)"/g)].map((m) => m[1].trim());
  if (!GOV[r[0]] || r[5] !== "01" || /物流|倉儲|營業處|辦事處|工廠|中央廚房/.test(r[3])) return [];
  const n = r[3].replace(/分公司$/, "");
  // 「南投縣第一八三分公司」「第五二九七分公司」是登記編號，不是門市名
  return [{ key: GOV[r[0]], name: /第[〇零一二三四五六七八九十百千\d]+$/.test(n) ? "" : n.length <= 10 ? `${n}${GOV[r[0]] === "seven" ? "門市" : "店"}` : "", addr: r[4], from: "gov" }];
});
const web: P[] = (JSON.parse(fs.readFileSync(new URL("./official.json", import.meta.url), "utf8")) as [string, string, string][]).map(([key, name, addr]) => ({ key, name: name.replace(/^(?:DON DON DONKI|棉花田|聖德科斯)\s*/, "").replace(/\s*-.*$/, "").slice(0, 16), addr, from: "web" }));

/* ───────── 門牌 → 座標（一次掃完全台門牌，只留要用的） ───────── */
const need = [...gov, ...web];
const streets = new Map<string, Map<string, [number, number]>>();
const sk = (a: Addr) => `${a.city}|${a.district}|${a.street}`;
for (const p of need) {
  const a = cut(p.addr);
  if (a?.street) streets.set(sk(a), new Map());
}
// 地圖上沒寫地址的店：找最近的門牌，知道在哪條路上
const bare = map.filter((p) => !p.addr);
const cell = new Map<string, P[]>();
const ck = (la: number, lo: number) => `${Math.floor(la * 1000)}_${Math.floor(lo * 1000)}`;
for (const p of bare) for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) { const k = ck(p.lat! + x / 1000, p.lon! + y / 1000); (cell.get(k) ?? cell.set(k, []).get(k)!).push(p); }
const best = new Map<P, { m: number; a: string }>();
let lines = 0;
for await (const l of readline.createInterface({ input: fs.createReadStream(`${dir}/addr.ndjson`) })) {
  lines++;
  const [city, dist, street, no, full, la, lo] = JSON.parse(l) as [string, string, string, string, string, number, number];
  for (const p of cell.get(ck(la, lo)) ?? []) {
    const m = distance({ lat: p.lat!, lon: p.lon! }, { lat: la, lon: lo });
    if (m < (best.get(p)?.m ?? 40)) best.set(p, { m, a: full || `${city}${dist}${street}${no.replace(/號$/, "")}號` });
  }
  const c = city.replace(/台/g, "臺");
  const st = street.normalize("NFKC").replace(/台/g, "臺").replace(/(\d+)(?=[段路街])/g, (x) => hanNum(Number(x)));
  const nos = no.normalize("NFKC").replace(/號之/, "-").replace(/號.*$/, "").replace(/之/g, "-").split(/[;、,]/);
  for (const d of [dist, ""]) {
    const s = streets.get(`${c}|${d}|${st}`) ?? (/[^路街道段巷弄]$/.test(st) ? streets.get(`${c}|${d}|${st.replace(/[村里]$/, "")}`) : undefined);
    if (s) for (const x of nos) if (!s.has(x)) s.set(x, [la, lo]);
  }
}
for (const [p, b] of best) Object.assign(p, { addr: b.a, near: true });
let exact = 0, close = 0, none = 0;
const lost: Record<string, number> = {};
for (const p of need) {
  const a = cut(p.addr);
  const s = a && streets.get(sk(a));
  const hit = a?.nos.map((n) => s?.get(n)).find(Boolean) ?? a?.nos.map((n) => s?.get(n.split("-")[0])).find(Boolean);
  if (hit) {
    [p.lat, p.lon] = hit;
    exact++;
    continue;
  }
  // 沒有這個門牌：同一條路、同一側、差 30 號以內（約一百公尺）的當約略位置
  const n = Number(a?.nos[0]?.split("-")[0]);
  const by = n && s ? [...s].map(([k, v]) => ({ d: Math.abs(Number(k.split("-")[0]) - n), same: Number(k.split("-")[0]) % 2 === n % 2, v })).filter((x) => x.same && x.d <= 30).sort((x, y) => x.d - y.d)[0] : undefined;
  if (by) {
    [p.lat, p.lon] = by.v;
    p.near = true;
    close++;
  } else {
    none++;
    lost[p.key] = (lost[p.key] ?? 0) + 1;
  }
}
// LOST=檔名：把找不到位置的地址列出來，方便改規則
if (process.env.LOST) fs.writeFileSync(process.env.LOST, need.filter((p) => p.lat == null).map((p) => `${p.key}\t${p.addr}`).join("\n"));
console.log("門牌", lines, "｜登記與官網", need.length, "→ 精確", exact, "約略", close, "找不到", none, lost);

/* ───────── 合併：同一家 80 公尺內、或地址一樣＝同一間 ───────── */
const all: P[] = [];
const byKey = new Map<string, Map<string, P[]>>();
const g2 = (la: number, lo: number) => `${Math.floor(la * 500)}_${Math.floor(lo * 500)}`;
const around = (p: P) => { const m = byKey.get(p.key); const r: P[] = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) r.push(...(m?.get(g2(p.lat! + x / 500, p.lon! + y / 500)) ?? [])); return r; };
const put = (p: P) => { all.push(p); const m = byKey.get(p.key) ?? byKey.set(p.key, new Map()).get(p.key)!; const k = g2(p.lat!, p.lon!); (m.get(k) ?? m.set(k, []).get(k)!).push(p); };
const stat: Record<string, Record<string, number>> = {};
const add = (k: string, w: string) => ((stat[k] ??= {})[w] = (stat[k][w] ?? 0) + 1);
const far = (a: P, b: P) => distance({ lat: a.lat!, lon: a.lon! }, { lat: b.lat!, lon: b.lon! });
const used = new Set<P>();
const join = (twin: P, p: P) => {
  used.add(twin);
  add(p.key, `對上${p.from}`);
  if (!twin.addr || twin.near) {
    twin.addr = p.addr;
    delete twin.near;
  }
  if (!twin.name) twin.name = p.name;
};
// 地圖上同一間畫兩次（點和建築物）：30 公尺內算一間
for (const p of map) {
  const twin = around(p).find((x) => far(x, p) < 30);
  if (!twin) {
    put(p);
    add(p.key, "map");
    continue;
  }
  if (!twin.addr || (twin.near && !p.near)) Object.assign(twin, { addr: p.addr, near: p.near });
  if (!twin.name) twin.name = p.name;
}
// 登記和官網的地址對到地圖上的店：先對地址一樣的，再由近到遠一對一（門牌點和店門口、街角店會差一點）
const near = (p: P) => around(p).map((x) => ({ x, m: far(x, p) })).filter(({ x }) => !used.has(x)).sort((a, b) => a.m - b.m);
let rest = [...web, ...gov].filter((p) => p.lat != null);
for (const [limit, same] of [[400, true], [40, false], [80, false], [150, false], [250, false]] as const)
  rest = rest.filter((p) => {
    const hit = near(p).find(({ x, m }) => m <= limit && (!same || (x.addr && !x.near && short(x.addr) === short(p.addr))));
    if (hit) join(hit.x, p);
    return !hit;
  });
// 大全聯跟全聯是同一家公司登記的：已經是大全聯的就不再算成全聯
const big = map.filter((p) => p.key === "bigpx");
rest = rest.filter((p) => p.key !== "pxmart" || !big.some((x) => far(x, p) < 200));
for (const p of rest) {
  // 同一個門牌登記兩次（換過登記編號）只算一間
  if (around(p).some((x) => far(x, p) < 10)) {
    add(p.key, "同門牌重複");
    continue;
  }
  put(p);
  used.add(p);
  add(p.key, p.from);
}
// 官網清單完整的連鎖：地圖上多出來、官網沒有的，多半已經搬走或歇業
const FULL = new Set(["santacruz", "sunorganic", "miacbon", "amart", "citysuper"]);
for (let i = all.length - 1; i >= 0; i--) {
  if (!FULL.has(all[i].key) || used.has(all[i])) continue;
  add(all[i].key, "官網沒有、拿掉");
  all.splice(i, 1);
}

/* ───────── 輸出 ───────── */
const FEW = 300; // 全台不到這麼多間的連鎖，整份放一個檔
const byK = new Map<string, P[]>();
for (const p of all) (byK.get(p.key) ?? byK.set(p.key, []).get(p.key)!).push(p);
const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
const store = (p: P): Store => [p.name, short(p.addr).replace(/^(.*?)(\d+(?:-\d+)?號)$/, (s, a) => (p.from === "map" && p.near ? a : s)), r5(p.lat!), r5(p.lon!), ...(p.from !== "map" && p.near ? ([1] as const) : [])];
const index: StoreIndex = { at: new Date().toISOString().slice(0, 10), few: {}, many: [], tiles: [] };
const tiles = new Map<string, Record<string, Store[]>>();
const areas: StoreAreas = {};
for (const [k, list] of [...byK].sort((a, b) => b[1].length - a[1].length)) {
  list.sort((a, b) => a.lat! - b.lat! || a.lon! - b.lon!);
  if (list.length < FEW) index.few[k] = list.map(store);
  else {
    index.many.push(k);
    for (const p of list) { const t = tileOf(r5(p.lat!), r5(p.lon!)); ((tiles.get(t) ?? tiles.set(t, {}).get(t)!)[k] ??= []).push(store(p)); }
  }
  for (const p of list) { const a = cut(p.addr); if (a?.city && a.district) { const c = ((areas[k] ??= {})[a.city] ??= {}); c[a.district] = (c[a.district] ?? 0) + 1; } }
}
index.tiles = [...tiles.keys()].sort();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const save = (f: string, x: unknown) => fs.writeFileSync(new URL(`${f}.json`, OUT), JSON.stringify(x));
save("index", index);
save("areas", areas);
for (const [t, x] of tiles) save(t, x);
for (const [k, list] of byK) console.log(k.padEnd(11), String(list.length).padStart(5), "有店名", list.filter((p) => p.name).length, "有地址", list.filter((p) => p.addr).length, "約略", list.filter((p) => p.from !== "map" && p.near).length, JSON.stringify(stat[k]));
console.log("總共", all.length, "間，", tiles.size, "格");
