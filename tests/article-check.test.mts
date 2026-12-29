// 文章有沒有內容：2026-12-25 上線了一篇每個小標底下都是空話的文章，之後不能再發生
import { test } from "node:test";
import assert from "node:assert/strict";
import { brandsIn, endedTooSoon, factCount, fillThin, hasFix, hollow, pastDeadline, readable, rebuild, sectionsOf, textOf, thinHeads, withFixes } from "../src/lib/article-check";
import { advanceBy, fixBlock, sourcesIn, type Article, type Block } from "../src/lib/agents/writer";
import pack from "../src/data/articles.json";

const h = (text: string): Block => ({ t: "h", text });
const p = (text: string): Block => ({ t: "p", text });
const cards = (...names: string[]): Block => ({ t: "deals", deals: names.map((name) => ({ name, offer: "買 2 送 2", until: "只有 12/25", tags: [], note: "" })) });
const sections = [
  { h: "💰 買一送一與折扣", p: ["LINE 禮物有買一送一。"], items: ["熱特選美式：買 1 送 1（限 LINE 禮物）", "濃萃美式：12 杯 480 元（到 12/31）"] },
  { h: "⏰ 門市快閃與週末優惠", p: [], items: ["燕麥拿鐵：第 2 杯 10 元（到 12/27）", "花生湯：第 2 杯 10 元（到 12/27）"] },
  { h: "🍲 最新餐飲與新品", p: [], items: ["個人鍋：309 元起（台南康橋門市）"] },
];
const article = (x: Partial<Article>): Article => ({ slug: "2026-12-25-daily-aaaaaa", kind: "daily", date: "2026-12-25", at: "2026-12-25T00:00:00Z", title: "7-ELEVEN 優惠", desc: "整理", cover: { emoji: "🎁", kicker: "優惠", headline: "小七", sub: "" }, sections, brands: [{ name: "7-eleven", key: "seven" }], sources: [], key: "k", ...x }) as Article;
// 出事那篇的版面
const empty: Block[] = [{ t: "tldr", items: ["🎁 LINE 禮物買一送一"] }, h("💰 買一送一與折扣"), p("運用 LINE 禮物，抓緊最高 CP 值省錢機會。"), h("⏰ 門市快閃與週末優惠"), p("想撿便宜請抓緊時間。"), h("🍲 最新餐飲與新品"), p("個人火鍋與和牛火鍋都能吃得到。"), h("🔄 亮點與跨年預告"), p("熱門項目持續進行中。")];

test("空殼版面認得出來；有卡片、有數字的段落不算空", () => {
  assert.equal(hollow(empty), true);
  assert.equal(thinHeads(empty).length, 4);
  assert.equal(hollow([h("咖啡"), cards("美式"), h("火鍋"), p("309 元起，只有台南。")]), false);
  assert.equal(hollow([p("只有一段話")]), true, "沒有小標也算空殼");
});

test("空殼版面：頁面改用草稿內容，優惠變成卡片、期限和限制留著", () => {
  const a = readable(article({ layout: empty }))!;
  assert.equal(hollow(a.layout!), false);
  assert.equal(thinHeads(a.layout!).length, 0);
  const deals = a.layout!.flatMap((b) => ("deals" in b ? b.deals : []));
  assert.deepEqual(deals.find((d) => d.name === "濃萃美式"), { name: "濃萃美式", offer: "12 杯 480 元", until: "到 12/31", tags: [], note: "" });
  assert.ok(textOf(a).includes("309 元起"));
  assert.equal(a.layout![0].t, "tldr", "30 秒看重點留著");
});

test("只有一段是空的：從草稿補上去，其他段落不動；補不到就拿掉小標", () => {
  const layout = [h("💰 買一送一與折扣"), cards("美式", "拿鐵"), h("🍲 最新餐飲與新品"), p("火鍋都能吃得到。"), h("🔮 完全無關的小標"), p("敬請期待。")];
  const out = fillThin(layout, sections);
  assert.deepEqual(sectionsOf(out).map((s) => s.h), ["💰 買一送一與折扣", "🍲 最新餐飲與新品"]);
  assert.ok(JSON.stringify(out).includes("309 元起"));
  assert.equal(thinHeads(out).length, 0);
});

test("草稿和版面都是空話：整篇不顯示", () => {
  const bad = [{ h: "好康", p: ["多款優惠登場，抓緊機會。"], items: [] }];
  assert.equal(factCount(bad), 0);
  assert.equal(readable(article({ sections: bad, layout: empty })), undefined);
  assert.equal(readable(article({ sections: bad, layout: undefined })), undefined);
});

test("積木放錯欄位照內容歸位；空的丟掉", () => {
  assert.equal(fixBlock({ t: "deals", text: "", items: [], deals: [] } as never), undefined);
  assert.deepEqual(fixBlock({ t: "deals", items: ["美式 5 折"], deals: [] } as never), { t: "list", items: ["美式 5 折"] });
  assert.equal(fixBlock({ t: "list", items: [], deals: [{ name: "美式", offer: "5 折" }] } as never)!.t, "deals");
  assert.deepEqual(fixBlock({ t: "p", text: " 有字 ", items: [], deals: [] } as never), { t: "p", text: "有字" });
});

test("文中品牌只列真的寫到的，超商用正式名稱", () => {
  const list = [{ name: "千葉火鍋／享千葉火鍋", key: "a" }, { name: "定食8", key: "b" }, { name: "7-eleven", key: "seven" }];
  assert.deepEqual(brandsIn(list as never, "千葉火鍋 5 折、7-ELEVEN 咖啡").map((b) => b.name), ["千葉火鍋／享千葉火鍋", "7-ELEVEN"]);
});

test("資料來源只留文章用到的；都對不上就全部保留", () => {
  const s = (url: string, about?: string) => ({ title: url, url, site: "a.tw", about });
  assert.deepEqual(sourcesIn([s("1", "燕麥拿鐵第2杯10元"), s("2", "鬼滅之刃公仔抽選")], "7-ELEVEN 燕麥拿鐵第2杯10元到 12/27").map((x) => x.url), ["1"]);
  assert.equal(sourcesIn([s("1", "完全不同的事"), s("2", "也不一樣")], "咖啡").length, 2);
  assert.equal("about" in sourcesIn([s("1", "咖啡")], "咖啡")[0], false);
});

test("發文時就過了的截止日，不能寫成還來得及；跨年的不算過", () => {
  assert.equal(pastDeadline("建議 1 月壽星在 12/20 前完成註冊", "2026-12-24"), true);
  assert.equal(pastDeadline("12/31 前入會", "2026-12-24"), false);
  assert.equal(pastDeadline("1/5 前可以換", "2026-12-24"), false);
  assert.equal(pastDeadline("12/24 前", "2026-12-24"), false, "當天還來得及");
  assert.equal(endedTooSoon("滿千送 15 星活動已於 12/29 結束，別跑錯囉。", "2026-12-29"), true, "當天還能用，不能說結束了");
  assert.equal(endedTooSoon("12/31 已經截止", "2026-12-29"), true);
  assert.equal(endedTooSoon("99 元優惠已於 12/28 結束", "2026-12-29"), false);
  assert.equal(endedTooSoon("優惠到 12/31 結束", "2026-12-29"), false, "沒說已經結束");
  assert.deepEqual(advanceBy({ kind: "prevMonthDay", day: 20 }, "2027-01", "2026-12-24"), { by: "2026-12-20", past: true });
  assert.deepEqual(advanceBy({ kind: "beforeMonth" }, "2027-01", "2026-12-24"), { by: "2026-12-31" });
  assert.deepEqual(advanceBy({ kind: "daysBefore" }, "2027-01", "2026-12-24"), {});
});

test("人工改寫的文章：每一段都有內容、數字對得起來、來源都有網址", () => {
  for (const [slug, fix] of Object.entries(pack) as [string, Partial<Article>][]) {
    if (!fix.layout) continue;
    assert.equal(hasFix(slug), true);
    assert.deepEqual(thinHeads(fix.layout), [], slug);
    for (const b of fix.layout) if ("deals" in b) for (const d of b.deals) assert.ok(d.name && d.offer && Array.isArray(d.tags) && typeof d.note === "string" && typeof d.until === "string", d.name);
    assert.ok(fix.sources!.length >= 3 && fix.sources!.every((s) => /^https:\/\//.test(s.url)));
    // 資料庫裡的草稿是空的也照樣顯示
    const a = readable(article({ slug, layout: empty, sections: [] }))!;
    assert.equal(a.title, fix.title);
    assert.deepEqual(a.layout, fix.layout);
  }
});

test("只改幾句話的文章：換掉那句，其他不動", () => {
  const slug = "2026-12-24-prep-01b31a";
  const old = "系統固定每月 20 日發放次月壽星券。建議 1 月壽星在 12/20 前完成註冊。";
  const a = withFixes(article({ slug, date: "2026-12-24", layout: [h("⏰ 領券關鍵"), p(old), cards("饗食天堂")] }));
  assert.ok(!textOf(a).includes("12/20 前完成註冊"));
  assert.ok(textOf(a).includes("已經在 12/20 發出"));
  assert.equal(hasFix(slug), false);
});

test("草稿轉版面：不是優惠的條列維持清單，一字不改", () => {
  const out = rebuild({ desc: "x", layout: undefined, sections: [{ h: "提醒", p: [], items: ["先看電子地圖", "帶身分證"] }] });
  assert.deepEqual(out.at(-1), { t: "list", items: ["先看電子地圖", "帶身分證"] });
});
