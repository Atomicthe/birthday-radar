import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyFestPhotos, festivalPhotoRound, isOldYear } from "../src/lib/agents/festival-photos";
import PACKED from "../src/data/festival-photos.json" with { type: "json" };
import HOLIDAYS from "../src/data/holidays.json" with { type: "json" };
import { mergeFestPhotos, photoOfBrand, photoOn, postersOf, type FestPhoto, type FestPhotos } from "../src/lib/festival-photos";

const photo = (o: Partial<FestPhoto>): FestPhoto => ({ url: `https://a.tw/${o.brand}${o.say ?? ""}.jpg`, page: "https://a.tw/", site: "a.tw", alt: "圖", brand: "甲", g: "eat", ...o });
const deal = (id: string, on: string[], until?: string) => ({ id, on, until });

test("照片跟著優惠走：優惠不在了、那天不能用，照片就不放", () => {
  const p = photo({ deal: "d1" });
  const deals = [deal("d1", ["2027-01-01"], "2027-01-01")];
  assert.equal(photoOn(p, deals, "2026-12-31"), true);
  assert.equal(photoOn(p, deals, "2026-12-31", "2027-01-01"), true);
  assert.equal(photoOn(p, deals, "2026-12-31", "2026-12-31"), false);
  assert.equal(photoOn(p, deals, "2027-01-02"), false);
  assert.equal(photoOn(p, [], "2026-12-31"), false);
});
test("有自己日期的照日期；每週五的只在星期五出現；沒寫日期的不說明天也有", () => {
  const p = photo({ from: "2027-01-01", until: "2027-01-03" });
  assert.equal(photoOn(p, [], "2026-12-31", "2026-12-31"), false);
  assert.equal(photoOn(p, [], "2026-12-31", "2027-01-02"), true);
  assert.equal(photoOn(p, [], "2027-01-04"), false);
  const fri = photo({ from: "2027-01-01", until: "2027-03-26", days: [5] });
  assert.deepEqual(["2027-01-01", "2027-01-02"].map((d) => photoOn(fri, [], "2026-12-31", d)), [true, false]);
  const none = photo({});
  assert.deepEqual([photoOn(none, [], "2026-12-31"), photoOn(none, [], "2026-12-31", "2026-12-31"), photoOn(none, [], "2026-12-31", "2027-01-01")], [true, true, false]);
});
test("海報輪流放：同一家不會連著好幾張", () => {
  const list = [photo({ brand: "甲", say: "1" }), photo({ brand: "甲", say: "2" }), photo({ brand: "乙", say: "3" }), photo({ brand: "丙", say: "4", g: "drink" })];
  assert.deepEqual(postersOf(list, { deals: [] }, "2026-12-31").map((p) => p.say), ["1", "3", "4", "2"]);
  assert.deepEqual(postersOf(list, { deals: [] }, "2026-12-31", undefined, "drink").map((p) => p.say), ["4"]);
});
test("品牌縮圖：配著這則優惠的優先，再來同一家的；別家的不用", () => {
  const list = [photo({ brand: "7-ELEVEN", say: "a" }), photo({ brand: "7-ELEVEN", say: "b", deal: "x" })];
  assert.equal(photoOfBrand(list, "7-eleven", [{ id: "x" }])?.say, "b");
  assert.equal(photoOfBrand(list, "7-ELEVEN", [{ id: "y" }])?.say, "a");
  assert.equal(photoOfBrand(list, "全家", [{ id: "y" }]), undefined);
});
test("程式裡帶的照片：都有出處、都是 https、網址不重複、不是媒體網站", () => {
  for (const list of Object.values((PACKED as FestPhotos).books)) {
    assert.equal(new Set(list.map((p) => p.url)).size, list.length);
    for (const p of list) {
      assert.ok(p.url.startsWith("https://") && p.page.startsWith("https://") && p.site && p.alt && p.say, p.url);
      assert.ok(!/news|udn|ettoday|setn|tvbs|chinatimes|ltn|facebook|instagram/.test(new URL(p.page).hostname), p.page);
    }
  }
  for (const h of Object.values((PACKED as FestPhotos).heroes)) assert.ok(h.by && /^(CC|Public)/.test(h.lic) && h.page.startsWith("https://commons.wikimedia.org/"));
});
test("合併：人工看過的在前、不重複；官網換掉的不放", () => {
  const a = photo({ say: "a" }), b = photo({ say: "b" });
  const packed: FestPhotos = { heroes: {}, books: { x: [a] } };
  assert.deepEqual(mergeFestPhotos(packed, { x: [a, b], y: [b] }).books, { x: [a, b], y: [b] });
  assert.deepEqual(mergeFestPhotos(packed, { x: [b] }, [a.url]).books, { x: [b] });
});
test("舊年份的海報不用", () => {
  assert.equal(isOldYear("聖誕新年派對首選！2024/12/3~2025/1/6", "2026-12-31"), true);
  assert.equal(isOldYear("2025 跨年煙火派對", "2026-12-31"), true);
  assert.equal(isOldYear("2026/12/9~2027/1/5", "2026-12-31"), false);
  assert.equal(isOldYear("2,000 元享 9 折", "2026-12-31"), false);
});

/* ───────── agent 每輪 ───────── */
const D = (key: string, i: number) => ({ id: `${key}${i}`, key, brand: key, text: `跨年第 ${i} 組買一送一`, kind: "bogo" as const, channel: "store" as const, from: "2026-12-31", until: "2027-01-03", at: "2026-12-30", src: { url: "https://x.tw", title: "t", site: "x.tw", date: "2026-12-30" } });
const ctx = (packed: FestPhotos = { heroes: {}, books: {} }) => ({
  deals: ["必勝客", "漢堡王", "功夫茶", "沒有官網的店"].flatMap((k) => [1, 2, 3].map((i) => D(k, i))) as never[],
  brands: ["必勝客", "漢堡王", "功夫茶", "沒有官網的店"].map((k) => ({ key: k, name: k, cat: "restaurant" as const })),
  holidays: HOLIDAYS as never,
  packed,
});
const ai = { remaining: () => 100 } as never;
test("一輪最多找 2 家；找過的 3 天內不重找；沒有官網的、已經有照片的跳過", async () => {
  const state = emptyFestPhotos();
  const asked: string[] = [];
  const find = async (_: unknown, b: { name: string }) => (asked.push(b.name), b.name === "漢堡王" ? [photo({ brand: b.name, say: "找到的" })] : []);
  const load = async () => null;
  const packed: FestPhotos = { heroes: {}, books: { "new-year-2027": [photo({ brand: "必勝客", say: "人工" })] } };
  const r = await festivalPhotoRound(ai, state, "2026-12-31", ctx(packed), find as never, load);
  assert.deepEqual(asked.sort(), ["功夫茶", "漢堡王"].sort());
  assert.equal(r.changed, true);
  assert.equal(state.books["new-year-2027"].length, 1);
  const again = await festivalPhotoRound(ai, state, "2027-01-01", ctx(packed), find as never, load);
  assert.equal(asked.length, 2);
  assert.equal(again.changed, false);
});
test("官網把圖換掉：拿掉；連不上：留著", async () => {
  const state = emptyFestPhotos();
  const packed: FestPhotos = { heroes: {}, books: { "new-year-2027": [photo({ brand: "必勝客", hash: "aaaaaaaaaaaa" }), photo({ brand: "漢堡王", hash: "bbbbbbbbbbbb" }), photo({ brand: "功夫茶", hash: "cccccccccccc" })] } };
  const load = async (u: string) => (u.includes(encodeURI("必勝客")) || u.includes("必勝客") ? { buf: Buffer.from("別張圖"), info: { w: 1, h: 1, type: "image/png" } } : null);
  const r = await festivalPhotoRound(ai, state, "2026-12-31", ctx(packed), (async () => []) as never, load as never);
  assert.equal(r.changed, true);
  assert.deepEqual(state.gone, ["https://a.tw/必勝客.jpg"]);
});
test("沒有專區開著：什麼都不做", async () => {
  let n = 0;
  const r = await festivalPhotoRound(ai, emptyFestPhotos(), "2026-11-10", { ...ctx(), deals: [] }, (async () => (n++, [])) as never, async () => null);
  assert.deepEqual([n, r.changed, r.notes.length], [0, false, 0]);
});
