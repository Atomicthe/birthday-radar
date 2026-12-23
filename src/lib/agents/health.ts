import "server-only";
// 資料健檢（每輪，不花 AI）＋連結檢查（每週，不花 AI）
// 參考 GitHub 上同類專案：連結分成「正常／被擋（人打得開）／真的壞了」，壞了要連續幾次才處理，避免誤判
import type { Branch, Offer } from "../offers";
import type { OfficialState } from "./official";
import { allowedByRobots } from "./web";
import { UA } from "./sources";

export type LinkStatus = "ok" | "blocked" | "dead" | "down" | "skipped";
export type LinkEntry = { status: LinkStatus; code?: number; strikes: number; at: string; kind: "join" | "official"; slug: string };
export type HealthState = {
  audit?: {
    at: string;
    dupBrands: string[][];
    fixedCoords: number;
    nameMismatch: string[];
  };
  /** 入會連結覆蓋率：要會員的品牌裡，幾家有官方入會連結 */
  join?: { at: string; need: number; have: number; missing: string[] };
  /** 疑似重複的品牌問過 AI 的結果（每一對只問一次；p＝是同一家的機率） */
  dups?: import("./quality").DupState;
  links?: Record<string, LinkEntry>;
  linkAt?: string; // 上一次整輪檢查完成的日期
  linkActions?: { at: string; text: string }[];
};
export const HEALTH_KEY = "health";

/** 品牌比對用：去掉空白、引號、括號、全半形標點（「一蘭 (Ichiran)」＝「一蘭（Ichiran）」） */
export const brandKey = (s: string) => s.replace(/[\s'"‘’“”()（）\-・·．.,、/|+&＆]/g, "").toLowerCase();

// 台灣範圍（含金門 118.2°E、馬祖 26.4°N、蘭嶼、綠島）
const inTaiwan = (lat: number, lon: number) => lat >= 21.8 && lat <= 26.5 && lon >= 118.0 && lon <= 122.1;

/**
 * 資料健檢：重複品牌（只報告）、分店座標在台灣外（清掉座標，下次重新換算）、分店名跟品牌對不起來（只報告，可能抓錯）
 */
export function auditData(offers: Offer[], branchSets: Record<string, Branch[]>[], today: string): NonNullable<HealthState["audit"]> {
  const groups = new Map<string, string[]>();
  for (const o of offers) {
    // 字一樣、順序不同也算疑似重複（香格里拉台北遠東／台北遠東香格里拉）
    const k = [...brandKey(o.brand)].sort().join("");
    groups.set(k, [...(groups.get(k) ?? []), o.brand]);
  }
  const dupBrands = [...groups.values()].filter((a) => a.length > 1);

  let fixedCoords = 0;
  for (const set of branchSets)
    for (const list of Object.values(set))
      for (const b of list) {
        if (b.lat == null || b.lon == null || inTaiwan(b.lat, b.lon)) continue;
        delete b.lat;
        delete b.lon;
        b.precision = "none";
        delete b.tried;
        fixedCoords++;
      }

  // 分店少（≤3）又名稱完全沒提到品牌的：可能把別家店抓進來（只報告）
  const brandOf = new Map(offers.map((o) => [o.slug, o]));
  const nameMismatch: string[] = [];
  for (const [slug, list] of Object.entries(branchSets[0] ?? {})) {
    const o = brandOf.get(slug);
    if (!o || list.length > 3) continue;
    const keys = [o.brand, ...(o.aliases ?? [])].map((x) => brandKey(x.split("／")[0]).slice(0, 2)).filter((k) => k.length === 2);
    // 「台北信義店」「新光站前門市」只寫地點的是正常寫法，不算
    for (const b of list) if (keys.length && !keys.some((k) => brandKey(b.name).includes(k)) && !/(店|館|門市|分店|專櫃|櫃)$/.test(b.name.trim())) nameMismatch.push(`${o.brand} → ${b.name}`);
  }
  return { at: today, dupBrands, fixedCoords, nameMismatch: nameMismatch.slice(0, 30) };
}

/** 入會連結覆蓋率（後台看缺哪些） */
export function joinCoverage(offers: Offer[], needsMember: (o: Offer) => boolean, today: string): NonNullable<HealthState["join"]> {
  const need = offers.filter(needsMember);
  const have = need.filter((o) => o.join);
  return { at: today, need: need.length, have: have.length, missing: need.filter((o) => !o.join && o.website).map((o) => o.brand).slice(0, 60) };
}

// 多半是網站擋機器人：人用瀏覽器打得開，不算壞
const BLOCKED = new Set([401, 403, 405, 429, 451, 999]);

/** 檢查一個網址：先 HEAD（不下載內容），失敗再 GET（很多網站 HEAD 不正常） */
export async function probe(url: string, timeoutMs = 15_000): Promise<{ status: LinkStatus; code?: number }> {
  const once = async (method: "HEAD" | "GET") => {
    const r = await fetch(url, { method, redirect: "follow", headers: { "user-agent": UA, accept: "text/html,*/*;q=0.8", "accept-language": "zh-TW" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    await r.body?.cancel().catch(() => {});
    return r.status;
  };
  let code: number;
  try {
    code = await once("HEAD");
    if (code >= 400) code = await once("GET");
  } catch {
    try {
      code = await once("GET");
    } catch {
      return { status: "down" };
    }
  }
  if (code < 400) return { status: "ok", code };
  if (BLOCKED.has(code)) return { status: "blocked", code };
  if (code >= 500) return { status: "down", code };
  return { status: "dead", code }; // 404、410 等：網址真的沒了
}

/** 處理門檻：404／410 連續 2 週、連不上／5xx 連續 3 週才算壞（避免網站剛好在維護就誤刪） */
const DEAD_STRIKES = 2;
const DOWN_STRIKES = 3;
const RECHECK_DAYS = 6;

/**
 * 每週連結檢查：官網壽星頁、官方來源、入會連結。
 * 確定壞了：入會連結拿掉（官網 agent 下次會重找）；官網壽星頁 → 排進重新讀官網（找新的壽星頁）。
 * 可以分好幾輪做完（每個網址記檢查日期，6 天內查過的跳過）。
 */
export async function checkLinks(
  offers: Offer[],
  official: OfficialState,
  h: HealthState,
  today: string,
  timeLeft: () => number,
): Promise<{ checked: number; actions: string[] }> {
  const links = (h.links ??= {});
  const targets = new Map<string, { kind: LinkEntry["kind"]; slug: string }>();
  for (const o of offers) {
    if (o.join?.url) targets.set(o.join.url, { kind: "join", slug: o.slug });
    const st = official[o.slug];
    if (st?.birthdayUrl) targets.set(st.birthdayUrl, { kind: "official", slug: o.slug });
    const src = o.sources.find((s) => s.type === "official");
    if (src && !targets.has(src.url)) targets.set(src.url, { kind: "official", slug: o.slug });
  }
  // 已經不用檢查的（品牌改了連結）就忘掉
  for (const u of Object.keys(links)) if (!targets.has(u)) delete links[u];
  const age = (d?: string) => (d ? (Date.parse(today) - Date.parse(d)) / 86400_000 : Infinity);
  const todo = [...targets].filter(([u]) => age(links[u]?.at) >= RECHECK_DAYS).sort((a, b) => (links[a[0]]?.at ?? "").localeCompare(links[b[0]]?.at ?? ""));
  const actions: string[] = [];
  const bySlug = new Map(offers.map((o) => [o.slug, o]));
  let checked = 0;
  const work = async ([url, t]: [string, { kind: LinkEntry["kind"]; slug: string }]) => {
    if (timeLeft() < 60_000) return;
    let r: { status: LinkStatus; code?: number };
    try {
      r = (await allowedByRobots(url)) ? await probe(url) : { status: "skipped" };
    } catch {
      r = { status: "down" };
    }
    checked++;
    const prev = links[url];
    const bad = r.status === "dead" || r.status === "down";
    const strikes = bad && prev?.status === r.status ? prev.strikes + 1 : bad ? 1 : 0;
    links[url] = { ...r, strikes, at: today, ...t };
    if (!bad || strikes < (r.status === "dead" ? DEAD_STRIKES : DOWN_STRIKES)) return;
    const o = bySlug.get(t.slug);
    if (!o) return;
    if (t.kind === "join" && o.join?.url === url) {
      delete o.join;
      actions.push(`${o.brand}：入會連結壞了（${r.code ?? "連不上"}），先拿掉，官網 agent 會重找`);
    } else if (t.kind === "official") {
      const st = official[o.slug];
      if (st) {
        if (st.birthdayUrl === url) {
          delete st.birthdayUrl;
          delete st.bdHash;
        }
        delete st.crawlAt; // 排進下一輪重新讀官網
      }
      actions.push(`${o.brand}：官網壽星頁打不開（${r.code ?? "連不上"}），排進重新讀官網`);
    }
    delete links[url];
  };
  // 同時 6 個（不同網站），整體很輕：每週約幾百個網址，只拿標頭不下載內容
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let x = queue.shift(); x; x = queue.shift()) await work(x);
    }),
  );
  if (!queue.length && todo.every(([u]) => links[u]?.at === today || !links[u])) h.linkAt = today;
  if (actions.length) h.linkActions = [...actions.map((text) => ({ at: today, text })), ...(h.linkActions ?? [])].slice(0, 50);
  return { checked, actions };
}

/** 後台用：連結狀態統計 */
export function linkSummary(h: HealthState | null) {
  const c: Record<LinkStatus, number> = { ok: 0, blocked: 0, dead: 0, down: 0, skipped: 0 };
  for (const e of Object.values(h?.links ?? {})) c[e.status]++;
  return c;
}
