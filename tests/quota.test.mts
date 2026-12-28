import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allowance, capacity, emptyBook, fitBook, leftOf, learn, newQuota, noteSuccess, orderFor, readRefusal, tierOf } from "../src/lib/agents/quota";

const T = "2026-12-28";
const quota = (violations: object[], extra: object[] = [], message = "You exceeded your current quota") => ({ error: { code: 429, message, details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations }, ...extra] } });
const perDay = (v?: string) => ({ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", ...(v && { quotaValue: v }) });
const perMin = (v?: string) => ({ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier", ...(v && { quotaValue: v }) });

describe("讀懂 Google 的拒絕訊息", () => {
  it("每天的上限：讀得到數字", () => assert.deepEqual(readRefusal(quota([perDay("500")], [{ retryDelay: "3540.5s" }])), { noFree: false, perDay: true, perMinute: false, rpd: 500, retryMs: 3_540_500 }));
  it("每分鐘的上限：不是今天用完", () => {
    const r = readRefusal(quota([perMin("15")]));
    assert.equal(r.perDay, false);
    assert.equal(r.perMinute, true);
    assert.equal(r.rpm, 15);
  });
  it("實測 gemini-4-carbon：四種限制都沒附數字＝沒有免費額度", () => {
    const tok = [{ quotaId: "GenerateContentInputTokensPerModelPerMinute-FreeTier" }, { quotaId: "GenerateContentInputTokensPerModelPerDay-FreeTier" }];
    assert.equal(readRefusal(quota([...tok, perMin(), perDay()])).noFree, true);
  });
  it("訊息寫 limit: 0 也是沒有免費額度；limit: 05 之類的不是", () => {
    assert.equal(readRefusal({ error: { message: "Quota exceeded for metric: x, limit: 0, model: y" } }).noFree, true);
    assert.equal(readRefusal({ error: { message: "Quota exceeded for metric: x, limit: 500, model: y" } }).noFree, false);
  });
  it("字數用完：今天不再用這個模型，但不拿來推算次數", () => {
    const r = readRefusal(quota([{ quotaId: "GenerateContentInputTokensPerModelPerDay-FreeTier", quotaValue: "1000000" }]));
    assert.equal(r.perDay, true);
    const b = emptyBook();
    learn(b, "gemini-3.5-flash-lite", r, 300, T);
    assert.equal(b.models["gemini-3.5-flash-lite"].rpd, 500);
  });
  it("判斷模型：上限寫在句子裡（實測 2026-12-28）", () => {
    const say = (m: string) => readRefusal({ error: { message: `Rate limit exceeded for model gemini-decision-2 (limit: ${m} on Free Tier). Please retry in 58s or upgrade your tier at https://aistudio.google.com/rate-limit.`, code: "too_many_requests" } });
    assert.deepEqual(say("50000 input tokens per minute"), { noFree: false, perDay: false, perMinute: true, tpm: 50_000, retryMs: 58_000 });
    assert.deepEqual(say("10,000 requests per day"), { noFree: false, perDay: true, perMinute: false, rpd: 10_000, retryMs: 58_000 });
    assert.equal(fitBook({ models: {}, decision: { rpd: 9_000, rpm: 200, src: "google" }, log: [] } as never).decision.tpm, 50_000, "舊的紀錄沒有這一欄也能用");
  });
  it("沒有細節的 429：當成忙線，不要整天不用", () => assert.deepEqual(readRefusal({ error: { message: "Resource exhausted" } }), { noFree: false, perDay: false, perMinute: true }));
  it("壞掉的內容不會當機", () => {
    for (const x of [null, undefined, "", {}, { error: {} }, { error: { details: [{ violations: "x" }] } }]) assert.equal(readRefusal(x).perDay, false);
  });
});

describe("學上限", () => {
  it("Google 寫的數字優先", () => {
    const b = emptyBook();
    learn(b, "gemini-3.5-flash-lite", { noFree: false, perDay: true, perMinute: false, rpd: 1000 }, 37, T);
    assert.equal(b.models["gemini-3.5-flash-lite"].rpd, 1000);
    assert.equal(b.models["gemini-3.5-flash-lite"].src, "google");
    assert.match(b.log[0].text, /500 → 1000/);
  });
  it("沒附數字：用今天成功次數推算", () => {
    const b = emptyBook();
    learn(b, "gemini-3.8-flash", { noFree: false, perDay: true, perMinute: false }, 18, T);
    assert.equal(b.models["gemini-3.8-flash"].rpd, 18);
    assert.equal(b.models["gemini-3.8-flash"].src, "learned");
  });
  it("剛重置還沒生效（才成功 0～幾次就被擋）：不能學成 0 次", () => {
    const b = emptyBook();
    for (const n of [0, 1, 9]) learn(b, "gemini-3.5-flash-lite", { noFree: false, perDay: true, perMinute: false }, n, T);
    assert.equal(b.models["gemini-3.5-flash-lite"].rpd, 500);
  });
  it("用得比記錄還多：上限調高了", () => {
    const b = emptyBook();
    noteSuccess(b, "gemini-3.8-flash", 21, T);
    assert.equal(b.models["gemini-3.8-flash"].rpd, 21);
  });
  it("沒有免費額度的模型：兩週內不再試", () => {
    const b = emptyBook();
    learn(b, "gemini-3.7-flash", { noFree: true, perDay: false, perMinute: false }, 0, T);
    assert.equal(leftOf(b, { calls: {}, exhausted: [] }, "gemini-3.7-flash", T), 0);
    assert.equal(b.models["gemini-3.7-flash"].next, "2027-01-11");
  });
  it("舊資料缺欄位也能用", () => {
    assert.equal(capacity(fitBook(null)), 1100);
    assert.equal(fitBook({ models: { "gemini-3.5-flash-lite": { ...newQuota("lite", "ok"), rpd: 700 } } }).models["gemini-3.5-flash-lite"].rpd, 700);
  });
});

describe("哪些模型能用", () => {
  it("認得出等級；圖片、語音、別名不用", () => {
    assert.equal(tierOf("gemini-3.5-flash-lite"), "lite");
    assert.equal(tierOf("gemini-3.9-flash"), "flash");
    assert.equal(tierOf("gemini-3-flash-preview"), "flash");
    for (const m of ["gemini-helium", "gemini-4-hydrogen", "gemma-4-26b-a4b-it"]) assert.equal(tierOf(m), "extra", m);
    for (const m of ["gemini-flash-lite-latest", "gemini-3.8-flash-image", "gemini-live-1", "gemini-transcribe-1", "gemini-2.5-pro", "gemini-pro-latest", "gemini-3.1-pro-preview", "lyria-4", "gemini-3.1-flash-lite-preview", "antigravity-preview-latest", "deep-research-preview-04-2026", "gemini-decision-2"]) assert.equal(tierOf(m), undefined, m);
  });
});

describe("分配", () => {
  const day = (calls: Record<string, number> = {}, exhausted: string[] = []) => ({ calls, exhausted });
  it("寫文章先用 Flash；讀文章先用 Lite", () => {
    const b = emptyBook();
    assert.equal(orderFor(b, day(), "write", T, 5)[0], "gemini-3.8-flash");
    assert.equal(orderFor(b, day(), "read", T, 5)[0], "gemini-3.5-flash-lite");
  });
  it("Flash 快用完時留給寫文章；額度日最後幾小時才開放", () => {
    const b = emptyBook();
    const d = day({ "gemini-3.8-flash": 15 });
    assert.ok(!orderFor(b, d, "read", T, 5).includes("gemini-3.8-flash"));
    assert.ok(orderFor(b, d, "write", T, 5).includes("gemini-3.8-flash"));
    assert.ok(orderFor(b, d, "read", T, 21).includes("gemini-3.8-flash"));
  });
  it("對照原文：Lite 用完有新一代模型接手，而且能避開上一個模型", () => {
    const b = emptyBook();
    b.models["gemini-helium"] = newQuota("extra", "ok");
    assert.equal(orderFor(b, day({}, ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), "check", T, 5)[0], "gemini-helium");
    assert.ok(!orderFor(b, day(), "check", T, 5, ["gemini-helium"]).includes("gemini-helium"));
    assert.ok(!orderFor(b, day(), "write", T, 5).includes("gemini-helium"), "寫文章不用還沒長期驗證的模型");
  });
  it("Google 寫的上限用到就停；猜的繼續試；兩週沒更新的再試", () => {
    const b = emptyBook();
    const m = "gemini-3.5-flash-lite";
    assert.equal(leftOf(b, day({ [m]: 600 }), m, T), 1);
    Object.assign(b.models[m], { src: "google", at: T });
    assert.equal(leftOf(b, day({ [m]: 500 }), m, T), 0);
    assert.equal(leftOf(b, day({ [m]: 500 }), m, "2027-01-20"), 1);
    assert.equal(leftOf(b, day({}, [m]), m, T), 0);
  });
  it("照時間平均，最後四小時全開", () => {
    assert.equal(allowance(1200, 0), 50);
    assert.equal(allowance(1200, 11), 600);
    assert.equal(allowance(1200, 11, 1.5), 900);
    assert.equal(allowance(1200, 20), 1200);
  });
});
