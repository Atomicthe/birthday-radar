// 讀文章的規則：文章日期、列表頁、來源日期校正、重讀、漏網複查
import { test } from "node:test";
import assert from "node:assert/strict";
import { articleDay, htmlToText, isListing, visibleDate } from "../src/lib/agents/web";
import { applyDates, queueRewrites, repairDates } from "../src/lib/agents/dates";
import { applyNext, findSame, mergeOffers, missedBrands } from "../src/lib/agents/merge";
import type { Offer, Source } from "../src/lib/offers";
import type { QueueItem } from "../src/lib/agents/run";

const today = "2026-12-23";
const src = (url: string, date: string, more: Partial<Source> = {}): Source => ({ title: "媒體〈標題〉", url, date, type: "media", ...more });
const offer = (p: Partial<Offer>): Offer => ({ slug: "x", brand: "測試鍋", category: "hotpot", tags: [], perks: [{ period: "month", text: "送肉盤一份" }], conditions: [], sources: [], lastSeen: "2026-12-01", verifiedAt: null, ...p });
const found = (p: object) => ({ brand: "測試鍋", aliases: [], slug: "x", group: "", category: "hotpot", tags: [], perks: [{ period: "month", text: "全單 9 折", before: 0, after: 0 }], conditions: [], advance: [], room: "unknown", diet: "unknown", details: [], cities: [], ...p }) as never;

test("沒有標準日期標記：看標題旁邊的日期、「發布時間」、網址；側欄的日期不算", () => {
  const page = (body: string) => `<html><body>${body}</body></html>`;
  assert.equal(articleDay(undefined, page(`<h1>暑假慶生不孤單！</h1><p class="date">2019/07/02</p>`), "", "https://a.test/paper/1", today).day, "2019-07-02");
  assert.equal(articleDay(undefined, page(`<p>發布時間：2025 年 3 月 5 日</p>`), "", "https://a.test/1", today).day, "2025-03-05");
  assert.equal(articleDay(undefined, page(""), "", "https://a.test/news/20260720/3204389.htm", today).day, "2026-07-20");
  assert.equal(visibleDate(page(`<h1>標題</h1>${"字".repeat(9000)}<li class="date">2026/12/20</li>`)), undefined);
  assert.equal(visibleDate(page(`<h1>標題</h1><p class="date">2027/12/31</p>`)), undefined, "未來的日期是活動期限，不是發布日");
  // 來源清單有給日期就用它
  assert.equal(articleDay("2026-12-14", page(`<h1>x</h1><p class="date">2019/07/02</p>`), "", "https://a.test/1", today).day, "2026-12-14");
});

test("完全查不到日期：內文寫的日期都很舊＝舊文章；不然就是日期不明", () => {
  assert.deepEqual(articleDay(undefined, "", "活動至 2020/2/29 止", "https://a.test/1", today), { day: "2020-02-29" });
  assert.deepEqual(articleDay(undefined, "", "活動至 2026/12/31 止", "https://a.test/1", today), { day: today, undated: true });
  assert.deepEqual(articleDay(undefined, "", "壽星送蛋糕", "https://a.test/1", today), { day: today, undated: true });
});

test("搜尋頁、標籤頁不是文章", () => {
  for (const u of ["https://news.tvbs.com.tw/search?q=%E5%A3%BD%E6%98%9F&st=tag", "https://www.ettoday.net/news/tag/%E7%94%9F/", "https://a.test/?s=壽星"]) assert.equal(isListing(u), true, u);
  for (const u of ["https://supertaste.tvbs.com.tw/pack/361436?from=re", "https://www.storm.mg/lifestyle/11183051", "https://www.ettoday.net/news/20260720/3204389.htm"]) assert.equal(isListing(u), false, u);
});

test("日期不明的文章不能蓋掉有日期的；只有它一個來源時可以更新", () => {
  const o = offer({ sources: [src("https://a", "2026-11-01")] });
  mergeOffers([o], [found({})], src("https://b", today, { undated: true }), today);
  assert.equal(o.perks[0].text, "送肉盤一份");
  assert.equal(o.lastSeen, "2026-12-01");
  assert.equal(o.sources.at(-1)?.undated, true, "日期不明的排最後");
  const o2 = offer({ sources: [src("https://b", "2026-12-01", { undated: true })] });
  mergeOffers([o2], [found({})], src("https://b", today, { undated: true }), today);
  assert.equal(o2.perks[0].text, "全單 9 折");
});

test("來源日期校正：舊文章排到後面，內容被它蓋掉的品牌要重讀；官方查證過的不用", () => {
  const list = [
    offer({ slug: "a", sources: [src("https://old", "2026-12-21"), src("https://new", "2026-12-14")], lastSeen: "2026-12-21" }),
    offer({ slug: "b", verifiedAt: "2026-12-20", sources: [src("https://old", "2026-12-21"), src("https://new", "2026-12-14")] }),
    offer({ slug: "c", sources: [src("https://list", "2026-12-21"), src("https://new", "2026-12-14")] }),
    offer({ slug: "d", sources: [src("https://nodate", "2026-12-19"), src("https://new", "2026-12-14")] }),
  ];
  const { fixed, redo } = applyDates(list, { "https://old": { d: "2019-07-02" }, "https://list": { listing: true }, "https://nodate": { undated: true }, "https://new": {} });
  assert.equal(fixed, 4);
  assert.deepEqual(redo.map((o) => o.slug), ["a", "c"]);
  assert.deepEqual([list[0].sources[0].url, list[0].lastSeen], ["https://new", "2026-12-14"]);
  assert.deepEqual(list[2].sources.map((s) => s.url), ["https://new"]);
});

test("重讀：先最新的，那篇沒整理出來就換下一篇；讀到就取代、不沿用錯的條件", () => {
  const o = offer({ conditions: ["2 月 29 日壽星限定"], rewrite: [], sources: [src("https://1", "2026-12-14"), src("https://2", "2026-11-20"), src("https://3", "2019-01-01")] });
  const q: QueueItem[] = [];
  assert.equal(queueRewrites([o], q, today), 1);
  assert.equal(queueRewrites([o], q, today), 0, "還在排隊就不重複排");
  assert.equal(q.pop()?.url, "https://1");
  queueRewrites([o], q, today);
  assert.equal(q[0].url, "https://2");
  mergeOffers([o], [found({ perks: [{ period: "month", text: "送肉盤一份", before: 0, after: 0 }] })], src("https://2", "2026-11-20"), today);
  assert.deepEqual([o.conditions, o.rewrite], [[], undefined]);
  // 都試過了就放棄，不會一直重排
  const p = offer({ rewrite: ["https://1"], sources: [src("https://1", "2026-12-14"), src("https://3", "2019-01-01")] });
  assert.equal(queueRewrites([p], [], today), 0);
  assert.equal(p.rewrite, undefined);
});

test("校正流程：時間不夠就留進度，連不上的不改", async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async (u: string) => (String(u).endsWith("robots.txt") ? new Response("", { status: 404 }) : String(u).includes("down") ? Promise.reject(new Error("x")) : new Response(`<h1>t</h1><p class="date">2019/07/02</p>`))) as typeof fetch;
    const list = [offer({ slug: "a", sources: [src("https://one.test/1", "2026-12-21"), src("https://down.test/1", "2026-12-14")] })];
    const st = { v: 1 } as Parameters<typeof repairDates>[0];
    assert.equal((await repairDates(st, list, () => undefined, {}, today, () => 1_000)).fixed, 0);
    assert.equal(st.done, undefined);
    assert.equal((await repairDates(st, list, () => undefined, {}, today, () => 1e6)).fixed, 1);
    assert.deepEqual([st.done, list[0].sources.map((s) => s.date), list[0].rewrite], [true, ["2026-12-14", "2019-07-02"], []]);
  } finally {
    globalThis.fetch = real;
  }
});

test("漏網複查：有寫優惠的才算，一長串品牌名不算", () => {
  const list = [offer({ brand: "王品牛排" }), offer({ brand: "十二廚" }), offer({ brand: "饗食天堂" }), offer({ brand: "果然匯" }), offer({ brand: "築間幸福鍋物" })];
  const text = "王品牛排：憑券消費內用套餐，享一位單人價格 9 折禮遇。築間幸福鍋物：當月壽星送肉盤一份，需出示證件。集團旗下有饗食天堂、果然匯、十二廚。";
  assert.deepEqual(missedBrands(list, [{ brand: "築間" }], text), ["王品牛排"]);
});

test("飯店名的優惠就是在講那間餐廳：同一筆；不然分開", () => {
  const list = [offer({ slug: "l", brand: "聯上大飯店 帕里巴黎自助餐廳" }), offer({ slug: "h", brand: "台北君悅酒店", perks: [{ period: "month", text: "住宿 8 折" }] })];
  assert.equal(findSame(list, { brand: "聯上大飯店", perks: [{ text: "帕里巴黎自助餐平日 6 折" }] })?.slug, "l");
  assert.equal(findSame(list, { brand: "聯上大飯店", perks: [{ text: "住房升等" }] }), undefined);
  assert.equal(findSame(list, { brand: "台北君悅酒店 凱菲屋", perks: [{ text: "壽星免費" }] }), undefined);
});

test("網頁轉文字：標準日期照舊讀得到", () => {
  const r = htmlToText(`<meta property="article:published_time" content="2026-12-14T08:00:00+08:00"><meta property="og:title" content="A&amp;B"><article>${"內文".repeat(1200)}</article>`);
  assert.deepEqual([r.date, r.title], ["2026-12-14T08:00:00+08:00", "A&B"]);
});

test("官方這一檔快結束，媒體先報下一檔：到期那天才換上，官方先更新就不用", () => {
  const until = (validUntil: string, text: string) => found({ validUntil, perks: [{ period: "month", text, before: 0, after: 0 }] });
  const o = offer({ verifiedAt: "2026-12-20", validUntil: "2026-12-31", sources: [src("https://a", "2026-12-01")] });
  mergeOffers([o], [until("2027-01-31", "送甜點一份")], src("https://b", "2026-12-22"), today);
  assert.deepEqual([o.perks[0].text, o.validUntil, o.next?.validUntil], ["送肉盤一份", "2026-12-31", "2027-01-31"]);
  assert.equal(applyNext([o], "2026-12-31").length, 0);
  assert.equal(applyNext([o], "2027-01-01").length, 1);
  assert.deepEqual([o.perks[0].text, o.validUntil, o.verifiedAt, o.next], ["送甜點一份", "2027-01-31", null, undefined]);
  // 官方已經公布更晚的
  const p = offer({ verifiedAt: "2026-12-30", validUntil: "2027-03-31", next: { ...o, validUntil: "2027-01-31", source: src("https://b", "2026-12-22") } });
  assert.equal(applyNext([p], "2027-01-01").length, 0);
  assert.deepEqual([p.validUntil, p.next], ["2027-03-31", undefined]);
  // 下一檔也過了
  const q = offer({ validUntil: "2026-10-31", next: { ...o, validUntil: "2026-11-30", source: src("https://b", "2026-11-01") } });
  assert.equal(applyNext([q], today).length, 0);
  assert.equal(q.validUntil, "2026-10-31");
});

test("排行程：活動在生日月中間結束就排在結束前；生日前就結束要提醒", async () => {
  const { planMonth, ymdKey } = await import("../src/lib/plan");
  const now = new Date(2026, 11, 23);
  for (const d of [24, 28, 31]) {
    const r = planMonth({ m: 12, d }, [offer({ validUntil: "2026-12-26" })], {}, now).items[0];
    assert.ok(ymdKey(r.date) <= "2026-12-26" && ymdKey(r.date) >= "2026-12-23", ymdKey(r.date));
  }
  const late = planMonth({ m: 3, d: 14 }, [offer({ validUntil: "2026-12-31" })], {}, now).items[0];
  assert.ok(late.date.getMonth() === 2 && late.notes.some((n) => n.includes("2026/12/31")));
  assert.equal(planMonth({ m: 3, d: 14 }, [offer({ validUntil: "2027-12-31" })], {}, now).items[0].notes.length, 0);
});

test("官方查證超過 4 個月沒再確認：不再算官方查證，新的報導可以更新", async () => {
  const { trustOf } = await import("../src/lib/offers");
  const at = new Date(today);
  const o = offer({ verifiedAt: "2026-07-01", lastSeen: "2026-07-01", sources: [src("https://a.test/1", "2026-07-01")] });
  assert.equal(trustOf(o, at), "single");
  assert.equal(trustOf({ ...o, verifiedAt: "2026-11-25" }, at), "official");
  mergeOffers([o], [found({})], src("https://b.test/1", "2026-12-20"), today);
  assert.deepEqual([o.perks[0].text, o.verifiedAt], ["全單 9 折", null]);
  const p = offer({ verifiedAt: "2026-11-25", sources: [src("https://a.test/1", "2026-07-01")] });
  mergeOffers([p], [found({})], src("https://b.test/1", "2026-12-20"), today);
  assert.deepEqual([p.perks[0].text, p.verifiedAt], ["送肉盤一份", "2026-11-25"]);
});

test("某月壽星用得到的優惠：到那個月前就結束、只限別的月份的不算；下一個 m 月是哪一年", async () => {
  const { nextYm, usableIn } = await import("../src/lib/offers");
  assert.equal(usableIn(offer({ validUntil: "2026-12-31" }), "2027-01"), false);
  assert.equal(usableIn(offer({ validUntil: "2027-01-07" }), "2027-01"), true);
  assert.equal(usableIn(offer({ conditions: ["限 12 月壽星"] }), "2027-01"), false);
  assert.equal(usableIn(offer({ conditions: ["限 12 月及 1 月壽星"] }), "2027-01"), true);
  const now = new Date("2026-12-31T15:00:00Z"); // 台灣 12/31 23:00
  assert.deepEqual([nextYm(12, now), nextYm(1, now), nextYm(1, new Date("2026-12-31T17:00:00Z"))], ["2026-12", "2027-01", "2027-01"]);
});

test("期限要月和日寫在一起才算有寫；數字要在品牌附近", async () => {
  const { dateInText, numbersNear } = await import("../src/lib/agents/guard");
  for (const t of ["即日起至2026年12月31日", "~12/31", "12/1～31", "12/1(二)-31", "活動到 12 月底", "即日起至年底", "十二月三十一日"]) assert.equal(dateInText("2026-12-31", t), true, t);
  for (const t of ["享 12 折，31 號公休", "滿 312 元 312/31", "1/31", "2/31"]) assert.equal(dateInText("2026-12-31", t), false, t);
  assert.equal(dateInText("2027-02-30", "2/30"), false);
  const text = `甲鍋物：壽星送肉盤一份。${"介紹".repeat(300)}乙燒肉：滿 1,000 元打八折。`;
  assert.equal(numbersNear(["乙燒肉"], "滿1000元8折", text), true);
  assert.equal(numbersNear(["甲鍋物"], "滿1000元8折", text), false);
});

test("官網多久看一次：剛結束兩週內每 3 天，之後變慢", async () => {
  const { crawlPlan } = await import("../src/lib/agents/official");
  const every = (o: Partial<Offer>, day: string, crawlCount = 1) => crawlPlan(offer(o), { crawlAt: day, crawlCount }, day).every;
  const done = { verifiedAt: "2026-12-20", validUntil: "2026-12-31" };
  assert.deepEqual([every(done, "2026-12-01"), every(done, "2026-12-20"), every(done, "2027-01-05"), every(done, "2027-02-01"), every(done, "2027-06-01")], [30, 7, 3, 14, 30]);
  assert.equal(every({ validUntil: "2026-12-31" }, "2027-01-05", 20), 3, "沒查證過、已降成每月的，也要加快");
});

test("限時活動不能吃掉平常的優惠：已結束的不蓋；還在辦的先蓋上，結束後換回來", async () => {
  const { restoreBase } = await import("../src/lib/agents/merge");
  const regular = () => offer({ perks: [{ period: "month", text: "會員領券享買套餐送主食" }], sources: [src("https://s.test/1", "2026-08-10")], lastSeen: "2026-08-10" });
  const party = (validUntil: string, text = "消費滿220元贈金黃脆薯一份") => found({ perks: [{ period: "month", text, before: 0, after: 0 }], validUntil });
  // 福勝亭：11 月的週年慶文章，讀到時活動已經結束
  let list = [regular()];
  mergeOffers(list, [party("2026-12-06")] as never, src("https://l.test/2", "2026-11-04"), today);
  assert.equal(list[0].perks[0].text, "會員領券享買套餐送主食");
  assert.equal(list[0].validUntil, undefined);
  assert.equal(list[0].sources.length, 2);
  // 活動還在辦：先顯示活動，結束隔天換回平常的，日期照原本那篇
  list = [regular()];
  mergeOffers(list, [party("2027-01-15")] as never, src("https://l.test/2", "2026-12-20"), today);
  assert.equal(list[0].perks[0].text, "消費滿220元贈金黃脆薯一份");
  assert.equal(restoreBase(list, "2027-01-15").length, 0, "最後一天還在辦");
  assert.equal(restoreBase(list, "2027-01-16").length, 1);
  assert.deepEqual([list[0].perks[0].text, list[0].validUntil, list[0].lastSeen, list[0].base], ["會員領券享買套餐送主食", undefined, "2026-08-10", undefined]);
  // 同一個優惠、只是補上期限：照樣更新，不當成兩件事
  list = [regular()];
  mergeOffers(list, [party("2026-12-06", "會員領券，買套餐送主食")] as never, src("https://l.test/2", "2026-11-04"), today);
  assert.equal(list[0].validUntil, "2026-12-06");
  // 整年度方案（到 12/31）不記舊版本
  list = [regular()];
  mergeOffers(list, [party("2026-12-31")] as never, src("https://l.test/2", "2026-12-01"), today);
  assert.equal(list[0].base, undefined);
  // 太久以前的版本不換回來
  list = [{ ...regular(), sources: [src("https://s.test/1", "2025-10-01")], lastSeen: "2025-10-01" }];
  mergeOffers(list, [party("2026-12-28")] as never, src("https://l.test/2", "2026-12-20"), today);
  assert.equal(restoreBase(list, "2027-01-01").length, 0);
});

test("飯店裡的餐廳：「飯店名＋餐廳名」認得出是已收錄的那一筆，不同飯店的同名餐廳不混", async () => {
  const { findSame } = await import("../src/lib/agents/merge");
  const L = [offer({ slug: "a", brand: "十二廚" }), offer({ slug: "b", brand: "台北君悅酒店", aliases: ["凱菲屋"] }), offer({ slug: "c", brand: "甲大飯店 田園餐廳", aliases: ["田園餐廳"] }), offer({ slug: "d", brand: "乙飯店" })];
  const at = (brand: string) => findSame(L, { brand })?.slug;
  assert.equal(at("台北喜來登大飯店十二廚"), "a");
  assert.equal(at("台北君悅酒店凱菲屋"), "b");
  assert.equal(at("台北君悅酒店彩日本料理"), undefined, "同飯店的另一間餐廳");
  assert.equal(at("甲大酒店田園餐廳"), "c", "大飯店／大酒店混寫");
  assert.equal(at("丙大飯店田園餐廳"), undefined, "別家飯店的同名餐廳");
  assert.equal(at("乙飯店自助餐廳"), undefined, "通稱不算名字");
  assert.equal(findSame([offer({ slug: "e", brand: "凱達大飯店百宴自助餐廳" })], { brand: "百宴自助餐廳" })?.slug, "e", "反過來也認得");
});
