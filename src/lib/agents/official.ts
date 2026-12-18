import "server-only";
import { parseAddress } from "../geo";
import type { Branch, Offer, Source } from "../offers";
import { extractOffers } from "./extract";
import type { GeminiSession } from "./gemini";
import { guardOffer, normalize } from "./guard";
import { findSame, mergeOffers, type Change } from "./merge";
import { UA } from "./sources";
import { allowedByRobots, coordsHints, getText, htmlToText, linksOf } from "./web";

/**
 * 官網 agent：
 * ① 找官網：維基數據（免費、不用 AI）＋文章裡的官方連結
 * ② 讀官網的壽星／會員頁 → 整理成優惠（來源標成官方 → 頁面顯示「✓ 官方查證」）
 * ③ 讀官網的門市頁 → 整理成分店（地址、電話、座標）
 * 每個品牌 14 天最多重讀一次。
 */

export type OfficialState = Record<string, { wikiAt?: string; crawlAt?: string; birthdayUrl?: string; storesUrl?: string; note?: string }>;

const BIRTHDAY_LINK = /壽星|生日|會員權益|會員專區|會員制度|會員福利|member|birthday|vip/i;
const STORE_LINK = /門市|據點|分店|店鋪|店舖|店家資訊|餐廳資訊|門店|store|shop-?list|locations?|branch/i;
const MEDIA = /nownews|tvbs|setn|yahoo|walkerland|yam\.com|storm\.mg|moonvoke|facebook|instagram|line\.me|youtube|google\./i;

const safeDecode = (u: string) => {
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
};
const CARD_PAGE = /dbs|ctbc|cathay|esun|taishin|fubon|card|bank|信用卡|聯名卡|銀行|持卡/i;
const daysSince = (d?: string) => (d ? (Date.now() - Date.parse(d)) / 86400_000 : Infinity);

/** ① 維基數據：一次查一批品牌的官網（P856） */
export async function findWebsites(offers: Offer[], state: OfficialState, today: string, limit = 40) {
  const todo = offers.filter((o) => !o.website && daysSince(state[o.slug]?.wikiAt) > 30).slice(0, limit);
  if (!todo.length) return 0;
  const labels = new Map<string, Offer>();
  for (const o of todo) for (const n of [o.brand, ...o.brand.split(/[／/]/), ...(o.aliases ?? [])]) if (n.trim().length >= 2) labels.set(n.trim(), o);
  const values = [...labels.keys()].map((l) => `"${l.replace(/"/g, "")}"@zh "${l.replace(/"/g, "")}"@zh-tw`).join(" ");
  const sparql = `SELECT ?label ?site WHERE { VALUES ?label { ${values} } ?item rdfs:label ?label ; wdt:P856 ?site . }`;
  let found = 0;
  try {
    // 用 POST：品牌一多，GET 網址會太長被拒
    const r = await fetch("https://query.wikidata.org/sparql", {
      method: "POST",
      headers: { "user-agent": UA, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
      body: "format=json&query=" + encodeURIComponent(sparql),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (!r.ok) console.warn(`[official] 維基數據 HTTP ${r.status}`);
    if (r.ok) {
      const j = await r.json();
      for (const b of j?.results?.bindings ?? []) {
        const o = labels.get(b.label.value);
        const site: string = b.site.value;
        // 台灣網站優先（.tw），其他國家的分站（例：鼎泰豐美國）不要
        if (o && !o.website && !MEDIA.test(site) && (/\.tw(\/|$)/.test(site) || !/\.(us|jp|cn|hk|sg|my|com\.au)(\/|$)|usa|global/i.test(site))) {
          o.website = site;
          found++;
        }
      }
    }
  } catch (e) {
    console.warn("[official] 維基數據查詢失敗", (e as Error).message);
    return 0; // 失敗不記錄日期，下次再試
  }
  for (const o of todo) state[o.slug] = { ...state[o.slug], wikiAt: today };
  return found;
}

const BRANCH_SCHEMA = {
  type: "OBJECT",
  properties: {
    branches: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "分店名，例如「台北信義店」" },
          address: { type: "STRING", description: "完整地址，照原文" },
          phone: { type: "STRING", description: "電話，沒有就空字串" },
          coord: { type: "STRING", description: "這間分店的座標「緯度,經度」，只能從頁面提供的座標清單裡選，對不上就空字串" },
        },
        required: ["name", "address", "phone", "coord"],
      },
    },
  },
  required: ["branches"],
};

type Found = { name: string; address: string; phone: string; coord: string };

/** ③ 門市頁 → 分店清單（地址必須在原文找得到，座標必須在頁面座標清單裡） */
async function extractBranches(ai: GeminiSession, o: Offer, url: string, html: string, today: string): Promise<Branch[] | null | undefined> {
  const { text } = htmlToText(html);
  if (text.length < 200) return null;
  const coords = coordsHints(html);
  const prompt = `從「${o.brand}」官網的門市頁整理出所有台灣分店。只列這個品牌的實體分店，不要編造；地址照原文。
${coords.length ? `頁面裡找到的座標（緯度,經度）：\n${coords.join("\n")}\n` : ""}
頁面內容：
${text.slice(0, 50_000)}`;
  const r = await ai.json<{ branches: Found[] }>(prompt, BRANCH_SCHEMA);
  if (!r.data) return undefined;
  const nText = normalize(text);
  const hints = new Set(coords);
  const out: Branch[] = [];
  for (const b of r.data.branches) {
    const addr = b.address.trim();
    if (addr.length < 8 || !nText.includes(normalize(addr).slice(0, 10))) continue; // 地址要在原文
    const { city, district } = parseAddress(addr);
    if (!city || !district) continue;
    const [lat, lon] = hints.has(b.coord) ? b.coord.split(",").map(Number) : [];
    out.push({ slug: o.slug, name: b.name.trim().slice(0, 40), address: addr, city, district, ...(lat && { lat, lon }), precision: lat ? "exact" : "none", ...(b.phone && nText.includes(normalize(b.phone).slice(-6)) && { phone: b.phone }), source: url, at: today });
  }
  return out;
}

/** ②③ 讀一個品牌的官網 */
export async function crawlOfficial(
  ai: GeminiSession,
  o: Offer,
  offers: Offer[],
  state: OfficialState,
  branches: Record<string, Branch[]>,
  today: string,
): Promise<{ changes: Change[]; branches: number; note: string; aiFailed?: boolean }> {
  const st: OfficialState[string] = (state[o.slug] = { ...state[o.slug], crawlAt: today });
  const changes: Change[] = [];
  let branchCount = 0;
  let aiError = "";
  const site = o.website!;
  if (!(await allowedByRobots(site))) return { changes, branches: 0, note: (st.note = "robots.txt 不允許") };
  const home = await getText(site).catch(() => null);
  if (!home || home.status !== 200) return { changes, branches: 0, note: (st.note = `官網讀不到 ${home?.status ?? ""}`) };
  const host = new URL(home.finalUrl).hostname.replace(/^www\./, "");
  const links = linksOf(home.text, home.finalUrl).filter((l) => new URL(l.href).hostname.replace(/^www\./, "").endsWith(host.split(".").slice(-3).join(".")));
  // 依相關程度排序：「壽星／生日」的連結比「會員中心」優先
  const pick = (scores: [RegExp, number][], n: number) => {
    const seen = new Map<string, number>();
    for (const l of links) {
      const hay = `${l.text} ${safeDecode(l.href)}`;
      const score = Math.max(0, ...scores.filter(([re]) => re.test(hay)).map(([, v]) => v));
      if (score && !/login|logout|register|signup|登入|登出|cart|javascript:/i.test(hay)) seen.set(l.href, Math.max(score, seen.get(l.href) ?? 0));
    }
    return [...seen].sort((a, b) => b[1] - a[1]).slice(0, n).map(([href]) => href);
  };
  const bdLinks = [...new Set([...(st.birthdayUrl ? [st.birthdayUrl] : []), ...pick([[/壽星|生日|birthday|hbd/i, 3], [/會員權益|會員福利|會員制度|會員專屬/, 2], [BIRTHDAY_LINK, 1]], 3)])].slice(0, 3);
  const storeLinks = st.storesUrl ? st.storesUrl.split(" ") : pick([[/門市|分店|據點|店鋪|店舖|門店|store|shop/i, 2], [STORE_LINK, 1]], 4);

  // ② 壽星／會員頁（首頁本身有寫壽星也算）
  const pages = [...bdLinks, ...(/壽星|生日/.test(home.text) ? [home.finalUrl] : [])].slice(0, 3);
  for (const url of pages) {
    if (!(await allowedByRobots(url))) continue;
    const p = url === home.finalUrl ? home : await getText(url).catch(() => null);
    if (!p || p.status !== 200) continue;
    const { text, title } = htmlToText(p.text);
    if (text.length < 150 || !/壽星|生日/.test(text) || CARD_PAGE.test(`${title} ${p.finalUrl}`)) continue;
    const r = await extractOffers(ai, { title: title || o.brand, text, date: today }, { preferFlash: true });
    if (!r.data) {
      aiError = r.error ?? "AI 失敗";
      continue;
    }
    const ok = r.data.offers.map((e) => guardOffer(e, text, p.text).offer).filter((e): e is NonNullable<typeof e> => Boolean(e));
    // 官網上只收「這個品牌」（或同集團）的優惠
    const mine = ok.filter((e) => findSame([o], e) || (o.group && e.group === o.group));
    if (mine.length) {
      const source: Source = { title: `${o.brand} 官網`, url: p.finalUrl, date: today, type: "official", site: new URL(p.finalUrl).hostname };
      changes.push(...mergeOffers(offers, mine, source, today));
      st.birthdayUrl = p.finalUrl;
      break;
    }
  }

  // ③ 門市頁（有些品牌依地區分好幾頁，全部合併）
  const found: Branch[] = [];
  const okUrls: string[] = [];
  for (const href of storeLinks) {
    if (!(await allowedByRobots(href))) continue;
    const p = await getText(href).catch(() => null);
    if (!p || p.status !== 200) continue;
    const list = await extractBranches(ai, o, p.finalUrl, p.text, today);
    if (list === undefined) aiError = "AI 失敗（門市頁）";
    if (list?.length) {
      found.push(...list);
      okUrls.push(href);
    }
  }
  if (found.length) {
    // 同地址只留一筆；保留舊資料裡已經算好的座標
    const old = new Map((branches[o.slug] ?? []).map((b) => [normalize(b.address), b]));
    const uniq = new Map(found.map((b) => [normalize(b.address), b]));
    branches[o.slug] = [...uniq.values()].map((b) => {
      const prev = old.get(normalize(b.address));
      return b.lat || !prev?.lat ? b : { ...b, lat: prev.lat, lon: prev.lon, precision: prev.precision };
    });
    o.cities = [...new Set([...(o.cities ?? []), ...found.map((b) => b.city)])];
    branchCount = uniq.size;
    st.storesUrl = okUrls.join(" ");
  }
  st.note = `壽星頁${st.birthdayUrl ? "✓" : "✗"} 門市${branchCount ? `✓${branchCount}` : "✗"}${aiError ? `（${aiError.slice(0, 60)}）` : ""}`;
  // AI 失敗的話不要等 14 天，下次再試
  if (aiError && !st.birthdayUrl && !branchCount) delete st.crawlAt;
  return { changes, branches: branchCount, note: st.note, aiFailed: Boolean(aiError) && !st.birthdayUrl && !branchCount };
}

/**
 * 地址 → 約略座標（OpenStreetMap Nominatim，每秒最多 1 次，算過就存起來）
 * 中文門牌查不到，所以用「路名＋段、行政區、縣市」查，精度是「這條路附近」。
 */
export async function geocodeRoad(b: Branch): Promise<{ lat: number; lon: number } | null> {
  const rest = b.address.replace(/台/g, "臺").replace(/^\s*\d{3,6}/, "").split(b.district)[1] ?? "";
  const road = rest.match(/^(.+?(?:大道|路|街|道)(?:[一二三四五六七八九十\d]+段)?)/)?.[1];
  if (!road) return null;
  const q = `${road}, ${b.district}, ${b.city}`;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&countrycodes=tw&limit=1&q=${encodeURIComponent(q)}`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j?.[0]) return null;
    return { lat: Number(j[0].lat), lon: Number(j[0].lon) };
  } catch {
    return null;
  }
}
