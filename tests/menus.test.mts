// 菜單價錢 agent：AI 失敗、官網少載圖片、官網改版時，價錢不能消失、也不能永遠停在舊的
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { checkMenus, menuItems, MENU_V, type MenuState } from "../src/lib/agents/menus";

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
