import assert from "node:assert/strict";
import { test } from "node:test";
import { cakeName, CAKE_SOURCES, cakeBrands, checkCakes, cleanCakes, sizesIn, type CakeState } from "../src/lib/agents/cakes";
import { hoursText, kindOf, mergeShops } from "../src/lib/cake-shops";
import { CAKE_BRANDS, cakeBrandOf, flavorsIn, priceRanges, sixInch, sizesText } from "../src/lib/cakes";

test("品名：去掉尺寸、取貨方式、宣傳語、英文名", () => {
  const cases: [string, string][] = [
    ["茉香桃韻 ( 6吋 )｜門市取貨", "茉香桃韻"],
    ["伯爵茶鮮奶油蛋糕 6吋/8吋(含布丁內餡)【門市自取-取貨時付款】", "伯爵茶鮮奶油蛋糕"],
    ["鮮奶油巧克力蛋糕 8吋-18吋 【門市自取】", "鮮奶油巧克力蛋糕"],
    ["黑森林蛋糕 8-18吋【門市自取】", "黑森林蛋糕"],
    ["【限店取】芋泥蒙布朗 5-8吋【芋頭蛋糕/布丁】", "芋泥蒙布朗"],
    ["草莓海綿蛋糕 - 9吋 - 台北晶華店取貨", "草莓海綿蛋糕"],
    ["玫瑰花園Rose Garden", "玫瑰花園"],
    ["法式鮮奶乳酪蛋糕 GF702", "法式鮮奶乳酪蛋糕"],
    ["櫻桃黑森林蛋糕＊限門市自取＊", "櫻桃黑森林蛋糕"],
    ['6" 波士頓派', "波士頓派"],
  ];
  for (const [a, b] of cases) assert.equal(cakeName(a), b, a);
});

test("尺寸：單一、斜線、範圍、英吋符號", () => {
  assert.deepEqual(sizesIn("蛋糕 6吋/8吋"), ["6吋", "8吋"]);
  assert.deepEqual(sizesIn("蛋糕 5-8吋"), ["5吋", "8吋"]);
  assert.deepEqual(sizesIn('6"波士頓派'), ["6吋"]);
  assert.deepEqual(sizesIn("生乳捲"), []);
});

test("不是蛋糕、組合、價格怪的不收；同款不同尺寸合併；重複尺寸只留最低", () => {
  const { items, ranked } = cleanCakes([
    { title: "芋見香緹 生日蛋糕", sizes: [["8吋", 950], ["6吋", 690], ["6吋", 720]], sold: 10 },
    { title: "【4吋圓形生日蛋糕】芋見香緹蛋糕", sizes: [["4吋", 450]], sold: 20 },
    { title: "牛軋糖禮盒", sizes: [["", 500]], sold: 99 },
    { title: "原味蛋糕 6吋 + 巴斯克 4吋", sizes: [["", 999]] },
    { title: "零元蛋糕", sizes: [["6吋", 0]] },
    { title: "黑森林", sizes: [["6吋", 700]], sold: 5 },
    { title: "草莓", sizes: [["6吋", 700]], sold: 50 },
  ]);
  assert.equal(ranked, true);
  assert.deepEqual(items.map((i) => i.n), ["草莓", "芋見香緹蛋糕", "黑森林"]);
  assert.deepEqual(items[1].s, [["4吋", 450], ["6吋", 690], ["8吋", 950]]);
  assert.equal(items[0].hot, 1);
});

test("口味只看寫到的字；起士公爵的店名不算起司", () => {
  assert.deepEqual(flavorsIn("芋見香緹", "香草戚風蛋糕＋大甲芋泥＋滑嫩布丁"), ["芋泥", "布丁"]);
  assert.deepEqual(flavorsIn("玫瑰花園"), []);
  assert.deepEqual(flavorsIn("起士公爵 蜂蜜蛋糕"), ["蜂蜜楓糖"]);
  assert.deepEqual(flavorsIn("鮮奶油香草蛋糕"), ["香草"]);
});

test("價格區間分尺寸、照大小排；沒寫尺寸另外一類", () => {
  const r = priceRanges([
    { n: "a", s: [["6吋", 690], ["8吋", 950], ["12吋", 2100]], f: [] },
    { n: "b", s: [["切片", 70], ["6吋", 550]], f: [] },
    { n: "c", s: [["", 380]], f: [] },
  ]);
  assert.deepEqual(r.map((x) => [x.size, x.lo, x.hi]), [["單片・小蛋糕", 70, 70], ["6 吋", 550, 690], ["8 吋", 950, 950], ["10 吋以上", 2100, 2100], ["", 380, 380]]);
  assert.equal(sizesText({ n: "x", s: [["", 990], ["", 1290]], f: [] }), "990–1,290 元");
  assert.equal(sixInch([]), null); // 品牌太少不給行情
});

test("地圖店名對品牌：不會把別家店當成連鎖", () => {
  for (const [n, k] of [["85度C 永和永貞店", "85c"], ["85℃", "85c"], ["聖瑪莉 南昌店", "sunmerry"], ["紅葉蛋糕", "hongyeh"], ["Lady M", "ladym"], ["順成蛋糕 忠孝店", "shuncheng"]]) assert.equal(cakeBrandOf(n), k, n);
  for (const n of ["紅葉小館", "順成五金行", "福利社", "福利中心", "小糖村民宿", "一心麵包", "Lady Moon"]) assert.equal(cakeBrandOf(n), undefined, n);
  assert.equal(kindOf({ category: "amenity", type: "cafe", name: "85度C" }), "cake");
  assert.equal(kindOf({ category: "shop", type: "bakery", name: "脆皮雞蛋糕" }), null);
  assert.equal(kindOf({ category: "highway", type: "bus_stop", name: "85度C" }), null);
});

test("營業時間翻成中文；看不懂的寧可不顯示", () => {
  assert.equal(hoursText("Mo-Su 11:00-21:00"), "每天 11:00-21:00");
  assert.equal(hoursText("Mo-Fr 09:00-20:00; Su off"), "週一到週五 09:00-20:00；週日 休");
  assert.equal(hoursText('Mo "by appointment"'), undefined);
  assert.equal(hoursText(undefined), undefined);
});

test("附近店家：同品牌太近只留本站的，照距離排", () => {
  const c = { lat: 25.03, lon: 121.5 };
  const cakes = { brands: [], sweet: [["sunmerry", "SUNMERRY 聖瑪莉", "85 折"]] as [string, string, string][] };
  const rows = [["sunmerry", "南昌店", "臺北市", "中正區", 25.0301, 121.5, 1, "南昌路 1 號"]] as Parameters<typeof mergeShops>[3];
  const osm = [
    { id: "n1", name: "聖瑪莉", lat: 25.0302, lon: 121.5, kind: "cake" as const, brand: "sunmerry" },
    { id: "n2", name: "小甜點店", lat: 25.031, lon: 121.5, kind: "cake" as const },
    { id: "n3", name: "太遠蛋糕", lat: 25.2, lon: 121.5, kind: "cake" as const },
  ];
  const l = mergeShops(c, 1500, osm, rows, cakes);
  assert.deepEqual(l.map((s) => s.id), ["ownsunmerry25.0301,121.5", "n2"]);
});

test("每個來源都有對應的品牌", () => {
  for (const s of CAKE_SOURCES) assert.ok(CAKE_BRANDS.some((b) => b.key === s.key), s.key);
  assert.equal(new Set(CAKE_SOURCES.map((s) => s.key)).size, CAKE_SOURCES.length);
});

const shop = (n: number) => Array.from({ length: n }, (_, i) => `<div class="name">水果蛋糕${String.fromCharCode(65 + i)}號${"甲乙丙丁戊己庚辛"[i]}</div><div class="offers">NT$ ${900 + i}</div>`).join("");
test("官網改版或只載到一半：先留舊的；3 天內不重讀；45 天沒成功就不顯示", async () => {
  const st: CakeState = {};
  let body = shop(8);
  let status = 200;
  let calls = 0;
  const get = (async (url: string) => (calls++, { status: url.includes("bestbakery") ? status : 404, text: body, finalUrl: url })) as unknown as Parameters<typeof checkCakes>[4];
  const run = (d: string) => checkCakes(st, d, () => 1e9, 12, get, async () => true);
  await run("2026-12-01");
  assert.equal(st.shuncheng.items?.length, 8);
  const n = calls;
  await run("2026-12-03");
  assert.equal(calls, n);
  body = shop(2);
  assert.ok((await run("2026-12-04")).failed.includes("shuncheng"));
  assert.equal(st.shuncheng.items?.length, 8);
  await run("2026-12-07"); // 連續第二次才相信真的變少
  assert.equal(st.shuncheng.items?.length, 2);
  status = 500;
  await run("2026-12-10");
  await run("2026-12-13");
  assert.equal(st.shuncheng.items?.length, 2);
  assert.equal(cakeBrands(st, "2026-12-20").length, 1);
  assert.equal(cakeBrands(st, "2027-02-01").length, 0);
  assert.equal(st.sunmerry.items, undefined);
});
