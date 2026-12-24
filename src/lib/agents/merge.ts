import "server-only";
import { createHash } from "node:crypto";
import { monthsOver } from "../normalize";
import { birthMonths, bySourceDate, UNTIL_V, officialFresh, periodFromText, type Advance, type Diet, type Offer, type Party, type Perk, type Source } from "../offers";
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
  return [o.brand, ...o.brand.split(/[／/、]/), ...(o.aliases ?? [])].map(keyOf).filter((n) => n.length >= 2 || /^\p{Script=Han}$/u.test(n)); // 一個字的品牌（聚）只比「完全相同」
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

type Named = { brand: string; aliases?: string[]; perks?: { text: string }[]; conditions?: string[] };
/**
 * 「台北君悅酒店」和「台北君悅酒店凱菲屋」：飯店和它的餐廳各有各的優惠，不能互相覆蓋。
 * 例外：寫飯店名的那一筆，優惠內容就是在講這間餐廳（「聯上大飯店：帕里巴黎自助餐 6 折」）→ 是同一筆。
 */
function hotelPlace(a: string, x: Named, b: string, y: Named) {
  const [short, long, hotel] = a.length <= b.length ? [a, b, x] : [b, a, y];
  const rest = long.slice(short.length);
  if (!/(酒店|飯店)$/.test(short) || !/\p{Script=Han}{2,}/u.test(rest)) return false;
  return !keyOf([...(hotel.aliases ?? []), ...(hotel.perks ?? []).map((p) => p.text), ...(hotel.conditions ?? [])].join("")).includes(rest.slice(0, 3));
}

const hotelOf = (n: string) => n.match(/^(.{2,}?)大?(?:酒店|飯店)/)?.[1];
const PLAIN_ROOM = /自助餐廳?|吃到飽|百匯|全日|中?西?餐廳|咖啡廳?|大廳|酒吧|廚房/g;
/**
 * 「凱達大飯店百宴自助餐廳」＝「百宴自助餐廳」：飯店名＋已收錄的餐廳名。
 * 不同飯店常有同名餐廳：兩邊都寫了飯店名就要是同一家飯店；「自助餐廳」這種通稱不算名字。
 */
function hotelRoom(x: Named, y: Named) {
  const [a, b] = [names(x), names(y)];
  const [ha, hb] = [a, b].map((l) => l.map(hotelOf).filter((h) => h !== undefined));
  if (ha.length && hb.length && !ha.some((h) => hb.includes(h))) return false;
  const ends = (long: string[], short: string[]) => long.some((l) => short.some((s) => l.length > s.length && l.endsWith(s) && s.replace(PLAIN_ROOM, "").length >= 2 && /(?:酒店|飯店)$/.test(l.slice(0, -s.length))));
  return ends(a, b) || ends(b, a);
}

const grams = (s: string) => {
  const t = keyOf(s).replace(/\d+/g, "");
  return new Set([...t].slice(1).map((c, i) => t[i] + c));
};
/** 兩句話講的是不是同一件事（數字不同也算：低消 200 改成 300） */
function alike(a: string, b: string) {
  const [x, y] = [grams(a), grams(b)];
  if (!x.size || !y.size) return keyOf(a) === keyOf(b);
  return [...x].filter((g) => y.has(g)).length / Math.min(x.size, y.size) >= 0.5;
}
/**
 * 新文章寫得比較簡略時，舊的條件不要整個不見（少寫「低消 200 元」會害人白跑）：
 * 優惠內容還是同一個 → 新條件為主，舊條件裡新文章沒提到的留著；優惠已經換了 → 只用新的。
 */
export function keepConditions(oldPerks: Perk[], oldCond: string[], perks: Perk[], cond: string[]): string[] {
  if (!oldCond.length || !perks.some((p) => oldPerks.some((q) => alike(p.text, q.text)))) return cond;
  return [...cond, ...oldCond.filter((c) => !cond.some((n) => alike(n, c)))].slice(0, 8);
}

/**
 * 找同一個品牌：名稱／別名完全相同優先；其次「一個是另一個的開頭」（泰滾 ↔ 泰滾泰式火鍋、漢來海港 ↔ 漢來海港餐廳）。
 * 不用「包含」比對：千葉火鍋 不能吃掉 極千葉火鍋、新千葉火鍋。
 */
export function findSame(offers: Offer[], e: Named) {
  const keys = names(e);
  // 正式名稱一樣的優先：「粵亮廣式料理」要對到粵亮，不是把它寫成別名的那家飯店
  const own = keyOf(e.brand);
  const exact = (own && offers.find((o) => keyOf(o.brand) === own)) || offers.find((o) => names(o).some((n) => keys.includes(n)));
  if (exact) return exact;
  // 同樣的字只是順序不同（香格里拉台北遠東 ↔ 台北遠東香格里拉）：6 個字以上才比，短的容易撞名
  const bag = (n: string) => [...n].sort().join("");
  const bags = new Set(keys.filter((k) => k.length >= 6).map(bag));
  const same = offers.filter((o) => names(o).some((n) => n.length >= 6 && bags.has(bag(n))));
  if (same.length === 1) return same[0];
  const rooms = offers.filter((o) => hotelRoom(o, e));
  if (rooms.length === 1) return rooms[0];
  const prefix = offers.filter((o) => names(o).some((n) => keys.some((k) => Math.min(n.length, k.length) >= 2 && (n.startsWith(k) || k.startsWith(n)) && !hotelPlace(n, o, k, e))));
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

/**
 * 別名其實是另一家已經收錄的品牌（一篇文章講一個集團時，AI 會把旗下品牌都寫成別名）：拿掉，不然那一家的優惠會寫到這裡來。
 * own＝另外指定的獨立品牌名。
 */
export function dropBorrowedAliases(offers: Offer[], own: string[] = []): number {
  const taken = new Map<string, Offer | null>(own.map((n) => [keyOf(n), null]));
  for (const o of offers) taken.set(keyOf(o.brand), o);
  let n = 0;
  for (const o of offers) {
    const keep = o.aliases?.filter((a) => !taken.has(keyOf(a)) || taken.get(keyOf(a)) === o);
    if (!keep || keep.length === o.aliases!.length) continue;
    n += o.aliases!.length - keep.length;
    if (keep.length) o.aliases = keep;
    else delete o.aliases;
  }
  return n;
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
        untilV: UNTIL_V, // 收進來之前複審過了
      });
      changes.push({ at: today, type: "new", slug, brand: e.brand, url: source.url });
      continue;
    }

    const known = hit.sources.some((s) => s.url === source.url);
    if (!known) hit.sources = [source, ...hit.sources].sort(bySourceDate).slice(0, 20);
    if (!source.undated && source.date > hit.lastSeen) hit.lastSeen = source.date;
    hit.aliases = [...new Set([...(hit.aliases ?? []), ...e.aliases.filter((a) => keyOf(a) !== keyOf(hit.brand) && !offers.some((o) => o !== hit && keyOf(o.brand) === keyOf(a)))])];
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

    const newest = hit.sources.filter((s) => s.url !== source.url && !s.undated).reduce((d, s) => (s.date > d ? s.date : d), "");
    const officialLocked = officialFresh(hit, new Date(today)) && source.type !== "official";
    // 日期不明的文章：已經有寫日期的來源就不能蓋掉它
    if (!official && hit.verifiedAt && !officialLocked && source.date > hit.verifiedAt) hit.verifiedAt = null; // 太久以前的查證，改以新的報導為準
    // 限時活動和平常的優惠是兩回事：已經結束的活動不能蓋掉還有效的；還在辦的先蓋上，平常的記在 base，結束後換回來
    const other = !official && !hit.rewrite && !content.perks.some((p) => hit.perks.some((q) => alike(p.text, q.text)));
    const over = other && isOver(content, source.date, today) && !isOver(hit, hit.lastSeen, today);
    if (!officialLocked && !over && (hit.rewrite || (source.undated ? !newest : source.date >= newest))) {
      const from = hit.sources.find((s) => s.url !== source.url && !s.undated);
      if (!isLimited(content)) delete hit.base;
      // 「到 12/31」多半是整年度的方案、不是臨時活動：結束後換回更早的版本反而可能是錯的，不記
      else if (other && !hit.base && !isLimited(hit) && from && !/-12-3[01]$/.test(content.validUntil ?? "")) {
        const { tags, perks, conditions, advance, details } = hit;
        hit.base = { tags, perks, conditions, advance, ...(details && { details }), source: from };
      }
      const before = JSON.stringify(hit.perks);
      const beforeCond = JSON.stringify(hit.conditions);
      // 新文章沒提到的「提前時間規則」保留（例如每月 20 日發券），類別維持原本的
      const kinds = new Set(content.advance.map((a) => a.kind));
      const advance = [...content.advance, ...(hit.advance ?? []).filter((a) => !kinds.has(a.kind))];
      // 細節：新的優先，舊的沒被提到的保留
      const keys = new Set((content.details ?? []).map((d) => d.k));
      const details = [...(content.details ?? []), ...(hit.details ?? []).filter((d) => !keys.has(d.k))].slice(0, 15);
      // 官網查證的以官網為準；媒體文章才需要留舊條件
      const conditions = official || hit.rewrite ? content.conditions : keepConditions(hit.perks, hit.conditions, content.perks, content.conditions);
      Object.assign(hit, { ...content, conditions, category: hit.category, advance, ...(details.length && { details }) }, { party: toParty(e, hit.party) });
      // 新內容沒寫期限 → 舊期限不適用；有新來源提到就不再算過期
      if (!content.validUntil) delete hit.validUntil;
      hit.untilV = UNTIL_V;
      delete hit.expired;
      delete hit.rewrite;
      // 條件可能變了：門檻重新判斷；有新來源提到 → 網友「好像沒有了」的回報不再適用
      if (JSON.stringify(hit.conditions) !== beforeCond || JSON.stringify(hit.perks) !== before) delete hit.reqV;
      delete hit.doubtAt;
      if (!hit.group && e.group) hit.group = e.group;
      changes.push({ at: today, type: "update", slug: hit.slug, brand: hit.brand, url: source.url, note: before === JSON.stringify(hit.perks) ? "內容相同" : "優惠內容更新" });
    } else if (officialLocked && hit.validUntil && content.validUntil && content.validUntil > hit.validUntil && content.validUntil > (hit.next?.validUntil ?? "") && source.date >= hit.verifiedAt!.slice(0, 7)) {
      // 官方寫的這一檔有截止日，媒體報了更晚的下一檔：先記著，到期那天換上（不蓋掉還在進行的官方內容）
      const { tags, perks, conditions, advance, details, validUntil } = content;
      hit.next = { tags, perks, conditions, advance, ...(details && { details }), validUntil, source };
      changes.push({ at: today, type: "source", slug: hit.slug, brand: hit.brand, url: source.url, note: `記下下一檔（到 ${validUntil}）` });
    } else if (!known) {
      changes.push({ at: today, type: "source", slug: hit.slug, brand: hit.brand, url: source.url, note: over ? "活動已經結束，平常的優惠不動" : officialLocked ? "已官方查證，只加來源" : source.undated ? "文章沒寫日期，只加來源" : "較舊的文章，只加來源" });
    }
  }
  return changes;
}

type Content = Pick<Offer, "perks" | "conditions" | "validUntil">;
/** 有期限、或只限某幾月生日的＝限時活動 */
const isLimited = (c: Content) => Boolean(c.validUntil) || birthMonths(c).length > 0;
const isOver = (c: Content, seen: string, today: string) => Boolean(c.validUntil && c.validUntil < today) || monthsOver(birthMonths(c), seen, today);

/** 限時活動結束了：換回平常的優惠（一年內有人提過的才換；日期照原本那篇，不會看起來像新的） */
export function restoreBase(offers: Offer[], today: string): Offer[] {
  const out: Offer[] = [];
  for (const o of offers) {
    if (!o.base || !isOver(o, o.lastSeen, today)) continue;
    const { source, details, ...content } = o.base;
    delete o.base;
    if ((Date.parse(today) - Date.parse(source.date)) / 86400_000 > 365) continue;
    Object.assign(o, content, { lastSeen: source.date, verifiedAt: null });
    if (details) o.details = details;
    else delete o.details;
    for (const k of ["validUntil", "expired", "reqV", "req"] as const) delete o[k];
    out.push(o);
  }
  return out;
}

/** 這一檔到期了：有記下一檔就換上（變回「還沒對照官網」，官網 agent 會優先去查）；官方已經更新成更晚的就不用了 */
export function applyNext(offers: Offer[], today: string): Offer[] {
  const out: Offer[] = [];
  for (const o of offers) {
    const n = o.next;
    if (!n || (o.validUntil && o.validUntil >= today && o.validUntil < n.validUntil)) continue;
    delete o.next;
    if (!o.validUntil || o.validUntil >= n.validUntil || n.validUntil < today) continue;
    const { source, details, ...content } = n;
    const keys = new Set((details ?? []).map((d) => d.k));
    Object.assign(o, content, { details: [...(details ?? []), ...(o.details ?? []).filter((d) => !keys.has(d.k))].slice(0, 15), verifiedAt: null });
    if (source.date > o.lastSeen) o.lastSeen = source.date;
    delete o.expired;
    delete o.reqV;
    out.push(o);
  }
  return out;
}

const GIFT_WORD = /折|半價|送|贈|免費|招待|抵用|兌換|點數/;
/**
 * 漏網複查：文章裡明明在寫某個已收錄品牌的優惠，AI 卻沒列出來（一篇列 50 家時會漏）。
 * 品牌名後面 200 字內要有優惠字眼；一長串品牌名（「旗下有 A、B、C」）不算。
 */
export function missedBrands(offers: Offer[], found: { brand: string; aliases?: string[] }[], text: string): string[] {
  const got = new Set(found.flatMap(names));
  const flat = normalize(text);
  const all = offers.map((o) => ({ o, n: [o.brand, ...o.brand.split(/[／/、]/)].map((x) => normalize(x)).filter((x) => x.replace(/[^\p{L}\p{N}]/gu, "").length >= 3) }));
  const every = [...new Set(all.flatMap((x) => x.n))];
  const out: string[] = [];
  for (const { o, n } of all) {
    if (!n.length || names(o).some((k) => got.has(k)) || findSame([o], { brand: "", aliases: [...got] })) continue;
    const hit = n.some((name) => {
      for (let i = flat.indexOf(name); i >= 0; i = flat.indexOf(name, i + name.length)) {
        const after = flat.slice(i + name.length, i + name.length + 200);
        const next = Math.min(...every.filter((x) => !name.includes(x) && !x.includes(name)).map((x) => after.indexOf(x)).filter((x) => x >= 0), 200);
        if (next > 15 && GIFT_WORD.test(after.slice(0, next))) return true;
      }
      return false;
    });
    if (hit) out.push(o.brand);
  }
  return out;
}
