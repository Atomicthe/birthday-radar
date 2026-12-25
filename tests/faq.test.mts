import assert from "node:assert/strict";
import test from "node:test";
import { birthdayFaq, dealsFaq } from "../src/lib/faq";
import type { Offer } from "../src/lib/offers";

const o = (slug: string, p: "day" | "month", x: Partial<Offer> = {}) => ({ slug, brand: slug, category: "hotpot", tags: [], perks: [{ period: p, text: "送肉" }], conditions: [], sources: [], lastSeen: "2026-12-20", verifiedAt: null, ...x }) as Offer;
test("常見問題：數字從資料算，過期的不算；沒有資料就不寫數字", () => {
  const text = birthdayFaq([o("a", "month"), o("b", "month", { advance: [{ what: "加入會員", kind: "beforeMonth" }] }), o("c", "day"), o("d", "day", { expired: true })]).map((x) => x.a).join("\n");
  assert.match(text, /有 2 個品牌整個生日月都能用，1 個只有生日當天/);
  assert.match(text, /有 1 個品牌要先加入會員/);
  assert.match(text, /目前有 2 個品牌。/);
  assert.ok(birthdayFaq([]).every((x) => !/\b0\b|undefined|NaN/.test(x.a)));
  const d = (from?: string, until?: string) => ({ id: "x", brand: "a", key: "a", text: "買一送一", kind: "bogo", channel: "any", at: "2026-12-20", src: { title: "", url: "", date: "", site: "" }, from, until }) as never;
  assert.match(dealsFaq({ brands: [], deals: [d("2026-12-20", "2026-12-31"), d("2026-12-30", "2026-12-31"), d(undefined, "2026-12-25")] }, "2026-12-26")[0].a, /今天能用的有 1 則/);
  assert.ok(dealsFaq({ brands: [], deals: [] }, "2026-12-26").every((x) => !/ 0 則/.test(x.a)));
});
