// 文章的活動照片：讀尺寸、從官網挑圖、圖和優惠的配對、放在哪一段、撤下的圖怎麼處理
import { test } from "node:test";
import assert from "node:assert/strict";
import { imageInfo } from "../src/lib/image-size";
import { bodyPhotos, clues, shared } from "../src/lib/article-photo";
import { confirmPairs, judgePhoto, matchShots, mergePhotos, pageImages, pagesFor, photoItems, photoRound, urlDay, wantsMore, type Seen, type Verdict } from "../src/lib/agents/article-photos";
import { tidyUntil, endOf } from "../src/lib/article-dates";
import type { Article, ArticleImage, Block } from "../src/lib/agents/writer";
import pack from "../src/data/articles.json";

const img = (p: Partial<ArticleImage> = {}): ArticleImage => ({ url: "https://a.test/1.jpg", page: "https://a.test/", site: "a.test", alt: "圖", ...p });
const art = (p: Partial<Article> = {}): Article => ({ slug: "2026-12-26-daily-x", kind: "daily", topic: "t", sig: "s", title: "測試", desc: "", date: "2026-12-26", at: "", cover: { emoji: "🧋", kicker: "", headline: "", sub: "" }, sections: [], brands: [{ name: "星巴克" }], sources: [], ...p });
const deal = (name: string, offer = "買一送一", note = "") => ({ name, offer, until: "", tags: [], note });
const seen = (n: number, item: number, text: string, more: Partial<Seen> = {}): Seen => ({ n, item, text, until: "", ban: false, ...more });
const shot = (ctx = "", brand = "星巴克", hash = Math.random().toString()) => ({ brand, ctx, hash });

test("讀圖片尺寸：看檔案內容，不看對方說的格式", () => {
  const png = new Uint8Array(40);
  png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 0x38, 0, 0, 2, 0x94]);
  assert.deepEqual(imageInfo(png), { type: "image/png", w: 1080, h: 660 });
  const jpg = new Uint8Array(60);
  // SOI、APP0（長度 16）、SOF0：高 380、寬 644
  jpg.set([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
  jpg.set([0xff, 0xc0, 0, 17, 8, 1, 0x7c, 2, 0x84], 20);
  assert.deepEqual(imageInfo(jpg), { type: "image/jpeg", w: 644, h: 380 });
  assert.equal(imageInfo(new TextEncoder().encode("<!doctype html><title>403 Forbidden</title>")), null);
});

test("線索：日期、每家都寫的字不算；商品名、英文名、價錢才算", () => {
  assert.equal(shared("大杯飲品買一送一 12/25", "指定飲品買一送一活動 12/25"), 0);
  assert.equal(shared("王品牛排 生日當月 9 折", "您生日我請客 星展信用卡"), 0, "只有「生日」一樣不算");
  assert.equal(shared("大杯精品美式/拿鐵/馥芮白", "金盞花膠原蜂蜜拿鐵 水果冰磚精品美式咖啡 69元"), 0, "通稱一樣不算");
  assert.ok(shared("不可思議咖啡館全品項飲品", "不可思議咖啡館以驚嘆號和問號的巧妙結合，我們的每一杯咖啡") < 2, "店名一樣，但只是情境照");
  assert.ok(shared("中杯冠軍美式", "有不可思議其中一字 免費體驗中杯冠軍美式1杯") >= 2);
  assert.ok(shared("GODIVA開心果風味黑巧克力飲", "CITY CAFE x GODIVA 開心果風味黑巧克力") >= 2);
  assert.ok(clues("特大杯 99 元，2026/12/28").has("99"));
  assert.ok(!clues("特大杯 99 元，2026/12/28").has("2026"));
});

test("從官網頁面挑圖：略過商標和小圖示、手機版電腦版只留一張、圖和標題分開的連結也對得上", () => {
  const html = `<header><img src="/kv.jpg"></header>
    <img src="/images/logo.png"><img src="/img/icon-line.png"><img src="/a/tiny.jpg" width="80">
    <picture><source media="(orientation:portrait)" srcset="/b/m.jpg"><source media="(orientation:landscape)" srcset="/b/pc.jpg"><img src="/b/m.jpg" alt="冬季新品"></picture>
    <a href="content/202701gift"><img src="http://cdn.test/1797997194673.jpg"></a><a href="content/202701gift">1月份🎂壽星專屬生日禮</a>
    <div style="background-image:url('/kv/online-sale.jpg')">限時特賣</div>`;
  const list = pageImages(html, "https://brand.test/news.php");
  assert.deepEqual(list.map((x) => x.url), ["https://brand.test/b/pc.jpg", "https://cdn.test/1797997194673.jpg", "https://brand.test/kv/online-sale.jpg"]);
  assert.match(list[0].ctx, /冬季新品/);
  assert.match(list[1].ctx, /1月份🎂壽星專屬生日禮/);
});

test("檔名裡的日期", () => {
  assert.equal(urlDay("https://a.test/images/storeevent/2026121811484507_40.jpg"), "2026-12-18");
  assert.equal(urlDay("https://a.test/2week/261223/2026Mobile/1221city_m.jpg"), "2026-12-23");
  assert.equal(urlDay("https://a.test/W100274.png"), undefined);
});

test("品牌的官網頁：活動頁優先；社群連結不用", () => {
  assert.match(pagesFor("星巴克", ["https://www.starbucks.com.tw/"])[0].url, /allevent/);
  assert.equal(pagesFor("星巴克", ["https://www.starbucks.com.tw/"]).length, 2, "首頁同一個網域不重複");
  assert.deepEqual(pagesFor("小店", ["https://www.facebook.com/x", undefined, "https://shop.test/"]), [{ url: "https://shop.test/" }]);
});

test("配對：要有兩個以上共同線索；結束的、菸酒、別家的、別的月份的不用", () => {
  const items = photoItems({ title: "星巴克優惠整理", layout: [{ t: "h", text: "🥤 近期飲品" }, { t: "deals", deals: [deal("草莓巴西莓星沁爽", "特大杯 99 元"), deal("指定大杯星冰樂", "送巧克力餅乾")] }], sections: [] });
  assert.equal(items.length, 3, "最後一項是整篇主題");
  const ok = (s: Seen[], shots = [shot(), shot()]) => matchShots(shots, items, s, "2026-12-22", ["星巴克"]);
  assert.deepEqual(ok([seen(1, 1, "星沁爽 特大杯 $99")]), [{ shot: 0, item: 0 }]);
  assert.deepEqual(ok([seen(1, 1, "DINOTAENG + STARBUCKS")]), [], "AI 說是，但圖上的字對不起來");
  assert.deepEqual(ok([seen(1, 1, "星沁爽 特大杯 $99", { until: "12/28" })]).length, 1);
  assert.deepEqual(ok([seen(1, 1, "星沁爽 特大杯 $99", { until: "12/20" })]), [], "文章發出前就結束了");
  assert.deepEqual(ok([seen(1, 1, "星沁爽 特大杯 $99", { until: "2022/11/4" })]), []);
  assert.deepEqual(ok([seen(1, 1, "星沁爽 特大杯 $99", { ban: true })]), []);
  assert.deepEqual(ok([seen(1, 1, "星沁爽 特大杯 $99"), seen(2, 1, "草莓巴西莓星沁爽 特大杯 $99")]), [{ shot: 1, item: 0 }], "一項只放一張，挑最對得上的");
  assert.deepEqual(ok([seen(9, 1, "星沁爽 99"), seen(1, 8, "星沁爽 99")]), [], "編號亂寫不會壞掉");
  // 很多家的文章：圖是哪一家的，只能配那一家
  const two = photoItems({ title: "本週優惠", layout: [{ t: "h", text: "新品" }, { t: "list", items: ["🍔 漢堡王：5 層 BBQ 犇牛堡回歸", "🍗 香香雞：BBQ 犇牛堡口味"] }], sections: [] });
  assert.deepEqual(matchShots([shot("", "香香雞")], two, [seen(1, 1, "BBQ 犇牛堡")], "2026-12-22", ["漢堡王", "香香雞"]), []);
  // 壽星文章：同一個月的壽星禮可以當整篇的照片
  const bd = photoItems({ title: "1月壽星必看！月底前先加入會員", layout: [{ t: "h", text: "王品" }, { t: "deals", deals: [deal("王品牛排", "套餐 9 折")] }], sections: [] });
  const m = (t: string) => matchShots([shot("", "王品牛排")], bd, [seen(1, bd.length, t)], "2026-12-24", ["王品牛排"]);
  assert.equal(m("1月壽星 專屬生日禮").length, 1);
  assert.equal(m("12月壽星 專屬生日禮").length, 0);
  assert.equal(matchShots([shot("", "王品牛排")], bd, [seen(1, 0, "1月壽星 專屬生日禮")], "2026-12-24", ["王品牛排"]).length, 1, "AI 沒填編號也認得");
  assert.equal(m("天冷立鍋 一元開鍋").length, 0);
});

test("配對：AI 讀對字但編號填錯時，用圖上的字補救；像兩項或線索太少就不猜", () => {
  const items = photoItems({ title: "必勝客聖誕新品", layout: [{ t: "h", text: "🍕 新品" }, { t: "deals", deals: [deal("聖誕花圈嫩雞芝心比薩", "單點 599 元"), deal("聖誕跨年享樂餐與小套餐", "659 元起")] }], sections: [] });
  const go = (text: string, item = items.length) => matchShots([shot("", "必勝客")], items, [seen(1, item, text)], "2026-12-27", ["必勝客"]);
  assert.deepEqual(go("紅酒嫩牛 聖誕花圈嫩雞芝心比薩"), [{ shot: 0, item: 0 }]);
  assert.deepEqual(go("聖誕花圈嫩雞芝心比薩", 0), [{ shot: 0, item: 0 }]);
  assert.deepEqual(go("爆汁帶骨腸海陸拼盤 加購價 $599", 0), []);
  assert.deepEqual(go("嫩雞比薩", 0), []);
  const twin = photoItems({ title: "草莓季", layout: [{ t: "h", text: "🍓" }, { t: "deals", deals: [deal("草莓巴西莓千層原味"), deal("草莓巴西莓千層禮盒"), deal("雪人棉花糖可可")] }], sections: [] });
  const one = (t: string) => matchShots([shot("", "星巴克")], twin, [seen(1, 0, t)], "2026-12-27", ["星巴克"]);
  assert.equal(one("草莓巴西莓千層")[0]?.item, 0, "同一款的不同組合，放哪一項都對");
  assert.deepEqual(one("草莓巴西莓千層 雪人棉花糖可可"), [], "一張圖講兩樣東西就不猜");
});

test("照片放進講那個優惠的卡片；沒有卡片的放在段落；封面那張不重複、對不到的不硬塞", () => {
  const cola = deal("大杯冠軍美式"), cake = deal("草莓千層");
  const layout: Block[] = [{ t: "tldr", items: ["x"] }, { t: "h", text: "☕ 咖啡" }, { t: "deals", deals: [cola] }, { t: "h", text: "🍓 新品和草莓季" }, { t: "deals", deals: [cake] }, { t: "list", items: ["🍓 莓果可頌：買新品多送 3 顆星"] }];
  const lead = img({ url: "https://a.test/lead.jpg", about: "大杯冠軍美式" });
  const m = bodyPhotos({ image: lead, photos: [lead, img({ url: "b", about: "新品和草莓季" }), img({ url: "c", about: "大杯冠軍美式" }), img({ url: "d", about: "完全無關的東西" }), img({ url: "e", about: "買新品多送 3 顆星" })], layout, sections: [] });
  assert.deepEqual([...m.cards].map(([d, p]) => [d.name, p.url]), [["大杯冠軍美式", "c"]]);
  assert.deepEqual([...m.sections].map(([k, v]) => [k, v.map((x) => x.url)]), [[1, ["b", "e"]]]);
});

test("一張優惠卡最多一張照片：第二張改放在那一段", () => {
  const layout: Block[] = [{ t: "h", text: "🍫 新品" }, { t: "deals", deals: [deal("GODIVA 開心果風味黑巧克力飲")] }];
  const m = bodyPhotos({ photos: [img({ url: "a", about: "GODIVA 開心果風味黑巧克力飲" }), img({ url: "b", about: "GODIVA 開心果風味黑巧克力飲" })], layout, sections: [] });
  assert.deepEqual([...m.cards.values()].map((p) => p.url), ["a"]);
  assert.deepEqual(m.sections.get(0)?.map((p) => p.url), ["b"]);
});

test("餐點照：很多家的文章才用、只配還沒有圖的那一家、圖上有價錢或折扣的不算", () => {
  const names = ["牛角日本燒肉", "原燒"];
  const items = photoItems({ title: "1月壽星必看", layout: [{ t: "h", text: "燒肉" }, { t: "deals", deals: [deal("牛角日本燒肉", "8 折"), deal("原燒", "套餐 85 折")] }], sections: [] });
  const go = (s: Seen[], brands = names) => matchShots([shot("", "牛角日本燒肉"), shot("", "牛角日本燒肉"), shot("", "原燒")], items, s, "2026-12-24", brands);
  assert.deepEqual(go([seen(1, 0, "", { dish: true }), seen(2, 0, "", { dish: true }), seen(3, 0, "", { dish: true })]), [{ shot: 0, item: 0, dish: true }, { shot: 2, item: 1, dish: true }], "一家一張");
  assert.deepEqual(go([seen(1, 0, "任您吃 699 元起", { dish: true })]), []);
  assert.deepEqual(go([seen(1, 0, "", { dish: true, ban: true })]), []);
  assert.deepEqual(go([seen(1, 0, "")]), [], "不是餐點照也對不到活動");
  assert.deepEqual(go([seen(1, 0, "", { dish: true })], ["牛角日本燒肉"]), [], "只講一家的文章不用");
});

const say = (fit: number[], more: Partial<Verdict> = {}): Verdict => ({ fit, dish: 0, ban: 0, over: 0, ...more });
test("是非判斷：說不對的拿掉、過期和廣告不用、漏掉的補上；沒有結果就維持原樣", () => {
  const items = photoItems({ title: "星巴克優惠", layout: [{ t: "h", text: "飲品" }, { t: "deals", deals: [deal("草莓星冰樂"), deal("紫耀那堤"), deal("巧克力餅乾")] }], sections: [] });
  const shots = [shot(), shot(), shot()];
  const none = [seen(1, 0, ""), seen(2, 0, ""), seen(3, 0, "")];
  const go = (pairs: Parameters<typeof confirmPairs>[0], v: (Verdict | null)[], s = none) => confirmPairs(pairs, v, shots, items, s, "2026-12-28", ["星巴克"]);
  const first = [{ shot: 0, item: 0 }];
  assert.deepEqual(go(first, [say([0.9, 0, 0, 0]), null, null]), first);
  assert.deepEqual(go(first, [say([0.1, 0, 0, 0]), null, null]), [], "說不是就拿掉");
  assert.deepEqual(go(first, [say([0.1, 0.9, 0, 0]), null, null]), [{ shot: 0, item: 1 }], "其實是在講另一項：換過去");
  assert.deepEqual(go(first, [say([0.9, 0, 0, 0], { over: 0.9 }), null, null]), [], "圖上寫的期限已經過了");
  assert.deepEqual(go(first, [say([0.9, 0, 0, 0], { ban: 0.9 }), null, null]), []);
  assert.deepEqual(go(first, [null, null, null]), first, "額度用完或連不上：前面兩關查過的照用");
  assert.deepEqual(go([], [say([0, 0, 0, 0]), say([0.5, 0, 0, 0]), say([0, 0, 0.8, 0])]), [{ shot: 2, item: 2 }], "補上要更有把握");
  assert.deepEqual(go([], [say([0, 0.9, 0, 0]), null, null], [seen(1, 0, "", { until: "12/20" })]), [], "看圖的模型讀到已經結束，也不補");
  assert.deepEqual(go([], [say([0, 0, 0, 0.99]), null, null]), [], "整篇主題只認同一個月的壽星禮");
});

test("是非判斷：很多家的文章不會把甲的圖配給乙；活動圖先配，餐點照最後才補", () => {
  const names = ["牛角日本燒肉", "原燒"];
  const items = photoItems({ title: "1月壽星必看", layout: [{ t: "h", text: "燒肉" }, { t: "deals", deals: [deal("牛角日本燒肉", "8 折"), deal("原燒", "套餐 85 折")] }], sections: [] });
  const shots = [shot("", "牛角日本燒肉"), shot("", "原燒"), shot("", "原燒"), shot("1月份壽星專屬生日禮", "原燒")];
  const s = shots.map((_, i) => seen(i + 1, 0, ""));
  const go = (pairs: Parameters<typeof confirmPairs>[0], v: (Verdict | null)[]) => confirmPairs(pairs, v, shots, items, s, "2026-12-24", names);
  assert.deepEqual(go([], [say([0, 0.99, 0]), null, null, null]), [], "牛角的圖不能配原燒");
  assert.deepEqual(go([{ shot: 1, item: 1, dish: true }], [null, say([0, 0.1, 0], { dish: 0.9 }), say([0, 0.7, 0]), null]), [{ shot: 2, item: 1 }], "有活動圖就不用餐點照");
  assert.deepEqual(go([], [say([0.1, 0, 0], { dish: 0.95 }), say([0, 0.1, 0], { dish: 0.7 }), null, say([0, 0, 0.99])]), [{ shot: 0, item: 0, dish: true }, { shot: 3, item: 2 }]);
  assert.deepEqual(go([{ shot: 1, item: 1, dish: true }], [null, say([0, 0, 0], { dish: 0.2 }), null, null]), [], "不是餐點照就拿掉");
});

test("是非判斷：圖和每一項的題目一起送；少答一題就當作沒有結果", async () => {
  const item = photoItems({ title: "1月壽星必看", layout: [{ t: "h", text: "燒肉" }, { t: "deals", deals: [deal("原燒", "套餐 85 折")] }], sections: [] });
  let asked: Record<string, { instructions: string }> = {};
  const ai = (drop?: string) => ({
    decide: async (_: string, q: Record<string, { instructions: string }>, image?: { data: string }) => {
      asked = q;
      assert.equal(image?.data, Buffer.from("x").toString("base64"));
      return Object.fromEntries(Object.keys(q).filter((k) => k !== drop).map((k) => [k, { type: "noul", noul: k === "i1" ? 0.9 : 0.1, confidence: 1 }]));
    },
  }) as never;
  const s = { brand: "原燒", ctx: "", buf: Buffer.from("x"), info: { type: "image/png" as const } };
  assert.deepEqual(await judgePhoto(ai(), s, item, "2026-12-24"), { fit: [0.1, 0.9], dish: 0.1, ban: 0.1, over: 0.1 });
  assert.match(asked.i1.instructions, /1 月壽星/);
  assert.match(asked.over.instructions, /2026 年 12 月 24 日/);
  assert.equal(await judgePhoto(ai("i0"), s, item, "2026-12-24"), null);
});

test("補圖：原本的照片和封面不動，同一張、同一項不重複；夠了就不再找", () => {
  const a = art({ image: img({ url: "1", about: "甲" }), photos: [img({ url: "2", about: "乙" })] });
  const m = mergePhotos(a, { image: img({ url: "3", about: "丙" }), photos: [img({ url: "2", about: "丁" }), img({ url: "4", about: "甲" }), img({ url: "5", about: "戊" })] });
  assert.equal(m.image?.url, "1");
  assert.deepEqual(m.photos.map((p) => p.url), ["2", "3", "5"]);
  assert.deepEqual(mergePhotos(art(), { photos: [] }), { photos: [] });
  const layout: Block[] = [{ t: "h", text: "x" }, { t: "deals", deals: ["甲乙", "丙丁", "戊己"].map((n) => deal(n)) }];
  assert.ok(wantsMore({ title: "t", layout, sections: [], image: img() }));
  assert.ok(!wantsMore({ title: "t", layout, sections: [], image: img(), photos: [img(), img()] }));
  assert.ok(!wantsMore({ title: "t", layout: [], sections: [] }), "沒有可以配圖的項目就不找");
});

test("每輪檢查：官網撤下的拿掉、封面沒了由內文遞補、連不上先不動", async () => {
  const drinks = { deals: [], brands: {} } as never;
  const list = [
    art({ slug: "a", image: img({ url: "gone", about: "x" }), photos: [img({ url: "ok", about: "x" })] }),
    art({ slug: "b", image: img({ url: "down", about: "x" }) }),
    art({ slug: "c", image: img({ url: "gone", about: "x" }), photo: { tries: 1, at: "2026-12-26", checked: "2026-12-26" } }),
  ];
  const r = await photoRound({} as never, { list }, "2026-12-28", { drinks, offers: [], timeLeft: () => 100_000 }, () => true, async (u) => (u === "gone" ? false : u === "down" ? null : true));
  assert.deepEqual(r.changed, ["a"]);
  assert.equal(list[0].image?.url, "ok");
  assert.equal(list[0].photos, undefined);
  assert.equal(list[1].image?.url, "down");
  assert.equal(list[2].image?.url, "gone", "這週檢查過的不重複檢查");
});

test("舊程式挑的照片沒有核對過：拿掉重找；人工選的不動", async () => {
  const list = [art({ slug: "old", image: img({ url: "wrong" }) }), art({ slug: "hand", image: img({ url: "mine" }) })];
  const r = await photoRound({} as never, { list }, "2026-12-28", { drinks: { deals: [], brands: {} } as never, offers: [], timeLeft: () => 100_000 }, (s) => s === "hand", async () => true);
  assert.deepEqual(r.changed, ["old"]);
  assert.equal(list[0].image, undefined);
  assert.equal(list[1].image?.url, "mine");
});

test("已經登出去的照片：是非判斷說不對的拿掉，沒看成的先留著，人工選的不問", async () => {
  const ctx = { drinks: { deals: [], brands: {} } as never, offers: [], timeLeft: () => 100_000 };
  const had = { tries: 1, at: "2026-12-26", checked: "2026-12-26" };
  const list = [
    art({ slug: "a", image: img({ url: "bad", about: "x" }), photos: [img({ url: "good", about: "x" }), img({ url: "later", about: "x" })], photo: had }),
    art({ slug: "sure", image: img({ url: "bad", about: "x", sure: "2026-12-26" }), photo: had }),
    art({ slug: "hand", image: img({ url: "bad", about: "x" }), photo: { ...had, checked: "2026-12-10" } }),
  ];
  const r = await photoRound({} as never, { list }, "2026-12-28", ctx, (s) => s === "hand", async () => true, async (_, __, p) => (p.url === "bad" ? false : p.url === "later" ? null : true));
  assert.deepEqual(r.changed, ["a"]);
  assert.equal(list[0].image?.url, "good");
  assert.deepEqual(list[0].photos?.map((p) => p.url), ["later"]);
  assert.match(r.notes.join(""), /1 張跟內容對不上/);
  assert.equal(list[1].image?.url, "bad", "確認過的一週看一次就好");
  assert.equal(list[2].image?.url, "bad");
});

test("期限文字：被截掉的、兩個日期的", () => {
  assert.equal(tidyUntil("2027/1/6 至 2027/"), "2027/1/6 起");
  assert.equal(endOf(tidyUntil("2027/1/6 至 2027/"), "2026-12-26"), undefined, "不能在開始那天就標成已結束");
  assert.equal(tidyUntil("12/25 到 12/30"), "12/25～12/30");
  assert.equal(endOf("12/25～12/30", "2026-12-28"), "2026-12-30");
  assert.equal(tidyUntil("到 12/28"), "到 12/28");
  assert.equal(tidyUntil("每週二"), "每週二");
});

test("人工選的照片：都是 https、有出處、有尺寸", () => {
  for (const [slug, a] of Object.entries(pack as unknown as Record<string, Partial<Article>>))
    for (const p of [a.image, ...(a.photos ?? [])]) {
      if (!p) continue;
      assert.ok(p.url.startsWith("https://") && p.page.startsWith("https://") && p.by && p.alt && p.about && p.w! >= 320 && p.h! >= 180, `${slug} ${p.url}`);
    }
});
