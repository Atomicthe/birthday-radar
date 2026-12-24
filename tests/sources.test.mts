// 新聞來源：停更要發現、索引檔沒變時子檔的新文章不能漏、斷線幾小時不能被剔除
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { discover } from "../src/lib/agents/run";
import { addCandidates, dedupeSources, emptyDiscovery, feedTrouble, markSource, downSources, pruneSources } from "../src/lib/agents/discovery";
import { isAbroad, taiwanLink } from "../src/lib/agents/sites";
import { SOURCES } from "../src/lib/agents/sources";
import { newestDay } from "../src/lib/agents/web";

const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});
const day = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
const item = (title: string, url: string, ago = 0) => `<url><loc>${url}</loc><news:title>${title}</news:title><news:publication_date>${day(ago)}</news:publication_date></url>`;
type Res = { body: string; etag?: string; status?: number };
function serve(pages: Record<string, Res>) {
  const asked: string[] = [];
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => {
    const url = String(u);
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
    asked.push(url);
    const r = pages[url] ?? { body: `<urlset>${item("今天的天氣", `${url}/1`)}</urlset>` };
    if (r.etag && new Headers(init?.headers).get("if-none-match") === r.etag) return new Response(null, { status: 304 });
    return new Response(r.body, { status: r.status ?? 200, headers: { "content-type": "text/xml", ...(r.etag ? { etag: r.etag } : {}) } });
  }) as never;
  return asked;
}
const newLog = () => ({ feeds: [], discovered: 0, errors: [], notes: [] }) as never as { feeds: { id: string; ok: boolean; error?: string; note?: string }[]; discovered: number };
const storm = SOURCES.find((s) => s.id === "storm")!;

test("索引檔一天才更新，子檔有新文章也要馬上收到；沒變的子檔不重新下載", async () => {
  const kid = "https://www.storm.mg/sitemaps/1/article-news-1.xml";
  const old = "https://www.storm.mg/sitemaps/1/article-2026-12-1.xml";
  const index: Res = { etag: '"i"', body: `<sitemapindex><sitemap><loc>${kid}</loc></sitemap><sitemap><loc>${old}</loc></sitemap></sitemapindex>` };
  const http = {};
  const queue: { url: string }[] = [];
  const run = async (kidRes: Res) => {
    serve({ [storm.url]: index, [kid]: kidRes, [old]: { etag: '"o"', body: `<urlset>${item("舊聞", "https://www.storm.mg/a/0", 1)}</urlset>` } });
    const log = newLog();
    await discover({}, queue as never, log as never, emptyDiscovery(), http);
    return log.feeds.find((f) => f.id === "storm")!;
  };
  await run({ etag: '"1"', body: `<urlset>${item("別的新聞", "https://www.storm.mg/a/1")}</urlset>` });
  assert.equal(queue.length, 0);
  assert.equal((await run({ etag: '"2"', body: `<urlset>${item("1月壽星優惠懶人包", "https://www.storm.mg/a/2")}</urlset>` })).ok, true);
  assert.deepEqual(queue.map((q) => q.url), ["https://www.storm.mg/a/2"]);
  const same = await run({ etag: '"2"', body: "" });
  assert.deepEqual([same.ok, same.note], [true, "沒變"]);
  assert.ok(!(storm.url in http), "索引檔不記「沒變」");
});

test("回 200 但早就停更、或一篇都讀不到：算壞掉；之後回 304 也看得出來", async () => {
  const [a, b] = [SOURCES[0], SOURCES[1]];
  const http = {};
  const disc = emptyDiscovery();
  for (let i = 0; i < 2; i++) {
    serve({ [a.url]: { etag: '"x"', body: `<urlset>${item("七月的新聞", "https://x.test/1", 150)}</urlset>` }, [b.url]: { body: "<rss></rss>" } });
    const log = newLog();
    await discover({}, [], log as never, disc, http);
    const of = (id: string) => log.feeds.find((f) => f.id === id)!;
    assert.match(of(a.id).error ?? "", /停更/, `第 ${i + 1} 次`);
    assert.match(of(b.id).error ?? "", /讀不到文章/);
    assert.equal(of(SOURCES[2].id).ok, true);
  }
  assert.deepEqual(Object.keys(disc.down!).sort(), [a.id, b.id].sort());
});

test("自動來源：斷線要連續滿 7 天才剔除；內建來源壞 3 天才提醒；恢復就歸零", () => {
  const s = emptyDiscovery();
  const x = { id: "auto-a.test", name: "甲", url: "https://a.test/rss", addedAt: "2026-12-20", reason: "", fails: 0, hits: 3 };
  s.extra = [x];
  for (let i = 0; i < 24; i++) markSource(s, x, "HTTP 503", "2026-12-20"); // 每小時一次，壞一整天
  assert.deepEqual(pruneSources(s, "2026-12-21"), []);
  assert.equal(pruneSources({ ...s, extra: [...s.extra] }, "2026-12-27").length, 1);
  markSource(s, x, "", "2026-12-22");
  markSource(s, x, "HTTP 503", "2026-12-26");
  assert.deepEqual(pruneSources(s, "2026-12-28"), []);
  markSource(s, SOURCES[0], "停更", "2026-12-20");
  assert.equal(downSources(s, "2026-12-22").length, 0);
  assert.equal(downSources(s, "2026-12-23")[0].id, SOURCES[0].id);
  markSource(s, SOURCES[0], "", "2026-12-23");
  assert.equal(downSources(s, "2026-12-30").length, 0);
});

test("同一個來源不重複加：RSS 放在別的網域也認得；清單裡重複的拿掉", () => {
  const s = emptyDiscovery();
  const x = (id: string, url: string) => ({ id, name: id, url, addedAt: "2026-12-20", reason: "", fails: 0, hits: 1 });
  s.extra = [x("auto-t.test", "https://www.t2.test/rss"), x("auto-t.test", "https://www.t2.test/rss"), x("auto-dup", SOURCES[0].url)];
  assert.equal(dedupeSources(s), 2);
  addCandidates(s, [{ site: "t.test", count: 5 }, { site: "www.t2.test", count: 5 }, { site: "new.test", count: 5 }], "2026-12-23");
  assert.deepEqual(Object.keys(s.candidates), ["new.test"]);
});

test("來源健康：低流量的網站兩週沒發文還算正常", () => {
  assert.equal(feedTrouble(9, "2026-12-09", "2026-12-23"), "");
  assert.match(feedTrouble(9, "2026-07-21", "2026-12-23"), /2026-07-21/);
  assert.equal(feedTrouble(9, undefined, "2026-12-23"), "", "沒寫日期的看不出來，不亂判");
  assert.equal(newestDay([{ title: "a", url: "u", date: "2026-12-01T20:00:00Z" }, { title: "b", url: "u" }] as never), "2026-12-02");
});

test("標題過濾和媒體名稱：政府生日禮金不收；名稱不帶標語", async () => {
  const { isBirthdayTitle } = await import("../src/lib/agents/sources");
  const { siteName } = await import("../src/lib/normalize");
  for (const t of ["幼兒生日送大紅包！明年元旦起「這地每人領3600元」", "政府發錢記得申請！這地區兒童生日禮金3600元", "金城鎮幼兒生日送大禮！鎮長添政績"]) assert.equal(isBirthdayTitle(t), false, t);
  for (const t of ["1月壽星優惠懶人包", "信義區市府站燒肉壽星免費", "長榮桂冠酒店壽星優惠", "兒童生日禮、壽星餐一次看"]) assert.equal(isBirthdayTitle(t), true, t);
  assert.deepEqual(["LIFE 生活網 — 每日新聞、生活、健", ">經濟日報：不僅新聞速度 更有脈絡深度", "首頁 - 輕旅行", "ETtoday新聞雲 | Today i", "TVBS新聞網 - 最受信任的台灣新聞媒", "Yahoo 新聞"].map(siteName), ["LIFE 生活網", "經濟日報", "輕旅行", "ETtoday新聞雲", "TVBS新聞網", "Yahoo 新聞"]);
});

test("官網只認台灣的：國外版網址、只有國外地址電話的不收；台灣官網和看不出地點的照收", () => {
  assert.ok(isAbroad("https://dtf.com/zh-us", "鼎泰豐 小籠包"));
  assert.ok(isAbroad("https://brand.test/hk/", "品牌"));
  assert.ok(isAbroad("https://www.mcdonalds.com/us/en-us.html", "McDonald's"));
  assert.ok(!isAbroad("https://www.mcdonalds.com/tw/zh-tw.html", "麥當勞"));
  for (const u of ["https://wamunicipal.gov.gh/", "https://www.comune.napoli.it/"]) assert.ok(isAbroad(u, "台灣"), u);
  for (const u of ["https://brand.co/", "https://www.hyatt.com/en-US/hotel/taiwan/grand-hyatt-taipei/", "https://tw.brand.test/", "https://hotel.test/my-post8efcf463"]) assert.ok(!isAbroad(u, "品牌"), u);
  assert.ok(isAbroad("https://katsu.test/", "牛カツのおいしいおみせ".repeat(20)));
  assert.ok(isAbroad("https://brand.test/", "鼎泰豐 Bellevue P. (425) 698-1095 華盛頓"));
  assert.ok(!isAbroad("https://www.dintaifung.com.tw/", "紐約 加州分店"));
  assert.ok(!isAbroad("https://brand.test/zh-tw/", "品牌"));
  assert.ok(!isAbroad("https://brand.test/", "台北信義店 (02) 2345-6789，紐約也有分店"));
  assert.ok(!isAbroad("https://brand.test/", "歡迎光臨"));
  assert.ok(!isAbroad("https://brand.test/menu/", "菜單"));
  assert.equal(taiwanLink('<link rel="alternate" hreflang="en-us" href="/us"><link rel="alternate" hreflang="zh-TW" href="/zh-tw/">', "https://b.test/us"), "https://b.test/zh-tw/");
  assert.equal(taiwanLink("<p>沒有</p>", "https://b.test/"), null);
});
