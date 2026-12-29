import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyVerdicts, cardClaims, combine, judge, factLines, verifyArticle } from "../src/lib/agents/article-verify";
import { readable } from "../src/lib/article-check";
import type { Proof } from "../src/lib/agents/evidence";
import type { Article, Block } from "../src/lib/agents/writer";

const deal = (name: string, offer: string, until = "", tags: string[] = [], note = "") => ({ name, offer, until, tags, note });
const art = (layout: Block[], x: Partial<Article> = {}): Article => ({
  slug: "2026-12-28-test",
  kind: "daily",
  topic: "t",
  sig: "s",
  title: "測試茶屋優惠整理",
  desc: "買一送一和第二杯半價一次看",
  date: "2026-12-28",
  at: "",
  cover: { emoji: "🧋", kicker: "", headline: "買一送一", sub: "" },
  sections: [],
  brands: [{ name: "測試茶屋" }],
  sources: [],
  layout,
  ...x,
});
const base = () =>
  art([
    { t: "tldr", items: ["🧋 珍珠奶茶買一送一到 1/6", "☕ 熱拿鐵第二杯半價到 12/31"] },
    { t: "h", text: "🧋 珍珠奶茶" },
    { t: "p", text: "珍珠奶茶買一送一到 1/6，每人限購 2 組。" },
    { t: "deals", deals: [deal("珍珠奶茶", "買一送一", "到 1/6")] },
    { t: "h", text: "☕ 熱拿鐵" },
    { t: "deals", deals: [deal("熱拿鐵", "第二杯半價", "到 12/31"), deal("美式", "39 元", "12/29 起")] },
  ]);
const P = (x: Partial<Proof>): Proof => ({ found: true, end: "none", limits: [], ...x });
const run = (a: Article, proofs: (Proof | undefined)[], missing = 0) => applyVerdicts(a, cardClaims(a).map((s, i) => judge(s, proofs[i], a.date, missing)), new Set(), new Set());
const text = (a: Article) => JSON.stringify([a.layout, a.sections]);

describe("卡片 → 要查的說法", () => {
  it("品牌、內容、期限；「12/29 起」不是期限", () => {
    const s = cardClaims(base());
    assert.deepEqual(s.map((x) => [x.claim.brand, x.claim.text, x.claim.until, x.start]), [
      ["測試茶屋", "珍珠奶茶：買一送一", "2027-01-06", false],
      ["測試茶屋", "熱拿鐵：第二杯半價", "2026-12-31", false],
      ["測試茶屋", "美式：39 元", undefined, true],
    ]);
  });
  it("好幾個品牌的文章：從卡片名稱或小標找品牌", () => {
    const a = art([{ t: "h", text: "🧋 可不可" }, { t: "deals", deals: [deal("熟成紅茶", "買一送一"), deal("85度C", "麵包半價")] }], { brands: [{ name: "可不可" }, { name: "85度C" }] });
    assert.deepEqual(cardClaims(a).map((x) => x.claim.brand), ["可不可", "85度C"]);
  });
});

describe("好幾頁原文的結論", () => {
  it("有一頁說對就是對；日期不同以新的報導為準", () => {
    const d = (day: string, x: Partial<Proof>) => ({ day, proof: P(x) });
    assert.equal(combine([d("2026-12-20", { end: "same" }), d("2026-12-28", { end: "differs", until: "2026-12-30" })])!.end, "same");
    assert.equal(combine([d("2026-12-20", { end: "differs", until: "2026-12-22" }), d("2026-12-28", { end: "differs", until: "2026-12-30" })])!.until, "2026-12-30");
    assert.equal(combine([d("2026-12-28", { found: false }), d("2026-12-20", { end: "none" })])!.found, true);
    assert.equal(combine([]), undefined);
  });
});

describe("改文章", () => {
  it("原文沒寫期限：卡片和句子裡的那個日期都拿掉", () => {
    const r = run(base(), [P({}), P({ end: "same" }), P({})]);
    assert.ok(!text(r.article).includes("1/6"));
    assert.ok(text(r.article).includes("珍珠奶茶") && text(r.article).includes("到 12/31"));
  });
  it("原文是別的日期：卡片和句子一起改", () => {
    const r = run(base(), [P({ end: "differs", until: "2027-01-05" }), P({ end: "same" }), P({})]);
    assert.ok(!text(r.article).includes("1/6"));
    assert.equal(text(r.article).match(/1\/5/g)?.length, 3);
  });
  it("文章發出時已經結束、或原文沒有：整張卡、那幾句、空掉的小標都拿掉", () => {
    for (const p of [P({ end: "differs", until: "2026-12-22" }), P({ found: false })]) {
      const r = run(base(), [p, P({ end: "same" }), P({})]);
      assert.equal(r.dropped, 1);
      assert.ok(!text(r.article).includes("珍珠奶茶"), text(r.article));
      assert.ok(text(r.article).includes("熱拿鐵"));
    }
  });
  it("「12/29 起」的卡片：原文有寫結束日也不要蓋掉開始日", () => assert.ok(text(run(base(), [undefined, undefined, P({ end: "differs", until: "2027-01-31" })]).article).includes("12/29 起")));
  it("還查不出來的不動；有原文打不開時，沒看到不代表沒有", () => {
    assert.deepEqual(run(base(), [undefined, undefined, undefined]).article.layout, base().layout);
    assert.equal(run(base(), [P({ found: false }), undefined, undefined], 1).dropped, 0);
  });
  it("原文要刷指定的卡、我們沒寫：補標籤", () => assert.ok(text(run(base(), [P({ end: "none", limits: ["持uniopen聯名卡"] }), undefined, undefined]).article).includes("需指定聯名卡")));
  it("兩個優惠同一天結束，只有一個錯：對的那句不能動", () => {
    const a = art([{ t: "tldr", items: ["🧋 珍珠奶茶買一送一到 1/6", "☕ 熱拿鐵第二杯半價到 1/6"] }, { t: "h", text: "優惠" }, { t: "deals", deals: [deal("珍珠奶茶", "買一送一", "到 1/6"), deal("熱拿鐵", "第二杯半價", "到 1/6")] }]);
    const r = run(a, [P({}), P({ end: "same" })]);
    assert.deepEqual((r.article.layout![0] as { items: string[] }).items, ["☕ 熱拿鐵第二杯半價到 1/6"]);
  });
  it("標題寫到錯的日期：要重寫", () => assert.equal(applyVerdicts(art(base().layout!, { title: "珍珠奶茶買一送一到 1/6" }), cardClaims(base()).map((s, i) => judge(s, i ? undefined : P({}), "2026-12-28")), new Set(), new Set()).badHead, true));
  it("照片在講被拿掉的那張卡：照片也拿掉", () => {
    const img = (about: string) => ({ url: about, page: "", site: "", alt: "", about });
    const a = { ...base(), image: img("珍珠奶茶 買一送一"), photos: [img("熱拿鐵 第二杯半價")] };
    const r = run(a, [P({ found: false }), P({ end: "same" }), undefined]);
    assert.equal(r.article.image?.url, "熱拿鐵 第二杯半價");
    assert.deepEqual(r.article.photos, []);
  });
});

describe("整篇驗證", () => {
  const page = (t: string) => ({ url: "https://x.tw/1", title: "", html: "", text: t, day: "2026-12-28" });
  const src = "測試茶屋即日起珍珠奶茶買一送一，每人限購 2 組。熱拿鐵第二杯半價到12月31日。美式39元12月29日起開賣。";
  type Item = { id: string; found: string; quote: string; ends?: string };
  const fake = (items: Item[], votes: Record<string, number>, head?: object) =>
    ({
      json: async (_p: string, _s: object, o: { job?: string }) => (o.job === "write" ? (head ? { data: head } : { error: "x" }) : { data: { items: items.map((x) => ({ ends: "", endQuote: "", limits: [], ...x })) }, model: "m" }),
      decide: async (_t: string, q: Record<string, unknown>) => Object.fromEntries(Object.keys(q).map((k) => [k, { type: "noul", noul: votes[k] ?? 0.9, confidence: 1 }])),
    }) as unknown as Parameters<typeof verifyArticle>[0];
  const items: Item[] = [{ id: "3_0", found: "yes", quote: "珍珠奶茶買一送一" }, { id: "5_0", found: "yes", quote: "熱拿鐵第二杯半價到12月31日", ends: "12月31日" }, { id: "5_1", found: "yes", quote: "美式39元12月29日起開賣" }];
  it("推算出來的 1/6 被抓到、其他不動", async () => {
    const r = await verifyArticle(fake(items, { f0: 0.95, "u0_2027-01-06": 0.02 }), base(), [page(src)], "", "2026-12-28");
    assert.equal(r.check.state, "fixed");
    assert.ok(!text(r.article).includes("1/6") && text(r.article).includes("12/31"));
  });
  it("原文都打不開：不下結論", async () => assert.equal((await verifyArticle(fake([], {}), base(), [], "", "2026-12-28")).check.state, "nosource"));
  it("一半以上對不上：先不發，頁面不顯示", async () => {
    const r = await verifyArticle(fake(items.map((x) => ({ ...x, found: "no", quote: "" })), { f0: 0.01, f1: 0.01, f2: 0.01 }), base(), [page(src)], "", "2026-12-28");
    assert.equal(r.check.state, "hold");
    assert.equal(readable({ ...base(), hold: "驗證沒過" }), undefined);
  });
  it("內文的事實：兩個模型都說沒有才拿掉；有一邊找得到就留；判斷模型沒回答不能當作通過", async () => {
    const tip = "每家店只有 80 杯，換完為止";
    const body = (): Article => { const b = base(); return { ...b, layout: [...b.layout!, { t: "list", items: [tip, "出門前先看營業時間喔"] }] as Article["layout"] }; };
    const ok = { f0: 0.95, "u0_2027-01-06": 0.02 };
    const run = async (found: string, quote: string, votes: Record<string, number>, silent = false) => {
      const ai = fake([...items, { id: "t0", found, quote }], votes) as unknown as { decide: (t: string, q: Record<string, unknown>) => Promise<unknown> };
      const real = ai.decide;
      if (silent) ai.decide = async (t, q) => (Object.keys(q)[0].startsWith("t") ? null : real(t, q));
      const long = `${src}測試茶屋每家店只有 50 杯，換完為止。`;
      return text((await verifyArticle(ai as never, body(), [page(long)], "", "2026-12-28")).article).includes(tip);
    };
    const low = Object.fromEntries([...Array(9)].map((_, i) => [`t${i}`, 0.01]));
    assert.equal(await run("no", "", { ...ok, ...low, f0: 0.01 }), false, "兩邊都說沒有");
    assert.equal(await run("yes", "換完為止", { ...ok }), true, "判斷模型說有");
    assert.equal(await run("no", "", { ...ok, f0: 0.01 }, true), false, "沒回答：改由閱讀模型查到是錯的");
  });
  it("哪些句子要查：有數字、限制的才查；提醒、有日期的不算", () => {
    const a = { date: "2026-12-28", sections: [], layout: [{ t: "h", text: "只有 3 家" }, { t: "list", items: ["每家店只有 50 杯，換完為止", "出門前先看看營業時間喔", "優惠到 1/5，每人限購 2 組"] }] } as unknown as Parameters<typeof factLines>[0];
    assert.deepEqual(factLines(a), ["每家店只有 50 杯，換完為止"]);
  });
  it("摘要說還有、其實結束了：正反都這樣說才重寫；只有一邊說就不動", async () => {
    const a = art([{ t: "h", text: "☕ 熱拿鐵" }, { t: "deals", deals: [deal("熱拿鐵", "第二杯半價", "到 12/31")] }], { desc: "特大杯 99 元優惠持續中" });
    const one: Item[] = [{ id: "1_0", found: "yes", quote: "熱拿鐵第二杯半價到12月31日", ends: "12月31日" }];
    const head = { title: "熱拿鐵第二杯半價", desc: "到 12/31", headline: "第二杯半價", sub: "" };
    const go = (y: number, n: number) => verifyArticle(fake(one, { y0: 0.9, n0: 0.1, y1: y, n1: n, n2: 0.1 }, head), a, [page(src)], "", "2026-12-28");
    const bad = await go(0.05, 0.95);
    assert.deepEqual([bad.check.state, bad.article.desc], ["fixed", "到 12/31"]);
    assert.ok(bad.check.notes.some((x) => x.includes("已經結束")));
    assert.equal((await go(0.05, 0.4)).article.desc, a.desc);
    assert.equal((await go(0.6, 0.95)).article.desc, a.desc);
  });
  it("標題有錯：重寫；重寫出現原文沒有的數字就先不發", async () => {
    const a = art(base().layout!, { title: "珍珠奶茶買一送一到 1/6" });
    const v = { f0: 0.95, "u0_2027-01-06": 0.02 };
    const good = await verifyArticle(fake(items, v, { title: "珍珠奶茶買一送一", desc: "熱拿鐵到 12/31", headline: "買一送一", sub: "" }), a, [page(src)], "", "2026-12-28");
    assert.deepEqual([good.check.state, good.article.title], ["fixed", "珍珠奶茶買一送一"]);
    const bad = await verifyArticle(fake(items, v, { title: "買一送一到 1/15", desc: "x", headline: "", sub: "" }), a, [page(src)], "", "2026-12-28");
    assert.equal(bad.check.state, "hold");
  });
});
