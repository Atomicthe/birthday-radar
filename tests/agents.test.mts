// 爬蟲與 agent 的小工具（不連網路）
import { test } from "node:test";
import assert from "node:assert/strict";
import { charsetOf, parseFeed, retryAfterMs, saneDate } from "../src/lib/agents/web";
import { joinLink } from "../src/lib/agents/official";
import { auditData, brandKey } from "../src/lib/agents/health";
import type { Branch, Offer } from "../src/lib/offers";

test("編碼：Big5 網頁讀得懂", () => {
  const html = new TextEncoder().encode('<meta charset="big5"><title>x</title>');
  assert.equal(charsetOf(null, html), "big5");
  assert.equal(charsetOf("text/html; charset=MS950", new Uint8Array()), "big5");
  assert.equal(charsetOf("text/html", new Uint8Array()), "utf-8");
  assert.equal(new TextDecoder(charsetOf(null, html)).decode(Uint8Array.from([0xa4, 0xa4, 0xa4, 0xe5])), "中文");
});

test("Retry-After：秒數或日期", () => {
  assert.equal(retryAfterMs("3"), 3000);
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 4_000), 6000);
  assert.equal(retryAfterMs(null), null);
});

test("日期防呆：1970 年、未來的日期當成沒寫", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  assert.equal(saneDate("Thu, 01 Jan 1970 00:00:00 GMT", now), undefined);
  assert.equal(saneDate("2027-06-01", now), undefined);
  assert.equal(saneDate("2026-12-20", now), "2026-12-20");
  assert.equal(saneDate("not a date", now), undefined);
});

test("RSS：錯的日期不會帶進來", () => {
  const xml = "<rss><item><title>壽星優惠</title><link>https://a.tw/1</link><pubDate>Thu, 01 Jan 1970 00:00:00 GMT</pubDate></item></rss>";
  const { items } = parseFeed(xml);
  assert.equal(items[0].url, "https://a.tw/1");
  assert.equal(items[0].date, undefined);
});

const L = (href: string, text: string) => ({ href, text });
test("入會連結：只收官網、官方 LINE、App 商店；分享按鈕和登入不算", () => {
  assert.deepEqual(joinLink([L("https://www.brand.com.tw/member/register", "加入會員")], "https://www.brand.com.tw/"), { url: "https://www.brand.com.tw/member/register", label: "加入會員" });
  assert.equal(joinLink([L("https://other.com/join", "加入會員")], "https://brand.com/"), null);
  assert.equal(joinLink([L("https://social-plugins.line.me/lineit/share?url=x", "分享到LINE")], "https://brand.com/"), null);
  assert.equal(joinLink([L("https://line.me/R/msg/text/?hi", "LINE")], "https://brand.com/"), null);
  assert.equal(joinLink([L("https://line.me/R/ti/p/@brand", "加入LINE好友")], "https://brand.com/")?.label, "加 LINE 好友");
  assert.equal(joinLink([L("https://www.brand.com/login", "登入")], "https://www.brand.com/"), null);
});

test("健檢：重複品牌、台灣外座標清掉、分店名對不起來", () => {
  assert.equal(brandKey("一蘭 (Ichiran)"), brandKey("一蘭（Ichiran）"));
  const o = (slug: string, brand: string) => ({ slug, brand, category: "hotpot", tags: [], perks: [], conditions: [], sources: [], lastSeen: "", verifiedAt: null }) as Offer;
  const br = (name: string, lat?: number, lon?: number): Branch => ({ slug: "a", name, address: "", city: "臺北市", district: "", lat, lon, precision: lat ? "road" : "none", source: "", at: "" });
  const branches = { a: [br("一蘭台北本店", 25.04, 121.5), br("某某咖啡", 35.6, 139.7)] };
  const a = auditData([o("a", "一蘭 (Ichiran)"), o("b", "一蘭（Ichiran）")], [branches], "2026-12-22");
  assert.equal(a.dupBrands.length, 1);
  assert.equal(a.fixedCoords, 1);
  assert.equal(branches.a[1].lat, undefined);
  assert.deepEqual(a.nameMismatch, ["一蘭 (Ichiran) → 某某咖啡"]);
  // 金門、馬祖在範圍內
  const isl = { a: [br("一蘭金門店", 24.43, 118.32)] };
  assert.equal(auditData([o("a", "一蘭")], [isl], "x").fixedCoords, 0);
});
