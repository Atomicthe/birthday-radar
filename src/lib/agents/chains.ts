import "server-only";
import { createHash } from "node:crypto";
import type { Offer } from "../offers";
import type { GeminiSession } from "./gemini";
import { normalize } from "./guard";
import { findSame, type Change } from "./merge";
import { findWebsites, getPage, openSite, pickLinks, readBirthdayPages, type OfficialState } from "./official";
import { sitesFromAi, sitesFromWikiSearch, verifySite } from "./sites";
import { UA } from "./sources";
import { allowedByRobots, htmlToText, linksOf } from "./web";

/**
 * 連鎖品牌 agent：補「沒有媒體寫過」的品牌。
 * ① 清單（每週一次，不花 AI）：
 *    - OpenStreetMap 台灣的品牌統計（Geofabrik taginfo，依分店數排序，3 間以上才算連鎖）
 *    - 維基數據裡的台灣餐廳／連鎖餐廳／咖啡館／麵包店（有官網的）
 * ② 分類（花 AI，一次 120 個名字）：只留餐廳、飲料、咖啡、甜點、麵包、早餐這類
 * ③ 找官網：維基數據 → 維基搜尋 → Gemini 推測，都要實際打開驗證（沿用找官網 agent）
 * ④ 讀官網壽星／會員頁：有寫壽星優惠才新增品牌（來源是官網 → 直接是「✓ 官方查證」）
 *    沒有壽星優惠的品牌 90 天後再看一次（品牌可能新推出）
 * 只讀官網，遵守 robots.txt；清單資料只拿品牌名稱和分店數。
 */

export type Chain = {
  name: string;
  aliases?: string[];
  count: number; // OpenStreetMap 上的分店數
  from: "osm" | "wikidata" | "search" | "ask"; // search＝Google 搜尋有人在找、網站還沒有的品牌（Search Console）；ask＝使用者按「幫我找這家」
  /** 優先度加分（Search Console 曝光次數）：有人在搜的先查 */
  boost?: number;
  site?: string;
  food?: boolean; // undefined＝還沒分類
  checkAt?: string;
  checkN?: number;
  result?: "offer" | "none" | "nosite" | "error";
  note?: string;
  slug?: string; // 新增成功的品牌
};
export type ChainState = { listAt?: string; items: Record<string, Chain>; sites: OfficialState };
export const emptyChains = (): ChainState => ({ items: {}, sites: {} });

const MIN_BRANCHES = 3;
/** 排序：分店數；Search Console 有人在搜的品牌加分 */
const prio = (c: Chain) => c.count + (c.boost ?? 0) * 10;

/** 從 Google 搜尋（Search Console）來的品牌：放進清單，分類、找官網、讀壽星頁照原本流程 */
export function addSearchedBrands(state: ChainState, offers: Offer[], names: { name: string; impressions: number }[]) {
  let n = 0;
  for (const { name, impressions } of names) {
    const k = keyOf(name);
    if (k.length < 2 || NOT_FOOD.test(name) || findSame(offers, { brand: name })) continue;
    const old = state.items[k];
    if (old) {
      old.boost = Math.max(old.boost ?? 0, impressions);
      continue;
    }
    state.items[k] = { name, count: 0, from: "search", boost: impressions };
    n++;
  }
  return n;
}
const LIST_EVERY_DAYS = 7;
const RECHECK_DAYS = { offer: 365, none: 90, nosite: 30, error: 7 } as const;
// 明顯不是吃的（省 AI）：銀行、房仲、加油站、電信、藥局、超商、車行……
const NOT_FOOD =
  /銀行|信用合作社|農會|郵|房屋|不動產|地產|租車|車旅|停車|加油|中油|石油|眼鏡|電信|大哥大|藥局|藥妝|醫療|醫院|診所|動物|寵物|超商|便利商店|全聯|美廉社|家樂福|愛買|大潤發|好市多|超市|彩券|YouBike|微笑單車|Gogoro|機車|汽車|3C|電子|電腦|健身|Gym|百貨|文具|書店|書局|誠品|金石堂|鞋|服飾|內衣|寶雅|屈臣氏|康是美|小北|五金|特力屋|IKEA|ニトリ|無印良品|大創|蝦皮|i郵箱|驛站|保險|證券|補習|美語|KTV|影城|湯姆熊|洗衣|美髮|Toyota|Honda|Nissan|Mazda|Lexus|Ford|BMW|Mercedes|Volkswagen|Volvo|Hyundai|Kia|Subaru|Suzuki|Mitsubishi|Yamaha|Kymco|SYM|Tesla|特斯拉|Škoda|Nike|Adidas|Puma|Uniqlo|H&M|Giordano|NET|Roots|Skechers|Birkenstock|New Balance|Under Armour|The North Face|Wacoal|Triumph|Samsung|Sony|Giant|Times|Hang Ten|La New|OWNDAYS|The Body Shop/i;

const keyOf = (s: string) => normalize(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const stubSlug = (name: string) => `chain-${createHash("sha1").update(name).digest("hex").slice(0, 10)}`;
const daysSince = (d?: string) => (d ? (Date.now() - Date.parse(d)) / 86400_000 : Infinity);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 品牌名 → 給找官網、合併用的假品牌（不會寫進資料庫） */
const stubOf = (c: Chain): Offer => ({ slug: stubSlug(c.name), brand: c.name, ...(c.aliases?.length && { aliases: c.aliases }), ...(c.site && { website: c.site }) }) as Offer;

async function osmBrands(): Promise<{ name: string; count: number }[]> {
  const out: { name: string; count: number }[] = [];
  for (let page = 1; page <= 4; page++) {
    const r = await fetch(`https://taginfo.geofabrik.de/asia:taiwan/api/4/key/values?key=brand&sortname=count&sortorder=desc&rp=500&page=${page}`, {
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (!r.ok) throw new Error(`taginfo HTTP ${r.status}`);
    const j = (await r.json()) as { data?: { value: string; count: number }[] };
    const data = j.data ?? [];
    out.push(...data.filter((d) => d.count >= MIN_BRANCHES).map((d) => ({ name: d.value.trim(), count: d.count })));
    if (data.length < 500 || data[data.length - 1].count < MIN_BRANCHES) break;
    await sleep(1_000);
  }
  return out;
}

async function wikidataFood(): Promise<{ name: string; site: string }[]> {
  // 連鎖餐廳、速食、咖啡館、麵包店、餐廳、茶館、冰店、甜點店；國家或總部在台灣；有官網
  const sparql = `SELECT DISTINCT ?item ?label ?site WHERE {
  VALUES ?cls { wd:Q18534542 wd:Q18509232 wd:Q76212517 wd:Q1751429 wd:Q30022 wd:Q274393 wd:Q11707 wd:Q1311064 wd:Q1072166 }
  ?item wdt:P31 ?cls .
  { ?item wdt:P17 wd:Q865 } UNION { ?item wdt:P495 wd:Q865 } UNION { ?item wdt:P159 ?hq . ?hq wdt:P17 wd:Q865 }
  ?item wdt:P856 ?site .
  ?item rdfs:label ?label . FILTER(LANG(?label) IN ("zh-tw","zh-hant","zh"))
} LIMIT 1000`;
  const r = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: { "user-agent": UA, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
    body: "format=json&query=" + encodeURIComponent(sparql),
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`維基數據 HTTP ${r.status}`);
  const j = await r.json();
  const seen = new Map<string, { name: string; site: string }>();
  for (const b of j?.results?.bindings ?? []) {
    const id = b.item.value as string;
    if (!seen.has(id)) seen.set(id, { name: String(b.label.value).replace(/\s*[（(][^)）]*[)）]\s*/g, "").trim(), site: String(b.site.value) });
  }
  return [...seen.values()];
}

// 頁面真的在講壽星優惠（「生日蛋糕」這種商品不算）
const PERK_TEXT = /壽星|生日(當[天日週月]|禮|優惠|券|好禮|月|折|免費|招待|祝福|點數|回饋|禮遇|驚喜|贈)|慶生(優惠|禮)/;
const NOT_OFFICIAL = /facebook|instagram|line\.me|lin\.ee|youtube|tiktok|twitter|x\.com|google\.|apple\.com|play\.google|shopee|momo|pchome|ubereats|foodpanda/i;
const MEMBER_LINK: [RegExp, number][] = [
  [/壽星|生日(禮|優惠|好禮|券|專屬)|birthday|hbd/i, 4],
  [/會員(權益|福利|制度|專屬|說明|級別|等級|介紹|方案|好康)|vip|rewards?|loyalty|集點|點數/i, 3],
  [/會員|member/i, 2],
  [/生日/, 1],
];

/**
 * 找寫了壽星優惠的頁面（不花 AI）：首頁 → 會員／生日相關連結 → 再往下一層，最多讀 8 頁。
 * 首頁本身有寫也算。回傳最多 3 個網址，交給 AI 整理。
 */
async function birthdayPages(home: { text: string; finalUrl: string }, timeLeft: () => number): Promise<string[]> {
  const host = new URL(home.finalUrl).hostname.replace(/^www\./, "");
  const sameSite = (l: { href: string }) => {
    try {
      return new URL(l.href).hostname.replace(/^www\./, "").endsWith(host.split(".").slice(-2).join("."));
    } catch {
      return false;
    }
  };
  const hits: string[] = [];
  if (PERK_TEXT.test(htmlToText(home.text).text)) hits.push(home.finalUrl);
  const seen = new Set([home.finalUrl]);
  const links = linksOf(home.text, home.finalUrl);
  // 官網自己連出去、而且連結文字明確寫「生日優惠」的外部頁（例：肯德基 → PK 雙饗卡的生日優惠頁）也算
  const strong = links.filter((l) => !sameSite(l) && !NOT_OFFICIAL.test(l.href) && /壽星|生日(優惠|禮|好禮)/.test(l.text));
  let queue = [...new Set([...pickLinks(strong, MEMBER_LINK.slice(0, 1), 2), ...pickLinks(links.filter(sameSite), MEMBER_LINK, 5)])];
  let reads = 0;
  for (let depth = 0; depth < 2 && queue.length; depth++) {
    const next: { href: string; text: string }[] = [];
    for (const url of queue) {
      if (hits.length >= 3 || reads >= 8 || timeLeft() < 90_000) return hits;
      if (seen.has(url)) continue;
      seen.add(url);
      if (!(await allowedByRobots(url))) continue;
      reads++;
      const p = await getPage(url);
      await sleep(500);
      if (!p || p.status !== 200) continue;
      if (PERK_TEXT.test(htmlToText(p.text).text)) hits.push(p.finalUrl);
      else next.push(...linksOf(p.text, p.finalUrl).filter(sameSite));
    }
    queue = pickLinks(next, MEMBER_LINK.slice(0, 2), 4).filter((u) => !seen.has(u));
  }
  return hits;
}

/** ① 每週更新清單；已收錄的品牌、明顯不是吃的都不列 */
export async function refreshChainList(state: ChainState, offers: Offer[], today: string): Promise<string> {
  if (daysSince(state.listAt) < LIST_EVERY_DAYS) return "";
  const notes: string[] = [];
  const add = (name: string, count: number, from: Chain["from"], site?: string) => {
    if (name.length < 2 || NOT_FOOD.test(name) || findSame(offers, { brand: name })) return;
    const k = keyOf(name);
    if (k.length < 2) return;
    // 同一品牌的不同寫法（瓦城／瓦城泰國料理）：短的當主名，長的當別名
    const hit = Object.entries(state.items).find(([kk]) => kk !== k && Math.min(kk.length, k.length) >= 2 && (kk.startsWith(k) || k.startsWith(kk)));
    if (hit) {
      const [hk, c] = hit;
      if (k.length < hk.length) {
        delete state.items[hk];
        state.items[k] = { ...c, name, aliases: [...new Set([...(c.aliases ?? []), c.name])], count: Math.max(c.count, count), site: c.site ?? site };
      } else {
        c.aliases = [...new Set([...(c.aliases ?? []), name])];
        c.count = Math.max(c.count, count);
        c.site ??= site;
      }
      return;
    }
    const old = state.items[k];
    state.items[k] = { ...old, name: old?.name ?? name, count: Math.max(old?.count ?? 0, count), from: old?.from ?? from, ...(site && !old?.site && { site }), ...(from === "wikidata" && old?.food === undefined && { food: true }) };
  };
  let ok = 0;
  try {
    const list = await osmBrands();
    for (const b of list) add(b.name, b.count, "osm");
    notes.push(`OpenStreetMap ${list.length} 個`);
    ok++;
  } catch (e) {
    notes.push(`OpenStreetMap 失敗（${(e as Error).message.slice(0, 40)}）`);
  }
  try {
    const list = await wikidataFood();
    for (const b of list) add(b.name, 0, "wikidata", b.site);
    notes.push(`維基數據 ${list.length} 個`);
    ok++;
  } catch (e) {
    notes.push(`維基數據失敗（${(e as Error).message.slice(0, 40)}）`);
  }
  // 後來已經收錄的品牌（文章讀到了）從清單拿掉
  for (const [k, c] of Object.entries(state.items)) if (c.result !== "offer" && findSame(offers, { brand: c.name, aliases: c.aliases })) delete state.items[k];
  if (ok) state.listAt = today; // 全部失敗就下次再試
  return `連鎖品牌清單：${notes.join("、")}，待查 ${Object.values(state.items).filter((c) => c.food !== false && !c.result).length} 個`;
}

/** ② 分類：哪些是餐飲品牌（Gemini Flash Lite，一次 120 個） */
export async function classifyChains(ai: GeminiSession, state: ChainState): Promise<{ done: number; failed: boolean }> {
  const todo = Object.values(state.items).filter((c) => c.food === undefined).slice(0, 120);
  if (!todo.length) return { done: 0, failed: false };
  const schema = { type: "OBJECT", properties: { food: { type: "ARRAY", items: { type: "STRING" } } }, required: ["food"] };
  const prompt = `下面是台灣地圖上的連鎖品牌名稱。請挑出「餐飲品牌」：餐廳、火鍋、燒肉、速食、早餐店、飲料手搖、咖啡、甜點、冰品、麵包、蛋糕、小吃連鎖。
超商、超市、量販店、食品工廠、加油站、銀行、商店、服務業都不算。照原樣回傳名稱，不要改字。
${todo.map((c) => c.name).join("\n")}`;
  const r = await ai.json<{ food: string[] }>(prompt, schema, { useFlash: false });
  if (!r.data) return { done: 0, failed: true };
  const yes = new Set(r.data.food.map(keyOf));
  for (const c of todo) c.food = yes.has(keyOf(c.name));
  return { done: todo.length, failed: false };
}

/** ③ 找官網：分店多的先找 */
export async function findChainSites(ai: GeminiSession, state: ChainState, today: string, timeLeft: () => number, useAi: boolean): Promise<number> {
  const todo = Object.values(state.items)
    .filter((c) => c.food && !c.site && c.result !== "nosite")
    .sort((a, b) => prio(b) - prio(a))
    .slice(0, 40);
  if (!todo.length) return 0;
  const stubs = todo.map((c) => ({ c, o: stubOf(c) }));
  const offers = stubs.map((s) => s.o);
  // 維基數據的官網常是國外總公司（starbucks.com、kfc.com）：打開確認頁面上有這個品牌名才收
  await findWebsites(offers, state.sites, today, 40);
  for (const o of offers) {
    if (!o.website || timeLeft() < 120_000) continue;
    const ok = await verifySite(o, o.website).catch(() => null);
    if (ok) o.website = ok;
    else delete o.website;
  }
  if (timeLeft() > 120_000) await sitesFromWikiSearch(ai, offers.filter((o) => !o.website).slice(0, 8), state.sites, today, timeLeft);
  if (useAi && timeLeft() > 120_000) await sitesFromAi(ai, offers, state.sites, today, timeLeft);
  let found = 0;
  for (const { c, o } of stubs) {
    if (o.website) {
      c.site = o.website;
      found++;
    } else if ((state.sites[o.slug]?.siteTry?.n ?? 0) >= 5) {
      // 問了 5 次都找不到官網：先放著，30 天後清單更新時再找
      c.result = "nosite";
      c.checkAt = today;
    }
  }
  return found;
}

/** ④ 讀官網壽星頁：分店多的先讀；有優惠就新增品牌 */
export async function checkChains(
  ai: GeminiSession,
  offers: Offer[],
  state: ChainState,
  official: OfficialState,
  today: string,
  timeLeft: () => number,
  max: number,
  canAi: () => boolean,
): Promise<{ changes: Change[]; checked: number; added: string[]; aiFailed: number }> {
  // 找不到官網的，30 天後重新找
  for (const c of Object.values(state.items)) if (c.result === "nosite" && daysSince(c.checkAt) >= RECHECK_DAYS.nosite) {
    delete c.result;
    delete state.sites[stubSlug(c.name)];
  }
  const due = Object.values(state.items)
    .filter((c) => c.food && c.site && (!c.result || (c.result !== "nosite" && daysSince(c.checkAt) >= RECHECK_DAYS[c.result])))
    .sort((a, b) => Number(Boolean(a.checkAt)) - Number(Boolean(b.checkAt)) || prio(b) - prio(a));
  const changes: Change[] = [];
  const added: string[] = [];
  let checked = 0;
  let aiFailed = 0;
  for (const c of due) {
    if (checked >= max || timeLeft() < 90_000 || !canAi()) break;
    checked++;
    c.checkAt = today;
    c.checkN = (c.checkN ?? 0) + 1;
    try {
      // 這段期間文章已經收錄了 → 交給一般的官網查證
      const have = findSame(offers, { brand: c.name, aliases: c.aliases });
      if (have) {
        have.website ??= c.site;
        c.result = "offer";
        c.slug = have.slug;
        c.note = "已由文章收錄";
        continue;
      }
      // 清單裡（維基數據）帶來的官網還沒驗證過：確認頁面上有品牌名
      if (c.from === "wikidata" && c.checkN === 1) {
        const ok = await verifySite(stubOf(c), c.site!).catch(() => null);
        if (!ok) {
          delete c.site;
          delete c.result;
          delete c.checkAt;
          continue;
        }
        c.site = ok;
      }
      const h = await openSite(c.site!);
      if ("note" in h) {
        c.result = "error";
        c.note = h.note;
        continue;
      }
      const stub = stubOf(c);
      const st: OfficialState[string] = {};
      const pages = await birthdayPages(h.home, timeLeft);
      if (!pages.length) {
        c.result = "none";
        c.note = "官網沒有寫壽星優惠";
        continue;
      }
      const r = await readBirthdayPages(ai, stub, offers, h.home, pages.filter((u) => u !== h.home.finalUrl), st, today, timeLeft);
      if (r.aiError && !r.changes.length) {
        aiFailed++;
        c.result = "error";
        c.note = r.aiError.slice(0, 60);
        continue;
      }
      const created = r.changes.find((x) => x.type === "new");
      const slug = created?.slug ?? r.changes[0]?.slug;
      if (slug) {
        const o = offers.find((x) => x.slug === slug);
        if (o) {
          o.website ??= c.site;
          o.aliases = [...new Set([...(o.aliases ?? []), ...(c.name !== o.brand ? [c.name] : []), ...(c.aliases ?? [])])].filter((a) => a !== o.brand);
          if (!o.aliases.length) delete o.aliases;
        }
        // 讓官網 agent 下次直接讀這一頁（門市頁也會一起補）
        official[slug] = { ...official[slug], birthdayUrl: st.birthdayUrl, bdHash: st.bdHash, crawlAt: today, crawlCount: 1, note: "連鎖品牌清單：官網壽星頁 ✓" };
        changes.push(...r.changes);
        c.result = "offer";
        c.slug = slug;
        c.note = "";
        if (created) added.push(c.name);
      } else {
        c.result = "none";
        c.note = r.sawBirthday ? "官網提到生日，但不是壽星優惠" : "官網沒有壽星頁";
      }
    } catch (e) {
      c.result = "error";
      c.note = (e as Error).message.slice(0, 60);
    }
  }
  return { changes, checked, added, aiFailed };
}

/** 給管理頁看的統計 */
export function chainStats(state: ChainState) {
  const all = Object.values(state.items);
  const food = all.filter((c) => c.food);
  return {
    listAt: state.listAt,
    total: all.length,
    food: food.length,
    withSite: food.filter((c) => c.site).length,
    checked: food.filter((c) => c.result && c.result !== "nosite").length,
    offer: food.filter((c) => c.result === "offer").length,
    none: food.filter((c) => c.result === "none").length,
    nosite: food.filter((c) => c.result === "nosite").length,
    recent: food
      .filter((c) => c.checkAt)
      .sort((a, b) => (b.checkAt ?? "").localeCompare(a.checkAt ?? ""))
      .slice(0, 12)
      .map((c) => ({ name: c.name, count: c.count, result: c.result, note: c.note, slug: c.slug })),
  };
}
