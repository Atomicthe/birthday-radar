import "server-only";
import type { Branch, Offer } from "../offers";
import { bySourceDate, REQ_V, reqByText } from "../offers";
import type { GeminiSession } from "./gemini";
import type { OfficialState } from "./official";
import { matcherOf, mergeTwins, nameKey } from "./osm";

/**
 * 品管 agent（Gemini Decision 2：只回答是／否的機率，額度另計，每輪只花幾次）
 * 網站上的篩選、日期、排序一律用固定規則算（即時、免費、每次結果一樣、可以測試），AI 不參與。
 * 這裡只處理規則自己拿不定主意的地方：
 * ① 門檻：規則和 AI 判斷不一樣時，再問一次「原文真的有寫嗎」，沒寫就不算
 * ② 重複品牌：規則找出疑似同一家的，AI 確認後才合併；舊網址自動轉到新的
 */

const FIELD = {
  spend: "壽星或同行的人要先消費、用餐付錢、買東西，或達到低消",
  member: "要先成為會員、下載 App、加 LINE 好友或註冊",
  booking: "要事先訂位、預約或訂房",
} as const;
type Field = keyof typeof FIELD;

const infoOf = (o: Offer) =>
  [`品牌：${o.brand}`, ...o.perks.map((p) => `優惠：${p.text}`), ...o.conditions.map((c) => `條件：${c}`), ...(o.advance ?? []).map((a) => `事先要做：${a.what}`), ...(o.details ?? []).map((d) => `${d.k}：${d.v}`)].join("\n");

/** ① 判斷一個品牌的門檻；回傳 null＝判斷服務暫時不能用 */
export async function judgeReq(ai: GeminiSession, o: Offer): Promise<NonNullable<Offer["req"]> | null> {
  const info = infoOf(o);
  const a = await ai.decide(info, {
    spend: { type: "noul", instructions: "要拿到這個壽星優惠，壽星或同行的人需要消費、付錢用餐、買東西或達到低消嗎？（例如「用餐送甜點」「4 人同行 1 人免費」都算需要消費；「出示證件免費領」不算）" },
    member: { type: "noul", instructions: "要拿到這個壽星優惠，需要先成為會員、下載 App、加 LINE 好友或註冊嗎？" },
    booking: { type: "noul", instructions: "要拿到這個壽星優惠，需要事先訂位或預約嗎？" },
  });
  if (!a) return null;
  // 寧可判「要」，不讓人白跑
  const req = { spend: (a.spend?.noul ?? 1) >= 0.4, member: (a.member?.noul ?? 1) >= 0.4, booking: (a.booking?.noul ?? 1) >= 0.4 };
  const rule = reqByText(o);
  // AI 說要、但文字規則一個字都沒找到：多半是 AI 用常識猜的（「飯店應該要訂位吧」）→ 再問原文有沒有寫
  const doubt = (Object.keys(FIELD) as Field[]).filter((k) => req[k] && !rule[k]);
  if (doubt.length) {
    const b = await ai.decide(info, Object.fromEntries(doubt.map((k) => [k, { type: "noul" as const, instructions: `上面的文字裡，有明確寫到「${FIELD[k]}」嗎？只看上面寫的字，不要用常識推測；沒寫就是沒有。` }])));
    if (!b) return null;
    for (const k of doubt) if ((b[k]?.noul ?? 1) < 0.5) req[k] = false;
  }
  return req;
}

export async function judgeReqs(ai: GeminiSession, offers: Offer[], timeLeft: () => number, onEach: () => Promise<void>, max = Infinity): Promise<number> {
  let changed = 0;
  let asked = 0; // 一輪最多問幾個：改版重判時不要擠掉其他步驟
  for (const o of offers) {
    if (timeLeft() < 60_000 || asked >= max) break;
    if ((o.reqV ?? 0) >= REQ_V) continue;
    if (!o.conditions.length && !o.advance?.length) {
      o.reqV = REQ_V; // 條件沒寫：看不出來，不判斷（不算零門檻）
      continue;
    }
    asked++;
    const req = await judgeReq(ai, o);
    if (!req) break; // 判斷服務暫時不能用，下次再做
    if (JSON.stringify(req) !== JSON.stringify(o.req)) {
      o.req = req;
      changed++;
    }
    o.reqV = REQ_V;
    await onEach();
  }
  return changed;
}

/* ───────── 重複品牌 ───────── */

const bag = (s: string) => [...s].sort().join("");
/** 規則：兩筆看起來像不像同一家（只是「值得問」，不是結論） */
export function looksSame(a: Offer, b: Offer): boolean {
  const ka = nameKey(a.brand);
  const kb = nameKey(b.brand);
  if (ka === kb || (ka.length >= 6 && bag(ka) === bag(kb))) return true;
  // 一個字的品牌（聚 ↔ 聚日式鍋物）：同集團、同類別才問
  const [s, l] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  if (s.length === 1) return l.startsWith(s) && a.category === b.category && Boolean(a.group) && a.group === b.group;
  const ma = matcherOf(a);
  const mb = matcherOf(b);
  if (!ma || !mb) return false;
  const na = [...ma.names, ...ma.bare].filter((x) => x.length >= 3);
  const nb = [...mb.names, ...mb.bare].filter((x) => x.length >= 3);
  if (na.some((x) => nb.includes(x))) return true;
  // 「聯上大飯店 帕里巴黎自助餐廳」↔「帕里巴黎自助餐」
  if (na.some((x) => x.length >= 4 && kb.includes(x)) || nb.some((x) => x.length >= 4 && ka.includes(x))) return true;
  // 飯店：同縣市、同核心名稱
  return Boolean(ma.hotel && mb.hotel && ma.city === mb.city && ma.hotel.core === mb.hotel.core);
}

export type DupState = Record<string, { at: string; p: number; merged?: boolean }>;
const pairKey = (a: Offer, b: Offer) => [a.slug, b.slug].sort().join("|");

const brief = (o: Offer) => [`名稱：${o.brand}`, o.group && `集團：${o.group}`, o.aliases?.length && `其他寫法：${o.aliases.join("、")}`, o.website && `官網：${o.website}`, `優惠：${o.perks.map((p) => p.text).join("；")}`, o.conditions.length && `條件：${o.conditions.slice(0, 4).join("；")}`].filter(Boolean).join("\n");

/** 兩筆留哪一筆：官方查證 > 比較新 > 來源多 */
const better = (a: Offer, b: Offer) => (a.verifiedAt ?? "").localeCompare(b.verifiedAt ?? "") || a.lastSeen.localeCompare(b.lastSeen) || a.sources.length - b.sources.length;

/** 把 drop 併進 keep（優惠內容以 keep 為準；來源、別名、舊網址都留著） */
export function absorb(keep: Offer, drop: Offer) {
  const uniq = <T,>(l: T[]) => [...new Set(l)];
  const aliases = uniq([...(keep.aliases ?? []), drop.brand, ...(drop.aliases ?? [])]).filter((x) => x !== keep.brand);
  if (aliases.length) keep.aliases = aliases;
  const urls = new Set(keep.sources.map((s) => s.url));
  keep.sources = [...keep.sources, ...drop.sources.filter((s) => !urls.has(s.url))].sort(bySourceDate).slice(0, 20);
  if (drop.lastSeen > keep.lastSeen) keep.lastSeen = drop.lastSeen;
  if (drop.createdAt && (!keep.createdAt || drop.createdAt < keep.createdAt)) keep.createdAt = drop.createdAt;
  const cities = uniq([...(keep.cities ?? []), ...(drop.cities ?? [])]);
  if (cities.length) keep.cities = cities;
  keep.website ??= drop.website;
  keep.group ??= drop.group;
  keep.join ??= drop.join;
  if (drop.tips?.length) keep.tips = [...(keep.tips ?? []), ...drop.tips].slice(0, 3);
  keep.oldSlugs = uniq([...(keep.oldSlugs ?? []), drop.slug, ...(drop.oldSlugs ?? [])]).filter((s) => s !== keep.slug);
  for (const k of ["website", "group", "join"] as const) if (keep[k] === undefined) delete keep[k];
  delete keep.osmAt; // 名字多了別的寫法，分店重查一次
}

/** 其他用 slug 記的資料一起搬（分店、官網狀態、優惠歷史、手搖與連鎖清單的對照） */
export type SlugRefs = { branches: Record<string, Branch[]>; official: OfficialState; perkHist: Record<string, unknown>; links: { slug?: string }[] };
export function moveRefs(from: string, to: string, r: SlugRefs) {
  const moved = (r.branches[from] ?? []).map((b) => ({ ...b, slug: to }));
  if (moved.length) {
    const have = new Set((r.branches[to] ?? []).map((b) => nameKey(b.address)));
    r.branches[to] = mergeTwins([...(r.branches[to] ?? []), ...moved.filter((b) => !have.has(nameKey(b.address)))]).list;
  }
  delete r.branches[from];
  r.official[to] ??= r.official[from] ?? {};
  delete r.official[from];
  if (!r.perkHist[to] && r.perkHist[from]) r.perkHist[to] = r.perkHist[from];
  delete r.perkHist[from];
  for (const x of r.links) if (x.slug === from) x.slug = to;
}

/** ② 找出並合併重複品牌；每一對只問一次（資料變了也不重問，避免來回）。一輪最多合併 5 對 */
export async function mergeDuplicates(ai: GeminiSession, offers: Offer[], state: DupState, refs: SlugRefs, today: string, timeLeft: () => number): Promise<{ merged: { keep: Offer; drop: Offer }[]; asked: number }> {
  const merged: { keep: Offer; drop: Offer }[] = [];
  let asked = 0;
  for (let i = 0; i < offers.length; i++)
    for (let j = i + 1; j < offers.length; j++) {
      if (merged.length >= 5 || timeLeft() < 60_000) return { merged, asked };
      const [a, b] = [offers[i], offers[j]];
      const key = pairKey(a, b);
      if (state[key] || !looksSame(a, b)) continue;
      const p = await ai.yes(`【甲】\n${brief(a)}\n\n【乙】\n${brief(b)}`, "甲和乙是同一家餐廳／店／連鎖品牌，只是名稱寫法不同嗎？同集團的不同品牌、名字相近但不同的店、飯店和飯店裡的某一間餐廳，都不算同一家。");
      if (p === null) return { merged, asked };
      asked++;
      state[key] = { at: today, p: Math.round(p * 100) / 100 };
      if (p < 0.85) continue;
      const [keep, drop] = better(a, b) >= 0 ? [a, b] : [b, a];
      absorb(keep, drop);
      moveRefs(drop.slug, keep.slug, refs);
      offers.splice(offers.indexOf(drop), 1);
      state[key].merged = true;
      merged.push({ keep, drop });
      j = i; // 清單變了，這一筆重新比
      if (drop === a) {
        i--;
        break;
      }
    }
  return { merged, asked };
}
