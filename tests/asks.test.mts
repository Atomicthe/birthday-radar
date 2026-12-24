import assert from "node:assert/strict";
import { test } from "node:test";
import { processAsks } from "../src/lib/agents/asks";
import { emptyChains } from "../src/lib/agents/chains";
import { askKey, cleanShop } from "../src/lib/asks";
import { limiter, netOf, sameOrigin, whoOf } from "../src/lib/who";

const T = "2026-12-24";
const ask = (name: string, day = T) => ({ key: askKey(name), name, who: "w", day, n: 1, status: "wait" as const, note: "", slug: "", site: "", done_on: "" });

test("店名：正常的留著；網址、電話、亂打、太長的擋掉", () => {
  for (const s of ["鼎泰豐", "85度C", "TGI Fridays", "ABV Bar & Kitchen", "一蘭　拉麵", "火鍋先生"]) assert.ok(cleanShop(s), s);
  for (const s of ["", "a", "哈哈哈哈", "123456", "https://evil.test", "買車找我0912345678", "<b>店</b>", "啤酒", "火鍋店", "好吃的餐廳", "請幫我找一家在台北市信義區而且價錢很便宜的火鍋店", null, 5]) assert.equal(cleanShop(s), "", String(s));
  assert.equal(askKey("台北 牛乳大王"), askKey("臺北牛乳大王"));
});

test("同一個人：看 IP 不看瀏覽器；IPv6 只看前 64 位元；隔天換代號；代號看不出 IP", () => {
  const h = (ip: string, ua = "") => new Headers({ "x-forwarded-for": ip, "user-agent": ua });
  assert.equal(whoOf(h("1.2.3.4", "Chrome"), T), whoOf(h("1.2.3.4, 10.0.0.1", "Safari"), T));
  assert.notEqual(whoOf(h("1.2.3.4"), T), whoOf(h("1.2.3.5"), T));
  assert.notEqual(whoOf(h("1.2.3.4"), T), whoOf(h("1.2.3.4"), "2026-12-25"));
  assert.equal(whoOf(h("2001:b011:7004:1a2b:1::1"), T), whoOf(h("2001:b011:7004:1a2b:ffff:2:3:4"), T));
  assert.notEqual(whoOf(h("2001:b011:7004:1a2b::1"), T), whoOf(h("2001:b011:7004:1a2c::1"), T));
  assert.equal(netOf("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(netOf("2001:0db8::1"), "2001:db8:0:0");
  assert.match(whoOf(h("1.2.3.4"), T), /^[0-9a-f]{16}$/);
});

test("只收本站送來的；短時間按太多次會擋", () => {
  assert.ok(sameOrigin(new Headers({ origin: "https://a.test", host: "a.test" })));
  for (const o of ["https://b.test", "null", ""]) assert.ok(!sameOrigin(new Headers({ origin: o, host: "a.test" })), o);
  const ok = limiter(2, 60_000);
  assert.deepEqual([ok("x"), ok("x"), ok("x"), ok("y")], [true, true, false, true]);
});

const ai = (score: number | null) => ({ yes: async () => score }) as never;
/** 假的「找官網、讀壽星頁」：照店名給結果 */
const steps = (r: Record<string, object>) => ({ findChainSites: async () => 0, checkChains: async (_a: unknown, _o: unknown, st: { items: Record<string, { name: string }> }) => {
  for (const c of Object.values(st.items)) Object.assign(c, r[c.name] ?? {});
  return { changes: [], checked: 1, added: [], aiFailed: 0 };
} }) as never;
const go = (asks: ReturnType<typeof ask>[], score: number | null, r: Record<string, object> = {}, offers: object[] = [], chains = emptyChains()) => processAsks(ai(score), asks, offers as never, chains, {}, T, () => 9e9, () => true, steps(r));

test("查店：有壽星優惠→找到；官網沒寫→照實說；不是店名→擋掉；判斷服務壞了→下一輪再查", async () => {
  const found = await go([ask("好吃餐館")], 0.9, { 好吃餐館: { result: "offer", slug: "good", site: "https://good.test/" } });
  assert.deepEqual(found.done, [{ key: askKey("好吃餐館"), status: "found", note: "", slug: "good", site: "https://good.test/" }]);
  const none = await go([ask("沒優惠餐館")], 0.9, { 沒優惠餐館: { result: "none", site: "https://n.test/" } });
  assert.deepEqual([none.done[0].status, none.done[0].site], ["none", "https://n.test/"]);
  const chains = emptyChains();
  assert.equal((await go([ask("王小明大笨蛋")], 0.1, {}, [], chains)).done[0].status, "bad");
  assert.deepEqual(chains.items, {});
  assert.deepEqual((await go([ask("好吃餐館")], null)).done, []);
});

test("查店：還沒查完就繼續等，兩天都找不到官網才說查不到；期間文章收錄了就算找到", async () => {
  assert.deepEqual((await go([ask("神秘小館")], 0.9)).done, []);
  const r = await go([ask("神秘小館", "2026-12-22")], 0.9);
  assert.equal(r.done[0].status, "none");
  assert.match(r.done[0].note, /官網/);
  const have = await go([ask("神秘小館")], 0, {}, [{ slug: "secret", brand: "神秘小館", perks: [], sources: [] }]);
  assert.deepEqual([have.done[0].status, have.done[0].slug], ["found", "secret"]);
});
