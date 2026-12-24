// 菜單價錢 agent：AI 失敗、官網少載圖片、官網改版時，價錢不能消失、也不能永遠停在舊的
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { checkMenus, hasPrices, menuItems, MENU_V, priceText, type MenuState } from "../src/lib/agents/menus";
import { pickRegion, type MenuRow } from "../src/lib/menu";

const realFetch = globalThis.fetch;
const realTimeout = globalThis.setTimeout;
let site: Record<string, { body: string | Buffer; type?: string; etag?: string }> = {};

before(() => {
  // 不等禮貌間隔
  globalThis.setTimeout = ((f: () => void, ms?: number) => realTimeout(f, (ms ?? 0) <= 1000 ? 0 : ms)) as never;
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => {
    const r = site[new URL(String(u)).pathname];
    if (!r) return new Response("no", { status: 404 });
    const inm = new Headers(init?.headers).get("if-none-match");
    if (r.etag && inm === r.etag) return new Response(null, { status: 304 });
    const headers: Record<string, string> = { "content-type": r.type ?? "text/html" };
    if (r.etag) headers.etag = r.etag;
    return new Response(r.body as never, { status: 200, headers });
  }) as never;
});
after(() => {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realTimeout;
});

const img = (seed: number) => Buffer.alloc(9000, seed);
const data = (names: string[], price = 50) => ({
  region: "all",
  isMenu: names.length > 0,
  items: names.map((name) => ({ name, m: 0, l: price, one: 0, hot: false, cat: "純茶", sec: "" })),
  sugar: "",
  ice: "",
  toppings: [],
  notes: [],
});
const drinks = { brands: { tea: { name: "測試茶", site: "https://tea.test/", count: 1 } } } as never;

/** 一天跑一次；answers 依序是 AI 的回答（null＝失敗） */
async function day(menus: MenuState, today: string, answers: (object | null)[]) {
  let asked = 0;
  const ai = { json: async () => ({ data: answers[asked++] ?? null }) } as never;
  const r = await checkMenus(ai, drinks, menus, today, () => 9e9, 5, () => true);
  return { ...r, asked };
}
const names = (m: MenuState) => menuItems(m.tea).map((i) => i.name);
const page = (html: string) => ({ "/": { body: '<a href="/menu">菜單</a>' }, "/menu": { body: html } });
const IMG1 = '<img src="/menu-1.jpg" alt="價目表">';
const jpg = (seed: number, etag?: string) => ({ body: img(seed), type: "image/jpeg", etag });

test("菜單圖：AI 讀失敗，隔天圖片沒變也會再讀一次；讀成功後沒變就不再花 AI", async () => {
  const menus: MenuState = {};
  site = { ...page(IMG1), "/menu-1.jpg": jpg(1, '"a"') };
  assert.equal((await day(menus, "2026-12-20", [null])).failed, 1);
  assert.equal((await day(menus, "2026-12-21", [data(["紅茶", "綠茶"])])).asked, 1);
  assert.deepEqual(names(menus), ["紅茶", "綠茶"]);
  assert.equal((await day(menus, "2026-12-22", [])).asked, 0);
  assert.equal(menus.tea.v, MENU_V);
});

test("菜單圖：官網臨時少載圖片先留著，超過 7 天才拿掉；換新圖就用新的", async () => {
  const menus: MenuState = {};
  const full = { ...page(IMG1), "/menu-1.jpg": jpg(1, '"a"') };
  site = full;
  await day(menus, "2026-12-01", [data(["紅茶"])]);
  site = page("<p>載入中</p>");
  await day(menus, "2026-12-02", []);
  assert.deepEqual(names(menus), ["紅茶"], "少載一次不能讓價錢消失");
  site = full;
  assert.equal((await day(menus, "2026-12-03", [])).asked, 0, "圖回來了，不用重讀");
  site = page("<p>載入中</p>");
  await day(menus, "2026-12-04", []);
  await day(menus, "2026-12-12", []);
  assert.deepEqual(names(menus), []);
  site = full;
  await day(menus, "2026-12-13", [data(["紅茶"])]);
  site = { ...page('<img src="/menu-2.jpg" alt="價目表">'), "/menu-2.jpg": jpg(2) };
  await day(menus, "2026-12-14", [data(["新紅茶"], 60)]);
  assert.deepEqual(names(menus), ["新紅茶"], "新舊兩份不能同時出現");
});

test("文字價目：只讀到一半不算讀完；改成圖片菜單後舊的文字價錢拿掉", async () => {
  const menus: MenuState = {};
  const prices = (n: number) => Array.from({ length: 12 }, (_, i) => `<p>飲料${n}${i} $${40 + i}</p>`).join("");
  const home = { body: '<a href="/menu">菜單</a><a href="/menu-tea">茶類菜單</a>' };
  site = { "/": home, "/menu": { body: prices(1) }, "/menu-tea": { body: prices(2) } };
  await day(menus, "2026-12-01", [data(["甲茶"]), null]);
  assert.deepEqual(names(menus), ["甲茶"], "先用讀到的");
  await day(menus, "2026-12-02", [data(["甲茶"]), data(["乙茶"])]);
  assert.deepEqual(names(menus), ["甲茶", "乙茶"], "沒讀完的隔天補齊");
  assert.equal((await day(menus, "2026-12-03", [])).asked, 0);
  site = { ...site, "/menu": { body: prices(3) } };
  await day(menus, "2026-12-04", [data(["丙茶"]), null]);
  assert.deepEqual(names(menus), ["甲茶", "乙茶"], "新的沒讀完，先留原本完整的");
  site = { ...page('<img src="/menu-9.jpg" alt="價目表">'), "/menu-9.jpg": jpg(9) };
  await day(menus, "2026-12-05", [data(["圖片茶"])]);
  assert.deepEqual(names(menus), ["圖片茶"]);
});

test("價目頁認得出來：$55、55 元、中：55／大：70、整排只有數字的表格；電話、年份不算", () => {
  assert.ok(hasPrices(Array.from({ length: 10 }, (_, i) => `茶${i}\n中：${40 + i} / 大：${50 + i}`).join("\n")));
  assert.ok(hasPrices(Array.from({ length: 13 }, (_, i) => `茶${i}\n${40 + i}\n${50 + i}`).join("\n")));
  assert.ok(!hasPrices(Array.from({ length: 30 }, (_, i) => `第 ${i} 門市 02-2345-67${10 + i} 營業 10:00–22:00\n2026\n5`).join("\n")));
});

test("給 AI 讀的文字：熱量、咖啡因那幾行拿掉，有價錢的留著", () => {
  assert.equal(priceText("熟成紅茶\n中：35 / 大：40\n糖量：45 g；熱量：180 kcal\n咖啡因總含量 101-200 mg\n低咖啡因烏龍 $45"), "熟成紅茶\n中：35 / 大：40\n低咖啡因烏龍 $45");
});

test("「下載菜單」打開直接是圖片、product.html 裡的 product1.jpg：都要讀得到", async () => {
  const menus: MenuState = {};
  site = { "/": { body: '<a href="/download/menu/">北區菜單</a>' }, "/download/menu/": jpg(7) };
  await day(menus, "2026-12-20", [{ ...data(["功夫紅茶"]), region: "unknown" }]);
  assert.deepEqual(menuItems(menus.tea).map((i) => [i.name, i.region]), [["功夫紅茶", "north"]]);
  const other: MenuState = {};
  site = { "/": { body: '<a href="/product.html">產品</a>' }, "/product.html": { body: '<img src="images/product1.jpg"><img src="images/photo.jpg">' }, "/images/product1.jpg": jpg(8), "/images/photo.jpg": jpg(9) };
  assert.equal((await day(other, "2026-12-20", [data(["粉圓冰"])])).asked, 1);
  assert.deepEqual(names(other), ["粉圓冰"]);
});

test("沒有這一區的價目：中南互相參考、東部看北部，會標出是哪一區", () => {
  const row = (r: string): MenuRow => ["tea", r as never, "紅茶", 0, 30, 0, 0];
  assert.equal(pickRegion([row("north"), row("south")], "central").region, "south");
  assert.equal(pickRegion([row("south"), row("north")], "east").region, "north");
  assert.equal(pickRegion([row("north"), row("all")], "central").region, "all");
});
