import assert from "node:assert/strict";
import { test } from "node:test";
import { byUrgency, daysLeft, dealList, EMPTY_DEAL, isLive, lastDay, usableOn, type Deal, type DealData } from "../src/lib/deals";
import type { DealItem } from "../src/lib/agents/drinks";
import { beforeDay, checkDeals, emptyFoodDeals, foldDeals, guardDeal, hasBirthdayToo, isFoodDealTitle, linkFood, mergeFoodDeals, reviewDeals, splitDeals, tidyFoodDeals } from "../src/lib/agents/food-deals";
import { readFirst } from "../src/lib/agents/run";
import type { Offer } from "../src/lib/offers";

const TODAY = "2026-12-23";
const item = (p: Partial<DealItem>): DealItem => ({ brand: "石二鍋", cat: "hotpot", text: "套餐買一送一", kind: "bogo", from: "", until: "", days: [], channel: "any", conditions: "", ...p });
const src = (p: Partial<Deal["src"]> = {}) => ({ title: "t", url: "https://a.tw/1", date: TODAY, site: "a.tw", ...p });
const deal = (p: Partial<Deal>): Deal => ({ id: "1", brand: "石二鍋", key: "石二鍋", text: "套餐買一送一", kind: "bogo", channel: "any", src: src(), at: TODAY, ...p });

test("限星期幾的優惠：截止日前最後一個那天過了，就算結束", () => {
  const mon = deal({ days: [1], until: "2026-12-31" }); // 12/31 是週四，最後一個週一是 12/28
  assert.equal(lastDay(mon), "2026-12-28");
  assert.deepEqual([isLive(mon, "2026-12-28"), isLive(mon, "2026-12-29"), daysLeft(mon, "2026-12-28")], [true, false, 0]);
  assert.equal(lastDay(deal({ days: [2, 4], until: "2026-12-31" })), "2026-12-31"); // 截止日當天就能用
  assert.equal(lastDay(deal({ until: "2026-12-31" })), "2026-12-31"); // 沒限星期幾
  assert.equal(lastDay(deal({ days: [1], until: "2026-12-31", guess: true })), "2026-12-31"); // 暫定的期限不推算
  assert.equal(isLive(deal({ days: [1] }), "2026-12-31"), true); // 沒寫期限
});

test("標題：餐廳優惠收，社會、財經、信用卡、國外旅遊不收", () => {
  for (const t of ["肉多多買一送一！石二鍋連２天免費送湯圓", "聖誕吃爆！8大速食「大薯買1送1、比薩買大送大」", "水灣餐廳碧潭店推敬老優惠 65歲以上平日用餐享65折", "萬豪酒店鐵板燒買1送1！午間套餐假日同享優惠", "湊湊火鍋聖誕套餐67折起"]) assert.equal(isFoodDealTitle(t), true, t);
  for (const t of ["信用卡餐廳優惠整理：10家刷卡85折", "王品股價大漲，外資喊買 目標價上調9折", "火鍋店優惠券詐騙，警方提醒民眾", "日本東京自由行美食優惠券懶人包", "餐廳老闆談經營之道", "酒駕撞死人重返舞台！火鍋店邀駐唱祭免費啤酒優惠", "台積電營收創新高"]) assert.equal(isFoodDealTitle(t), false, t);
});

test("讀的順序：最近的壽星文章先讀，再來是一般優惠，都是新的先", () => {
  const q = (url: string, date: string | undefined, kind?: "deal") => ({ url, title: url, source: "s", date, addedAt: TODAY, ...(kind && { kind }) });
  const list = [q("優惠舊", "2026-12-20", "deal"), q("壽星一年前", "2026-01-05"), q("壽星上週", "2026-12-15"), q("優惠新", TODAY, "deal"), q("壽星今天", TODAY)];
  assert.deepEqual(list.sort(readFirst(TODAY)).map((x) => x.url), ["壽星今天", "壽星上週", "優惠新", "優惠舊", "壽星一年前"]);
});

test("一般優惠文章也寫到壽星優惠：兩種都要整理", () => {
  assert.equal(hasBirthdayToo("生日吃到飽免費、姓名對中送牛排", ""), true);
  assert.equal(hasBirthdayToo("12月優惠", "壽星免費，壽星同行半價"), true);
  assert.equal(hasBirthdayToo("12月優惠", "壽星另有優惠"), false);
});

test("飲料歸手搖頁，餐廳歸這裡，同一則只放一邊", () => {
  const list = [
    item({ brand: "50嵐", cat: "drinks", text: "珍珠奶茶買一送一" }),
    item({ brand: "石二鍋", text: "套餐買一送一" }),
    item({ brand: "摩斯漢堡", cat: "fastfood", text: "薑燒珍珠堡及大杯冰紅茶2套168元" }),
    item({ brand: "摩斯漢堡", cat: "fastfood", text: "大杯冰紅茶買一送一" }),
    item({ brand: "麥當勞", cat: "fastfood", text: "大薯買一送一" }),
  ];
  const r = splitDeals(list);
  assert.deepEqual(r.drinks.map((e) => e.text), ["珍珠奶茶買一送一", "大杯冰紅茶買一送一"]);
  assert.equal(r.drinks.length + r.food.length, list.length);
});

test("查核：品牌、數字、日期原文要有；信用卡、壽星、定價不收", () => {
  const text = "石二鍋 12月24日至12月31日 平日套餐 299 元買一送一，持台新信用卡再折 50 元，雙人餐 448 元。壽星送肉盤。";
  const g = (p: Partial<DealItem>, today = TODAY) => guardDeal(item(p), text, TODAY, today);
  assert.equal(g({ text: "平日套餐299元買一送一", until: "2026-12-31" }).item?.until, "2026-12-31");
  assert.match(g({ brand: "築間" }).why!, /原文找不到/);
  assert.match(g({ text: "套餐199元買一送一" }).why!, /數字/);
  assert.match(g({ text: "刷信用卡折50元", kind: "off" }).why!, /信用卡/);
  assert.match(g({ text: "壽星送肉盤", kind: "free" }).why!, /壽星/);
  assert.match(g({ text: "雙人餐448元", kind: "off" }).why!, /定價/);
  assert.ok(guardDeal(item({ brand: "摩斯漢堡", text: "咕咕雞堡及大杯冰紅茶2套158元", kind: "off" }), "摩斯漢堡 咕咕雞堡及大杯冰紅茶 2套158元", TODAY, TODAY).item);
  assert.match(g({ text: "套餐買一送一", until: "2026-12-31" }, "2027-01-01").why!, /已結束/);
  // 飲料、超商的活動價不算「只是定價」
  assert.equal(guardDeal(item({ brand: "全家便利商店", cat: "store", text: "熱白烏龍茶 29 元", kind: "off" }), "全家便利商店 熱白烏龍茶 29 元", TODAY, TODAY).item?.text, "熱白烏龍茶29元");
  // 全形數字、2+1、超商別稱、包裝零食
  assert.equal(guardDeal(item({ brand: "必勝客", cat: "fastfood", text: "２個比薩199元", kind: "off" }), "必勝客 ２個比薩 199 元", TODAY, TODAY).item?.text, "2個比薩199元");
  assert.ok(guardDeal(item({ brand: "壽司郎", cat: "japanese", text: "生鮭魚2+1貫60元", kind: "off" }), "壽司郎 生鮭魚 2+1 貫 60 元", TODAY, TODAY).item);
  assert.ok(guardDeal(item({ brand: "7-ELEVEN", cat: "store", text: "霜淇淋買1送1" }), "小七霜淇淋買1送1", TODAY, TODAY).item);
  assert.match(guardDeal(item({ brand: "7-ELEVEN", cat: "store", text: "霜淇淋買1送1" }), "全家霜淇淋買1送1", TODAY, TODAY).why!, /原文找不到/);
  // 有「超市・超商」分類之後，餅乾、果醬這些買菜會買的也收；酒類不收
  assert.ok(guardDeal(item({ brand: "美廉社", cat: "store", text: "黑雷神餅乾2包30元", kind: "off" }), "美廉社 黑雷神餅乾 2 包 30 元", TODAY, TODAY).item);
  assert.ok(guardDeal(item({ brand: "美廉社", cat: "store", text: "開心果醬優惠價159元", kind: "off" }), "美廉社 開心果醬優惠價159元", TODAY, TODAY).item);
  assert.equal(guardDeal(item({ brand: "美廉社", cat: "store", text: "啤酒第2件6折", kind: "off" }), "美廉社 啤酒第2件6折", TODAY, TODAY).item, undefined);
  assert.ok(guardDeal(item({ brand: "美廉社", cat: "store", text: "大杯拿鐵搭餅乾組合價69元", kind: "off" }), "美廉社 大杯拿鐵搭餅乾組合價69元", TODAY, TODAY).item); // 咖啡的組合照收
  // 原文沒有的日期當沒寫，不照 AI 說的
  assert.equal(g({ until: "2027-03-31" }).item?.until, "");
});

test("同一種優惠的品項合成一則，不同優惠、期間、條件不合", () => {
  const f = (text: string, p: Partial<DealItem> = {}) => item({ brand: "萊爾富", cat: "store", text, kind: "second", until: "2027-01-05", ...p });
  const r = foldDeals([f("大杯特濃美式第2杯5元"), f("大杯特濃拿鐵第2杯5元"), f("特大杯美式第2杯10元"), f("台茶18歐蕾2杯80元", { kind: "off" }), f("黃金蕎麥歐蕾2杯80元", { kind: "off" }), f("大杯奶茶第2杯5元", { conditions: "限APP" }), f("滿百送點心", { kind: "free" }), f("滿兩百送飲料", { kind: "free" })]);
  assert.deepEqual(r.map((e) => e.text), ["大杯特濃美式、大杯特濃拿鐵第2杯5元", "特大杯美式第2杯10元", "台茶18歐蕾、黃金蕎麥歐蕾2杯80元", "大杯奶茶第2杯5元", "滿百送點心", "滿兩百送飲料"]);
  assert.deepEqual(foldDeals([f("卡布奇諾買1送1", { kind: "bogo" }), f("玉米濃湯單杯29元、買1送1", { kind: "bogo" })]).length, 2); // 頓號不留在中間
  const many = foldDeals(Array.from({ length: 9 }, (_, i) => f(`很長很長的飲料名稱${"一二三四五六七八九"[i]}號買1送1`, { kind: "bogo" })));
  assert.equal(many.length, 1);
  assert.match(many[0].text, /等9款買1送1$/);
  assert.ok(many[0].text.length <= 70);
});

test("「某日前」過了就不收；年份依文章日期推算", () => {
  assert.equal(beforeDay("12月19日前訂位享9折", "2026-12-18"), "2026-12-19");
  assert.equal(beforeDay("1/5 前完成訂位", "2026-12-23"), "2027-01-05");
  assert.equal(beforeDay("平日 9 折", TODAY), "");
  const text = "湊湊火鍋 12月19日前訂位享 9 折";
  assert.match(guardDeal(item({ brand: "湊湊火鍋", text: "12月19日前訂位享9折", kind: "off" }), text, "2026-12-18", TODAY).why!, /已截止/);
  assert.equal(guardDeal(item({ brand: "湊湊火鍋", text: "12月19日前訂位享9折", kind: "off" }), text, "2026-12-18", "2026-12-18").item?.until, "2026-12-19");
});

test("對照原文：判斷服務不能用時維持規則結果，說沒有的就刪", async () => {
  const text = "石二鍋套餐買一送一到12月31日";
  const list = [item({ until: "2026-12-31" }), item({ text: "牛肉免費送", kind: "free" })];
  assert.equal((await reviewDeals({ decide: async () => null } as never, list, text)).kept.length, 2);
  const r = await reviewDeals({ decide: async () => ({ d0: { noul: 0.95 }, u0: { noul: 0.1 }, d1: { noul: 0.05 } }) } as never, list, text);
  assert.deepEqual(r.kept.map((e) => [e.text, e.until]), [["套餐買一送一", ""]]);
  assert.equal(r.dropped.length, 1);
  // 規則全刪光就不用再問
  let asked = 0;
  await checkDeals({ decide: async () => (asked++, null) } as never, [item({ brand: "沒寫到的店" })], text, TODAY, TODAY);
  assert.equal(asked, 0);
});

test("合併：不同媒體寫同一件事只留一則，有寫期限的優先", () => {
  const s = emptyFoodDeals();
  mergeFoodDeals(s, [item({})], src(), TODAY);
  assert.equal(s.deals[0].guess, true);
  assert.equal(s.deals[0].until, "2027-01-02");
  mergeFoodDeals(s, [item({ text: "套餐買1送1", until: "2026-12-31" })], src({ url: "https://b.tw/1", date: "2026-12-22" }), TODAY);
  assert.equal(s.deals.length, 1);
  assert.deepEqual([s.deals[0].until, s.deals[0].guess], ["2026-12-31", undefined]);
  // 比較不清楚的報導不會蓋掉有期限的
  mergeFoodDeals(s, [item({})], src({ url: "https://c.tw/1" }), TODAY);
  assert.deepEqual([s.deals.length, s.deals[0].until], [1, "2026-12-31"]);
  // 不同檔期、不同內容各自一則
  mergeFoodDeals(s, [item({ until: "2027-01-31" }), item({ text: "小菜免費送", kind: "free" })], src({ url: "https://d.tw/1" }), TODAY);
  assert.equal(s.deals.length, 3);
  // 還沒開始、又沒寫期限：從開始那天算，不會還沒開始就過期
  const later = emptyFoodDeals();
  mergeFoodDeals(later, [item({ from: "2027-01-15" })], src(), TODAY);
  assert.equal(later.deals[0].until, "2027-01-25");
  // 同一篇重讀，不算有變動
  assert.equal(mergeFoodDeals(s, [item({ text: "小菜免費送", kind: "free" })], src({ url: "https://d.tw/1" }), TODAY).keys.size, 0);
});

test("中英文寫法不同的同一家合併；同飯店不同餐廳分開", () => {
  const s = emptyFoodDeals();
  mergeFoodDeals(s, [item({ brand: "Pizza Hut必勝客", cat: "fastfood" })], src(), TODAY);
  mergeFoodDeals(s, [item({ brand: "必勝客", cat: "fastfood", text: "2個比薩199元", kind: "off" })], src(), TODAY);
  assert.deepEqual(Object.values(s.brands).map((b) => b.name), ["必勝客"]);
  assert.equal(s.deals.length, 2);
  mergeFoodDeals(s, [item({ brand: "台北萬豪酒店 Mark's Teppanyaki", cat: "hotel" }), item({ brand: "台北萬豪酒店 Garden Kitchen", cat: "hotel" })], src(), TODAY);
  assert.equal(Object.keys(s.brands).length, 3);
});

test("整理：過期移除、連到壽星品牌、分店不存兩份、很久沒優惠的品牌清掉", () => {
  const s = emptyFoodDeals();
  mergeFoodDeals(s, [item({ until: "2026-12-24" }), item({ brand: "丹丹漢堡", cat: "fastfood" })], src(), TODAY);
  const offers = [{ slug: "12hotpot", brand: "石二鍋", category: "hotpot", perks: [], conditions: [], sources: [], tags: [] }] as unknown as Offer[];
  assert.deepEqual(linkFood(s, offers, Object.keys(s.brands)), ["12hotpot"]);
  const br: Record<string, unknown> = Object.fromEntries(Object.keys(s.brands).map((k) => [k, []]));
  assert.equal(tidyFoodDeals(s, offers, br, "2026-12-25"), 1);
  assert.equal(Object.keys(br).length, 1);
  tidyFoodDeals(s, [], br, "2027-06-01");
  assert.equal(s.deals.length, 0);
});

test("頁面：今天能用、最後一天、沒寫期限、篩選與搜尋", () => {
  assert.equal(usableOn(deal({ days: [1, 2] }), TODAY), false); // 12/23 是星期三
  assert.equal(usableOn(deal({ days: [3], from: TODAY, until: TODAY }), TODAY), true);
  assert.equal(usableOn(deal({ from: "2026-12-24" }), TODAY), false);
  assert.equal(daysLeft(deal({ until: TODAY }), TODAY), 0);
  assert.equal(daysLeft(deal({ until: "2027-01-02", guess: true }), TODAY), null);
  const data: DealData = {
    brands: [{ key: "a", name: "石二鍋", cat: "hotpot" }, { key: "b", name: "麥當勞", cat: "fastfood" }, { key: "c", name: "全家", cat: "store" }],
    deals: [
      deal({ id: "1", key: "a", until: "2026-12-31" }),
      deal({ id: "2", key: "a", text: "湯圓免費送", kind: "free", until: "2026-12-22" }),
      deal({ id: "3", key: "b", text: "大薯買一送一", conditions: "需使用App領券", channel: "app" }),
      deal({ id: "4", key: "c", text: "霜淇淋第二件半價", kind: "second", from: "2026-12-25" }),
    ],
  };
  const ids = (p = {}) => dealList(data, { ...EMPTY_DEAL, ...p }, TODAY).flatMap((x) => x.deals.map((d) => d.id));
  assert.deepEqual(ids(), ["1", "3", "4"]); // 過期的不列；還沒開始的排最後
  assert.deepEqual(ids({ today: true }), ["1", "3"]);
  assert.deepEqual(ids({ noMember: true }), ["1", "4"]);
  assert.deepEqual(ids({ kinds: ["second"] }), ["4"]);
  assert.deepEqual(ids({ cats: ["store"] }), ["4"]);
  assert.deepEqual(ids({ q: "火鍋" }), ["1"]);
  assert.deepEqual(ids({ q: "大薯" }), ["3"]);
  assert.deepEqual([deal({ id: "x" }), deal({ id: "y", until: TODAY }), deal({ id: "z", from: "2026-12-30" })].sort(byUrgency(TODAY)).map((d) => d.id), ["y", "x", "z"]);
});
