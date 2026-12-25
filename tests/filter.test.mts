// 找優惠：數字要跟點下去的結果一致、沒收錄位置的品牌不會無聲消失
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCtx, EMPTY, endedHits, filterOffers, giftCounts, nearNames, NO_BIRTHDAY, searchHit, placeUnknown, relaxOptions, type Ctx, type F } from "../src/lib/filter";
import { needsJoin, type Offer } from "../src/lib/offers";

const offer = (slug: string, x: Partial<Offer> = {}): Offer => ({ slug, brand: slug, category: "hotpot", tags: ["gift"], perks: [{ period: "month", text: "送白蝦" }], conditions: ["需出示證件"], sources: [], lastSeen: "2026-12-20", ...x }) as Offer;
const near = offer("near", { advance: [{ what: "加入會員", kind: "beforeMonth" }] });
const far = offer("far");
const nowhere = offer("nowhere");
const cake = offer("cake", { perks: [{ period: "month", text: "送蛋糕" }] });
const gone = offer("gone", { expired: true });
const all = [near, far, nowhere, cake, gone];
const ctx: Ctx = { hasPos: true, hasArea: false, dist: new Map([["near", 800], ["far", 8000], ["cake", 900]]), area: new Map(), unknown: new Set(["nowhere"]), party: false };
const f = { ...EMPTY, gifts: ["meat" as const], noAdvance: true };

test("按鈕數字＝點下去的家數（跟著地點、其他條件變）", () => {
  const g = giftCounts(all, { ...EMPTY, noAdvance: true }, ctx);
  for (const k of ["meat", "cake"] as const) assert.equal(g.get(k) ?? 0, filterOffers(all, { ...EMPTY, noAdvance: true, gifts: [k] }, ctx).length);
  assert.equal(g.get("meat"), undefined);
});

test("附近 0 家：列出位置未收錄的，並建議放寬哪個條件", () => {
  assert.equal(filterOffers(all, f, ctx).length, 0);
  assert.deepEqual(placeUnknown(all, f, ctx).map((o) => o.slug), ["nowhere"]);
  const r = relaxOptions(all, f, ctx, [1, 3, 5, 10, 20, 50, 0]);
  assert.deepEqual(r.map((x) => x.label), ["放大到 10 公里", "拿掉「肉盤・海鮮」", "拿掉「不用先加入會員」"]);
  for (const x of r) assert.equal(filterOffers(all, { ...f, ...x.patch }, ctx).length, x.n);
  // 不限距離時全部都在主清單，不重複列
  assert.equal(placeUnknown(all, { ...f, radius: 0 }, ctx).length, 0);
});

test("不用先加入會員：條件裡寫要會員也算要", () => {
  assert.equal(needsJoin(offer("a", { conditions: ["限黑鑽會員主卡會員"] })), true);
  assert.equal(needsJoin(offer("b", { advance: [{ what: "提前 3 天訂位", kind: "daysBefore", days: 3 }] })), false);
});

test("過期的不列", () => assert.ok(!filterOffers(all, { ...EMPTY, radius: 0 }, ctx).some((o) => o.slug === "gone")));

const RADII = [1, 3, 5, 10, 20, 50, 0];
/** 建議按下去真的有那麼多家（含「看全台灣」） */
const check = (list: Offer[], f: F, c: Ctx, lock = false) => {
  const r = relaxOptions(list, f, c, RADII, lock);
  for (const x of r) assert.equal(filterOffers(list, { ...f, ...x.patch }, x.anywhere ? { ...c, hasPos: false, hasArea: false } : c).length, x.n, x.label);
  return r;
};
test("沒有死路：只要有收錄，任何條件組合都給得出下一步", () => {
  // 一個條件不夠 → 兩個一起放寬
  const two = check(all, { ...EMPTY, radius: 1, cats: ["thai"], gifts: ["voucher"] }, ctx);
  assert.ok(two.length && two.every((x) => x.label.includes("＋")), JSON.stringify(two));
  // 三個以上都不合 → 只留地點
  const bare = check(all, { ...EMPTY, radius: 5, cats: ["thai"], gifts: ["voucher"], tags: ["points"], diet: "veg" }, ctx);
  assert.deepEqual(bare.map((x) => x.label), ["只看地點，其他條件都拿掉"]);
  // 這個縣市一家都沒有 → 看全台灣
  const empty: Ctx = { hasPos: false, hasArea: true, dist: new Map(), area: new Map(), unknown: new Set(), party: false };
  assert.equal(check(all, EMPTY, empty)[0].anywhere, true);
  // 類別頁不能建議拿掉類別
  assert.ok(!check(all, { ...EMPTY, cats: ["thai"] }, ctx, true).some((x) => "cats" in x.patch && !x.label.includes("只看地點")));
});

test("沒有壽星的聚餐：壽星優惠的人數、低消限制不能拿來擋餐廳", () => {
  const big = offer("big", { party: { minPeople: 4, minSpend: 3000 } });
  const p: Ctx = { ...ctx, hasPos: false, party: true };
  assert.equal(filterOffers([big], { ...EMPTY, people: 2, budget: 500 }, p).length, 0);
  assert.equal(filterOffers([big], { ...EMPTY, people: 2, budget: 500, ...NO_BIRTHDAY }, p).length, 1);
});

test("搜尋：全形、大小寫、台臺、空白都找得到", () => {
  const x = [offer("a", { brand: "台北 Lady M" })];
  for (const q of ["臺北", "ＬＡＤＹ", "ladym", " lady m "]) assert.equal(filterOffers(x, { ...EMPTY, q, radius: 0 }, { ...ctx, hasPos: false }).length, 1, q);
});

test("搜尋：品牌名優先，也認類別、類型、優惠內容；一個字只比品牌名；結束的另外列", () => {
  const mk = (p: Partial<Offer>) => ({ slug: p.brand!, category: "hotpot", tags: [], perks: [{ period: "month", text: "送肉盤一份" }], conditions: [], sources: [], lastSeen: "2026-12-01", verifiedAt: null, ...p }) as unknown as Offer;
  const list = [mk({ brand: "築間幸福鍋物", styles: ["麻辣"] }), mk({ brand: "蛋糕火鍋屋", category: "dessert" }), mk({ brand: "原燒", category: "bbq", expired: true }), mk({ brand: "老乾杯", category: "bbq", perks: [{ period: "month", text: "送壽星蛋糕" }] })];
  const run = (q: string) => filterOffers(list, { ...EMPTY, q }, { hasPos: false, hasArea: false, dist: new Map(), area: new Map(), unknown: new Set(), party: false }).map((o) => o.brand);
  assert.deepEqual(run("火鍋"), ["蛋糕火鍋屋", "築間幸福鍋物"]);
  assert.deepEqual(run("麻辣"), ["築間幸福鍋物"]);
  assert.deepEqual(run("蛋糕"), ["蛋糕火鍋屋", "老乾杯"]);
  assert.deepEqual(run("送"), []);
  assert.deepEqual(run("原燒"), []);
  assert.deepEqual(endedHits(list, "原燒").map((o) => o.brand), ["原燒"]);
  assert.deepEqual(endedHits(list, "").length, 0);
});

test("打錯字：建議最像的品牌；英文標點不影響搜尋", () => {
  const mk = (brand: string, aliases: string[] = []) => offer(brand, { aliases });
  const list = [mk("饗食天堂"), mk("築間幸福鍋物"), mk("bb.q CHICKEN"), mk("台北凱撒大飯店", ["Caesar Park Taipei Viva"])];
  assert.deepEqual(nearNames(list, "響食天堂"), ["饗食天堂"]);
  assert.deepEqual(nearNames(list, "築肩"), []);
  assert.deepEqual(nearNames(list, "KTV"), []);
  assert.equal(searchHit(list[2], "BBQ"), 2);
});

test("品牌合併換代稱：這台裝置存的攻略、會員、已領取、日子一起換", async () => {
  const { migrateSaved } = await import("../src/lib/mine");
  const store = new Map<string, string>([["br:picks", '["old","b","new"]'], ["br:members", '["b"]'], ["br:claimed", '["2026:old","2026:b"]'], ["br:plan-dates", '{"old":"2027-03-02"}']]);
  const g = globalThis as Record<string, unknown>;
  const events: string[] = [];
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  g.window = { dispatchEvent: (e: Event) => events.push(e.type) };
  try {
    migrateSaved([{ slug: "new", oldSlugs: ["old", "b"] }, { slug: "b" }]);
    assert.deepEqual(JSON.parse(store.get("br:picks")!), ["new", "b"]);
    assert.deepEqual(JSON.parse(store.get("br:claimed")!), ["2026:new", "2026:b"]);
    assert.deepEqual(JSON.parse(store.get("br:plan-dates")!), { new: "2027-03-02" });
    assert.deepEqual(events, ["br:picks", "br:claimed", "br:plan-dates"], "沒變的清單不動");
  } finally {
    delete g.localStorage;
    delete g.window;
  }
});

test("選地區：連鎖店分店沒收齊時先列「位置未確認」；飯店以分店資料為準；已知在別區的不算", () => {
  const list = [offer("chain", { cities: ["臺北市", "高雄市"] }), offer("hotel", { category: "hotel", cities: ["台北市"] }), offer("other", { cities: ["臺北市"] })];
  const row = (s: string, city: string, d: string) => [s, "店", city, d, 25, 121, 0, "地址"] as never;
  const rows = [row("chain", "高雄市", "左營區"), row("hotel", "新北市", "貢寮區"), row("other", "臺北市", "信義區")];
  const at = (district?: string) => [...buildCtx(list, rows, { pos: null, area: { city: "臺北市", ...(district && { district }) } }).area].map(([s, a]) => `${s}${a.confirmed ? "" : "?"}`).sort();
  assert.deepEqual(at(), ["chain?", "other"]);
  assert.deepEqual(at("中山區"), ["chain?"]);
});

test("我的會員能用：只列標記過的品牌，不用會員的也不混進來", () => {
  const list = [offer("a"), offer("b", { oldSlugs: ["b-old"] }), offer("c")];
  const c: Ctx = { hasPos: false, hasArea: false, dist: new Map(), area: new Map(), party: false };
  const pick = (members: string[]) => filterOffers(list, { ...EMPTY, mine: true }, { ...c, members: new Set(members) }).map((o) => o.slug).sort();
  assert.deepEqual(pick(["a"]), ["a"]);
  assert.deepEqual(pick(["b-old"]), ["b"]); // 舊的品牌代稱也認得
  assert.deepEqual(pick([]), ["a", "b", "c"]); // 還沒標記任何會員：不作用
});

test("俗稱、想做什麼：找得到網站上的名字；不會亂猜", async () => {
  const { nameHit, wordHit, wantsVeg, similarNames } = await import("../src/lib/near-names");
  for (const [real, q] of [["7-ELEVEN", "小七"], ["7-ELEVEN", "7-11"], ["50嵐", "五十嵐"], ["85度C", "85c"], ["LOPIA", "LUPIA"], ["cama café", "cama cafe"], ["燒肉LIKE", "焼肉LIKE"], ["萬家福（原家樂福）", "家樂福"], ["迷客夏", "迷克夏"]]) assert.ok(nameHit([real], q), `${q} → ${real}`);
  for (const [real, q] of [["全家", "全聯"], ["OK超商", "TOKIYA"], ["星巴克", "可可"], ["王品牛排", "小七"]]) assert.ok(!nameHit([real], q), `${q} ✕ ${real}`);
  assert.ok(wordHit(["遊樂園、電影、KTV 壽星優惠"], "唱歌"));
  assert.ok(wordHit(["手搖飲"], "珍奶"));
  assert.ok(!wordHit(["火鍋"], "唱歌"));
  assert.ok(wantsVeg("素食") && !wantsVeg("素食可以嗎"));
  assert.deepEqual(similarNames([{ name: "可不可熟成紅茶" }, { name: "麻古茶坊" }], "可不克熟成"), ["可不可熟成紅茶"]);
  assert.deepEqual(similarNames([{ name: "衛生紙" }], "衛生址"), ["衛生紙"]);
  assert.deepEqual(similarNames([{ name: "麻古茶坊" }], "王"), []);
});

test("送到瀏覽器的來源瘦身：可信度、來源數不管哪一天打開都跟原本一樣", async () => {
  const { slimSources, srcCount, trustOf } = await import("../src/lib/offers");
  const sites = ["a.tw", "b.tw", "c.tw"];
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 400; i++) {
    const list = Array.from({ length: 1 + rnd(9) }, () => ({ title: "很長的標題", url: `https://${sites[rnd(3)]}/x`, date: new Date(Date.UTC(2025, 0, 1 + rnd(700))).toISOString().slice(0, 10), type: "media" as const, ...(rnd(6) === 0 && { undated: true as const }) }));
    const o = { lastSeen: list.map((s) => s.date).sort().at(-1)!, sources: list, verifiedAt: null };
    const s = { ...o, ...slimSources(list) };
    assert.equal(srcCount(s), list.length);
    assert.deepEqual(s.sources.slice(0, 2).map((x) => x.url), list.slice(0, 2).map((x) => x.url));
    assert.ok(s.sources.length <= 4);
    for (const d of ["2026-12-26", "2027-03-01", "2027-11-01", "2028-02-01"]) assert.equal(trustOf(s, new Date(d)), trustOf(o, new Date(d)), JSON.stringify(list));
  }
});
