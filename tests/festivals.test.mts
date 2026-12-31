import assert from "node:assert/strict";
import { test } from "node:test";
import HOLIDAYS from "../src/data/holidays.json";
import { blockedOn, bookAhead, breakAround, dayName, DEFS, festivalDeals, festivals, groupOf, isOpen, needsBooking, openWords, phaseOf, rowsOf, tooLate, zoneCards, zoneOf, type Holidays } from "../src/lib/festivals";
import type { Deal, DealBrand } from "../src/lib/deals";
import { missingYear, parseCalendar } from "../src/lib/agents/holidays";
import { isMixedUp } from "../src/lib/agents/deal-sense";
import { isFoodDealTitle } from "../src/lib/agents/food-deals";
import { candidates, festivalPhase } from "../src/lib/agents/writer";
import { readFirst } from "../src/lib/agents/run";
import { emptyDrinks } from "../src/lib/agents/drinks";

const H: Holidays = HOLIDAYS;
const NYE = "2026-12-31";
let n = 0;
const deal = (p: Partial<Deal>): Deal => ({ id: String(++n), brand: "石二鍋", key: p.brand ?? "石二鍋", text: "套餐買一送一", kind: "bogo", channel: "any", src: { title: "t", url: `https://a.tw/${n}`, date: "2026-12-30", site: "a.tw" }, at: "2026-12-30", ...p });
const find = (id: string, today = NYE) => festivals(H, today).find((f) => f.id === id)!;

test("節慶日期：放假日照官方日曆，農曆節日不用程式推算", () => {
  const day = (id: string, today = "2027-01-05") => find(id, today)?.day;
  assert.equal(day("spring"), "2027-02-05"); // 除夕
  assert.equal(day("lantern"), "2027-02-20"); // 初一 2/6 ＋ 14 天
  assert.equal(day("dragon"), "2027-06-09");
  assert.equal(day("mid-autumn"), "2027-09-15");
  assert.equal(day("mother"), "2027-05-09"); // 5 月第 2 個星期日
  assert.equal(day("solstice"), "2027-12-22");
  assert.equal(find("spring", "2027-03-01"), undefined); // 2028 年的日曆還沒公布：先不列，不亂猜
});

test("連假範圍和每一天的名字", () => {
  assert.deepEqual(find("new-year").off, { from: "2027-01-01", to: "2027-01-03", days: 3 });
  assert.deepEqual([find("new-year").from, find("new-year").to], ["2026-12-31", "2027-01-03"]);
  assert.deepEqual([find("spring").from, find("spring").to], ["2027-02-04", "2027-02-10"]);
  assert.equal(breakAround(H, "2027-06-09"), undefined); // 端午單放一天
  assert.deepEqual(["2026-12-31", "2027-01-01", "2027-02-04", "2027-02-05", "2027-02-06", "2027-02-10"].map((d) => dayName(d, H)), ["跨年夜", "元旦", "小年夜", "除夕", "初一", "初五"]);
});

test("專區自己開、自己關；過了換明年", () => {
  assert.equal(isOpen(find("new-year"), "2026-12-20"), false);
  assert.equal(isOpen(find("new-year"), "2026-12-21"), true);
  assert.equal(find("new-year", "2027-01-03").day, NYE); // 連假最後一天還在
  assert.equal(find("new-year", "2027-01-04").day, "2027-12-31");
  assert.equal(phaseOf(find("new-year"), NYE), "今晚跨年");
  assert.equal(phaseOf(find("new-year"), "2027-01-03"), "最後一天");
  assert.equal(phaseOf(find("spring"), "2027-02-04"), "明天就是春節");
  assert.equal(new Set(DEFS.map((d) => d.id)).size, DEFS.length);
});

test("挑優惠：寫明節慶的、連假短檔期的才收；整月都能用的不收", () => {
  const f = find("new-year");
  const ok = (p: Partial<Deal>) => festivalDeals(f, [deal(p)], NYE, H).length === 1;
  assert.ok(ok({ text: "跨年限定5大套餐優惠", from: NYE, until: NYE }));
  assert.ok(ok({ text: "大杯美式買7送7", from: "2027-01-01", until: "2027-01-03" }));
  assert.ok(!ok({ text: "第二件半價", from: "2026-12-01", until: "2027-01-31" }));
  assert.ok(!ok({ text: "年菜早鳥8折", until: "2027-01-20" })); // 春節的
  assert.ok(!ok({ text: "新年福袋", from: "2027-01-06", until: "2027-01-16" })); // 連假後才開始
  assert.ok(!ok({ text: "跨年航程第2人半價", until: "2027-01-05" }));
  // 「跨年夜不適用」不是跨年優惠
  assert.ok(!ok({ text: "壽喜燒雙人套餐8折", conditions: "跨年夜不適用", from: "2026-12-01", until: "2027-02-28" }));
});

test("關鍵字不會誤抓：葡萄柚、228 元、一般烤肉", () => {
  const re = (id: string) => DEFS.find((d) => d.id === id)!.re;
  assert.ok(!re("mid-autumn").test("葡萄柚綠茶買一送一"));
  assert.ok(!re("mid-autumn").test("韓式烤肉吃到飽8折"));
  assert.ok(re("mid-autumn").test("中秋烤肉組5折"));
  assert.ok(!re("peace").test("雙人套餐228元"));
  assert.ok(re("peace").test("228連假買一送一"));
  // 沒有連假的節日：同一個週末的短檔期不算
  const m = find("mother", "2027-05-08");
  assert.equal(festivalDeals(m, [deal({ from: "2027-05-07", until: "2027-05-09" })], "2027-05-08", H).length, 0);
});

test("哪一天不能用：寫明的日期、國定假日、只限平日", () => {
  const no = (conditions: string, day: string) => blockedOn({ text: "85折", conditions }, day, H);
  assert.ok(no("不適用週六日及12/24、12/25、12/31，需出示身分證件", NYE));
  assert.ok(no("12月31日跨年夜20時至隔日4時30分不適用", NYE));
  assert.ok(!no("12月31日跨年夜20時至隔日4時30分不適用", "2027-01-02"));
  assert.ok(no("國定假日及連續假期不適用", "2027-01-02"));
  assert.ok(no("除夕至初五不適用", "2027-02-05"));
  assert.ok(no("限平日午餐", "2027-01-01"));
  assert.ok(!no("限平日午餐", NYE)); // 12/31 是上班日
  assert.ok(!no("平日、假日都適用", "2027-01-02"));
  assert.ok(!no("限 1/31 前預訂", "2027-01-03"));
});

test("要提前訂的：算得出來不來得及", () => {
  assert.equal(bookAhead({ text: "跨年夜場次", conditions: "需提前3天預約" }), 3);
  assert.equal(bookAhead({ text: "早餐雙人55折", conditions: "須提前一天官網預訂，每餐期限量20組" }), 1);
  assert.equal(bookAhead({ text: "8折", conditions: "提前結束不另通知" }), 0);
  assert.ok(needsBooking({ text: "套餐", conditions: "需事先訂位" }));
  assert.ok(!needsBooking({ text: "預購禮盒9折" }));
  assert.ok(tooLate({ ahead: 3, on: [NYE] }, NYE, NYE));
  assert.ok(!tooLate({ ahead: 1, on: ["2027-01-01", "2027-01-03"] }, "2027-01-01", NYE));
  assert.ok(tooLate({ ahead: 1, on: ["2027-01-01"] }, "2027-01-01", "2027-01-01"));
});

const brands: DealBrand[] = [{ key: "seven", name: "7-ELEVEN", cat: "store" }, { key: "五鮮級", name: "五鮮級", cat: "hotpot", slug: "wu" }, { key: "Mr. Wish", name: "Mr. Wish", cat: "drinks" }];
test("分類、排序與首頁摘要", () => {
  assert.equal(groupOf(deal({ text: "福袋499元" }), brands[0]), "gift");
  assert.equal(groupOf(deal({}), brands[0]), "store");
  assert.equal(groupOf(deal({}), brands[2]), "drink");
  const deals = [
    deal({ brand: "五鮮級", text: "開四鍋送A5和牛", from: "2027-01-01", until: "2027-01-03" }),
    deal({ brand: "五鮮級", text: "跨年夜雙人餐8折", from: NYE, until: NYE }),
    ...["美式", "拿鐵", "奶茶", "可可"].map((x) => deal({ brand: "7-ELEVEN", key: "seven", text: `${x}買一送一`, from: "2027-01-01", until: "2027-01-03" })),
  ];
  const z = zoneOf(find("new-year"), { deals, brands }, NYE, H);
  assert.deepEqual(rowsOf(z, NYE, NYE).map((x) => [x.g, x.rows.map((r) => r.name)]), [["eat", ["五鮮級"]]]);
  assert.deepEqual(rowsOf(z, NYE, "2027-01-02").map((x) => x.g), ["eat", "store"]);
  const [card] = zoneCards({ deals, brands }, NYE, H);
  assert.deepEqual([card.f.id, card.n, card.byDay[NYE], card.byDay["2027-01-01"]], ["new-year", 6, 1, 5]);
  assert.equal(zoneCards({ deals: deals.slice(0, 3), brands }, NYE, H).length, 0); // 太少不開
});

test("放假日曆：不完整、對不上固定假日的整份不收", () => {
  const year = (y: number, edit: (d: string) => Partial<{ isHoliday: boolean; description: string }> = () => ({})) =>
    Array.from({ length: 365 }, (_, i) => {
      const day = new Date(Date.UTC(y, 0, 1 + i)).toISOString().slice(0, 10);
      const name = H[y]?.[day];
      return { date: day.replace(/-/g, ""), isHoliday: Boolean(name) || new Date(day).getUTCDay() % 6 === 0, description: name ?? "", ...edit(day) };
    });
  assert.deepEqual(parseCalendar(year(2027), 2027), H["2027"]);
  assert.equal(parseCalendar(year(2027).slice(1), 2027), undefined);
  assert.equal(parseCalendar(year(2027, (d) => (d === "2027-01-01" ? { isHoliday: false } : {})), 2027), undefined);
  assert.equal(parseCalendar(year(2027, () => ({ description: "" })), 2027), undefined);
  assert.equal(parseCalendar("<html>", 2027), undefined);
  assert.equal(missingYear(H, null, "2027-01-05"), 2028);
  assert.equal(missingYear(H, { years: {}, at: "2027-01-02" }, "2027-01-05"), undefined); // 這個月查過了
  assert.equal(missingYear(H, { years: { 2028: {} }, at: "2027-06-02" }, "2027-07-05"), undefined);
});

test("agent：節慶標題會讀、節慶優惠先讀、兩家超商黏在一起的不收", () => {
  for (const t of ["萬家福2027年菜開賣了！史努比、歐拉夫佛跳牆", "7-11福袋140款「抽300萬買0050」", "母親節餐廳推薦 10間大餐一次看", "過年期間餐廳營業時間整理"]) assert.ok(isFoodDealTitle(t), t);
  for (const t of ["新北捷運跨年不打烊　12/31連續營運42小時", "年菜食譜推薦 5道簡單上桌", "看完淡水、台北101跨年煙火怎回家？42小時不打烊"]) assert.ok(!isFoodDealTitle(t), t);
  const re = openWords(H, "2027-01-10")!;
  assert.ok(re.test("年菜預購") && !re.test("母親節套餐"));
  assert.equal(openWords(H, "2027-03-20"), undefined);
  const q = (title: string, date: string, kind?: "deal") => ({ url: title, title, source: "s", date, addedAt: date, ...(kind && { kind }) });
  assert.deepEqual([q("一般優惠", "2027-01-10", "deal"), q("年菜早鳥", "2027-01-08", "deal"), q("壽星", "2027-01-05")].sort(readFirst("2027-01-10", re)).map((x) => x.title), ["壽星", "年菜早鳥", "一般優惠"]);
  assert.ok(isMixedUp({ brand: "全家", text: "全家100萬現金改成7-11福袋抽300萬投資金全家100萬現金" }));
  assert.ok(!isMixedUp({ brand: "7-ELEVEN", text: "福袋抽300萬投資金" }));
  assert.ok(!isMixedUp({ brand: "全家", text: "霜淇淋兩支55元" }));
});

test("節慶特輯：什麼時候寫、寫哪些", () => {
  assert.equal(festivalPhase(find("new-year"), "2026-12-24"), undefined);
  assert.equal(festivalPhase(find("new-year"), "2026-12-27"), "eve");
  assert.equal(festivalPhase(find("new-year"), "2027-01-03"), undefined); // 最後一天不寫了
  assert.equal(festivalPhase(find("spring"), "2027-01-05"), "early");
  assert.equal(festivalPhase(find("spring"), "2027-01-31"), "eve");
  const names = ["甲", "乙", "丙", "丁", "戊", "己", "庚"];
  const food = { brands: Object.fromEntries(names.map((k) => [k, { name: k, cat: "hotpot" as const, count: 1 }])), deals: names.map((k) => deal({ brand: k, text: `跨年套餐第二份半價${k}`, kind: "second", from: NYE, until: "2027-01-02", ...(k === "庚" && { conditions: "需提前5天預約" }) })) };
  const ctx = { drinks: emptyDrinks(), offers: [], menus: {}, state: { list: [] }, today: "2026-12-30", hour: 9, food, holidays: H };
  const t = candidates(ctx).find((x) => x.kind === "festival")!;
  assert.equal(t.key, "festival:new-year:2026:eve");
  assert.deepEqual(t.brands.map((b) => b.name).sort(), ["丁", "丙", "乙", "己", "戊", "甲"].sort()); // 庚來不及訂了
  assert.match(JSON.stringify(t.facts), /12\/31（跨年夜）/);
  assert.equal(candidates({ ...ctx, today: "2026-12-10" }).some((x) => x.kind === "festival"), false);
});

test("連假中間寫到哪天，不寫「還有幾天」（會跟倒數搞混）", () => {
  assert.equal(phaseOf(find("new-year"), "2027-01-01"), "進行中・到 1/3");
  assert.equal(phaseOf(find("spring"), "2027-01-20"), "還有 16 天");
  assert.equal(phaseOf(find("mother", "2027-05-09"), "2027-05-09"), "就是今天");
});
