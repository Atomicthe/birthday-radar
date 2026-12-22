import "server-only";
import { createSign } from "node:crypto";
import { CATEGORIES, type Offer } from "../offers";
import { CITIES } from "../geo";
import { findSame } from "./merge";
import type { OfficialState } from "./official";

/**
 * Search Console agent（每週一次，不花 AI）：讓 Google 搜尋的資料帶路。
 * ① 曝光多、點擊少的品牌頁 → 排進官網重新查證（多半是內容舊了、或標題沒寫到大家要的）
 * ② 有人搜「XX 壽星」、網站卻沒有 XX → 放進連鎖品牌清單，照原本流程找官網、讀壽星頁
 * 需要 GitHub Secrets：GSC_KEY（Google Cloud 服務帳戶的 JSON 金鑰，原文或 base64）；
 * 那個服務帳戶的 email 要加進 Search Console 這個資源的「使用者」（權限：受限即可）。
 * GSC_SITE：資源網址，預設 SITE_URL 加斜線（網址前置字元資源）；網域資源寫 sc-domain:example.com。
 */

export type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };
export type GscState = {
  at: string;
  site: string;
  range: string;
  totals: { clicks: number; impressions: number };
  pages: { page: string; clicks: number; impressions: number; ctr: number; position: number }[];
  queries: { query: string; clicks: number; impressions: number; position: number }[];
  /** 曝光多、點擊少的品牌頁（已排重新查證） */
  weak: { slug: string; brand: string; impressions: number; ctr: number; position: number }[];
  /** 有人在搜、網站沒有的品牌 */
  wanted: { name: string; impressions: number; queries: string[] }[];
  error?: string;
};

const EVERY_DAYS = 7;

function serviceAccount(): { client_email: string; private_key: string } | null {
  const raw = process.env.GSC_KEY?.trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    return j.client_email && j.private_key ? j : null;
  } catch {
    return null;
  }
}
export const gscReady = () => Boolean(serviceAccount());

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function token(sa: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/webmasters.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = b64url(createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${head}.${claim}.${sig}`,
    signal: AbortSignal.timeout(20_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google 登入失敗 ${r.status}：${String(j.error_description ?? j.error ?? "").slice(0, 80)}`);
  return j.access_token as string;
}

async function query(tok: string, site: string, body: object): Promise<GscRow[]> {
  const r = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Search Console ${r.status}：${String(j?.error?.message ?? "").slice(0, 100)}${r.status === 403 ? "（服務帳戶還沒加進 Search Console 使用者？）" : ""}`);
  return (j.rows ?? []) as GscRow[];
}

const NOISE = /壽星|生日|優惠|當月|當天|當日|免費|禮物|好禮|會員|送|折扣|活動|餐廳|推薦|整理|懶人包|吃什麼|哪裡|哪些|什麼|有沒有|\d{4}|\d{1,2}\s*月|今年|最新|台灣|全台|附近|攻略|20\d\d|\s+/g;
const PLACES = new RegExp(CITIES.flatMap((c) => [c.name, c.name.slice(0, 2), c.name.replace("臺", "台"), c.name.replace("臺", "台").slice(0, 2)]).join("|"), "g");
const CAT_WORDS = new Set(Object.values(CATEGORIES).flatMap((c) => [c.label, ...c.label.split("・")]).concat(["火鍋", "燒肉", "吃到飽", "牛排", "壽司", "蛋糕", "甜點", "飲料", "手搖", "咖啡", "早午餐", "飯店", "住宿", "樂園", "電影", "KTV", "美妝", "百貨", "餐酒館", "居酒屋", "麻辣鍋", "下午茶", "自助餐", "buffet"]));

/** 「饗食天堂 壽星 2027」→「饗食天堂」；只剩類別、地名、太短 → null */
export function brandFromQuery(q: string): string | null {
  if (!/壽星|生日/.test(q)) return null;
  const name = q.replace(NOISE, " ").replace(PLACES, " ").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 20 || CAT_WORDS.has(name) || /^[a-z]{1,2}$/i.test(name)) return null;
  return name;
}

export async function runGsc(prev: GscState | null, offers: Offer[], official: OfficialState, today: string, siteUrl: string): Promise<{ state: GscState | null; note: string; wanted: { name: string; impressions: number }[] }> {
  const sa = serviceAccount();
  if (!sa) return { state: prev, note: "", wanted: [] };
  // 每週一次；上次失敗的話隔天再試
  const age = prev?.at ? (Date.now() - Date.parse(prev.at)) / 86400_000 : Infinity;
  if (age < (prev?.error ? 1 : EVERY_DAYS)) return { state: prev, note: "", wanted: [] };
  const site = process.env.GSC_SITE || `${siteUrl.replace(/\/$/, "")}/`;
  // Search Console 資料大約晚 2～3 天：抓到 3 天前為止的 28 天
  const end = new Date(Date.parse(today) - 3 * 86400_000).toISOString().slice(0, 10);
  const start = new Date(Date.parse(end) - 27 * 86400_000).toISOString().slice(0, 10);
  try {
    const tok = await token(sa);
    const [pages, queries] = await Promise.all([query(tok, site, { startDate: start, endDate: end, dimensions: ["page"], rowLimit: 1000 }), query(tok, site, { startDate: start, endDate: end, dimensions: ["query"], rowLimit: 5000 })]);
    const bySlug = new Map(offers.map((o) => [o.slug, o]));
    const weak: GscState["weak"] = [];
    for (const p of pages) {
      const slug = p.keys[0].match(/\/brand\/([a-z0-9-]+)/)?.[1];
      const o = slug ? bySlug.get(slug) : undefined;
      if (!o || p.impressions < 30 || (p.ctr >= 0.02 && p.position <= 10)) continue;
      weak.push({ slug: o.slug, brand: o.brand, impressions: p.impressions, ctr: Math.round(p.ctr * 1000) / 1000, position: Math.round(p.position * 10) / 10 });
      // 排進官網重新查證（很久沒查證的才排，避免一直重讀）
      const st = official[o.slug];
      if (o.website && st?.crawlAt && (!o.verifiedAt || Date.parse(today) - Date.parse(o.verifiedAt) > 14 * 86400_000)) delete st.crawlAt;
    }
    const wantedMap = new Map<string, { name: string; impressions: number; queries: string[] }>();
    for (const q of queries) {
      const name = brandFromQuery(q.keys[0]);
      if (!name || findSame(offers, { brand: name })) continue;
      const w = wantedMap.get(name) ?? { name, impressions: 0, queries: [] };
      w.impressions += q.impressions;
      if (w.queries.length < 3) w.queries.push(q.keys[0]);
      wantedMap.set(name, w);
    }
    const wanted = [...wantedMap.values()].filter((w) => w.impressions >= 3).sort((a, b) => b.impressions - a.impressions).slice(0, 60);
    const sum = (rows: GscRow[], k: "clicks" | "impressions") => rows.reduce((a, r) => a + r[k], 0);
    const state: GscState = {
      at: new Date().toISOString(),
      site,
      range: `${start}～${end}`,
      totals: { clicks: sum(pages, "clicks"), impressions: sum(pages, "impressions") },
      pages: pages.slice(0, 100).map((p) => ({ page: p.keys[0], clicks: p.clicks, impressions: p.impressions, ctr: Math.round(p.ctr * 1000) / 1000, position: Math.round(p.position * 10) / 10 })),
      queries: queries.slice(0, 150).map((q) => ({ query: q.keys[0], clicks: q.clicks, impressions: q.impressions, position: Math.round(q.position * 10) / 10 })),
      weak: weak.sort((a, b) => b.impressions - a.impressions).slice(0, 40),
      wanted,
    };
    return { state, note: `Search Console：${state.range} 曝光 ${state.totals.impressions}、點擊 ${state.totals.clicks}；重新查證 ${weak.length} 個品牌頁、找新品牌 ${wanted.length} 個`, wanted };
  } catch (e) {
    const msg = (e as Error).message;
    return { state: { ...(prev ?? { site, range: "", totals: { clicks: 0, impressions: 0 }, pages: [], queries: [], weak: [], wanted: [] }), at: new Date().toISOString(), error: msg }, note: `Search Console：${msg}`, wanted: [] };
  }
}
