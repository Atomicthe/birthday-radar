import assert from "node:assert/strict";
import test from "node:test";
import { acked, codeOf, costOfItem, endsSoon, foldSame, itemKey, MAX_ITEMS, MAX_SEND, openCodes, packCodes, packCost, qtyOf, samePairs, newsOf, nowOf, parseSaved, restore, settle, toggleSaved, type Book, type Priced, type Saved } from "../src/lib/my-items";

const T = "2026-12-24";
const px = (n: string, p: number, more: Partial<Priced> = {}): Priced => ({ n, p, u: "包", k: "off", c: "home", shop: "pxmart", ...more });
const pl = (id: string, n: string, p: number, more: Partial<Priced> = {}): Priced => ({ ...px(n, p), shop: "plaza", id, ...more });
function book(all: Priced[], shops = ["pxmart", "plaza"]): Book {
  const m = new Map<string, Priced[]>();
  for (const i of all) if (i.s) m.set(i.s, [...(m.get(i.s) ?? []), i]);
  return { shops: new Set(shops), byId: new Map(all.flatMap((i) => (i.id ? [[i.id, i] as const] : []))), byKey: new Map(all.map((i) => [itemKey(i), i])), px: m };
}
const track = (i: Priced) => toggleSaved([], i, "bell", T)!.list[0];
/** 拿到新價錢後走一次：整理、再看要不要提醒 */
function visit(x: Saved, b: Book, day = T) {
  const y = settle(x, b, day);
  const { own, mate } = nowOf(y, b, day);
  return { x: y, news: newsOf(y, own, mate) };
}

test("追蹤、收藏：開關、兩個都關才拿掉、滿了不再加", () => {
  const a = px("舒潔衛生紙(100抽*12包)", 199);
  let r = toggleSaved([], a, "fav", "2026-12-01")!;
  assert.ok(r.on && r.list[0].fav && !r.list[0].bell);
  // 先收藏、後來才追蹤：從追蹤那天的價錢算起
  r = toggleSaved(r.list, { ...a, p: 179 }, "bell", T)!;
  assert.deepEqual([r.list.length, r.list[0].p, r.list[0].on, r.list[0].fav, r.list[0].bell], [1, 179, T, 1, 1]);
  // 追蹤中再收藏：不動追蹤的價錢
  const b = toggleSaved([track(a)], { ...a, p: 150 }, "fav", "2026-12-30")!;
  assert.deepEqual([b.list[0].p, b.list[0].on], [199, T]);
  r = toggleSaved(r.list, a, "fav", T)!;
  assert.ok(!r.on && r.list.length === 1 && !("fav" in r.list[0]));
  assert.equal(toggleSaved(r.list, a, "bell", T)!.list.length, 0);
  const full = Array.from({ length: MAX_ITEMS }, (_, k) => track(px(`東西${k}`, 10)));
  assert.equal(toggleSaved(full, a, "bell", T), null);
  assert.ok(toggleSaved(full, px("東西3", 10), "fav", T)); // 已經在裡面的還是可以按
});

test("降價才提醒；按過知道了，要更低才再提醒；漲回去以後重新算", () => {
  const a = pl("1", "衛生紙", 100);
  const at = (p: number) => book([{ ...a, p }]);
  let v = visit(track(a), at(100));
  assert.equal(v.news, null);
  assert.equal(visit(v.x, at(120)).news, null);
  v = visit(v.x, at(80));
  assert.deepEqual([v.news?.kind, v.news?.save], ["drop", 20]);
  v = visit(acked(v.x, v.news!), at(80));
  assert.equal(v.news, null);
  assert.equal(visit(v.x, at(90)).news, null); // 比按知道了時貴
  assert.equal(visit(v.x, at(70)).news?.save, 30); // 又更低
  v = visit(v.x, at(100)); // 漲回去
  assert.equal(v.x.ok, undefined);
  assert.equal(visit(v.x, at(80)).news?.kind, "drop");
  assert.equal(settle(v.x, at(100), T), v.x); // 沒變就是同一個，不會一直寫
  assert.equal(visit(track(a), book([{ ...a, p: 50, u: "箱" }])).news, null); // 單位換了不能比
  assert.equal(newsOf({ ...track(a), bell: undefined, fav: 1 }, { ...a, p: 50 }), null); // 只有收藏不提醒
});

test("全聯沒有編號用品名認；檔期過了＝沒有特價，再開始要提醒", () => {
  const a = px("林鳳營鮮乳(1857ml)", 169, { till: "2026-12-30" });
  let v = visit(track(a), book([a]));
  assert.equal(v.news, null);
  v = visit(v.x, book([a]), "2026-12-31"); // 檔期過了，網頁還沒更新
  assert.ok(v.x.gone && !v.news);
  const back = { ...a, n: "林鳳營鮮乳 (1857ml)", till: "2027-01-13" };
  v = visit(v.x, book([back]), "2027-01-02");
  assert.equal(v.news?.kind, "back");
  v = visit(acked(v.x, v.news!), book([back]), "2027-01-02");
  assert.equal(v.news, null);
  // 那一家整份沒讀到：不能說成特價結束
  assert.ok(!settle(track(a), book([], ["plaza"]), T).gone);
});

test("另一家的同款更便宜也提醒；追蹤那天就比較便宜的不算", () => {
  const a = px("漱口水(500ml)", 99, { s: "9" });
  const mate = (p: number) => book([a, pl("9", "漱口水500ml", p)]);
  let v = visit(track(a), mate(120));
  assert.deepEqual([v.x.m, v.news], [120, null]);
  v = visit(v.x, mate(79));
  assert.deepEqual([v.news?.kind, v.news?.save, v.news?.i.shop], ["other", 20, "plaza"]);
  v = visit(track(a), mate(90)); // 一開始就比較便宜
  assert.equal(v.news, null);
  assert.equal(visit(v.x, mate(85)).news?.kind, "other");
  // 全聯這檔結束，還是找得到萬家福的同款
  assert.equal(nowOf(v.x, book([pl("9", "漱口水500ml", 85)]), T).mate?.p, 85);
  // 從萬家福那邊追蹤，也對得到全聯
  assert.equal(nowOf(track(pl("9", "漱口水500ml", 120)), mate(120), T).mate?.shop, "pxmart");
});

test("存壞的資料丟掉就好；同系列同價的只佔一個名次", () => {
  for (const bad of [null, "", "{", "{}", '[1,null,{"k":"x"}]']) assert.deepEqual(parseSaved(bad), []);
  const ok = track(px("衛生紙", 10));
  assert.deepEqual(parseSaved(JSON.stringify([ok, { ...ok, p: "10" }, { ...ok, bell: undefined }])), [ok]);
  const f = foldSame([["蘇菲涼感25cm", 69, 145], ["蘇菲涼感29cm", 69, 145], ["靠得住25cm", 69, 145], ["蘇菲超熟睡", 59, 149]] as [string, number, number][], ([n, p, o]) => ({ n, p, o }));
  assert.deepEqual(f.map((x) => x.more.length), [1, 0, 0]);
});

test("教學結束：練習時動過的恢復原狀，其他的不動", () => {
  const mk = (k: string, x: Partial<Saved> = {}): Saved => ({ k, shop: "pxmart", n: k, u: "包", c: "daily", p: 100, on: "2026-12-01", ...x }) as Saved;
  const before = [mk("a", { fav: 1 }), mk("b", { bell: 1 })];
  // 練習：a 多按了追蹤（價錢重記）、新收藏 c；另一個分頁同時收藏了 d
  const now = [mk("a", { fav: 1, bell: 1, p: 80, on: "2026-12-25" }), mk("b", { bell: 1 }), mk("c", { fav: 1 }), mk("d", { fav: 1 })];
  assert.deepEqual(restore(now, before, new Set(["a", "c"])), [before[0], before[1], mk("d", { fav: 1 })]);
  // 練習時把原本的取消掉：要放回來
  assert.deepEqual(restore([before[1]], before, new Set(["a"])).map((x) => x.k).sort(), ["a", "b"]);
  assert.deepEqual(restore(now, before, new Set()), now);
});

test("買菜清單：照特價的買法算要付多少", () => {
  assert.deepEqual(packCost({ p: 49.5, a: 1, t: "任 2 包 99 元" }), { n: 2, cost: 99 });
  assert.deepEqual(packCost({ p: 333, a: 1, t: "任3件1,000元" }), { n: 3, cost: 1000 });
  assert.deepEqual(packCost({ p: 199, t: "單包 199 元" }), { n: 1, cost: 199 }); // 沒有平均價＝就是一包的價錢
  assert.deepEqual(packCost({ p: 60, a: 1 }), { n: 1, cost: 60 }); // 沒寫怎麼買
  const a = px("衛生紙", 49.5, { a: 1, t: "任 2 包 99 元" });
  assert.equal(costOfItem(a, { qty: 3 }), 297);
  for (const bad of [0, -1, 2.5, 99, NaN, "3" as unknown as number]) assert.equal(qtyOf({ qty: bad }), 1);
});

test("買菜清單：兩家都有同款的，算出在哪一家一起買比較省", () => {
  const row = (own: Priced, mate?: Priced, qty?: number) => ({ x: { qty }, own, ...(mate && { mate }) });
  const [a, b] = [px("洗衣精", 100), px("咖啡", 200)];
  assert.equal(samePairs([row(a, pl("1", "洗衣精", 120)), row(b)]), null); // 只有一項：商品下面已經寫了
  const r = samePairs([row(a, pl("1", "洗衣精", 120), 2), row(b, pl("2", "咖啡", 190))])!;
  assert.deepEqual(r, { n: 2, rows: [{ shop: "pxmart", cost: 400 }, { shop: "plaza", cost: 430 }], save: 30 });
  assert.equal(samePairs([row(a, pl("1", "洗衣精", 100)), row(b, pl("2", "咖啡", 201))])!.save, 0); // 差不到 1%
  assert.equal(samePairs([row(a, pl("1", "洗衣精", 120, { u: "箱" })), row(b, pl("2", "咖啡", 190))]), null); // 單位不同不能加
});

test("今明兩天結束才提醒；買到了、按過知道了的不提醒", () => {
  const s = (i: Priced, more: Partial<Saved> = {}) => ({ ...toggleSaved([], i, "fav", T)!.list[0], ...more });
  const a = px("鮮乳", 80, { e: "2026-12-25", till: "2026-12-30" });
  assert.equal(endsSoon(s(a), a, T), "2026-12-25");
  assert.equal(endsSoon(s(a), a, "2026-12-23"), undefined);
  assert.equal(endsSoon(s(a), a, "2026-12-26"), undefined); // 已經過了
  assert.equal(endsSoon(s(a, { got: T }), a, T), undefined);
  assert.equal(endsSoon(s(a, { se: "2026-12-25" }), a, T), undefined);
  assert.equal(endsSoon(s(a, { se: "2026-12-11" }), a, T), "2026-12-25"); // 上一檔按過的不算
  assert.equal(endsSoon(s(a), { ...a, r: 1 }, T), undefined); // 平常價沒有結束日
});

test("傳清單：短碼對得回商品和數量，亂打的網址不會壞", () => {
  const all = Array.from({ length: 3000 }, (_, k) => px(`商品${k}(${k * 7}ml)`, 10 + k));
  assert.equal(new Set(all.map((i) => codeOf(itemKey(i)))).size, all.length); // 沒有撞碼
  const raw = packCodes([{ k: itemKey(all[5]), n: 3 }, { k: itemKey(all[2]) }, { k: "x:沒有了" }]);
  assert.match(raw, /^[0-9a-z]{7}-3\.[0-9a-z]{7}\.[0-9a-z]{7}$/);
  const r = openCodes(raw, all);
  assert.deepEqual([r.found.map((f) => [f.i.n, f.n]), r.lost], [[[all[5].n, 3], [all[2].n, 1]], 1]);
  assert.deepEqual(openCodes("<script>.abc..-1.1234567-999", all), { found: [], lost: 0 });
  assert.equal(packCodes(all.slice(0, 99).map((i) => ({ k: itemKey(i) }))).split(".").length, MAX_SEND);
});
