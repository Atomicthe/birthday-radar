import "server-only";
import type { Offer } from "../offers";
import type { GeminiSession } from "./gemini";
import { normalize } from "./guard";
import { siteRetryDays, type OfficialState } from "./official";
import { FOREIGN, UA } from "./sources";
import { allowedByRobots, getText, htmlToText, linksOf } from "./web";

/**
 * 找官網 agent（補維基數據批次查詢找不到的品牌）：
 * ① 文章連結：重讀收錄過優惠的文章，連結文字是品牌名的外部連結（不花 AI）
 * ② 維基數據模糊搜尋：用品牌名、別名一個一個搜（不花 AI）
 * ③ Gemini 推測：一次問一批，再逐一驗證（花 AI）
 * 任何來源找到的網址都要「實際打開、頁面上有品牌名」才收，避免收到錯的網站。
 */

const NOT_OFFICIAL =
  /facebook|instagram|threads\.net|line\.me|lin\.ee|youtube|youtu\.be|tiktok|twitter|x\.com|google\.|goo\.gl|bit\.ly|reurl|pse\.is|inline\.app|eztable|opentable|foodpanda|ubereats|uber\.com|shopee|momo|pchome|books\.com|klook|kkday|agoda|booking\.com|tripadvisor|ifoodie|openrice|walkerland|nownews|tvbs|setn|yahoo|yam\.com|storm\.mg|moonvoke|ettoday|udn\.com|ltn\.com|chinatimes|cna\.com|wikipedia|wikidata|apple\.com|play\.google|linktr\.ee|pixnet|medium\.com|blogspot|wordpress\.com/i;

const tries = (st: OfficialState, slug: string) => (st[slug] ??= {});
const daysSince = (d?: string) => (d ? (Date.now() - Date.parse(d)) / 86400_000 : Infinity);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 品牌可以拿來比對的名字（≥2 字） */
function namesOf(o: Offer) {
  const raw = [o.brand, ...o.brand.split(/[／/、()（）\s]/), ...(o.aliases ?? [])];
  return [...new Set(raw.map((n) => normalize(n).toLowerCase().replace(/\s+/g, "")).filter((n) => n.length >= 2 && !/^(餐廳|火鍋|燒肉|飯店|酒店|大飯店)$/.test(n)))];
}

/** 打開網址確認：狀態 200、不是社群／平台／媒體、標題或內容開頭有品牌名 → 回傳乾淨的網址 */
export async function verifySite(o: Offer, url: string, ai?: GeminiSession): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || NOT_OFFICIAL.test(u.hostname) || FOREIGN.test(u.hostname)) return null;
  if (!(await allowedByRobots(u.href))) return null;
  const p = await getText(u.href).catch(() => null);
  if (!p || p.status !== 200) return null;
  const final = new URL(p.finalUrl);
  if (NOT_OFFICIAL.test(final.hostname)) return null;
  const siteName = p.text.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i)?.[1] ?? "";
  const { title, text } = htmlToText(p.text);
  const hay = normalize(`${title} ${siteName} ${text.slice(0, 6000)}`).toLowerCase().replace(/\s+/g, "");
  if (!namesOf(o).some((n) => hay.includes(n))) return null;
  // Gemini Decision 2 再確認一次：是品牌自己的網站，不是媒體、代理商、團購或同名的別家
  if (ai) {
    const yes = await ai.yes(`網址：${final.href}\n標題：${title}\n網站名稱：${siteName}\n內容開頭：${text.slice(0, 3000)}`, `這是台灣品牌「${o.brand}」${o.group ? `（${o.group}）` : ""}自己經營的官方網站（或集團官網裡這個品牌的頁面）嗎？媒體報導、部落格、購物、訂位、外送平台、同名的其他公司都不算。`);
    if (yes !== null && yes < 0.5) return null;
  }
  final.hash = "";
  final.search = "";
  return final.href;
}

/** ① 文章裡的連結 */
export async function sitesFromArticles(
  ai: GeminiSession,
  offers: Offer[],
  articles: string[],
  scanned: Record<string, string>,
  today: string,
  timeLeft: () => number,
): Promise<number> {
  let found = 0;
  const todo = offers.filter((o) => !o.website);
  if (!todo.length) return 0;
  for (const url of articles) {
    if (timeLeft() < 60_000) break;
    if (scanned[url]) continue;
    scanned[url] = today;
    if (!(await allowedByRobots(url))) continue;
    const p = await getText(url).catch(() => null);
    if (!p || p.status !== 200) continue;
    const host = new URL(p.finalUrl).hostname;
    const links = linksOf(p.text, p.finalUrl).filter((l) => {
      const h = new URL(l.href).hostname;
      return h !== host && !NOT_OFFICIAL.test(h) && !FOREIGN.test(h);
    });
    for (const o of todo) {
      if (o.website) continue;
      const names = namesOf(o);
      // 連結文字是品牌名（例如「饗食天堂官網」），或網址網域含品牌英文名
      const cand = links.filter((l) => {
        const t = normalize(l.text).toLowerCase().replace(/\s+/g, "");
        return names.some((n) => t.includes(n) || (/^[a-z0-9]{4,}$/.test(n) && new URL(l.href).hostname.includes(n)));
      });
      for (const l of cand.slice(0, 2)) {
        if (timeLeft() < 40_000) break;
        const ok = await verifySite(o, l.href, ai);
        if (ok) {
          o.website = ok;
          found++;
          break;
        }
      }
    }
  }
  return found;
}

/** ② 維基數據：用名字模糊搜尋，名字完全相同、而且有官網（P856）才收 */
export async function sitesFromWikiSearch(ai: GeminiSession, offers: Offer[], state: OfficialState, today: string, timeLeft: () => number): Promise<number> {
  let found = 0;
  const api = "https://www.wikidata.org/w/api.php?format=json&origin=*";
  const get = async (q: string) => {
    const r = await fetch(api + q, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    return r.ok ? r.json() : null;
  };
  for (const o of offers) {
    if (timeLeft() < 60_000) break;
    const t = tries(state, o.slug);
    if (o.website || daysSince(t.siteTry?.wiki) < siteRetryDays(t.siteTry?.n)) continue;
    t.siteTry = { ...t.siteTry, wiki: today };
    const names = namesOf(o);
    try {
      const ids = new Set<string>();
      for (const n of [o.brand.split(/[／/]/)[0], ...(o.aliases ?? [])].slice(0, 3)) {
        const s = await get(`&action=wbsearchentities&language=zh&uselang=zh-tw&limit=5&search=${encodeURIComponent(n)}`);
        for (const e of s?.search ?? []) ids.add(e.id);
        await sleep(500);
      }
      if (!ids.size) continue;
      const ents = await get(`&action=wbgetentities&props=claims|labels|aliases&languages=zh|zh-tw|zh-hant|en&ids=${[...ids].slice(0, 15).join("|")}`);
      for (const e of Object.values(ents?.entities ?? {}) as { labels?: Record<string, { value: string }>; aliases?: Record<string, { value: string }[]>; claims?: Record<string, { mainsnak?: { datavalue?: { value?: string } } }[]> }[]) {
        const labels = [...Object.values(e.labels ?? {}).map((l) => l.value), ...Object.values(e.aliases ?? {}).flat().map((a) => a.value)].map((v) => normalize(v).toLowerCase().replace(/\s+/g, ""));
        if (!labels.some((l) => names.includes(l))) continue;
        for (const c of e.claims?.P856 ?? []) {
          const site = c.mainsnak?.datavalue?.value;
          const ok = site && (await verifySite(o, site, ai));
          if (ok) {
            o.website = ok;
            found++;
            break;
          }
        }
        if (o.website) break;
      }
      await sleep(500);
    } catch {}
  }
  return found;
}

/** ③ Gemini 推測（一次一批），每個都要驗證 */
export async function sitesFromAi(ai: GeminiSession, offers: Offer[], state: OfficialState, today: string, timeLeft: () => number): Promise<{ found: number; failed: boolean; tried: number }> {
  // 待查證的品牌先找
  const todo = offers
    .filter((o) => !o.website && daysSince(tries(state, o.slug).siteTry?.ai) >= siteRetryDays(tries(state, o.slug).siteTry?.n))
    .sort((a, b) => Number(Boolean(a.verifiedAt)) - Number(Boolean(b.verifiedAt)))
    .slice(0, 25);
  if (!todo.length || timeLeft() < 90_000) return { found: 0, failed: false, tried: 0 };
  const schema = {
    type: "OBJECT",
    properties: { items: { type: "ARRAY", items: { type: "OBJECT", properties: { slug: { type: "STRING" }, url: { type: "STRING", description: "官方網站首頁網址；不確定就空字串" } }, required: ["slug", "url"] } } },
    required: ["items"],
  };
  const prompt = `下面是台灣的餐廳、飲料、甜點、飯店等品牌。請給每個品牌「自己的官方網站」首頁網址。
不要給 Facebook、Instagram、LINE、訂位平台（inline、EZTABLE）、外送平台、購物網站、媒體報導或部落格。
集團旗下品牌若只有集團網站裡的品牌頁，可以給那一頁。不確定就回空字串，不要猜。
${todo.map((o) => `${o.slug}｜${o.brand}${o.group ? `（${o.group}）` : ""}`).join("\n")}`;
  const r = await ai.json<{ items: { slug: string; url: string }[] }>(prompt, schema, { useFlash: true });
  if (!r.data) return { found: 0, failed: true, tried: todo.length };
  let found = 0;
  // 記錄嘗試次數：前 4 次每週再找，之後每月
  for (const o of todo) {
    const t = tries(state, o.slug).siteTry ?? {};
    tries(state, o.slug).siteTry = { ...t, ai: today, n: (t.n ?? 0) + 1 };
  }
  for (const it of r.data.items) {
    if (timeLeft() < 30_000) break;
    const o = todo.find((x) => x.slug === it.slug);
    if (!o || !it.url || o.website) continue;
    const ok = await verifySite(o, /^https?:/.test(it.url) ? it.url : `https://${it.url}`, ai);
    if (ok) {
      o.website = ok;
      found++;
    }
  }
  return { found, failed: false, tried: todo.length };
}
