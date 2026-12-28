import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyFindings, emptyAudit, fixDeal, fixOffer, isLimit, planAudit, trimAudit, type Finding, type Work } from "../src/lib/agents/audit";
import { applyChecks, toVerify } from "../src/lib/agents/quiet";
import { nextLevel } from "../src/lib/agents/governor";
import { shape } from "../src/lib/agents/neon-budget";
import { htmlToText } from "../src/lib/agents/web";
import { VERIFY_V } from "../src/lib/agents/article-verify";
import type { Proof } from "../src/lib/agents/evidence";
import type { Deal } from "../src/lib/deals";
import type { Offer } from "../src/lib/offers";
import type { Article } from "../src/lib/agents/writer";

const T = "2026-12-28";
const P = (x: Partial<Proof> = {}): Proof => ({ found: true, end: "none", limits: [], ...x });
const deal = (x: Partial<Deal> = {}): Deal => ({ id: "a", brand: "星巴克", key: "星巴克", text: "大杯買一送一", kind: "bogo", until: "2027-01-06", guess: true, channel: "store", src: { title: "", url: "https://n.tw/1", date: "2026-12-27", site: "n.tw" }, at: T, ...x });
const offer = (x: Partial<Offer> = {}): Offer => ({ slug: "tea", brand: "測試茶屋", category: "restaurant", tags: [], perks: [{ period: "month", text: "送蛋糕" }, { period: "day", text: "滿千折百" }], conditions: [], sources: [{ title: "", url: "https://n.tw/2", date: "2026-12-20", type: "media" }], lastSeen: "2026-12-20", verifiedAt: null, ...x }) as Offer;

describe("一般優惠的結論", () => {
  it("推算的期限：原文有寫就換成真的，過了就拿掉", () => {
    const real = fixDeal(deal(), P({ end: "differs", until: "2026-12-31" }), T)!;
    assert.deepEqual([real.until, real.guess], ["2026-12-31", undefined]);
    assert.equal(fixDeal(deal(), P({ end: "differs", until: "2026-12-22" }), T), undefined);
  });
  it("原文真的沒寫：維持「沒寫期限」，不動", () => {
    const d = deal();
    assert.equal(fixDeal(d, P(), T), d);
  });
  it("我們寫了期限、原文沒寫：改成沒寫期限；照推算早就該下架的就拿掉", () => {
    const d = fixDeal(deal({ guess: undefined, until: "2027-02-28" }), P(), T)!;
    assert.deepEqual([d.until, d.guess], ["2027-01-06", true]);
    assert.equal(fixDeal(deal({ guess: undefined, until: "2027-02-28", src: { ...deal().src, date: "2026-12-10" } }), P(), T), undefined);
  });
  it("只是寫錯字：照原文改，不拿掉；很像但不確定的留著", () => {
    const d = deal({ text: "大杯西西里風檸檬咖啡12杯組特價670元", guess: undefined });
    assert.equal(fixDeal(d, P({ found: false, fix: "特大杯西西里風檸檬咖啡12杯組特價670元" }), T)!.text, "特大杯西西里風檸檬咖啡12杯組特價670元");
    assert.equal(fixDeal(d, P({ found: false, quote: "特大杯西西里風檸檬咖啡12杯組，單杯原價80元，特價670元" }), T), d);
    assert.equal(fixDeal(d, P({ found: false, quote: "大杯濃萃拿鐵12杯組" }), T), undefined);
  });
  it("AI 說原文沒寫結束日，但我們寫的那天原文找得到：不動", () => {
    const d = deal({ guess: undefined, until: "2027-01-17" });
    assert.equal(fixDeal(d, P({ dated: true }), T), d);
  });
  it("原文沒有這個優惠：拿掉；沒寫限制的補上原文的限制", () => {
    assert.equal(fixDeal(deal(), P({ found: false }), T), undefined);
    assert.equal(fixDeal(deal(), P({ limits: ["每人限購2組"] }), T)!.conditions, "每人限購2組");
    assert.equal(fixDeal(deal({ conditions: "限門市" }), P({ limits: ["每人限購2組"] }), T)!.conditions, "限門市");
  });
});

describe("壽星優惠的結論", () => {
  const all = (o: Offer, ...ps: Proof[]) => new Map(ps.map((p, i) => [i, p]));
  it("只有一項對不上：拿掉那一項；整筆都對不上：不自動刪，標給站長看", () => {
    const o = offer();
    assert.equal(fixOffer(o, all(o, P(), P({ found: false })), emptyAudit(), T), true);
    assert.deepEqual(o.perks.map((p) => p.text), ["送蛋糕"]);
    const q = offer();
    const audit = emptyAudit();
    assert.equal(fixOffer(q, all(q, P({ found: false }), P({ found: false })), audit, T), false);
    assert.equal(q.perks.length, 2);
    assert.match(audit.flags.tea.text, /測試茶屋/);
  });
  it("期限：每一項都看到同一天才改；看法不一就不動", () => {
    const o = offer({ validUntil: "2026-12-31" });
    fixOffer(o, all(o, P({ end: "differs", until: "2027-01-31" }), P({ end: "differs", until: "2027-01-31" })), emptyAudit(), T);
    assert.equal(o.validUntil, "2027-01-31");
    const q = offer({ validUntil: "2026-12-31" });
    fixOffer(q, all(q, P({ end: "differs", until: "2027-01-31" }), P()), emptyAudit(), T);
    assert.equal(q.validUntil, "2026-12-31");
  });
  it("漏掉的限制才補；已經有的、不像限制的不補", () => {
    const o = offer({ conditions: ["需出示身分證件"] });
    fixOffer(o, all(o, P({ limits: ["需出示身分證件正本", "每桌限用一次", "蛋糕非常好吃"] }), P()), emptyAudit(), T);
    assert.deepEqual(o.details, [{ k: "限制", v: "每桌限用一次" }]);
  });
});

describe("什麼算使用限制", () => {
  it("實際抄到的句子：真的限制才收", () => {
    for (const x of ["每人限購2組", "同行者(非當日壽星)不適用壽星優惠", "須事先預約", "部分特殊門市不適用", "加入大茗會員官方LINE@註冊會員綁定", "需出示身分證件", "不可與其他優惠併用"]) assert.ok(isLimit(x), x);
    for (const x of ["超值五、六、日活動限時三天", "全家在25日耶誕節這天推出的連續5天5好康活動", "以下單杯45元、任2杯80元", "當月壽星會員", "涓豆腐會員", "期間限定"]) assert.ok(!isLimit(x), x);
  });
});

describe("排工作和套用", () => {
  const state = (x: object = {}) => ({ drinks: { brands: { 星巴克: { name: "星巴克", slug: "starbucks" } }, deals: [deal(), deal({ id: "b", guess: undefined, src: { ...deal().src, url: "https://n.tw/3" } })] }, food: { brands: {}, deals: [] }, offers: [offer()], seen: { "https://n.tw/2": { at: T, result: "", offers: 5 }, "https://n.tw/9": { at: "2026-01-01", result: "", offers: 9 } }, audit: emptyAudit(), ...x }) as Parameters<typeof planAudit>[0];
  it("沒寫期限的最先；同一頁合成一件；太舊的不重讀；查過的不再排", () => {
    const s = state();
    const w = planAudit(s, T);
    assert.deepEqual(w.map((x) => [x.url, x.why, x.second]), [["https://n.tw/1", "guess", false], ["https://n.tw/3", "deal", false], ["https://n.tw/2", "offer", true]]);
    s.audit.deals = { a: T, b: T };
    s.audit.offers = { "tea|https://n.tw/2": T };
    s.audit.second = { "https://n.tw/2": T };
    assert.deepEqual(planAudit(s, T), []);
  });
  it("官網查證過的、官網逐項總計不用拿媒體對", () => {
    const s = state({ offers: [offer({ verifiedAt: T })], seen: {} });
    s.drinks.deals = [deal({ sum: true })];
    assert.deepEqual(planAudit(s, T), []);
  });
  const finding = (x: Partial<Finding>): Finding => ({ url: "https://n.tw/1", deals: new Map(), offers: new Map(), extra: [], more: [], work: { url: "https://n.tw/1", site: "n.tw", why: "deal", deals: [], offers: [], second: false, readAgain: false } as Work, ...x });
  it("套在最新資料上：優惠已經換過 id 就不動；有改的品牌頁才更新", () => {
    const s = state();
    const r = applyFindings(s, [finding({ deals: new Map([["a", P({ end: "differs", until: "2026-12-31" })], ["沒了", P({ found: false })]]) })], T);
    assert.deepEqual([r.counts.checked, r.counts.fixed, [...r.slugs], r.lists], [1, 1, ["starbucks"], true]);
    assert.equal(s.drinks.deals[0].until, "2026-12-31");
  });
  it("查的時候內容被新文章換掉：舊結論不套用", () => {
    const s = state({ offers: [offer({ sources: [{ title: "", url: "https://new.tw/1", date: T, type: "media" }] })] });
    applyFindings(s, [finding({ url: "https://n.tw/2", offers: new Map([["tea", new Map([[0, P({ found: false })]])]]) })], T);
    assert.equal(s.offers[0].perks.length, 2);
  });
  it("二次細讀：漏掉的補上；已經有差不多的不重複加；補上的不用再查", () => {
    const s = state();
    const item = (brand: string, text: string) => ({ brand, cat: "restaurant", text, kind: "bogo", from: "", until: "2027-01-05", days: [], channel: "any", conditions: "" }) as Finding["more"][number];
    const text = "星巴克大杯以上買一送一。測試火鍋肉盤買一送一到1月5日。";
    const r = applyFindings(s, [finding({ secondDone: true, page: { url: "https://n.tw/1", title: "標題", text, html: "", day: T }, more: [item("星巴克", "大杯以上飲品買一送一"), item("測試火鍋", "肉盤買一送一"), item("測試火鍋", "肉盤買一送一")] })], T);
    assert.deepEqual(s.food.deals.map((d) => [d.brand, d.text, d.until]), [["測試火鍋", "肉盤買一送一", "2027-01-05"]]);
    assert.equal(r.counts.added, 1);
    assert.equal(s.audit.deals[s.food.deals[0].id], T);
    assert.equal(s.audit.second["https://n.tw/1"], T);
  });
  it("打不開的頁：資料不動，記下查過", () => {
    const s = state();
    applyFindings(s, [finding({ dead: true, work: { url: "https://n.tw/1", site: "n.tw", why: "deal", deals: [deal()], offers: [], second: false, readAgain: false } })], T);
    assert.equal(s.drinks.deals.length, 2);
    assert.equal(s.audit.deals.a, T);
  });
  it("下架的優惠、品牌：記號清掉", () => {
    const a = { ...emptyAudit(), deals: { a: T, x: T }, offers: { "tea|u": T, "gone|u": T }, flags: { gone: { at: T, n: 1, text: "" } } };
    trimAudit(a, [deal()], [offer()], T);
    assert.deepEqual([Object.keys(a.deals), Object.keys(a.offers), Object.keys(a.flags)], [["a"], ["tea|u"], []]);
  });
});

describe("文章驗證結果", () => {
  const art = (x: Partial<Article> = {}) => ({ slug: "s", at: "1", topic: "t", title: "標題", date: T, sources: [], ...x }) as Article;
  const check = (state: string) => ({ slug: "s", at: "1", article: art({ title: "新標題" }), check: { v: VERIFY_V, at: T, state, ok: 3, notes: ["原因"] } }) as Parameters<typeof applyChecks>[1][number];
  it("等著發的：通過就發、改好就發新的、沒過就不發", () => {
    for (const [st, n, title] of [["pass", 1, "標題"], ["fixed", 1, "新標題"], ["nosource", 1, "標題"], ["hold", 0, ""]] as const) {
      const s = { list: [art({ hold: "等待驗證" })] };
      const r = applyChecks(s, [check(st)]);
      assert.equal(s.list.length, n, st);
      if (n) {
        assert.equal(s.list[0].hold, undefined, st);
        assert.equal(s.list[0].title, title);
        assert.deepEqual(r.changed, ["s"]);
      } else assert.equal(r.pulled.length, 0);
    }
  });
  it("已經發出去的：第一次沒過先留著、第二次才下架", () => {
    const s: Parameters<typeof applyChecks>[0] = { list: [art()] };
    applyChecks(s, [check("hold")]);
    assert.equal(s.list.length, 1);
    assert.equal(toVerify(s.list, T).length, 0, "同一天不重驗");
    assert.equal(toVerify(s.list, "2026-12-29").length, 1);
    const r = applyChecks(s, [check("hold")]);
    assert.deepEqual([s.list.length, r.pulled.length, s.held!.t.n], [0, 1, 1]);
  });
  it("驗過的不再驗；等著發的排前面", () => {
    const l = [art({ slug: "a", check: check("pass").check }), art({ slug: "b" }), art({ slug: "c", date: "2026-12-20", hold: "等待驗證" }), art({ slug: "d", date: "2026-01-01" })];
    assert.deepEqual(toVerify(l, T).map((a) => a.slug), ["c", "b"]);
  });
});

describe("調度", () => {
  const u = (n: number, cap = 1000) => ({ calls: { m: n }, exhausted: [], failures: 0, tokens: 0, cap });
  it("昨天沒用完就加班、用光就收斂；沒有昨天的資料不動", () => {
    assert.equal(nextLevel(0, u(300), 1000), 1);
    assert.equal(nextLevel(3, u(300), 1000), 3);
    assert.equal(nextLevel(2, u(990), 1000), 1);
    assert.equal(nextLevel(1, u(850), 1000), 1);
    assert.equal(nextLevel(2, undefined, 1000), 2);
  });
  it("資料庫預算：少存檔可以跑比較久；預算緊時縮短", () => {
    assert.deepEqual(shape(15), { minutes: 30, saveEvery: 30 });
    assert.deepEqual(shape(22), { minutes: 30, saveEvery: 10 });
    assert.equal(shape(5).minutes, 5);
    assert.equal(shape(0).minutes, 4);
  });
});

describe("讀網頁", () => {
  it("報導中間夾的廣告連結去掉；真的優惠清單（點此購買）留著", () => {
    const p = (x: string) => `<p>${x}</p>`;
    const { text } = htmlToText(p("好市多送紅包袋。") + p("➤好評延長！勇孝仙香年菜整組$3,899➔【立即訂購】") + p("◾大杯熱精品美式買1送1，5折 ➡️點此購買"));
    assert.ok(!text.includes("勇孝仙香") && text.includes("紅包袋") && text.includes("精品美式買1送1"));
  });
});
