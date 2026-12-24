import assert from "node:assert/strict";
import { test } from "node:test";
import { applyDealPack, applyMenuPack, applyOfferPack, type DealPack, type MenuPack, type OfferPack } from "../src/lib/agents/backfill";
import { emptyDrinks, keyOf } from "../src/lib/agents/drinks";
import { emptyFoodDeals, guardDeal } from "../src/lib/agents/food-deals";
import { CARD, dateInText } from "../src/lib/agents/guard";
import { dropBorrowedAliases, findSame } from "../src/lib/agents/merge";
import { menuItems, type MenuState } from "../src/lib/agents/menus";
import { MENU_CATS } from "../src/lib/menu";
import { CATEGORIES, TAGS, type Offer } from "../src/lib/offers";
import dealsJson from "../src/data/backfill/deals.json" with { type: "json" };
import menusJson from "../src/data/backfill/menus.json" with { type: "json" };
import offersJson from "../src/data/backfill/offers.json" with { type: "json" };

const T = "2026-12-24";
const day = /^20\d\d-\d\d-\d\d$/;
const offer = (o: Partial<Offer> & Pick<Offer, "slug" | "brand">): Offer => ({ category: "buffet", tags: [], perks: [{ period: "month", text: "壽星 9 折" }], sources: [], updatedAt: "2026-12-01", ...o }) as Offer;
const refs = () => ({ branches: {}, official: {}, perkHist: {}, links: [] }) as never;
const src = (date: string, type = "media") => ({ title: "測試", url: `https://news.test/${date}`, date, type, site: "news.test" }) as never;

test("找同一家：有完全同名的品牌時，不會被別家的別名搶走", () => {
  const list = [offer({ slug: "eat-heaven", brand: "饗食天堂", aliases: ["旭集"] }), offer({ slug: "sunrise", brand: "旭集" })];
  assert.equal(findSame(list, { brand: "旭集", aliases: [] } as never)?.slug, "sunrise");
  // 沒有同名的，才用別名找
  assert.equal(findSame([list[0]], { brand: "旭集", aliases: [] } as never)?.slug, "eat-heaven");
});

test("別名是另一個品牌的正式名稱就拿掉；自己的別名留著", () => {
  const list = [offer({ slug: "a", brand: "饗食天堂", aliases: ["旭集", "Eat Together Buffet", "朵頤牛排"] }), offer({ slug: "b", brand: "旭集" })];
  dropBorrowedAliases(list, ["朵頤牛排"]);
  assert.deepEqual(list[0].aliases, ["Eat Together Buffet"]);
});

test("壽星資料包：新品牌收、過期不收、現有的比較新就不動；重複的併成一筆", () => {
  const offers = [
    offer({ slug: "newer", brand: "已更新餐廳", verifiedAt: "2026-12-20", perks: [{ period: "month", text: "現在是 8 折" }] }),
    offer({ slug: "dup-old", brand: "重複飯店 A", aliases: ["老名字"] }),
    offer({ slug: "dup-keep", brand: "重複飯店" }),
  ];
  const one = (brand: string, slug: string, extra = {}) => ({ brand, slug, category: "buffet" as const, perks: [{ period: "month" as const, text: "壽星 5 折", before: 0, after: 0 }], ...extra });
  const pack: OfferPack = { dups: [["dup-old", "dup-keep"]], sources: [{ source: src("2026-12-01"), offers: [one("新餐廳", "brand-new"), one("過期餐廳", "gone", { validUntil: "2026-12-23" }), one("已更新餐廳", "newer")] }] };
  const r = applyOfferPack(pack, offers, refs(), T);
  assert.deepEqual(offers.map((o) => o.slug).sort(), ["brand-new", "dup-keep", "newer"]);
  assert.equal(offers.find((o) => o.slug === "newer")!.perks[0].text, "現在是 8 折");
  assert.equal(r.merged.length, 1);
  // 再併一次不會重複
  applyOfferPack(pack, offers, refs(), T);
  assert.equal(offers.length, 3);
});

test("壽星資料包：配錯的外國官網換成台灣的；不確定的拿掉重找；已經是台灣的不動", () => {
  const offers = [offer({ slug: "a", brand: "瓦城", website: "https://wa.gov.gh", join: { url: "https://wa.gov.gh/join", label: "加入", at: T } }), offer({ slug: "b", brand: "拿坡里", website: "https://napoli.it/" }), offer({ slug: "c", brand: "好市多", website: "https://www.costco.com.tw/" })];
  applyOfferPack({ sites: [["a", "https://a.com.tw/"], ["b", ""], ["c", ""]], sources: [] }, offers, refs(), T);
  assert.deepEqual(offers.map((o) => o.website), ["https://a.com.tw/", undefined, "https://www.costco.com.tw/"]);
  assert.equal(offers[0].join, undefined);
});

test("一般優惠資料包：飲料進手搖頁、餐廳進一般優惠；併兩次不會變兩份", () => {
  const drinks = emptyDrinks();
  const food = emptyFoodDeals();
  const pack: DealPack = [{ src: { title: "t", url: "https://news.test/1", date: "2026-12-20", site: "news.test" }, items: [{ brand: "測試茶飲", cat: "drinks", text: "珍珠奶茶買一送一", kind: "bogo", until: "2026-12-31" }, { brand: "測試火鍋", cat: "hotpot", text: "8 人同行送蝦 50 隻", kind: "free", until: "2027-01-31" }, { brand: "過期火鍋", cat: "hotpot", text: "第二件半價", kind: "second", until: "2026-12-23" }] }];
  assert.deepEqual([applyDealPack(pack, drinks, food, [], T)].map((r) => [r.food, r.drinks]), [[1, 1]]);
  applyDealPack(pack, drinks, food, [], T);
  assert.equal(drinks.deals.length, 1);
  assert.equal(food.deals.length, 1);
});

test("價目資料包：補官網網址和價目；機器人已經讀到的不蓋掉", () => {
  const drinks = emptyDrinks();
  drinks.brands[keyOf("舊茶")] = { name: "舊茶", site: "https://old.test/" };
  const mine = { images: [], textItems: [{ region: "all" as const, items: [{ name: "紅茶", l: 30 }] }] };
  const menus: MenuState = { [keyOf("舊茶")]: { images: [], textItems: [{ region: "all", items: [{ name: "新紅茶", l: 35 }] }] } };
  const pack: MenuPack = [{ name: "舊茶", site: "https://x.test/", menu: mine }, { name: "新茶", site: "https://new.test/", menu: mine }];
  assert.deepEqual(applyMenuPack(pack, drinks, menus, T), ["新茶"]);
  assert.equal(drinks.brands[keyOf("舊茶")].site, "https://old.test/");
  assert.equal(drinks.brands[keyOf("新茶")].site, "https://new.test/");
  assert.equal(menuItems(menus[keyOf("舊茶")])[0].name, "新紅茶");
});

test("查核：換行、空白隔開的數字不能黏在一起", () => {
  assert.ok(dateInText("2026-12-16", "即日起買一送一 12/16 開跑"));
  assert.ok(!dateInText("2026-12-16", "12 項商品\n16 元起"));
  const g = guardDeal({ brand: "測試火鍋", cat: "hotpot", text: "滿 1500 元送肉盤", kind: "free", from: "", until: "", days: [], channel: "any", conditions: "" }, "測試火鍋推出優惠，消費滿 1,500\n30 天內送肉盤", T, T);
  assert.ok(g.item, g.why);
});

/* 真的要上線的資料包：格式、長度、不該有的字 */
const text = (s: string, max: number, where: string) => {
  assert.ok(s.trim() === s && s.length > 0 && s.length <= max, `${where}：長度 ${s.length}「${s}」`);
  assert.ok(!CARD.test(s), `${where}：寫到信用卡「${s}」`);
};
test("壽星資料包的每一筆：分類、標籤、日期、長度都合格，品牌代稱不重複", () => {
  const seen = new Set<string>();
  const pack = offersJson as unknown as OfferPack;
  let n = 0;
  for (const { source, offers } of pack.sources) {
    assert.match(source.url, /^https?:\/\//);
    assert.match(source.date, day);
    assert.ok(source.date <= T);
    for (const o of offers) {
      n++;
      assert.match(o.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, o.brand);
      assert.ok(o.category in CATEGORIES, o.brand);
      for (const t of o.tags ?? []) assert.ok(t in TAGS, `${o.brand} ${t}`);
      assert.ok(o.perks.length > 0, o.brand);
      for (const p of o.perks) text(p.text, 120, o.brand);
      if (o.validUntil) assert.match(o.validUntil, day);
      seen.add(`${source.url}|${o.slug}`);
    }
  }
  assert.equal(seen.size, n);
  assert.ok(n >= 150, `${n} 筆`);
});
test("一般優惠資料包的每一則：期限合理、沒有信用卡優惠、不重複", () => {
  const seen = new Set<string>();
  for (const { src: s, items } of dealsJson as unknown as DealPack) {
    assert.match(s.date, day);
    for (const e of items) {
      text(e.text, 80, e.brand);
      if (e.conditions) text(e.conditions, 60, e.brand);
      if (e.until) assert.ok(day.test(e.until) && e.until >= T && e.until <= "2027-12-31", `${e.brand} ${e.until}`);
      if (e.from && e.until) assert.ok(e.from <= e.until, e.brand);
      assert.ok(e.cat === "store" || e.cat in CATEGORIES, e.brand);
      assert.ok(!seen.has(`${e.brand}|${e.text}`), e.text);
      seen.add(`${e.brand}|${e.text}`);
    }
  }
});
test("價目資料包：價錢在 15～250 元、大杯不比中杯便宜、分類正確、同一區不重複", () => {
  for (const { name, site, menu } of menusJson as unknown as MenuPack) {
    assert.match(site, /^https?:\/\//);
    const groups = [...(menu.textItems ?? []), ...menu.images.filter((i) => i.items)] as { items: { name: string; m?: number; l?: number; one?: number; cat?: string }[] }[];
    assert.ok(groups.length > 0, name);
    for (const g of groups) {
      assert.equal(new Set(g.items.map((i) => i.name)).size, g.items.length, name);
      for (const i of g.items) {
        const p = [i.m, i.l, i.one].filter((x): x is number => x !== undefined);
        assert.ok(p.length && p.every((x) => x >= 15 && x <= 250), `${name} ${i.name}`);
        if (i.m && i.l) assert.ok(i.l >= i.m, `${name} ${i.name}`);
        assert.ok((MENU_CATS as readonly string[]).includes(i.cat!), `${name} ${i.name} ${i.cat}`);
      }
    }
  }
});
