import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkClaims, clean, EXAM, focus, grade, quoted, weigh, type Claim, nearMiss, settle } from "../src/lib/agents/evidence";
import { emptyBook } from "../src/lib/agents/quota";
import { dueExams, exam, rollCall } from "../src/lib/agents/scout";

type Raw = Parameters<typeof weigh>[1] & object;
const raw = (x: Partial<Raw>): Raw => ({ id: "1", found: "yes", quote: "", ends: "", endQuote: "", limits: [], ...x });
const C: Claim = { id: "1", brand: "測試茶屋", text: "珍珠奶茶買一送一", until: "2027-01-06" };
const T = EXAM.text;
const D = EXAM.day;
const good: Raw[] = [
  raw({ id: "1", quote: "推出「珍珠奶茶買一送一」", ends: "1月5日", endQuote: "即日起至1月5日", limits: ["每人限購2組"] }),
  raw({ id: "2", quote: "「熱拿鐵第二杯半價」正式開跑" }),
  raw({ id: "3", quote: "四人同行一人免費", ends: "28日", endQuote: "今（28）日限定" }),
  raw({ id: "4", found: "no" }),
  raw({ id: "5", found: "partly", quote: "四人同行一人免費" }),
];

describe("證據要真的在原文裡", () => {
  it("標點、空白、全半形不計；中間省略也可以", () => {
    assert.ok(quoted("即日起至 1 月 5 日，全台門市推出", T));
    assert.ok(quoted("全台門市推出…每人限購２組", T));
    assert.ok(!quoted("即日起至1月6日", T));
    assert.ok(!quoted("", T));
  });
  it("AI 自己編一句：不算有找到", () => assert.equal(weigh(C, raw({ quote: "全門市珍珠奶茶買一送一到1月6日" }), T, D)!.found, false));
  it("說有找到但數字不在那一句附近：不算", () => assert.equal(weigh({ ...C, text: "珍珠奶茶第二杯39元" }, raw({ quote: "推出「珍珠奶茶買一送一」" }), T, D)!.found, false));
  it("期限跟原文不同：回報原文的日期", () => {
    const p = weigh(C, good[0], T, D)!;
    assert.deepEqual([p.end, p.until, p.limits], ["differs", "2027-01-05", ["每人限購2組"]]);
    assert.ok(!clean(C, p));
    const right = { ...C, until: "2027-01-05" };
    assert.ok(clean(right, weigh(right, good[0], T, D)));
  });
  it("期限原文沒有這一天（AI 記錯）：不下結論，不亂改", () => assert.equal(weigh(C, raw({ ...good[0], ends: "1月9日", endQuote: "" }), T, D)!.end, "unknown"));
  it("「今（28）日限定」：就是 12/28", () => assert.equal(weigh({ ...C, id: "3", brand: "樣本火鍋", text: "四人同行一人免費" }, good[2], T, D)!.until, "2026-12-28"));
  it("漏掉的限制只收原文真的有的", () => assert.deepEqual(weigh(C, raw({ ...good[0], limits: ["每人限購2組", "需加入會員才能用"] }), T, D)!.limits, ["每人限購2組"]));
});

describe("第二個意見也說有問題才算", () => {
  /** 依序回答的假 AI；votes＝判斷模型的機率（沒給就是沒回應） */
  const fake = (answers: (Raw[] | null)[], votes?: Record<string, number>) => {
    const avoid: string[][] = [];
    let n = 0;
    const ai = {
      json: async (_p: string, _s: object, o: { avoid?: string[] }) => {
        avoid.push(o.avoid ?? []);
        const items = answers[n++];
        return items ? { data: { items }, model: `m${n}` } : { error: "忙線" };
      },
      decide: async (_t: string, q: Record<string, unknown>) => (votes ? Object.fromEntries(Object.keys(q).map((k) => [k, { type: "noul", noul: votes[k] ?? 0.05, confidence: 1 }])) : null),
    };
    return { ai: ai as unknown as Parameters<typeof checkClaims>[0], avoid };
  };
  const go = async (f: ReturnType<typeof fake>, c = C) => (await checkClaims(f.ai, [c], T, D)).get("1");
  const no = raw({ found: "no" });
  const none = raw({ quote: "推出「珍珠奶茶買一送一」" });
  const A5 = "u0_2027-01-05";
  const A6 = "u0_2027-01-06";
  it("第一個說對：不再問", async () => {
    const f = fake([[good[0]]]);
    assert.equal((await go(f, { ...C, until: "2027-01-05" }))!.end, "same");
    assert.equal(f.avoid.length, 1);
  });
  it("日期不同，判斷模型也同意原文的日期：採用原文的", async () => assert.equal((await go(fake([[good[0]]], { f0: 0.98, [A5]: 0.97 })))!.until, "2027-01-05"));
  it("判斷模型說我們寫的才對：維持", async () => assert.equal((await go(fake([[good[0]]], { f0: 0.98, [A6]: 0.95 })))!.end, "same"));
  it("原文真的沒寫期限：none", async () => assert.equal((await go(fake([[none]], { f0: 0.9, [A6]: 0.04 })))!.end, "none"));
  it("兩個都說沒有這個優惠：found=false", async () => assert.equal((await go(fake([[no]], { f0: 0.03 })))!.found, false));
  it("判斷模型沒回應：不下結論", async () => assert.equal(await go(fake([[no]])), undefined));
  it("拿不準：換另一個模型，一致才下結論", async () => {
    const f = fake([[no], [no]], { f0: 0.6 });
    assert.equal((await go(f))!.found, false);
    assert.deepEqual(f.avoid, [[], ["m1"]]);
    assert.equal(await go(fake([[no], [none]], { f0: 0.6 })), undefined);
    assert.equal(await go(fake([[no], null], { f0: 0.6 })), undefined);
  });
});

describe("長文只留相關段落", () => {
  it("短文不動；長文留開頭和有寫到品牌的地方", () => {
    assert.equal(focus(T, [C]), T);
    const long = `開頭。${"其他內容。".repeat(4000)}測試茶屋 珍珠奶茶買一送一到1月5日。${"別家。".repeat(4000)}`;
    const f = focus(long, [C]);
    assert.ok(f.length < 3000 && f.includes("買一送一到1月5日") && f.startsWith("開頭"));
  });
});

describe("新模型考試", () => {
  it("標準答案滿分；把別的日期當期限、把四人說成五人都扣分", () => {
    assert.equal(grade({ items: good }), 1);
    assert.equal(grade({ items: good.map((x) => (x.id === "1" ? { ...x, ends: "1月31日", endQuote: "會員點數到期日為1月31日" } : x)) }), 0.8);
    assert.equal(grade({ items: [] }), 0);
    assert.equal(grade(null), 0);
  });
  const reply = (status: number, body: object) => async () => ({ status, json: async () => body });
  const answer = (items: Raw[], modelVersion: string) => ({ modelVersion, candidates: [{ content: { parts: [{ text: "想一想", thought: true }, { text: JSON.stringify({ items }) }] } }] });
  const names = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-helium", "gemini-flash-latest"];
  it("點名：新的等考試、下架的不用；清單壞掉不動", () => {
    const b = emptyBook();
    assert.deepEqual(rollCall(b, names, D), ["gemini-helium"]);
    assert.equal(b.models["gemini-3-flash-preview"].state, "gone");
    assert.equal(b.models["gemini-helium"].state, "new");
    assert.deepEqual(dueExams(b, D), ["gemini-helium"]);
    const c = emptyBook();
    assert.deepEqual(rollCall(c, [], D), []);
    assert.equal(c.models["gemini-3-flash-preview"].state, "ok");
  });
  it("考過才加入；別名不重複算；沒免費額度的不用", async () => {
    const run = async (r: ReturnType<typeof reply>) => {
      const b = emptyBook();
      rollCall(b, names, D);
      await exam(b, "gemini-helium", D, "k", r);
      return b.models["gemini-helium"];
    };
    assert.equal((await run(reply(200, answer(good, "gemini-helium")))).state, "ok");
    assert.equal((await run(reply(200, answer(good.slice(0, 3), "gemini-helium")))).state, "weak");
    const alias = await run(reply(200, answer(good, "gemini-3.8-flash")));
    assert.deepEqual([alias.state, alias.of], ["alias", "gemini-3.8-flash"]);
    const free = await run(reply(429, { error: { message: "limit: 0" } }));
    assert.equal(free.state, "nofree");
    const busy = await run(reply(503, {}));
    assert.deepEqual([busy.state, busy.next], ["new", "2026-12-29"]);
  });
  it("平常在用的失常一次先留著，連續兩次才停用", async () => {
    const b = emptyBook();
    const bad = reply(200, answer([], "gemini-3.8-flash"));
    await exam(b, "gemini-3.8-flash", D, "k", bad);
    assert.equal(b.models["gemini-3.8-flash"].state, "ok");
    await exam(b, "gemini-3.8-flash", "2026-12-29", "k", bad);
    assert.equal(b.models["gemini-3.8-flash"].state, "weak");
  });
});

describe("寫錯字和日期", () => {
  const text = "特大杯西西里風檸檬咖啡12杯組，單杯原價80元，特價670元。活動自12月23日起至1月17日止，完成綁定即可領取50元購物金。";
  const raw = (x: object) => ({ id: "1", found: "partly", quote: "特大杯西西里風檸檬咖啡12杯組，單杯原價80元，特價670元", fix: "特大杯西西里風檸檬咖啡12杯組特價670元", ends: "", endQuote: "", limits: [], ...x }) as Parameters<typeof weigh>[1];
  const c = { id: "1", brand: "7-ELEVEN", text: "大杯西西里風檸檬咖啡12杯組特價670元" };
  it("改法要出自原文；數字不在那一句的、改成別的東西的都不收", () => {
    assert.equal(weigh(c, raw({}), text, "2026-12-28")!.fix, "特大杯西西里風檸檬咖啡12杯組特價670元");
    assert.equal(weigh(c, raw({ fix: "特大杯西西里風檸檬咖啡12杯組特價599元" }), text, "2026-12-28")!.fix, undefined);
    assert.equal(weigh(c, raw({ fix: "完成綁定領取50元購物金" }), text, "2026-12-28")!.fix, undefined);
    assert.equal(weigh(c, raw({ quote: "原文沒有的一句話啦" }), text, "2026-12-28")!.fix, undefined);
  });
  it("模型說部分有，但抄出來的原文就蓋得住：不算沒有；數字不同、別的東西的照樣算沒有", () => {
    const src = "2027星巴克達摩小熊禮盒回歸！4款羊年盲盒980元，招財貓爆米花桶同步預購。";
    const box = { id: "1", brand: "星巴克", text: "達摩小熊禮盒：980 元" };
    const part = (quote: string) => raw({ quote, fix: "" });
    const w = (c: typeof box, q: string) => nearMiss(c, settle(c, weigh(c, part(q), src, "2026-12-28")!, 0.05, [])!);
    assert.equal(w(box, "達摩小熊禮盒回歸！4款羊年盲盒980元"), true);
    assert.equal(w({ ...box, text: "達摩小熊禮盒：880 元" }, "達摩小熊禮盒回歸！4款羊年盲盒980元"), false);
    assert.equal(w({ ...box, text: "招財貓馬克杯：980 元" }, "4款羊年盲盒980元"), false);
  });
  it("我們寫的日期原文找得到要記下來", () => {
    const d = { id: "1", brand: "新東陽", text: "領取50元購物金", until: "2027-01-17" };
    const yes = raw({ found: "yes", quote: "完成綁定即可領取50元購物金", fix: "" });
    assert.equal(weigh(d, yes, text, "2026-12-28")!.dated, true);
    assert.equal(weigh({ ...d, until: "2027-02-03" }, yes, text, "2026-12-28")!.dated, undefined);
  });
});
