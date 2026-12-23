// 分店 agent：地址解析、地圖店名比對、重複分店合併、重複品牌、日曆檔
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAddress, roadOf } from "../src/lib/geo";
import { cutBrand, fixDistricts, geocodeDue, matcherOf, matchPlace, mergeTwins, syncBranches } from "../src/lib/agents/osm";
import { absorb, looksSame, moveRefs } from "../src/lib/agents/quality";
import { buildIcs, fold } from "../src/lib/ics";
import type { Branch, Offer } from "../src/lib/offers";

test("行政區：市底下是區、縣底下是鄉鎮市；區名裡有鎮、市也不會切錯", () => {
  const d = (a: string) => Object.values(parseAddress(a)).join("");
  assert.equal(d("高雄市前鎮區三多三路213號12樓"), "高雄市前鎮區");
  assert.equal(d("桃園市平鎮區延平路二段300號"), "桃園市平鎮區");
  assert.equal(d("台南市新市區中興街1號"), "臺南市新市區");
  assert.equal(d("臺中市北屯區台中市北屯區北屯路370號1樓"), "臺中市北屯區");
  assert.equal(d("420臺中市豐原區社皮里大社街8號2F"), "臺中市豐原區");
  assert.equal(d("苗栗縣頭份鎮自強路230號"), "苗栗縣頭份市");
  assert.equal(d("台中縣大里市中興路二段392號"), "臺中市大里區");
  assert.equal(parseAddress("新竹市新竹市北大路140號").district, undefined);
  assert.equal(parseAddress("東京都新宿區").city, undefined);
});

test("路名：去掉里鄰、重複縣市，數字換國字", () => {
  const cases: [string, string | null][] = [
    ["台中市西屯區台灣大道4段1086號", "臺灣大道四段"],
    ["台中市西屯區工業區16路3之3號", "工業區十六路"],
    ["桃園市中壢區內定里20鄰內定二街998之3號", "內定二街"],
    ["高雄市前金區前金區五福三路57號10樓", "五福三路"],
    ["新北市板橋區縣民大道二段7號(板橋車站 B1)", "縣民大道二段"],
    ["臺中市太平區中平里中平七街70號", "中平七街"],
    ["新竹縣關西鎮東安里上三屯14號", null],
  ];
  for (const [a, want] of cases) assert.equal(roadOf(a), want, a);
});

const m = (brand: string, category: Offer["category"], aliases: string[] = []) => matcherOf({ brand, category, aliases })!;
const food = (name: string) => ({ name, amenity: "restaurant" });
const hotel = (name: string) => ({ name, tourism: "hotel" });

test("地圖店名比對：該收的收、同名別家不收", () => {
  const yes: [ReturnType<typeof m>, Record<string, string>][] = [
    [m("屋馬燒肉", "bbq"), food("屋馬燒肉園邸店")],
    [m("漢來海港餐廳", "buffet", ["漢來海港"]), food("漢來海港自助餐廳")],
    [m("PRIME ONE牛排館", "steak"), food("PRIME ONE牛排館")],
    [m("夏慕尼", "steak"), food("夏慕尼新香榭鐵板燒 大直敬業店")],
    [m("百宴自助餐廳", "buffet"), food("凱達大飯店 百宴自助餐廳")],
    [m("焼肉LIKE", "bbq"), food("燒肉LIKE")],
    [m("SUNMERRY 聖瑪莉", "bakery"), { name: "聖瑪莉", shop: "bakery" }],
    [m("PAUL", "cafe"), { name: "Paul", shop: "bakery" }],
    [m("好市多", "shopping", ["Costco"]), { name: "Costco", shop: "wholesale" }],
    [m("小人國", "fun"), { name: "小人國主題樂園", tourism: "theme_park" }],
    [m("台北君悅酒店", "hotel"), hotel("君悅酒店")],
    [m("高雄洲際酒店", "hotel"), hotel("高雄勤美洲際酒店")],
    [m("福容大飯店福隆", "hotel"), hotel("福容大飯店福隆店")],
  ];
  for (const [x, t] of yes) assert.ok(matchPlace(x, t), `${x.key} 應該收 ${t.name}`);
  const no: [ReturnType<typeof m>, Record<string, string>][] = [
    [m("PRIME ONE牛排館", "steak"), food("樂興牛排館")],
    [m("Checkers 自助餐廳", "buffet"), food("五福園自助餐廳")],
    [m("爭鮮PLUS", "japanese"), food("爭鮮迴轉壽司")],
    [m("乾杯燒肉居酒屋", "bbq"), food("老乾杯燒肉")],
    [m("千葉火鍋", "hotpot"), food("新千葉火鍋")],
    [m("千葉火鍋", "hotpot"), food("千葉日式居酒屋")],
    [m("雪莉牛排海鮮餐廳", "steak"), food("雪莉鬆餅店")],
    [m("瓦城泰國料理", "thai", ["瓦城"]), food("瓦城大心")],
    [m("PAUL", "cafe"), food("Paul's Kitchen")],
    [m("小人國", "fun"), { name: "鯉魚山小人國", tourism: "attraction" }],
    [m("好市多", "shopping"), { name: "好市多", highway: "bus_stop" }],
    [m("台北花園大酒店", "hotel"), hotel("美麗信花園酒店")],
    [m("台北凱撒大飯店", "hotel"), hotel("板橋凱撒大飯店")],
    [m("高雄洲際酒店", "hotel"), hotel("台北洲際酒店")],
    [m("高雄洲際酒店", "hotel"), hotel("漢王洲際飯店")],
    [m("屋馬燒肉", "bbq"), food("屋馬燒肉（已歇業）")],
  ];
  for (const [x, t] of no) assert.equal(matchPlace(x, t), null, `${x.key} 不該收 ${t.name}`);
  assert.equal(matcherOf({ brand: "聚", category: "hotpot" }), null);
  assert.equal(cutBrand("屋馬燒肉文心店", ["屋馬燒肉", "屋馬"]), "文心店");
});

const br = (x: Partial<Branch>): Branch => ({ slug: "a", name: "店", address: "", city: "臺北市", district: "大安區", precision: "osm", source: "", at: "2026-12-01", ...x });
test("同一間店的官網資料和地圖資料合成一筆；不同門牌不合", () => {
  const web = br({ name: "台北羅斯福店", address: "台北市大安區羅斯福路二段79號2樓", precision: "road", lat: 25.02, lon: 121.52 });
  const map = br({ name: "大安區", address: "臺北市大安區羅斯福路二段79號", lat: 25.0215, lon: 121.52 });
  const r = mergeTwins([web, map]);
  assert.equal(r.merged, 1);
  assert.deepEqual([r.list.length, r.list[0].name, r.list[0].lat, r.list[0].precision], [1, "台北羅斯福店", 25.0215, "exact"]);
  assert.equal(mergeTwins([br({ address: "台北市大安區羅斯福路二段79號", precision: "road", lat: 25.02, lon: 121.52 }), br({ address: "臺北市大安區羅斯福路二段310號", lat: 25.021, lon: 121.52 })]).merged, 0);
});

test("行政區修正後馬上重查座標；查不到的 3 次後改 30 天一次", () => {
  const set = { a: [br({ address: "高雄市前鎮區三多三路213號", city: "高雄市", district: "前鎮", precision: "none", tried: "2026-12-23", tries: 9 })] };
  assert.equal(fixDistricts(set), 1);
  assert.equal(set.a[0].district, "前鎮區");
  assert.ok(geocodeDue(set.a[0], "2026-12-23"));
  assert.ok(!geocodeDue(br({ precision: "none", tried: "2026-12-20", tries: 3 }), "2026-12-23"));
  assert.ok(geocodeDue(br({ precision: "none", tried: "2026-11-20", tries: 3 }), "2026-12-23"));
});

const of = (slug: string, brand: string, x: Partial<Offer> = {}) => ({ slug, brand, category: "buffet", tags: [], perks: [], conditions: [], sources: [{ title: slug, url: `https://${slug}.tw`, date: "2026-12-01" }], lastSeen: "2026-12-01", verifiedAt: null, ...x }) as unknown as Offer;
test("重複品牌：抓得到換寫法的，合併後舊網址、來源、分店都在", () => {
  assert.ok(looksSame(of("a", "香格里拉台北遠東"), of("b", "台北遠東香格里拉")));
  assert.ok(looksSame(of("a", "聯上大飯店 帕里巴黎自助餐廳"), of("b", "帕里巴黎自助餐")));
  assert.ok(looksSame(of("a", "聚", { group: "王品集團" }), of("b", "聚日式鍋物", { group: "王品集團" })));
  assert.ok(!looksSame(of("a", "原燒"), of("b", "藝奇")));
  assert.ok(!looksSame(of("a", "台北君悅酒店", { category: "hotel" }), of("b", "台北萬豪酒店", { category: "hotel" })));
  const keep = of("k", "聚日式鍋物");
  const drop = of("d", "聚", { oldSlugs: ["older"], lastSeen: "2026-12-05" });
  absorb(keep, drop);
  assert.deepEqual([keep.oldSlugs, keep.aliases, keep.sources.length, keep.lastSeen], [["d", "older"], ["聚"], 2, "2026-12-05"]);
  const refs = { branches: { d: [br({ slug: "d", address: "台北市大安區A路1號" })] } as Record<string, Branch[]>, official: { d: {} }, perkHist: { d: [1] }, links: [{ slug: "d" }] };
  moveRefs("d", "k", refs);
  assert.deepEqual([refs.branches.k[0].slug, refs.branches.d, refs.links[0].slug, Object.keys(refs.perkHist)], ["k", undefined, "k", ["k"]]);
});

test("日曆檔每行不超過 75 個位元組，折行後內容不變", () => {
  const offers = Array.from({ length: 30 }, (_, i) => of(`x${i}`, `很長的品牌名稱第${i}家`));
  const ics = buildIcs([{ date: new Date(2027, 0, 31), what: "下載 App 並註冊會員", offers } as never], new Date(2027, 1, 14));
  for (const l of ics.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75, l);
  assert.ok(ics.replace(/\r\n /g, "").includes("很長的品牌名稱第29家"));
  assert.equal(fold("短"), "短");
});

test("查縣市的服務偶爾失敗：重試就好；一直失敗只跳過那個品牌，原本的分店不動", async () => {
  const el = (id: number, lat: number) => ({ type: "node", id, lat, lon: 121.5, tags: { name: "測試茶", "addr:street": "中山路" } }) as never;
  const o = { slug: "t", brand: "測試茶", category: "drinks" as const };
  const real = globalThis.fetch;
  let calls = 0;
  const xml = "<townVillageItem><ctyName>臺北市</ctyName><townName>中正區</townName></townVillageItem>";
  try {
    globalThis.fetch = (async () => (++calls === 1 ? new Response("", { status: 404 }) : new Response(xml))) as typeof fetch;
    const a: Record<string, never[]> = {};
    const r = await syncBranches(o, [el(1, 25.01)], a, "2026-12-23", () => 1e6, { roads: 0 });
    assert.deepEqual([r.added, r.error, a.t?.length], [1, undefined, 1]);
    globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
    const old = [{ slug: "t", name: "舊店", address: "臺北市中正區", city: "臺北市", district: "中正區", precision: "osm", source: "https://www.openstreetmap.org/node/9", at: "2026-01-01", lat: 25, lon: 121 }] as never[];
    const b: Record<string, never[]> = { t: old };
    const r2 = await syncBranches(o, [el(2, 25.02)], b, "2026-12-23", () => 1e6, { roads: 0 });
    assert.ok(r2.error && !r2.complete);
    assert.equal(b.t, old);
  } finally {
    globalThis.fetch = real;
  }
});

test("時間不夠、只查到一半：舊的分店先留著，下一輪查完才拿掉", async () => {
  const el = (id: number, lat: number) => ({ type: "node", id, lat, lon: 121.5, tags: { name: "測試茶", "addr:street": "中山路" } }) as never;
  const o = { slug: "t", brand: "測試茶", category: "drinks" as const };
  const old = (id: number, lat: number) => ({ slug: "t", name: `舊${id}`, address: "臺北市中正區", city: "臺北市", district: "中正區", precision: "osm", source: `https://www.openstreetmap.org/node/${id}`, at: "2026-01-01", lat, lon: 121.5 }) as never;
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response("<townVillageItem><ctyName>臺北市</ctyName><townName>中正區</townName></townVillageItem>")) as typeof fetch;
    const b: Record<string, never[]> = { t: [old(901, 25.2), old(902, 25.3)] };
    const half = await syncBranches(o, [el(1, 25.05), el(2, 25.06)], b, "2026-12-23", () => 30_000, { roads: 0 });
    assert.deepEqual([half.complete, half.removed, b.t.length], [false, 0, 2]);
    const full = await syncBranches(o, [el(1, 25.05), el(2, 25.06)], b, "2026-12-23", () => 1e6, { roads: 0 });
    assert.deepEqual([full.complete, full.removed, full.added, b.t.length], [true, 2, 2, 2]);
  } finally {
    globalThis.fetch = real;
  }
});

test("手搖：全名、其他寫法都認得，同名的別家不認", () => {
  const is = (brand: string, name: string, aliases: string[] = [], tags = {}) => Boolean(matchPlace(matcherOf({ brand, aliases, category: "drinks" })!, { amenity: "cafe", name, ...tags }));
  for (const [b, n, a] of [["春水堂", "春水堂人文茶館", []], ["龜記", "龜記茗品", []], ["萬波", "萬波島嶼紅茶", []], ["多那之", "多那之咖啡蛋糕烘焙", []], ["85度C", "85℃", ["85c"]], ["CoCo都可", "都可", ["coco", "都可"]], ["CoCo都可", "CoCo都可 士林店", []]] as [string, string, string[]][]) assert.ok(is(b, n, a), `${b} ＝ ${n}`);
  assert.ok(is("CoCo都可", "CoCo", ["coco"], { shop: "beverages" }));
  for (const [b, n, a] of [["CoCo都可", "Coco", ["coco"]], ["CoCo都可", "CoCo壹番屋 南港店", ["coco"]], ["CoCo都可", "Coco Brunch", ["coco"]], ["CoCo都可", "Coco 早午餐", ["coco"]], ["萬波", "萬波海鮮", []], ["得正", "得正臭臭鍋", []]] as [string, string, string[]][]) assert.ok(!is(b, n, a), `${b} ≠ ${n}`);
});

test("新竹市、嘉義市：用村里代碼補上「區」，舊資料也修", async () => {
  const o = { slug: "t", brand: "測試茶", category: "drinks" as const };
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response("<townVillageItem><ctyName>新竹市</ctyName><townName>新竹市</townName><villageCode>10018020014</villageCode></townVillageItem>")) as typeof fetch;
    const old = { slug: "t", name: "新竹市", address: "新竹市新竹市中正路", city: "新竹市", district: "新竹市", precision: "osm", source: "https://www.openstreetmap.org/node/77", at: "2026-01-01", lat: 24.807, lon: 120.962 };
    const els = [{ type: "node", id: 77, lat: 24.807, lon: 120.962, tags: { name: "測試茶" } }, { type: "node", id: 78, lat: 24.82, lon: 120.98, tags: { name: "測試茶", "addr:street": "北大路" } }] as never[];
    const b = { t: [old] } as never as Record<string, never[]>;
    await syncBranches(o, els, b, "2026-12-23", () => 1e6, { roads: 0 });
    assert.deepEqual((b.t as unknown as (typeof old)[]).map((x) => [x.name, x.district, x.address]), [["北區店", "北區", "新竹市北區中正路"], ["北區店", "北區", "新竹市北區北大路"]]);
  } finally {
    globalThis.fetch = real;
  }
});
