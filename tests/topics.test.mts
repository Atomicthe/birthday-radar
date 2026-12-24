import assert from "node:assert/strict";
import { test } from "node:test";
import { amart, checkMarkets, cleanEvents, marketBooks, miacbon, pxEvents, santacruz, shortPeriod, simplemart, simplemartLinks, sunorganic, sunorganicLinks, yumaowu, yumaowuLinks, type MarketState } from "../src/lib/agents/market";
import { isFoodDealTitle } from "../src/lib/agents/food-deals";
import { kindFor, kindOfQuery, sizeOf, topicsOf } from "../src/lib/compare";
import type { Deal } from "../src/lib/deals";
import { hotItem, hotKinds, hotRank } from "../src/lib/hot";
import { hotWords } from "../src/lib/agents/prices";
import { marketOf } from "../src/lib/market";
import { topicList } from "../src/lib/topics";

const T = "2026-12-24";
const deal = (key: string, text: string, more: Partial<Deal> = {}): Deal => ({ id: `${key}-${text}`, brand: key, key, text, kind: "off", channel: "any", src: { title: "", url: "https://x.tw", date: T, site: "x.tw" }, at: T, ...more });

test("同類：逐項特價＋活動，兩家以上才列；總計那一則、過期的不算", () => {
  const kinds = { tangyuan: ["plaza"], milk: ["pxmart", "plaza"], egg: ["pxmart"] };
  const list = topicList(kinds, [
    deal("amart", "桂冠經典芝麻、花生、鮮肉口味湯圓任選2盒92元"),
    deal("pxmart", "本檔買一送一 154 項：🥚洗選雞蛋等", { sum: true }),
    deal("plaza", "雞蛋特價", { until: "2026-12-20" }),
    deal("pxmart", "預購：2027年菜"),
    deal("costco", "圍爐年菜加檔優惠", { from: "2027-01-11" }),
  ], T);
  const by = new Map(list.map((t) => [t.key, t]));
  assert.deepEqual(by.get("tangyuan")?.shops, ["plaza", "amart"]);
  assert.equal(by.get("tangyuan")?.deals.length, 1);
  assert.equal(by.get("milk")?.shops.length, 2);
  assert.equal(by.has("egg"), false);
  assert.equal(by.get("t-newyear")?.act, true);
  assert.deepEqual(by.get("t-newyear")?.deals.map((d) => d.key), ["pxmart", "costco"]); // 還沒開始的排後面
  assert.equal(by.has("same"), false); // 同款清單在「價差排行」，這裡不重複
  assert.deepEqual(topicList({ milk: ["pxmart"] }, [], T), []);
});

test("活動文字在講什麼：現煮的不算瓶裝咖啡；一句話很多樣就逐段看", () => {
  assert.deepEqual(topicsOf("大杯特濃美式、特濃拿鐵同品項第2杯5元"), ["t-coffee"]);
  assert.deepEqual(topicsOf("限時殺5日泡麵買一送一：農心辛炒麵起司平均38元、辛拉麵辣白醬平均33元"), ["ramen"]);
  assert.deepEqual(topicsOf("特大杯冰淇淋紅茶、大杯熱精品拿鐵買一送一"), ["t-coffee"]);
  assert.deepEqual(topicsOf("大杯濃萃拿鐵加韓國大蒜麵包風味餅乾69元"), ["t-coffee"]);
  const mix = topicsOf("超值五六日，平均一件：氣泡水18元、辛香菇杯麵25元、百吉巧克脆皮大雪糕18元");
  for (const k of ["sparkling", "ramen", "ice"]) assert.ok(mix.includes(k), k);
  assert.deepEqual(topicsOf("當期 DM：特攻DM"), []);
});

test("新的同類：湯圓、蔥抓餅、包子；口味名、材料名不算", () => {
  const k = (n: string, c: string) => kindFor(n, c)?.key;
  assert.equal(k("桂冠蕈菇滷肉湯圓200g", "frozen"), "tangyuan");
  assert.equal(k("蔥阿伯Mini古早味蔥抓餅(600g(5入))", "frozen"), "pancake");
  assert.equal(k("奇美包子-鮮肉(650g(10入))", "frozen"), "bun");
  assert.equal(k("牡丹峰丸雞清湯高湯包(750g)", "pantry"), "broth");
  assert.notEqual(k("GYOSHO魚匠15倍濃縮高湯(500ml)", "pantry"), "broth");
  assert.notEqual(k("湖池屋三角脆酥-香濃玉米濃湯口味(70g)", "snack"), "soup");
  assert.notEqual(k("寶宏安柏比薩調理專用乳酪絲", "frozen"), "pizza");
  assert.equal(sizeOf("藍鑽蝦仁(每盒3包/每包200g)").g, 600);
  assert.equal(kindOfQuery("湯圓")?.key, "tangyuan");
  assert.equal(kindOfQuery("蛋糕", true), undefined); // 整個站一起搜「蛋糕」是在找甜點店
});

test("沒寫年份的期間：選離今天最近的那一年，跨年往後推", () => {
  assert.deepEqual(shortPeriod("年菜專刊(1223-0207)", T), { from: "2026-12-23", until: "2027-02-07" });
  assert.deepEqual(shortPeriod("12/22 至 12/27 特價買一送一", T), { from: "2026-12-22", until: "2026-12-27" });
  assert.deepEqual(shortPeriod("冬季型錄(1202-0105)", "2027-01-03"), { from: "2026-12-02", until: "2027-01-05" });
  assert.equal(shortPeriod("商品 1300-9999", T), null);
});

const news = (d: string, h: string, p: string, id = 1) => `<a href="/index.php/news/new-info/${id}" class="news-item" target="_blank"><div class="date">${d}</div><h2>${h}</h2>\n<p>${p}</p></div></a>`;
test("愛買、Mia C'bon、美廉社：只收有期間的優惠；講座、公益、聯名卡、住宿不收", () => {
  const html = news("2026-12-22", "【本期主題】愛買跨年歡樂購，多樣商品限時優惠中！", "活動時間：2026/12/23-2027/1/5") + news("2026-11-30", "【南雅店限定開課】低糖餐桌", "12/18（五）講座", 2) + news("2026-11-11", "【本期主題】愛買咖啡特賞，多樣商品限時優惠中！", "活動時間：2026/11/12-2026/11/24", 3);
  assert.deepEqual(cleanEvents(amart(html, "https://www.fe-amart.com.tw/x", T), T).map((e) => [e.t, e.until]), [["本檔主題：愛買跨年歡樂購", "2027-01-05"]]);
  const card = (id: number, t: string, p: string) => `<a href="news.php?id=${id}" title="x"><img/><span class="title">${t}</span><p>${p}</p></a>`;
  const mia = `<div class="title">年菜專刊(1223-0207)</div>${card(1, "Mia C'bon 聖誕優惠<br> 漂浮冰咖啡", "12/22 至 12/27 <br> 特價買一送一")}${card(2, "台北101卡友優惠", "持指定聯名卡享優惠")}${card(3, "萬豪酒店 住宿尊榮禮遇(1/1-12/31)", "單筆消費滿額享優惠")}${card(4, "每週一限定<br>職人系列買一送一", "咖啡評鑑金獎")}`;
  const e = cleanEvents(miacbon(mia, "https://www.miacbon.com.tw/index.php", T), T);
  assert.deepEqual(e.map((x) => x.t), ["當期型錄：年菜專刊", "聖誕優惠 漂浮冰咖啡：特價買一送一", "每週一限定 職人系列買一送一：咖啡評鑑金獎"]);
  assert.deepEqual(e[2].days, [1]);
  assert.deepEqual(simplemartLinks(`<a href='h.asp?newsno=235'>美廉社 集點換購</a><a href='h.asp?newsno=238'>中獎發票活動結束公告</a><a href=h.asp?newsno=131>「水畜魚肉」指定門市優惠清單</a>`, "https://s.tw/a/"), ["https://s.tw/a/h.asp?newsno=235"]);
  assert.deepEqual(simplemart("<title>Simple Mart 美廉社 集點換購 - 美廉社</title>活動時間:20261111-20270105", "https://s.tw/", T), [{ t: "集點換購", from: "2026-11-11", until: "2027-01-05", url: "https://s.tw/" }]);
});

const px = (list: [string, string, string][]) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { campaigns: list.map(([title, openDate, closeDate]) => ({ attributes: { title, openDate, closeDate } })) } } })}</script>`;
test("全聯的預購、集點：發票登錄、福利任務不收；格式不對當沒讀到，不蓋掉舊的", async () => {
  assert.deepEqual(pxEvents(px([["2027年菜預購", "2026-10-02", "2027-01-28"], ["舊的預購", "2026-01-01", "2026-03-01"]]), "pre-order/list", "預購：", T)?.map((e) => e.t), ["預購：2027年菜"]);
  assert.deepEqual(pxEvents(px([["2026.12福利任務", "2026-12-01", "2026-12-31"], ["統一發票開獎號碼", "2024-01-01", "2028-12-31"]]), "latest", "", T), []);
  assert.equal(pxEvents("<html>維修中</html>", "latest", "", T), null);
  const old = { t: "預購：2027年菜", from: "2026-10-02", until: "2027-01-28", url: "https://x.tw" };
  const state: MarketState = { pxmart: { page: "https://x.tw", at: T, checkAt: T, until: "2026-12-30", items: [], events: [old] } };
  const deps = { robots: async () => false, canRender: () => false, gap: 0, render: async () => null };
  await checkMarkets(state, T, () => 600_000, { ...deps, get: async () => ({ status: 500, text: "" }) as never });
  assert.deepEqual(state.pxmart.events, [old]);
  assert.equal(marketBooks(state, T).find((b) => b.key === "pxmart")?.events?.length, 1);
});

test("新聞標題：超市的家電祭要收，一般家電、信用卡不收", () => {
  assert.equal(isFoodDealTitle("大全聯尾牙家電祭開跑！大小家電滿額現折無上限、最高回饋18% 優惠"), true);
  assert.equal(isFoodDealTitle("雙12家電優惠懶人包"), false);
});

test("聖德科斯、棉花田、裕毛屋：口號標題補上折扣內容；公告、講座、沒寫期間的不收", () => {
  const li = (t: string, body: string) => `<li><h3 class="text-2xl x">【${t}】</h3><div>${body}</div></li>`;
  const s = cleanEvents(santacruz(li("吉羊獻瑞 滿福賀歲", '2026-11-25 ~ <!----> 2027-02-16 過年的年味。2027/2/16前 指定禮盒特價再任2件95折 ，一起<a href="/event/386">了解更多</a>') + li("防詐騙聲明", "2026-11-25 ~ 2027-02-16 請勿點擊") + li("門市活動排外商品與注意事項", "2025-07-23 ~ 2026-12-31 8折") + li("茶葉蛋新上市", "美味價18元"), "https://www.santacruz.com.tw/event/type/1", T), T);
  assert.deepEqual(s, [{ t: "吉羊獻瑞 滿福賀歲：指定禮盒特價再任2件95折", from: "2026-11-25", until: "2027-02-16", url: "https://www.santacruz.com.tw/event/386" }]);
  const row = (id: number, t: string) => `<h2><a href="article_detail.php">${t}</a></h2><div><a href="article_detail.php?id=${id}">閱讀更多</a></div>`;
  assert.deepEqual(sunorganicLinks(row(1, "➤棉花田｜2027羊年年菜") + row(2, "12月 門市講座總覽") + row(3, "【大宗禮券】 優惠採購"), "https://s.tw/list.php"), ["https://s.tw/article_detail.php?id=1"]);
  assert.deepEqual(sunorganic("<h2><a>➤棉花田｜2027羊年年菜</a></h2>● 2026/11/17 ~ 2027/1/5 - 羊年年菜", "https://s.tw/", T), [{ t: "2027羊年年菜", from: "2026-11-17", until: "2027-01-05", url: "https://s.tw/" }]);
  const page = (t: string, body: string) => `<title>${t}</title>HOME 最新消息 ${t} ${body} 回上一頁 週一至週日`;
  assert.deepEqual(yumaowu(page("🎄【星光海陸盛宴】✨", "🎁 活動期間｜2026/12/19（六）～2027/1/3（日） 🥩 日本和牛牛排｜全品項８折 細緻"), "https://y.tw/", T), [{ t: "星光海陸盛宴：日本和牛牛排全品項8折", from: "2026-12-19", until: "2027-01-03", url: "https://y.tw/" }]);
  assert.deepEqual(yumaowu(page("🧧【裕毛屋 2027年糕・發糕預購】", "📅 預購至2027/1/20（三）"), "https://y.tw/", T), [{ t: "2027年糕・發糕預購", until: "2027-01-20", url: "https://y.tw/" }]);
  assert.deepEqual(yumaowu(page("VIP會員贈點日", "點數每年12/31前兌換"), "https://y.tw/", T), []);
  assert.equal(yumaowuLinks('<a href="NewsInfo?key=ab&cont=5"><h5 class="t ellipsis"> <span>年糕預購</span></h5></a><a href="NewsInfo?key=ab&cont=6"><h5 class="t ellipsis"> <span>健康講座優惠</span></h5></a>', "https://y.tw/h/News").length, 1);
});

test("可能暢銷的排前面：熱門搜尋＋熱銷榜；口味不同不算上榜", () => {
  const html = '<div class="search-always hidden-xs"> <a href="x" class="a">OPENPOINT點數加碼</a><a href="x">泡麵</a><a href="x">衛生紙</a><a href="x">米</a><a href="x">飲料</a><a href="x">年菜</a><a href="x">義美</a></div><a href="y">別的</a>';
  assert.deepEqual(hotWords(html), ["泡麵", "衛生紙", "米", "飲料", "年菜", "義美"]);
  const hot = hotKinds(hotWords(html));
  for (const k of ["ramen", "tissue", "rice", "tea", "soda", "t-newyear", "dumpling"]) assert.ok(hot.includes(k), k);
  const rank = hotRank(hot);
  assert.ok(rank("tissue")[0] < rank("yogurt")[0] && rank("yogurt")[0] < rank("satay")[0]);
  const both = ["pxmart", "plaza"];
  assert.deepEqual(topicList({ satay: both, milk: both, ramen: both, tissue: both }, [], T, hot).map((t) => t.key), ["tissue", "ramen", "milk", "satay"]);
  assert.deepEqual(hotItem("來一客杯麵鮮蝦魚板風味(63g)"), { list: "全聯泡麵", no: 1 });
  assert.equal(hotItem("旺旺仙貝經濟包(420g)")?.no, 1);
  for (const n of ["農心辛拉麵(韓式粉紅醬)5入", "77乳加濃巧酥8入188g", "健達繽紛樂黑巧克力(43g*3入)", "冷凍奇美蔬食熟水餃(全素)", "統一肉骨茶碗麵-93g", "味味A 排骨雞風味乾麵", "三養火辣雞肉風味鐵板炒麵-粉紅醬"]) assert.equal(hotItem(n), undefined, n);
});

test("新加的超市認得出來；里仁這種地名不會誤認", () => {
  assert.equal(marketOf("聖德科斯")?.key, "santacruz");
  assert.equal(marketOf("里仁")?.key, "leezen");
  assert.equal(marketOf("大買家")?.key, "savesafe");
  assert.equal(marketOf("鄰里仁愛小館"), undefined);
  assert.equal(marketOf("棉花田")?.key, "sunorganic");
  assert.equal(marketOf("棉花田咖啡"), undefined);
});

test("仙貝、米果自己一種；乳加、繽紛樂算巧克力；綜合堅果米果不混進來", () => {
  assert.equal(kindFor("旺旺仙貝經濟包(420g)", "snack")?.key, "senbei");
  assert.equal(kindFor("77乳加(224.4g)", "snack")?.key, "choco");
  assert.notEqual(kindFor("萬歲牌米果綜合果辣味", "snack")?.key, "senbei");
});
