import "server-only";
import { createHash } from "node:crypto";
import { periodFromText, type Advance, type Diet, type Offer, type Party, type Perk, type Source } from "../offers";
import type { Extracted } from "./extract";
import { normalize } from "./guard";

/**
 * 合併 agent：把查核過的資料併進資料庫。
 * - 同一品牌（名稱、別名、網址代稱任一相同）只留一筆，來源越積越多
 * - 文章比現有資料新才更新內容；官方查證過的資料，媒體來源只加進來源清單、不覆蓋內容
 * - 每次變動留一筆紀錄（history）
 */

export type Change = { at: string; type: "new" | "update" | "source"; slug: string; brand: string; url: string; note?: string };

const keyOf = (s: string) => normalize(s).replace(/[^\p{L}\p{N}]/gu, "");

function names(o: { brand: string; aliases?: string[] }) {
  return [o.brand, ...o.brand.split(/[／/、]/), ...(o.aliases ?? [])].map(keyOf).filter((n) => n.length >= 2);
}

function toAdvance(e: Extracted): Advance[] {
  return e.advance.flatMap((a): Advance[] =>
    a.kind === "beforeMonth" ? [{ what: a.what, kind: "beforeMonth" }] : a.kind === "prevMonthDay" && a.day >= 1 && a.day <= 28 ? [{ what: a.what, kind: "prevMonthDay", day: a.day }] : a.kind === "daysBefore" && a.days >= 1 && a.days <= 60 ? [{ what: a.what, kind: "daysBefore", days: a.days }] : [],
  );
}

function toParty(e: Extracted, old?: Party): Party | undefined {
  const p: Party = { ...old };
  if (e.minSpend) p.minSpend = e.minSpend;
  if (e.minPeople) p.minPeople = e.minPeople;
  if (e.maxPeople) p.maxPeople = e.maxPeople;
  if (e.serviceFee) p.serviceFee = e.serviceFee;
  if (e.room !== "unknown") p.room = e.room;
  if (e.roomMinSpend) p.roomMinSpend = e.roomMinSpend;
  if (e.roomPeople) p.roomPeople = e.roomPeople;
  return Object.keys(p).length ? p : undefined;
}

function slugFor(e: Extracted, taken: Set<string>) {
  let s = e.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  if (s.length < 2) s = `b-${createHash("sha1").update(e.brand).digest("hex").slice(0, 8)}`;
  let out = s;
  for (let i = 2; taken.has(out); i++) out = `${s}-${i}`;
  return out;
}

/**
 * 找同一個品牌：名稱／別名完全相同優先；其次「一個是另一個的開頭」（泰滾 ↔ 泰滾泰式火鍋、漢來海港 ↔ 漢來海港餐廳）。
 * 不用「包含」比對：千葉火鍋 不能吃掉 極千葉火鍋、新千葉火鍋。
 */
export function findSame(offers: Offer[], e: { brand: string; aliases?: string[] }) {
  const keys = names(e);
  const exact = offers.find((o) => names(o).some((n) => keys.includes(n)));
  if (exact) return exact;
  const prefix = offers.filter((o) => names(o).some((n) => keys.some((k) => Math.min(n.length, k.length) >= 2 && (n.startsWith(k) || k.startsWith(n)))));
  return prefix.length === 1 ? prefix[0] : undefined; // 有兩個以上候選就不猜，當新品牌
}

/** AI 沒寫天數、或寫「看不出來」時，用文字規則補上（例如「生日前後 3 天」） */
const DIET_RANK: Record<Diet, number> = { normal: 0, "veg-option": 1, veg: 2 };
const dietOf = (e: Extracted): Diet | undefined => (e.diet === "veg" || e.diet === "veg-option" ? e.diet : undefined);

export function fixPeriod(p: Perk, conditions: string[] = []): Perk {
  if (p.period !== "unknown" && !(p.period === "window" && !p.before && !p.after)) return p;
  const f = periodFromText(`${p.text} ${conditions.join(" ")}`);
  if (!f || (p.period === "window" && f.period !== "window")) return p;
  const { before, after, period } = f;
  return { text: p.text, period, ...(before && { before }), ...(after && { after }) };
}

export function mergeOffers(offers: Offer[], found: Extracted[], source: Source, today: string): Change[] {
  const changes: Change[] = [];
  const taken = new Set(offers.map((o) => o.slug));
  for (const e of found) {
    const hit = findSame(offers, e);
    const content = {
      category: e.category,
      tags: [...new Set(e.tags)],
      perks: e.perks.map((p) => fixPeriod({ period: p.period, text: p.text, ...(p.before && { before: p.before }), ...(p.after && { after: p.after }) }, e.conditions)),
      conditions: e.conditions,
      advance: toAdvance(e),
      ...(e.validUntil && { validUntil: e.validUntil }),
      ...(e.details?.length && { details: e.details }),
    };
    const official = source.type === "official";

    if (!hit) {
      const slug = slugFor(e, taken);
      taken.add(slug);
      offers.push({
        slug,
        brand: e.brand,
        ...(e.group && { group: e.group }),
        ...(e.aliases.length && { aliases: e.aliases }),
        ...content,
        party: toParty(e),
        sources: [source],
        lastSeen: source.date,
        verifiedAt: official ? today : null,
        createdAt: today,
        ...(e.website && { website: e.website }),
        ...(e.cities?.length && { cities: e.cities }),
        ...(dietOf(e) && { diet: dietOf(e) }),
        catV: 2,
      });
      changes.push({ at: today, type: "new", slug, brand: e.brand, url: source.url });
      continue;
    }

    const known = hit.sources.some((s) => s.url === source.url);
    if (!known) hit.sources = [source, ...hit.sources].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
    if (source.date > hit.lastSeen) hit.lastSeen = source.date;
    hit.aliases = [...new Set([...(hit.aliases ?? []), ...e.aliases.filter((a) => keyOf(a) !== keyOf(hit.brand))])];
    if (!hit.aliases.length) delete hit.aliases;
    if (!hit.website && e.website) hit.website = e.website;
    if (e.cities?.length) hit.cities = [...new Set([...(hit.cities ?? []), ...e.cities])];
    if (official) {
      hit.verifiedAt = today;
      delete hit.doubtAt;
    }
    // 素食：只往上標（一般 → 有素食選項 → 純素），不會因為某篇文章沒提到就拿掉
    const d = dietOf(e);
    if (d && DIET_RANK[d] > DIET_RANK[hit.diet ?? "normal"]) hit.diet = d;

    const newest = hit.sources.filter((s) => s.url !== source.url).reduce((d, s) => (s.date > d ? s.date : d), "");
    const officialLocked = Boolean(hit.verifiedAt) && source.type !== "official";
    if (!officialLocked && source.date >= newest) {
      const before = JSON.stringify(hit.perks);
      const beforeCond = JSON.stringify(hit.conditions);
      // 新文章沒提到的「提前時間規則」保留（例如每月 20 日發券），類別維持原本的
      const kinds = new Set(content.advance.map((a) => a.kind));
      const advance = [...content.advance, ...(hit.advance ?? []).filter((a) => !kinds.has(a.kind))];
      // 細節：新的優先，舊的沒被提到的保留
      const keys = new Set((content.details ?? []).map((d) => d.k));
      const details = [...(content.details ?? []), ...(hit.details ?? []).filter((d) => !keys.has(d.k))].slice(0, 15);
      Object.assign(hit, { ...content, category: hit.category, advance, ...(details.length && { details }) }, { party: toParty(e, hit.party) });
      // 新內容沒寫期限 → 舊期限不適用；有新來源提到就不再算過期
      if (!content.validUntil) delete hit.validUntil;
      delete hit.expired;
      // 條件可能變了：門檻重新判斷；有新來源提到 → 網友「好像沒有了」的回報不再適用
      if (JSON.stringify(hit.conditions) !== beforeCond) delete hit.reqV;
      delete hit.doubtAt;
      if (!hit.group && e.group) hit.group = e.group;
      changes.push({ at: today, type: "update", slug: hit.slug, brand: hit.brand, url: source.url, note: before === JSON.stringify(hit.perks) ? "內容相同" : "優惠內容更新" });
    } else if (!known) {
      changes.push({ at: today, type: "source", slug: hit.slug, brand: hit.brand, url: source.url, note: officialLocked ? "已官方查證，只加來源" : "較舊的文章，只加來源" });
    }
  }
  return changes;
}
