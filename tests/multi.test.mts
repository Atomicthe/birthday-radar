// 多選：同一組是「或」、不同組是「且」；結果照類別分組；條件跟著網址走；重複的優惠併成一則
import { test } from "node:test";
import assert from "node:assert/strict";
import { byCats, EMPTY, filterOffers, readUrl, relaxOptions, styleKey, toggled, withCats, writeUrl, type Ctx, type F } from "../src/lib/filter";
import { AUTO_RADIUS, dealList, EMPTY_DEAL, radiusFor, readDealUrl, writeDealUrl, type Deal, type DealData, type DealF } from "../src/lib/deals";
import { dedupeDeals } from "../src/lib/deal-dedupe";
import type { Offer } from "../src/lib/offers";

const offer = (slug: string, x: Partial<Offer> = {}): Offer => ({ slug, brand: slug, category: "hotpot", tags: ["gift"], perks: [{ period: "month", text: "送白蝦" }], conditions: ["需出示證件"], sources: [], lastSeen: "2026-12-20", ...x }) as Offer;
const all = [
  offer("鍋一", { styles: ["麻辣鍋"] }),
  offer("鍋二", { styles: ["壽喜燒"], tags: ["discount"], perks: [{ period: "day", text: "全單 9 折" }] }),
  offer("和一", { category: "japanese", styles: ["壽司"] }),
  offer("燒一", { category: "bbq", tags: ["free-meal"], perks: [{ period: "day", text: "壽星免費" }] }),
];
const ctx: Ctx = { hasPos: false, hasArea: false, dist: new Map(), area: new Map(), unknown: new Set(), party: false };
const slugs = (p: Partial<F>) => filterOffers(all, { ...EMPTY, ...p }, ctx).map((o) => o.slug).sort();

test("類別多選＝兩類都出現；沒選＝不限", () => {
  assert.deepEqual(slugs({ cats: ["hotpot", "japanese"] }), ["和一", "鍋一", "鍋二"].sort());
  assert.equal(slugs({}).length, 4);
  const one = slugs({ cats: ["hotpot"] }).length + slugs({ cats: ["japanese"] }).length;
  assert.equal(slugs({ cats: ["hotpot", "japanese"] }).length, one);
});

test("口味只管自己那一類：火鍋選麻辣鍋，日式照樣全部出現", () => {
  assert.deepEqual(slugs({ cats: ["hotpot", "japanese"], styles: [styleKey("hotpot", "麻辣鍋")] }), ["和一", "鍋一"].sort());
  assert.deepEqual(slugs({ cats: ["hotpot"], styles: [styleKey("hotpot", "麻辣鍋"), styleKey("hotpot", "壽喜燒")] }), ["鍋一", "鍋二"].sort());
  assert.deepEqual(withCats({ ...EMPTY, cats: ["hotpot", "japanese"], styles: ["hotpot:麻辣鍋", "japanese:壽司"] }, ["japanese"]), { cats: ["japanese"], styles: ["japanese:壽司"] });
});

test("不同組是「且」：免費吃或打折，而且要是火鍋", () => {
  assert.deepEqual(slugs({ tags: ["discount", "free-meal"] }), ["燒一", "鍋二"].sort());
  assert.deepEqual(slugs({ tags: ["discount", "free-meal"], cats: ["hotpot"] }), ["鍋二"]);
});

test("分組照點選的順序，每一筆只出現一次；空的類別也留著（才能告訴使用者 0 家）", () => {
  const list = filterOffers(all, { ...EMPTY, cats: ["japanese", "hotpot", "thai"] }, ctx);
  const g = byCats(list, ["japanese", "hotpot", "thai"], (o) => o.category);
  assert.deepEqual(g.map((x) => [x.cat, x.items.length]), [["japanese", 1], ["hotpot", 2], ["thai", 0]]);
  assert.equal(g.reduce((n, x) => n + x.items.length, 0), list.length);
});

test("再點一次取消；不改到原本的陣列", () => {
  const a = ["x"];
  assert.deepEqual(toggled(a, "y"), ["x", "y"]);
  assert.deepEqual(toggled(["x", "y"], "x"), ["y"]);
  assert.deepEqual(a, ["x"]);
});

test("0 家時的建議：點下去真的有那麼多家", () => {
  const f: F = { ...EMPTY, cats: ["thai", "korean"], tags: ["discount"] };
  for (const r of relaxOptions(all, f, ctx)) assert.equal(filterOffers(all, { ...f, ...r.patch }, ctx).length, r.n, r.label);
  assert.ok(relaxOptions(all, f, ctx).length > 0);
});

test("網址：寫進去再讀出來是同一組條件；預設值不寫；別人的參數留著；亂填的不理", () => {
  const f: F = { ...EMPTY, cats: ["hotpot", "japanese"], styles: ["hotpot:麻辣鍋"], tags: ["gift"], whens: ["day"], zero: true, sort: "free", q: "鍋 & 飯" };
  const s = writeUrl(f, EMPTY, "?utm=1");
  assert.deepEqual({ ...EMPTY, ...readUrl(s) }, f);
  assert.ok(s.includes("utm=1"));
  assert.equal(writeUrl(EMPTY, EMPTY, "").replace("?", ""), "");
  const bad = { ...EMPTY, ...readUrl("?cat=hotpot,xxx,__proto__&style=abc&tag=zzz&gift=1&when=never&sort=hack&km=-3") };
  assert.deepEqual(bad.cats, ["hotpot"]);
  for (const k of ["styles", "tags", "gifts", "whens"] as const) assert.deepEqual(bad[k], [], k);
  assert.equal(bad.sort, "");
  assert.ok(bad.radius >= 0);
});

const deal = (p: Partial<Deal>): Deal => ({ id: Math.random().toString(36), brand: "7-ELEVEN", key: "seven", text: "", kind: "off", channel: "any", src: { title: "t", url: "https://a.tw", date: "2026-12-25", site: "a.tw" }, at: "2026-12-25", ...p });
const data: DealData = {
  brands: [{ key: "a", name: "鍋", cat: "hotpot" }, { key: "seven", name: "7-ELEVEN", cat: "store" }, { key: "b", name: "和", cat: "japanese" }],
  deals: [deal({ key: "a", text: "套餐買一送一", kind: "bogo" }), deal({ text: "咖啡第2杯10元", kind: "second" }), deal({ key: "b", text: "全單 9 折" })],
};
const keys = (p: Partial<DealF>) => dealList(data, { ...EMPTY_DEAL, ...p }, "2026-12-25").map((x) => x.b.key).sort();

test("沒有壽星那邊：類別、優惠種類都能多選", () => {
  assert.deepEqual(keys({ cats: ["hotpot", "store"] }), ["a", "seven"]);
  assert.deepEqual(keys({ kinds: ["bogo", "second"] }), ["a", "seven"]);
  assert.deepEqual(keys({ kinds: ["bogo", "second"], cats: ["store"] }), ["seven"]);
});

test("混選火鍋＋超商：火鍋照預設 5 公里，超商不限；自己拉過就全部照拉的", () => {
  const f = { cats: ["hotpot", "store"] as DealF["cats"], radius: AUTO_RADIUS };
  assert.deepEqual([radiusFor(f, "hotpot"), radiusFor(f, "store")], [5, 0]);
  assert.deepEqual([radiusFor({ ...f, radius: 3 }, "hotpot"), radiusFor({ ...f, radius: 3 }, "store")], [3, 3]);
});

test("沒有壽星的網址：來回一致，沒有資料的類別不收", () => {
  const f: DealF = { ...EMPTY_DEAL, cats: ["hotpot", "store"], kinds: ["bogo", "off"], today: true };
  const have = (c: string) => ["hotpot", "store"].includes(c);
  assert.deepEqual({ ...EMPTY_DEAL, ...readDealUrl(writeDealUrl(f, EMPTY_DEAL), have) }, f);
  assert.deepEqual(readDealUrl("?cat=thai,hotpot", have).cats, ["hotpot"]);
});

test("同一則優惠好幾家媒體寫：只留一則，留有寫明期限的", () => {
  const g = { guess: true as const };
  const one = dedupeDeals([deal({ text: "酷聖霜霜淇淋加購價45元", kind: "points", until: "2027-01-03", ...g }), deal({ text: "酷聖霜霜淇淋加購價45元", until: "2027-01-19" })]);
  assert.deepEqual(one.map((d) => [d.until, d.guess]), [["2027-01-19", undefined]]);
  assert.equal(dedupeDeals([deal({ text: "莓莓冰茶買一送一", kind: "bogo" }), deal({ text: "莓莓冰茶買1送1", kind: "bogo" })]).length, 1);
  assert.equal(dedupeDeals([deal({ text: "外帶買大送大/外送買大送小849元起" }), deal({ text: "外帶買大送大或外送買大送小特價849元" })])[0].text, "外帶買大送大/外送買大送小849元起", "「起」不能不見");
});

test("拿不準就不併：品項、數字、期限、星期限制、品牌不同", () => {
  const two = (a: Partial<Deal>, b: Partial<Deal>, why: string) => assert.equal(dedupeDeals([deal(a), deal(b)]).length, 2, why);
  two({ text: "大杯美式買1送1" }, { text: "大杯拿鐵買1送1" }, "品項不同");
  two({ text: "珍珠奶茶2杯88元" }, { text: "珍珠奶茶12杯480元" }, "數字不同");
  two({ text: "燕麥拿鐵第2杯10元", until: "2026-12-27" }, { text: "燕麥拿鐵第2杯10元", until: "2027-01-05" }, "兩檔期限都寫明");
  two({ text: "每週一、二指定美式買一送一", guess: true }, { text: "指定美式買一送一" }, "星期限制");
  two({ text: "大杯卡布奇諾、恐龍巧克力歐蕾買1送1", guess: true, until: "2027-01-02" }, { text: "恐龍巧克力歐蕾大杯買一送一", until: "2027-01-05" }, "會少掉卡布奇諾");
  two({ text: "莓莓冰茶買一送一", key: "x" }, { text: "莓莓冰茶買一送一", key: "y" }, "品牌不同");
});

test("同一家的不同寫法算同一個品牌；不相干的不併", async () => {
  const { brandKey, brandName } = await import("../src/lib/brand-names");
  for (const [a, b] of [["!+? CAFE RESERVE", "7-ELEVEN"], ["!+?cafereserve不可思議咖啡館", "7-11"], ["不可思議茶bar", "統一超商"], ["Dairy Queen", "DQ"], ["ug", "UG 樂己"], ["可不可熟成茶行", "可不可熟成紅茶"], ["85℃", "85度C"], ["椒頌", "椒頌麻辣火鍋"]]) assert.equal(brandKey(a), brandKey(b), `${a}＝${b}`);
  assert.equal(brandName("!+? CAFE RESERVE"), "7-ELEVEN");
  assert.equal(brandName("85℃"), "85度C");
  assert.equal(brandName("石二鍋"), "石二鍋", "沒有別名的照原樣");
  for (const [a, b] of [["椒頌台菜料理", "椒頌"], ["或者咖啡", "或者新州屋"], ["Garden City大巨蛋", "7-ELEVEN"]]) assert.notEqual(brandKey(a), brandKey(b));
});
