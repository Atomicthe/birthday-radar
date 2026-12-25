import assert from "node:assert/strict";
import test from "node:test";
import type { Offer, Perk } from "../src/lib/offers";
import { birthMonthNow, usableNow } from "../src/lib/usable-now";

const day = (s: string) => new Date(`${s}T10:00:00`);
const o = (slug: string, perks: Perk[], x: Partial<Offer> = {}) => ({ slug, brand: slug, category: "hotpot", tags: [], perks, conditions: [], sources: [{ title: "", url: "https://a.example/x", date: "2026-12-20", type: "media" }], lastSeen: "2026-12-20", verifiedAt: null, ...x }) as Offer;
const perk = (period: Perk["period"], x: Partial<Perk> = {}): Perk => ({ period, text: "送肉盤", ...x });
const slugs = (l: { o: Offer }[]) => l.map((x) => x.o.slug);
const list = [
  o("day", [perk("day")]), o("month", [perk("month")]), o("after7", [perk("window", { before: 0, after: 7 })]), o("unknown", [perk("unknown")]),
  o("app", [perk("month")], { advance: [{ what: "加入會員", kind: "beforeMonth" }] }), o("gone", [perk("month")], { expired: true }), o("until", [perk("month")], { validUntil: "2026-12-27" }), o("ended", [perk("month")], { validUntil: "2026-12-20" }),
  o("zoo", [perk("month")], { category: "fun" }), o("jan", [{ period: "month", text: "1月壽星半價" }]),
];

test("現在就能用：生日當天的只有當天、當月的到月底、前後幾天的照天數；快到期的在前面", () => {
  const b = { m: 12, d: 26 };
  const a = usableNow(b, list, new Set(), day("2026-12-26"));
  assert.deepEqual(slugs(a.direct), ["day", "until", "month", "after7", "zoo"]);
  assert.deepEqual(slugs(a.join), ["app"]);
  assert.equal(a.direct[1].end.getDate(), 27); // 活動比月底早結束
  assert.deepEqual(slugs(usableNow(b, list, new Set(["app"]), day("2026-12-28")).direct), ["month", "app", "after7", "zoo"]); // 已經是會員的也算
  assert.deepEqual(slugs(usableNow(b, list, new Set(), day("2027-01-02")).direct), ["after7"]); // 跨年
  assert.deepEqual(usableNow(b, list, new Set(), day("2027-01-03")).direct, []);
  assert.deepEqual(usableNow(b, list, new Set(), day("2026-11-30")).direct, []);
});
test("現在就能用：只給某幾個月生日的、2/29 生日", () => {
  assert.ok(slugs(usableNow({ m: 1, d: 5 }, list, new Set(), day("2027-01-05")).direct).includes("jan"));
  assert.ok(!slugs(usableNow({ m: 12, d: 5 }, list, new Set(), day("2026-12-05")).direct).includes("jan"));
  assert.ok(slugs(usableNow({ m: 2, d: 29 }, list, new Set(), day("2027-02-28")).direct).includes("day"));
  assert.ok(!slugs(usableNow({ m: 2, d: 29 }, list, new Set(), day("2028-02-28")).direct).includes("day"));
});
test("生日月還沒過完", () => {
  assert.deepEqual([birthMonthNow({ m: 12, d: 25 }, day("2026-12-26"))?.passed, birthMonthNow({ m: 12, d: 26 }, day("2026-12-26"))?.passed, birthMonthNow({ m: 1, d: 1 }, day("2026-12-26"))], [true, false, null]);
  assert.equal(birthMonthNow({ m: 2, d: 29 }, day("2027-02-28"))?.passed, false);
});
