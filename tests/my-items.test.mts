import assert from "node:assert/strict";
import test from "node:test";
import { acked, foldSame, itemKey, MAX_ITEMS, newsOf, nowOf, parseSaved, settle, toggleSaved, type Book, type Priced, type Saved } from "../src/lib/my-items";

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
