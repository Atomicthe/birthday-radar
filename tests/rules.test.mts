// 規則的回歸測試：改規則時跑 `npm test`，改 A 壞 B 馬上知道（不連網路、不花 AI）
import { test } from "node:test";
import assert from "node:assert/strict";
import { birthMonths, claimWays, costOf, giftKinds, isJoinStep, isZeroBar, needsJoin, periodFromText, reqOf, TIER_RE, type Offer } from "../src/lib/offers";
import { catOf } from "../src/lib/menu";
import { findSame, keepConditions, mergeOffers } from "../src/lib/agents/merge";
import { fixAdvance, monthsOver, normalizeOffer } from "../src/lib/normalize";
import { guardOffer } from "../src/lib/agents/guard";
import type { Extracted } from "../src/lib/agents/extract";

const offer = (p: Partial<Offer>): Offer => ({ slug: "x", brand: "測試", category: "hotpot", tags: [], perks: [{ period: "month", text: "送甜點" }], conditions: [], sources: [], lastSeen: "2026-12-01", verifiedAt: null, ...p });

test("門檻：要消費、要會員、要預約", () => {
  const r = reqOf(offer({ conditions: ["需加入LINE官方帳號", "限內用", "需事先訂位"] }))!;
  assert.deepEqual([r.spend, r.member, r.booking], [true, true, true]);
});

test("零門檻：只要出示證件", () => {
  const o = offer({ conditions: ["出示身分證"], perks: [{ period: "day", text: "免費招待霜淇淋" }] });
  assert.equal(isZeroBar(o), true);
  assert.equal(costOf(o), "free");
});

test("條件沒寫的不算零門檻", () => {
  const free = offer({ category: "bakery", perks: [{ period: "month", text: "免費兌換現烤蛋糕1份" }] });
  assert.equal(reqOf(free), null);
  assert.equal(isZeroBar(free), false);
  // 條件欄空白，但優惠文字看得出要消費：標出來，不要當成「不知道」
  assert.equal(reqOf(offer({ perks: [{ period: "month", text: "同桌 85 折" }] }))?.spend, true);
  assert.equal(isZeroBar(offer({})), false);
});

test("會員等級：金卡、VIP、依等級算；飯店「視房況升等」不算", () => {
  for (const t of ["限紅卡、金卡會員", "優惠依會員等級而定", "限VIP會員", "過去一年累積消費滿 5000 元"]) assert.ok(TIER_RE.test(t), t);
  for (const t of ["視房況升等", "當月壽星", "需加入會員"]) assert.ok(!TIER_RE.test(t), t);
  const r = reqOf(offer({ conditions: ["限金卡會員"] }))!;
  assert.equal(r.tier, true);
  assert.equal(r.member, true);
});

test("期間：前後幾天、當天、當月", () => {
  assert.deepEqual(periodFromText("生日前後7天"), { period: "window", before: 7, after: 7 });
  assert.deepEqual(periodFromText("生日前三天至後七天"), { period: "window", before: 3, after: 7 });
  assert.deepEqual(periodFromText("生日當天"), { period: "day" });
  assert.deepEqual(periodFromText("當月壽星"), { period: "month" });
});

test("怎麼領", () => {
  assert.deepEqual(claimWays(offer({ conditions: ["至APP領取", "出示證件"] })), ["app", "store"]);
});

test("合併品牌：千葉火鍋 ≠ 極千葉火鍋；兩個以上候選不猜", () => {
  const list = [offer({ slug: "a", brand: "極千葉火鍋" }), offer({ slug: "b", brand: "王品牛排" }), offer({ slug: "c", brand: "王品集團" })];
  assert.equal(findSame(list, { brand: "千葉火鍋" }), undefined);
  assert.equal(findSame(list, { brand: "極千葉火鍋" })?.slug, "a");
  assert.equal(findSame(list, { brand: "王品" }), undefined);
});

const ext = (p: Partial<Extracted>): Extracted => ({ brand: "瓦城", aliases: [], slug: "", group: "", category: "thai", tags: [], perks: [], diet: "unknown", conditions: [], advance: [], minSpend: 0, minPeople: 0, maxPeople: 0, serviceFee: 0, room: "unknown", roomMinSpend: "", roomPeople: "", validUntil: "", ended: false, details: [], website: "", cities: [], ...p });

test("查核：數字對不上的優惠丟掉、品牌找不到整筆丟掉", () => {
  const text = "瓦城壽星當月用餐送椰汁西米露，4人同行享9折。";
  const r = guardOffer(ext({ perks: [{ period: "month", text: "4人同行享9折", before: 0, after: 0 }, { period: "month", text: "送 2 份甜點", before: 0, after: 0 }] }), text);
  assert.equal(r.offer?.perks.length, 1);
  assert.equal(guardOffer(ext({ brand: "鼎泰豐", perks: [{ period: "month", text: "送甜點", before: 0, after: 0 }] }), text).offer, undefined);
});

test("查核：信用卡優惠不收", () => {
  const text = "瓦城 持星展信用卡壽星享 8 折";
  assert.equal(guardOffer(ext({ perks: [{ period: "month", text: "持星展信用卡享8折", before: 0, after: 0 }] }), text).offer, undefined);
});

test("手搖分類：飲料名稱裡的甜點字不會被當成點心", () => {
  assert.equal(catOf("布丁奶茶"), "奶茶");
  assert.equal(catOf("抹茶蛋糕"), "點心・輕食");
  assert.equal(catOf("耶加雪菲手沖"), "咖啡");
  assert.equal(catOf("茉莉綠茶"), "純茶");
});

const gifts = (text: string) => giftKinds({ perks: [{ period: "month", text }] }).join();
test("贈品：打折的東西不算送、送的東西不漏", () => {
  for (const [text, want] of [
    ["壽星享單人套餐8折優惠", ""],
    ["重乳酪蛋糕外帶優惠價250元", ""],
    ["壽星可享生日蛋糕 85 折券", "voucher"],
    ["5塊炸雞桶5折券2張，每桶優惠價188元", "voucher"],
    ["贈生日肉蛋糕", "meat"],
    ["生日活動送肉片", "meat"],
    ["生日當天前後7天開鍋送蝦，最高50隻", "meat"],
    ["當日壽星出示證件享9折及專屬甜點", "dessert"],
    ["同桌85折及特色甜點", "dessert"],
    ["生日前後3天馬卡龍買12送6", "dessert"],
    ["會員生日當月享瑪德蓮禮盒或華剛茶禮二選一免費兌換", "dessert,goods"],
    ["獲得壽星禮物券兌換指定肉品或海鮮", "meat,voucher"],
    ["點生啤酒升級1公升大杯裝", "drink"],
    ["生日當天用餐送慶生照、生日禮、生日蛋糕、小菜及飲品", "cake,drink,dish,goods,photo"],
  ]) assert.equal(gifts(text), want, text);
});

test("怎麼領：線上訂位不是線上使用、出示會員條碼不是證件、App 大小寫都認得", () => {
  assert.deepEqual(claimWays(offer({ conditions: ["線上訂位"] })), []);
  assert.deepEqual(claimWays(offer({ conditions: ["出示會員條碼", "註冊「iEAT饗愛吃」App 會員"] })), ["app"]);
  assert.deepEqual(claimWays(offer({ conditions: ["線上購物輸入優惠碼"] })), ["online"]);
});

test("門檻：寫「免」的不算要；生肉盤要先用餐；等級會員", () => {
  const r = reqOf(offer({ category: "life" as Offer["category"], conditions: ["免預約", "不需加入會員", "出示證件"], perks: [{ period: "day", text: "免費兌換小禮物" }] }))!;
  assert.deepEqual([r.member, r.booking], [false, false]);
  assert.equal(reqOf(offer({ conditions: ["需出示證件"], perks: [{ period: "month", text: "免費兌換肉盤乙份" }] }))!.spend, true);
  for (const t of ["限黑鑽會員主卡會員", "加入會員並達成年度消費門檻"]) assert.ok(TIER_RE.test(t), t);
});

test("期限前要完成註冊＝要先加入會員；訂位不是", () => {
  const kfc = { what: "下載 App 並於生日前 7 天完成註冊", kind: "daysBefore" as const, days: 7 };
  assert.equal(isJoinStep(kfc), true);
  assert.equal(needsJoin(offer({ advance: [kfc] })), true);
  assert.equal(isJoinStep({ what: "提前3天電話訂位", kind: "daysBefore", days: 3 }), false);
});

test("只限某幾月生日的活動：認得月份、過了就算過期", () => {
  const m = (c: string) => birthMonths({ perks: [{ period: "month", text: "8折" }], conditions: [c] });
  assert.deepEqual(m("12月及1月壽星"), [1, 12]);
  assert.deepEqual(m("10月10日當天生日者"), [10]);
  assert.deepEqual(m("生日為 8/8 至 8/10 的民眾"), [8]);
  assert.deepEqual(m("生日前一個月 20 日發券"), []);
  assert.equal(monthsOver([10], "2026-10-02", "2026-12-23"), true);
  assert.equal(monthsOver([1, 12], "2026-12-05", "2026-12-23"), false);
  assert.equal(monthsOver([1, 12], "2026-12-05", "2027-01-31"), false);
  assert.equal(monthsOver([1, 12], "2026-12-05", "2027-02-01"), true);
});

test("標籤校正：一人免費才算免費吃；幾歲送幾個補標；註冊期限不是使用期間", () => {
  const tags = (text: string, t: Offer["tags"] = []) => normalizeOffer(offer({ tags: t, perks: [{ period: "month", text }] }), "2026-12-23").tags;
  assert.ok(tags("4人同行壽星免費").includes("free-meal"));
  assert.ok(tags("四人同行壽星招待").includes("free-meal"));
  assert.ok(!tags("會員領券享買套餐送主食", ["free-meal"]).includes("free-meal"));
  assert.ok(!tags("同行親友免收10%服務費", ["free-meal"]).includes("free-meal"));
  assert.ok(tags("幾歲送幾隻蝦").includes("age-count"));
  const o = normalizeOffer(offer({ perks: [{ period: "window", before: 7, text: "發送生日禮金" }], advance: [{ what: "生日前 7 天完成註冊", kind: "daysBefore", days: 7 }] }), "2026-12-23");
  assert.equal(o.perks[0].period, "unknown");
});

test("合併品牌：字一樣、順序不同是同一家", () => {
  assert.equal(findSame([offer({ slug: "s", brand: "香格里拉台北遠東" })], { brand: "台北遠東香格里拉" })?.slug, "s");
});

test("同一個 App 只提醒一次，用最早的期限", () => {
  const r = fixAdvance([{ what: "加入饗賓集團iEAT會員", kind: "beforeMonth" }, { what: "註冊「iEAT饗愛吃」App 會員（每月 20 日發券）", kind: "prevMonthDay", day: 20 }, { what: "提前 3 天訂位", kind: "daysBefore", days: 3 }]);
  assert.deepEqual(r.map((a) => a.kind), ["prevMonthDay", "daysBefore"]);
  assert.equal(fixAdvance([{ what: "下載王品瘋美食APP並領券", kind: "beforeMonth" }])[0].what, "下載「王品瘋美食」App 並註冊會員");
});

test("換句話說：同一個意思的不同寫法，門檻要判得一樣", () => {
  // 期望：s 要消費、m 要會員、b 要預約、t 要等級
  const cases: [string, string[], string, Offer["category"]][] = [
    ["送飲料一杯", ["無須加入會員"], "s", "bbq"],
    ["送飲料一杯", ["非會員也可以"], "s", "bbq"],
    ["送飲料一杯", ["限官方帳號好友"], "sm", "bbq"],
    ["送飲料一杯", ["請先掃 QR code 綁定"], "sm", "bbq"],
    ["送飲料一杯", ["限白金卡友"], "smt", "bbq"],
    ["壽星免費", ["免預約，現場候位"], "s", "bbq"],
    ["壽星免費", ["須提前預約"], "sb", "buffet"],
    ["生日當天免費入園", ["出示證件"], "", "fun"],
    ["免費兌換小蛋糕", ["免消費，出示證件即可"], "", "bakery"],
    ["贈送精美小禮", ["購物不限金額"], "s", "shopping"],
    ["領取生日禮", ["加入會員滿 30 天"], "m", "beauty"],
  ];
  for (const [perk, conditions, want, category] of cases) {
    const r = reqOf(offer({ category, tags: [], perks: [{ period: "month", text: perk }], conditions }))!;
    assert.equal(["spend", "member", "booking", "tier"].map((k, i) => (r[k as keyof typeof r] ? "smbt"[i] : "")).join(""), want, `${perk}／${conditions}`);
  }
});

test("換句話說：期間", () => {
  const cases: [string, unknown][] = [
    ["生日前後各7日", { period: "window", before: 7, after: 7 }],
    ["生日前後一個月", { period: "window", before: 30, after: 30 }],
    ["生日後一週內", { period: "window", before: 0, after: 7 }],
    ["壽星月", { period: "month" }],
    ["平日限定", null],
  ];
  for (const [t, want] of cases) assert.deepEqual(periodFromText(t), want, t);
});

test("飯店和它的餐廳是兩個品牌；通稱不同的才合併", () => {
  const list = [offer({ slug: "hyatt", brand: "台北君悅酒店" }), offer({ slug: "zz", brand: "築間幸福鍋物" })];
  assert.equal(findSame(list, { brand: "台北君悅酒店 凱菲屋" }), undefined);
  assert.equal(findSame(list, { brand: "台北君悅酒店" })?.slug, "hyatt");
  assert.equal(findSame(list, { brand: "築間" })?.slug, "zz");
});

test("新文章寫得簡略，不會把舊條件清掉；優惠換了就不沿用", () => {
  const p = (text: string) => [{ period: "month" as const, text }];
  const old = ["每人低消 200 元", "每日限量 15 組", "需出示證件"];
  assert.deepEqual(keepConditions(p("送披薩一份"), old, p("壽星送披薩"), []), old);
  assert.deepEqual(keepConditions(p("送披薩一份"), old, p("壽星送披薩"), ["每人低消 300 元"]), ["每人低消 300 元", "每日限量 15 組", "需出示證件"]);
  assert.deepEqual(keepConditions(p("送披薩一份"), old, p("全單 85 折"), []), []);
  const o = offer({ brand: "薄多義", perks: p("送披薩一份"), conditions: old, sources: [{ url: "https://a", title: "a", date: "2026-01-01", type: "media" }] as never });
  const e = { brand: "薄多義", aliases: [], slug: "x", group: "", category: "hotpot", tags: [], perks: [{ period: "month", text: "壽星送披薩", before: 0, after: 0 }], conditions: [], advance: [], room: "unknown", diet: "unknown", details: [], cities: [] };
  mergeOffers([o], [e as never], { url: "https://b", title: "b", date: "2026-12-01", type: "media" } as never, "2026-12-01");
  assert.deepEqual(o.conditions, old);
  mergeOffers([o], [{ ...e, conditions: ["需加入會員"] } as never], { url: "https://c", title: "c", date: "2026-12-02", type: "official" } as never, "2026-12-02");
  assert.deepEqual(o.conditions, ["需加入會員"]);
});

test("提前要做的事：同集團、同動作的併成一項", async () => {
  const { todosFor } = await import("../src/lib/birthday");
  const what = (w: string, group?: string) => fixAdvance([{ what: w, kind: "beforeMonth" }], group)[0].what;
  assert.equal(what("APP領券", "王品集團"), "下載「王品瘋美食」App 並註冊會員");
  assert.equal(what("領取優惠券", "王品集團"), "下載「王品瘋美食」App 並註冊會員");
  assert.equal(what("加入會員領取生日禮", "豆府集團"), "加入「豆府鐵粉」App 會員");
  for (const w of ["加入會員", "會員領券", "加入會員，系統自動派發", "下載APP並註冊會員"]) assert.equal(what(w), "加入品牌會員", w);
  // 有特別條件的要保留原文
  for (const w of ["加入會員並達成年度消費門檻", "加價500元申辦黑卡會員", "加入典華會員", "加入野宴 LINE 官方帳號", "官網填寫資訊領取Email優惠券"]) assert.equal(what(w), w);
  assert.equal(what("加入夏慕尼官網會員下載生日禮兌換券", "王品集團"), "加入夏慕尼官網會員下載生日禮兌換券");
  const o = (brand: string, w: string, days: number) => ({ slug: brand, brand, category: "bbq", tags: [], perks: [{ period: "day", text: "送蛋糕" }], conditions: [], sources: [], lastSeen: "2026-12-01", verifiedAt: null, advance: [{ what: w, kind: "daysBefore", days }] }) as never;
  const t = todosFor({ m: 3, d: 14 }, [o("甲", "提前3天電話訂位", 3), o("乙", "訂位並告知壽星", 3), o("丙", "線上訂位", 1)], new Date(2026, 11, 23));
  assert.deepEqual(t.map((x) => x.offers.length), [2, 1]);
});

test("折扣標籤：沒有折價、券、買幾送幾就不算折扣；地區數字不算已結束的", async () => {
  const { fixTags } = await import("../src/lib/normalize");
  const { cityStats } = await import("../src/lib/places");
  const tags = (text: string, t: string[]) => fixTags({ perks: [{ period: "month", text }], conditions: [], tags: t } as never).sort();
  assert.deepEqual(tags("四人(含)以上同行一人免費", ["free-meal", "discount"]), ["free-meal"]);
  assert.deepEqual(tags("單筆消費滿399元免費送棗泥核桃1份", ["gift", "discount"]), ["gift"]);
  assert.ok(tags("買5杯飲品享買4送1，並贈送貼紙", ["gift", "discount"]).includes("discount"));
  assert.ok(tags("NT$600壽星餐飲優惠券", ["gift", "discount"]).includes("discount"));
  assert.deepEqual(tags("壽星專屬餐飲禮遇", ["discount"]), ["discount"], "只剩這個標籤就留著");
  const br = (slug: string) => [{ slug, name: "店", city: "臺北市", district: "中山區", address: "x", source: "x" }];
  const s = cityStats([{ slug: "a" }, { slug: "b", expired: true, cities: ["臺北市"] }] as never, { a: br("a"), b: br("b") } as never).find((c) => c.id === "taipei")!;
  assert.deepEqual([s.brands, s.branches], [["a"], 1]);
});

test("集團寫法統一；品牌頁推薦不把別家當成同集團，也不列已結束的", async () => {
  const { relatedTo, unifyGroups } = await import("../src/lib/normalize");
  const o = (slug: string, group?: string, x: object = {}) => ({ slug, brand: slug, group, category: "hotpot", tags: [], perks: [], conditions: [], sources: [], ...x }) as never;
  const list = unifyGroups([o("a", "饗賓餐飲集團"), o("b", "饗賓餐飲集團"), o("c", "饗賓餐旅"), o("d", "幹杯集團"), o("e", "乾杯集團"), o("f"), o("g", "台北花園大酒店"), o("h", "台北美福大飯店")]);
  assert.deepEqual(list.map((x) => x.group), ["饗賓餐飲集團", "饗賓餐飲集團", "饗賓餐飲集團", "乾杯集團", "乾杯集團", undefined, "台北花園大酒店", "台北美福大飯店"]);
  const [a, , , , , f] = list;
  assert.deepEqual([relatedTo(a, list).by, relatedTo(a, list).list.map((x) => x.slug)], ["group", ["b", "c"]]);
  assert.equal(relatedTo(f, list).by, "category");
  assert.equal(relatedTo(a, [a, { ...list[1], expired: true }, f]).by, "category");
});

test("背景 agent 的欄位不送到瀏覽器，也不會動到原本的資料", async () => {
  const { normalizeOffer } = await import("../src/lib/normalize");
  const source = { type: "media", title: "x", url: "https://a.test/1", date: "2026-08-10" };
  const raw = { slug: "a", brand: "甲", category: "hotpot", tags: [], perks: [{ period: "month", text: "送肉" }], conditions: [], advance: [], sources: [source], lastSeen: "2026-08-10", createdAt: "2026-08-10", untilV: 1, base: { tags: [], perks: [], conditions: [], advance: [], source }, next: { tags: [], perks: [], conditions: [], advance: [], validUntil: "2027-01-31", source } } as never;
  const o = normalizeOffer(raw, "2026-12-23") as unknown as Record<string, unknown>;
  for (const k of ["base", "next", "untilV", "rewrite"]) assert.equal(k in o, false, k);
  assert.ok("base" in (raw as object) && "next" in (raw as object));
});

test("品牌名：空的不收；一個字的品牌（聚）要單獨寫才算，也找得到原本那一筆", async () => {
  const { findSame } = await import("../src/lib/agents/merge");
  const perks = [{ period: "month" as const, text: "打卡送肉盤", before: 0, after: 0 }];
  const get = (brand: string, text: string, aliases: string[] = []) => guardOffer(ext({ brand, aliases, perks }), text).offer?.brand;
  assert.equal(get("", "屋馬燒肉當月壽星打卡送肉盤", ["屋馬燒肉"]), undefined);
  assert.equal(get("　", "屋馬燒肉當月壽星打卡送肉盤", ["屋馬燒肉"]), undefined);
  for (const t of ["火鍋 聚：打卡送肉盤", "9. 聚 日式鍋物 當月壽星打卡送肉盤", "王品旗下「聚」壽星打卡送肉盤"]) assert.equal(get("聚", t), "聚", t);
  for (const t of ["適合家人聚餐，打卡送肉盤", "點雙人瀑布聚」，打卡送肉盤", "朋友小聚：打卡送肉盤"]) assert.equal(get("聚", t), undefined, t);
  const L = [{ slug: "g-pot", brand: "聚日式鍋物", aliases: ["聚"] }, { slug: "x", brand: "饗聚廚房" }] as never;
  assert.equal(findSame(L, { brand: "聚" })?.slug, "g-pot");
  assert.equal(findSame(L, { brand: "樂" }), undefined);
});

test("提前準備清單：分類、短標題、各家會員分開、做完的不再列", async () => {
  const { deadlineFor, doneTodos, monthDeadline, pendingTodos, shortTodo, todoItems, todosFor } = await import("../src/lib/birthday");
  const o = (brand: string, what: string, kind = "beforeMonth", days = 0) => ({ slug: brand, brand, category: "bbq", tags: [], perks: [{ period: "day", text: "送蛋糕" }], conditions: [], sources: [], lastSeen: "2026-12-01", advance: [{ what, kind, days }] }) as never;
  const list = [
    o("原燒", "下載「王品瘋美食」App 並註冊會員"), o("西堤", "下載「王品瘋美食」App 並註冊會員"),
    o("老乾杯", "加入品牌會員"), o("金色三麥", "加入品牌會員"), o("牛角", "加入牛角會員"),
    o("千葉", "加價500元申辦黑卡會員"), o("一之軒", "加入會員並達成年度消費門檻"), o("薄多義", "提前3天以上以電話預訂", "daysBefore", 3),
  ];
  const all = todosFor({ m: 1, d: 1 }, list, new Date(2026, 11, 23));
  const items = todoItems(all);
  const by = (k: string) => items.filter((t) => t.kind === k).map((t) => t.title).sort();
  assert.deepEqual(by("app"), ["王品瘋美食 App"]);
  assert.deepEqual(by("join"), ["牛角會員", "老乾杯", "金色三麥"].sort());
  assert.deepEqual(by("cost"), ["加價500元申辦黑卡會員", "加入會員並達成年度消費門檻"].sort());
  assert.deepEqual(by("book"), [""]);
  assert.equal(new Set(items.map((t) => t.key)).size, items.length, "每件的代號不能重複");
  // 打勾一家：只少那一家；同一個 App 要全部品牌都打勾才算完成
  const m = new Set(["老乾杯", "原燒"]);
  assert.ok(!todoItems(pendingTodos(all, m)).some((t) => t.title === "老乾杯"));
  assert.deepEqual(todoItems(pendingTodos(all, m)).find((t) => t.kind === "app")!.offers.map((x) => x.brand), ["西堤"]);
  assert.deepEqual(todoItems(doneTodos(all, m)).map((t) => t.title).sort(), ["王品瘋美食 App", "老乾杯"].sort());
  for (const [a, b] of [["下載 PK 雙饗卡 APP 並於生日前 7 天完成註冊", "PK 雙饗卡 App"], ["加入樂多多APP", "樂多多 App"], ["加入「豆府鐵粉」App 會員", "豆府鐵粉 App"], ["加入野宴 LINE 官方帳號", "野宴 LINE 官方帳號"], ["註冊「iEAT饗愛吃」App 會員（每月 20 日發券）", "iEAT饗愛吃 App"], ["下載 App 並註冊會員", "下載 App 並註冊會員"], ["加入漢來美食LINE帳號並綁定會員", "加入漢來美食LINE帳號並綁定會員"]]) assert.equal(shortTodo(a), b);
  // 寫明「生日前一個月」：從生日往回算，不是上個月底
  const dl = (what: string, bd: Date) => { const d = deadlineFor({ what, kind: "beforeMonth" }, bd); return `${d.getMonth() + 1}/${d.getDate()}`; };
  assert.equal(dl("生日前一個月加入會員", new Date(2027, 0, 1)), "12/1");
  assert.equal(dl("生日前一個月加入會員", new Date(2027, 2, 31)), "2/28");
  assert.equal(dl("加入會員", new Date(2027, 0, 1)), "12/31");
  assert.equal(monthDeadline({ what: "生日前一個月加入會員", kind: "beforeMonth" }, 31), 1);
  assert.equal(monthDeadline({ what: "加入會員", kind: "beforeMonth" }, 31), 31);
  assert.equal(monthDeadline({ what: "註冊", kind: "prevMonthDay", day: 20 }, 31), 19);
});

test("分享文字：攻略依日期排好、家數太多會寫還有幾家；一般分享有重點和連結", async () => {
  const { messageOf, planCardSpec } = await import("../src/lib/share");
  const { planMonth } = await import("../src/lib/plan");
  const { todosFor } = await import("../src/lib/birthday");
  const o = (brand: string, period = "month") => ({ slug: brand, brand, category: "hotpot", tags: [], perks: [{ period, text: "送肉盤一份" }], conditions: [], sources: [], lastSeen: "2026-12-01", advance: [{ what: "下載「王品瘋美食」App 並註冊會員", kind: "beforeMonth" }] }) as never;
  const make = (list: never[]) => { const now = new Date(2026, 11, 23), b = { m: 1, d: 1 }; const p = planMonth(b, list, {}, now); return planCardSpec(p.bd, p.items, todosFor(b, list, now), (s) => s === "乙"); };
  const link = "https://example.com/";
  const t = messageOf(make([o("甲", "day"), o("乙")]), link);
  assert.match(t, /^🎂 我的 1 月壽星攻略\n🍽️ 挑了 2 家/);
  assert.match(t, /📅 1\/1（五）🎉 生日當天\n🍲 甲\n　🎁 送肉盤一份/);
  assert.match(t, /乙（已領 ✅）/);
  assert.match(t, /▫️ 12\/31 前：王品瘋美食 App（甲、乙）/);
  assert.ok(t.endsWith(link));
  const many = make(Array.from({ length: 40 }, (_, i) => o(`店${i + 1}`)));
  const long = messageOf(many, link);
  const listed = (long.match(/🍲 店/g) ?? []).length;
  assert.ok(listed >= 30 && listed < 40 && long.includes(`還有 ${40 - listed} 家`), "沒列出來的要寫明");
  assert.ok(!long.includes("🎁"), "家數多時只列店名");
  assert.ok(encodeURIComponent(long).length < 12000, `連結長度 ${encodeURIComponent(long).length}`);
  assert.ok(many.lines.at(-1)!.text.startsWith("還有"));
  const plain = messageOf({ tone: ["#000", "#fff"], emoji: "🍲", kicker: "壽星優惠", title: "甲", lines: [{ icon: "🎁", text: "送肉盤" }], path: "/" }, link);
  assert.equal(plain, `🍲 甲｜壽星優惠\n\n🎁 送肉盤\n\n👉 看完整條件和出處\n${link}`);
});
