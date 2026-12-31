// 手搖頁的規則：會員、品項＋預算、哪些算手搖、重複優惠、這一區有沒有店
import { test } from "node:test";
import assert from "node:assert/strict";
import { dealNeedsMember, isAbroad, isDrinkBrand, isDrinkDeal, menuHits, regionalKeys, sameDealText } from "../src/lib/drink-rules";
import { canonDrinks, emptyDrinks, keyOf, mergeDeals, type DealItem } from "../src/lib/agents/drinks";
import type { MenuRow } from "../src/lib/menu";

test("要不要會員：「非會員也可以」「不用加入」不算", () => {
  assert.equal(dealNeedsMember({ text: "買一送一", conditions: "限會員" }), true);
  assert.equal(dealNeedsMember({ text: "買一送一", channel: "app" }), true);
  assert.equal(dealNeedsMember({ text: "買一送一", conditions: "非會員也可以" }), false);
  assert.equal(dealNeedsMember({ text: "買一送一", conditions: "不用加入會員" }), false);
});

test("品項＋預算要是同一杯", () => {
  const row = (name: string, l: number) => ["k", "unknown", name, 0, l, 0, 0, ""] as unknown as MenuRow;
  const rows = [row("珍珠鮮奶茶", 65), row("冬瓜茶", 30)];
  assert.equal(menuHits(rows, "鮮奶茶", 40).length, 0);
  assert.equal(menuHits(rows, "鮮奶茶", 70).length, 1);
  assert.equal(menuHits(rows, "冬瓜", 40).length, 1);
  assert.equal(menuHits(rows, "某某茶店", 40, true).length, 1); // 搜品牌名：只看預算
});

test("哪些優惠放進手搖頁", () => {
  for (const x of ["LINE禮物", "超商", "foodpanda", "Uber Eats"]) assert.equal(isDrinkBrand(x), false, x);
  for (const x of ["50嵐", "全家", "麥當勞", "清心福全"]) assert.equal(isDrinkBrand(x), true, x);
  assert.equal(isDrinkDeal("麥當勞", "大薯、雞塊買1送1"), false);
  assert.equal(isDrinkDeal("麥當勞", "大杯冰奶茶第二杯半價"), true);
  assert.equal(isDrinkDeal("全家", "熱白烏龍茶 29 元"), true);
  for (const x of ["思樂冰全品項第二件半價", "Let’s Tea全品項第二件8折", "黃金蕎麥歐蕾2杯80元", "芋頭戀乳單杯39元"]) assert.equal(isDrinkDeal("7-ELEVEN", x), true, x);
  for (const x of ["玉米濃湯單杯特價29元", "茶葉蛋買一送一", "指定零食糖果 75 折"]) assert.equal(isDrinkDeal("7-ELEVEN", x), false, x);
  assert.equal(isDrinkDeal("大茗", "消費滿 299 元送紅包袋"), true);
});

test("同一則優惠的不同寫法才合併；品項不同是兩則", () => {
  assert.equal(sameDealText("莓莓冰茶買一送一", "莓莓冰茶買1送1"), true);
  assert.equal(sameDealText("大杯珍珠奶茶買一送一", "珍珠奶茶大杯買1送1（限門市）"), true);
  assert.equal(sameDealText("珍珠奶茶買一送一", "那堤拿鐵買一送一"), false);
  const s = emptyDrinks();
  const it = (text: string): DealItem => ({ brand: "50嵐", cat: "drinks", text, kind: "bogo", from: "", until: "2026-12-25", days: [], channel: "any", conditions: "" });
  mergeDeals(s, [it("四季春買一送一"), it("波霸奶茶買一送一"), it("四季春買1送1")], { title: "t", url: "u", date: "2026-12-23" } as never, "50嵐 優惠", "2026-12-23");
  assert.deepEqual(s.deals.map((d) => d.text).sort(), ["四季春買1送1", "波霸奶茶買一送一"].sort());
});

test("同品牌不同寫法合併，不是品牌的拿掉", () => {
  assert.equal(keyOf("迷克夏"), keyOf("迷客夏"));
  const s = emptyDrinks();
  s.brands = { 功夫茶: { name: "功夫茶" }, 手作功夫茶: { name: "手作功夫茶" }, line禮物: { name: "LINE禮物" } };
  const d = (key: string, text: string) => ({ id: key, brand: key, key, text, kind: "bogo", until: "2026-12-25", channel: "any", src: { date: "2026-12-20" }, at: "2026-12-20" }) as never;
  s.deals = [d("功夫茶", "莓莓冰茶買一送一"), d("手作功夫茶", "莓莓冰茶買1送1"), d("line禮物", "黑糖珍珠撞奶買1送1")];
  canonDrinks(s, {}, {});
  assert.deepEqual(Object.keys(s.brands), ["功夫茶"]);
  assert.equal(s.deals.length, 1);
});

test("這裡沒有店：收錄完整又只在少數縣市的才說沒有，其他算還沒收錄", () => {
  const many = (k: string, n: number, cities: string[]) => Array.from({ length: n }, (_, i) => [k, "店", cities[i % cities.length]] as const);
  const all = ["臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市", "基隆市", "新竹市"];
  const rows = [...many("連鎖", 40, all), ...many("地方", 12, ["高雄市", "臺南市"]), ...many("收錄不全", 6, ["臺北市"]), ...many("不知店數", 12, ["臺北市"])];
  assert.deepEqual([...regionalKeys(rows, new Map([["連鎖", 45], ["地方", 13], ["收錄不全", 305]]))], ["地方"]);
});

test("國外門市的商品不當成台灣新品", () => {
  assert.equal(isAbroad("日本星巴克達摩喝完咖啡才睜眼！東京烘焙工坊元旦開賣，羊年黑白馬克杯", "星巴克"), true);
  assert.equal(isAbroad("韓國星巴克笑笑羊聯名來了！", "星巴克"), true);
  assert.equal(isAbroad("星巴克跨年開喝紫耀抹茶！2027招財貓新品", "星巴克"), false);
  assert.equal(isAbroad("日本星巴克同款達摩杯來了，台灣 1/5 開賣", "星巴克"), false); // 有寫台灣
  assert.equal(isAbroad("來自日本的一蘭拉麵新口味", "一蘭拉麵"), false); // 日本品牌在台灣
});
