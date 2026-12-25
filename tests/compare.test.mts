import assert from "node:assert/strict";
import { test } from "node:test";
import { addUnits, brandKeys, finder, itemUnitText, kindFor, kindOf, kindOfQuery, KINDS, mergeSize, plainUnit, sameName, sizeOf, unitLine, unitNote, unitText } from "../src/lib/compare";
import { itemEmoji } from "../src/lib/item-emoji";
import { checkPlaza, keepUseful, linkPrices, packText, plazaPage, PLAZA_CATS } from "../src/lib/agents/prices";
import { marketBooks, type MarketState } from "../src/lib/agents/market";
import type { MarketItem } from "../src/lib/market";

const T = "2026-12-24";
const item = (n: string, p: number, more: Partial<MarketItem> = {}): MarketItem => ({ n, p, k: "off", u: "瓶", c: "chill", ...more });

test("規格：總量、範圍不換算、加上送的片數、線上的包裝規格", () => {
  assert.equal(sizeOf("桂格奇亞籽麥片30gx10").g, 300);
  assert.equal(sizeOf("光泉果汁牛乳(200ml*6入)").ml, 1200);
  assert.equal(sizeOf("飛想茶 1.5L").ml, 1500);
  assert.equal(sizeOf("雞腿 250~300g").g, undefined);
  assert.equal(sizeOf("柔芙抽取式衛生紙(120抽*20包)").抽, 2400);
  assert.equal(sizeOf("康乃馨超薄御守棉25.5cm(16片x3入贈6片)").片, 54);
  assert.equal(mergeSize("光泉果汁牛乳-200ml", "200ml毫升 x 1 x 6Bottle瓶").ml, 1200);
  assert.equal(packText("250毫升x1x6瓶"), "250毫升×6瓶");
  assert.equal(packText("350克x1x1包"), "350克");
});

test("同款：寫法不同算一樣；口味、品牌、脂肪不同不算", () => {
  assert.ok(sameName("DARLIE好來清新薄荷漱口水(無酒精配方)(500ml)", "好來清新薄荷漱口水(無酒精)500ml"));
  assert.ok(sameName("澎澎香浴乳-水嫩清爽型(850g)", "澎澎香浴乳-水嫩清爽型850g"));
  assert.equal(sameName("義美全脂鮮乳(2000ml)", "義美低脂鮮乳2000ml"), 0);
  assert.equal(sameName("Casa奶茶(300g)", "3點1刻奶茶300g"), 0);
  assert.equal(sameName("好來清新綠茶漱口水(500ml)", "好來清新薄荷漱口水500ml"), 0);
  assert.equal(sameName("馬玉山黑芝麻糊(30gx12入)", "馬玉山山藥黑芝麻糊 30克x12"), 0);
  assert.equal(sameName("好自在熊抱散熱安睡褲(L號2片)", "好自在熊抱安睡褲XL 2片"), 0);
  assert.ok(sameName("蕾妮亞極吸好眠晚安褲褲型衛生棉XL(2片)", "蕾妮亞極吸好眠晚安褲衛生棉XL"));
  assert.equal(sameName("義美草莓QQ糖白巧克球(50g)", "義美草莓QQ糖巧克球135g"), 0);
});

test("找另一家：同規格直接比價，容量不同另外標；秤重的只比單價", () => {
  const other = [
    { ...item("金蘭薄鹽醬油500ml", 54), id: "1" },
    { ...item("林鳳營全脂鮮乳1857ml", 175), id: "2" },
    { ...item("美國牛肩里肌火鍋肉片200g", 180), id: "3" },
  ];
  const f = finder(other);
  assert.equal(f(item("金蘭薄鹽醬油(590ml)", 61)).alt?.id, "1");
  assert.equal(f(item("林鳳營全脂鮮乳(1857ml)", 169)).same?.id, "2");
  assert.deepEqual(f(item("毛寶洗衣精(3500g)", 118)), {});
  assert.equal(f(item("美國牛肩里肌火鍋肉片約200g", 86, { u: "100公克" })).same, undefined);
});

test("單位價格：秤重的不再除一次、毫升不寫成克、離譜的不算", () => {
  const pork = plainUnit(item("豬五花肉條(帶皮)約350g", 44, { u: "100公克" }))!;
  assert.equal(unitText(pork, pork.v), "每 100 克 44 元");
  const wash = addUnits([
    item("好來漱口水(500ml)", 99, { c: "care" }),
    item("百齡漱口水(750ml)", 100, { c: "care" }),
    item("白人漱口水(500ml)", 90000, { c: "care" }),
  ]);
  assert.equal(itemUnitText(kindOf("mouth")!, wash[0]), "每 100 毫升 19.8 元");
  assert.equal(wash[2].x, undefined);
});

test("每個商品都有單位售價", () => {
  const u = (n: string, p: number, unit: string) => unitLine({ n, p, u: unit });
  assert.equal(u("可口可樂(1250ml)", 32, "瓶"), "每 100 毫升 2.56 元");
  assert.equal(u("加仕沛鈣PX錠(150錠)", 500, "罐"), "每錠 3.33 元");
  assert.equal(u("吳郭魚(大)約400~600g", 75, "尾"), "約每 100 克 15 元");
  assert.equal(u("歐樂B牙線(2個入)", 64, "卡"), "每個 32 元");
  assert.equal(u("三槍長袖衫-黑L(1件)", 339, "件"), "每件 339 元");
  // 跟價錢一模一樣的不重複寫
  assert.equal(unitNote({ n: "三槍長袖衫-黑L(1件)", p: 339, u: "件" }), "");
  assert.notEqual(unitNote({ n: "可口可樂(1250ml)", p: 32, u: "瓶" }), "");
});

test("商品圖示：日用品不會因為香味變成食物", () => {
  const e = (n: string, c: MarketItem["c"]) => itemEmoji({ n, c });
  assert.equal(e("貓咪雞肉罐(80g)", "other"), "🐱");
  assert.equal(e("黑貓新油性噴霧殺蟲劑600ml", "home"), "🦟");
  assert.equal(e("起司熱狗(300g)", "frozen"), "🌭");
  assert.equal(e("檸檬洗碗精(1000g)", "home"), "🧻");
  assert.equal(e("牛奶沐浴乳(1000g)", "care"), "🧴");
  assert.equal(e("牛奶巧克力(100g)", "snack"), "🍫");
  assert.equal(e("富士蘋果(4入)", "fresh"), "🍎");
  assert.equal(e("湖池屋三角脆酥-香濃玉米濃湯口味(70g)", "snack"), "🍪");
  assert.equal(e("不認得的東西", "drink"), "🥤");
});

test("分類：常見的混淆", () => {
  const k = (n: string, c: MarketItem["c"]) => kindFor(n, c)?.key;
  assert.equal(k("瑞穗鮮乳(1858ml)", "chill"), "milk");
  assert.notEqual(k("BALANSE倍樂事98%無加糖黑巧克力(50g)", "snack"), "chips");
  assert.notEqual(k("乖乖玉米脆條-巧克力160g", "snack"), "choco");
  assert.notEqual(k("鮮奶油蛋糕(200g)", "chill"), "milk");
  assert.notEqual(k("義美無加糖鮮奶豆奶900ml", "chill"), "milk");
  assert.equal(new Set(KINDS.map((x) => x.key)).size, KINDS.length);
});

test("搜尋字對到種類：整站搜要剛好是那樣東西", () => {
  assert.equal(kindOfQuery("鮮奶", true)?.key, "milk");
  assert.equal(kindOfQuery("衛生紙", true)?.key, "tissue");
  for (const q of ["咖啡", "麥當勞", "火鍋", "", "茶"]) assert.equal(kindOfQuery(q, true), undefined, q);
});

/* ── 萬家福線上：讀頁面 ── */
const V = "500ml毫升 x 1 x 1Bottle瓶";
const tile = (id: string, n: string, z: string, now: number, was = 0, label = "") => {
  const old = was ? `<div class="original-price"><i>$ ${was}</i></div>` : "";
  return `<div class="hot-recommend-item" data-pid="${id}" data-name="${n}" data-variant="${z}" data-price="${now}" data-category="x" data-ifavailable="true"><span class="active-desc">${label}</span><div class="current-price"><em>$${now}</em></div>${old}</div>`;
};
test("一格商品：特價、買一送一、第二件、任選；商城、酒、嬰兒奶粉不收", () => {
  const html = [
    tile("1", "好茶500ml※實際到貨效期約4天以上", V, 20, 40),
    tile("2", "好水500ml", V, 39),
    tile("3", "優格500ml", V, 158, 0, "買一送一"),
    tile("4", "可樂500ml", V, 40, 0, "第2件5折"),
    tile("5", "牙膏500ml", V, 100, 0, "2件$135"),
    tile("6", "商城的茶", "單一規格", 20),
    tile("7", "金牌啤酒500ml", V, 30),
    tile("8", "嬰兒配方奶粉500ml", V, 300),
    tile("9", "好茶箱購500ml", V, 300),
  ].join("");
  const { items } = plazaPage(html, "drink");
  assert.deepEqual(
    items.map((i) => [i.id, i.k, i.p, i.r ?? 0]),
    [["1", "off", 20, 0], ["2", "off", 39, 1], ["3", "bogo", 79, 0], ["4", "second", 30, 0], ["5", "off", 68, 0]],
  );
  assert.equal(items[0].n, "好茶500ml");
  assert.equal(items[2].t, "2 瓶 158 元");
});

const page = (n: number) => Array.from({ length: n }, (_, i) => tile(String(1000 + i), `測試茶${i}號500ml`, V, 20, 40)).join("");
const deps = (n: number, over: object = {}) => ({
  gap: 0,
  robots: async () => true,
  get: (async (u: string) => ({ status: 200, finalUrl: u, text: /start=0&/.test(u) ? page(n) : "" })) as never,
  write: (async () => {}) as never,
  ...over,
});
test("一輪讀幾類：第一次 6 類、之後 2 類；3 天內不重讀；突然少一半先留舊的", async () => {
  const time = () => 9e9;
  const s: MarketState = {};
  assert.equal((await checkPlaza(s, T, time, deps(20))).read.length, 6);
  for (let i = 0; i < 12; i++) await checkPlaza(s, T, time, deps(20));
  assert.equal(Object.values(s.plaza!.cats!).filter((c) => c.at === T).length, PLAZA_CATS.length);
  assert.deepEqual(await checkPlaza(s, "2026-12-26", time, deps(20)), { read: [], failed: [], left: 0 });
  const r = await checkPlaza(s, "2026-12-27", time, deps(6));
  assert.equal(r.read.length, 0);
  assert.equal(r.failed.length, 2);
  assert.equal(s.plaza!.cats![PLAZA_CATS[0].id].at, T);
  // 時間不夠、網站不准讀：都不讀
  assert.equal((await checkPlaza({}, T, () => 60_000, deps(20))).read.length, 0);
  assert.equal((await checkPlaza({}, T, time, deps(20, { robots: async () => false }))).read.length, 0);
});

test("只留用得到的；兩家標上同款；沒讀到線上價時全聯照舊", () => {
  const plaza = Array.from({ length: 60 }, (_, i) =>
    item(`品牌${"甲乙丙丁戊己庚辛壬癸"[i % 10]}${"天地人和風雷"[Math.floor(i / 10)]}鮮乳900ml`, 60 + i, { id: String(i), z: "900毫升x1x1瓶", r: 1 }),
  );
  assert.equal(keepUseful(plaza, []).length, 25);
  const px = [item("品牌癸雷鮮乳(900ml)", 100)];
  assert.ok(keepUseful(plaza, px).some((i) => i.id === "59"));
  const l = linkPrices(px, plaza);
  assert.equal(l.px[0].s, "59");
  assert.equal(l.plaza[0].z, undefined);
  const state: MarketState = { pxmart: { page: "https://x", at: T, until: T, items: px } };
  assert.deepEqual(marketBooks(state, T).map((b) => b.key), ["pxmart"]);
  const both = marketBooks(state, T, { items: plaza, at: T });
  assert.deepEqual(both.map((b) => [b.key, b.online ?? 0]).sort(), [["plaza", 1], ["pxmart", 0]]);
});

test("品名開頭認得出品牌；產地、口味、形容詞不算", () => {
  const hit = (a: string, b: string) => brandKeys(a).some((x) => brandKeys(b).includes(x));
  for (const [a, b] of [["一匙靈抗菌EX洗衣精補充包(1.5kg)", "一匙靈制菌超濃縮洗衣精-3Kg"], ["DARLIE好來超氟牙膏(180g)", "好來全亮白牙膏"], ["Tide汰漬2倍超濃縮洗衣精(3.69L)", "汰漬2倍超濃縮洗衣精"], ["M&M’S牛奶巧克力", "M&M's花生巧克力"], ["Dr.P ProX科研輕柔護墊", "Dr.P科研輕柔護墊"], ["【 麗仕】精油香氛沐浴乳", "麗仕柔亮洗髮乳"]]) assert.ok(hit(a, b), `${a} ${b}`);
  for (const [a, b] of [["冷凍毛豆", "冷凍玉米"], ["義大利直麵", "義大利醋"], ["巧克力派", "巧克力棒"], ["抗菌洗手乳", "抗菌濕紙巾"], ["義美鮮乳", "光泉鮮乳"]]) assert.ok(!hit(a, b), `${a} ${b}`);
  assert.deepEqual(brandKeys("Premium 特級初榨"), []);
});

test("線上「一組」沒寫幾瓶、價錢又差一大截：分不出來就不當同款", () => {
  const one = item("韋恩特濃咖啡(320ml)", 20, { u: "罐", a: 1, t: "4罐79元" });
  const link = (more: Partial<MarketItem>) => linkPrices([one], [item("韋恩特濃咖啡320ml", 79, { id: "1", ...more })]).px[0];
  assert.equal(link({ u: "組" }).s, undefined);
  assert.equal(link({ u: "組" }).l, undefined);
  assert.equal(link({ u: "罐" }).s, "1"); // 單位寫清楚的照樣比
  assert.equal(linkPrices([one], [item("韋恩特濃咖啡320ml", 28, { id: "1", u: "組" })]).px[0].s, "1"); // 價錢接近：就是一罐
});
