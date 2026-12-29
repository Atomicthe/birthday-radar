import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixDeal, recheckGuessed, emptyAudit } from "../src/lib/agents/audit";
import { isWrong, endedAs, isOneDay, isVague, sweepDeals } from "../src/lib/agents/deal-sense";
import { guardDeal } from "../src/lib/agents/food-deals";
import type { DealItem } from "../src/lib/agents/drinks";
import type { Deal } from "../src/lib/deals";

const T = "2026-12-29";
const deal = (x: Partial<Deal> = {}): Deal => ({ id: "a", brand: "星巴克", key: "星巴克", text: "拿鐵買一送一", kind: "bogo", until: "2027-01-05", channel: "store", src: { title: "", url: "https://n.tw/1", date: "2026-12-22", site: "n.tw" }, at: "2026-12-22", ...x });

describe("總結句不是優惠", () => {
  it("說不出哪一樣、怎麼買的不收", () => {
    for (const x of ["咖啡買一送一、第2杯半價及限時折扣", "手搖飲買一送一、第2杯半價及限時折扣", "推3款厚蜜地瓜飲品並祭出會員滿額折抵等優惠"]) assert.ok(isVague(x), x);
  });
  it("有價錢、折數、品名的照收", () => {
    for (const x of ["大杯美式買一送一", "鍋物套餐8折及限時優惠", "指定飲品第二杯半價", "炸物拼盤等3款特價99元", "滿500元折50元等優惠", "歡唱3小時加贈1小時", "指定品項同品項買一送一"]) assert.ok(!isVague(x), x);
  });
  it("讀新文章時就擋掉", () => {
    const e = { brand: "星巴克", cat: "cafe", text: "咖啡買一送一、第2杯半價及限時折扣", kind: "bogo", from: "", until: "", channel: "any", conditions: "" } as DealItem;
    assert.match(guardDeal(e, "星巴克咖啡買一送一、第2杯半價及限時折扣", T, T).why!, /總結句/);
  });
});

describe("只有一天的活動", () => {
  it("認得出來；每週固定的不算", () => {
    for (const text of ["買一送一分享日", "大杯拿鐵買一送一（限定1天）", "今日限定買一送一", "一日限定買2送2"]) assert.ok(isOneDay({ text }), text);
    for (const text of ["每週一好友分享日買一送一", "指定飲品買一送一", "3日限定買一送一", "週三快閃一日買一送一"]) assert.ok(!isOneDay({ text }), text);
    assert.ok(!isOneDay({ text: "買一送一分享日", days: [1] }));
  });
  it("原文寫 1 日限定、沒寫哪天，報導過了就拿掉；當天報導的留著", () => {
    const d = deal({ text: "買一送一分享日", until: "2027-01-01" });
    const p = { found: true, end: "none" as const, limits: [], dated: true, quote: "推出1日限定的買一送一分享日" };
    assert.equal(fixDeal(d, p, T), undefined);
    assert.ok(fixDeal({ ...d, src: { ...d.src, date: T } }, p, T));
  });
});

describe("期限是系統自己加 10 天算的", () => {
  const none = { found: true, end: "none" as const, limits: [], dated: true };
  it("剛好碰到別家的日期也不算原文有寫：改成「沒寫期限」", () => {
    const d = fixDeal(deal({ until: "2027-01-01" }), none, T)!;
    assert.deepEqual([d.until, d.guess], ["2027-01-01", true]);
  });
  it("不是 10 天的照舊不動", () => {
    const d = deal({ until: "2027-01-17" });
    assert.equal(fixDeal(d, none, T), d);
  });
  it("以前查過的可疑期限再查一次，只做一輪", () => {
    const a = { ...emptyAudit(), deals: { a: T, b: T, c: T } };
    const list = [deal({ until: "2027-01-01" }), deal({ id: "b", until: "2027-01-17" }), deal({ id: "c", until: "2027-01-01", guess: true })];
    assert.equal(recheckGuessed(a, list), 1);
    assert.deepEqual(Object.keys(a.deals), ["b", "c"]);
    a.deals.a = T;
    assert.equal(recheckGuessed(a, list), 0);
    assert.ok(a.deals.a);
  });
});

describe("已經結束的那一檔", () => {
  it("換一篇沒寫日期的報導又收進來：認得出來；之後才報導的是新的一檔", () => {
    const state = { deals: [deal({ id: "old", text: "草莓星冰樂特價99元", kind: "off", until: "2026-12-28" }), deal({ id: "new", text: "草莓星冰樂大杯特價99元", kind: "off", guess: true, until: "2027-01-07", src: { ...deal().src, date: "2026-12-28" } })] };
    assert.equal(sweepDeals(state, T), 1);
    assert.deepEqual(state.deals.map((d) => d.id), ["old"]); // 過期的由原本的整理移除
    const later = deal({ text: "草莓星冰樂特價99元", kind: "off", guess: true, src: { ...deal().src, date: "2026-12-30" } });
    assert.equal(endedAs(later, (state as { ended?: never[] }).ended ?? []), undefined);
  });
  it("價錢不一樣、寫了期限的都不動；結束清單只留 30 天", () => {
    const ended = [{ key: "星巴克", text: "草莓星冰樂特價99元", kind: "off" as const, until: "2026-12-28" }];
    const d = deal({ text: "草莓星冰樂特價89元", kind: "off", guess: true });
    assert.equal(endedAs(d, ended), undefined);
    assert.equal(endedAs(deal({ text: "草莓星冰樂特價99元", kind: "off" }), ended), undefined);
    const s = { deals: [], ended };
    sweepDeals(s, "2027-02-01");
    assert.equal((s as { ended?: unknown }).ended, undefined);
  });
  it("官網逐項特價的總計不碰", () => {
    const s = { deals: [deal({ sum: true, text: "買一送一 154 項及限時優惠", until: "2026-12-20" })] };
    assert.equal(sweepDeals(s, T), 0);
  });
});

describe("網站讀資料時也擋（不用等下一輪 agent）", () => {
  it("過了的一日活動：沒標記的「報導日＋10 天」也算", () => {
    assert.equal(isWrong(deal({ text: "買一送一分享日", until: "2027-01-01" }), undefined, T), true);
    assert.equal(isWrong(deal({ text: "買一送一分享日", until: "2027-01-01", guess: true }), [], T), true);
    assert.equal(isWrong(deal({ text: "買一送一分享日", until: "2026-12-31" }), [], T), false, "原文真的寫了別的日期就留著");
    assert.equal(isWrong(deal({ text: "買一送一分享日", until: "2027-01-08", src: { title: "", url: "https://n.tw/1", date: T, site: "n.tw" } }), [], T), false, "今天才報導的先留著");
  });
  it("總結句不列；正常的和官網本檔彙整不受影響", () => {
    assert.equal(isWrong(deal({ text: "咖啡買一送一、第2杯半價及限時折扣" }), [], T), true);
    assert.equal(isWrong(deal({ until: "2027-01-01" }), [], T), false);
    assert.equal(isWrong(deal({ text: "本檔咖啡買一送一及多項優惠", sum: true }), [], T), false);
  });
});
