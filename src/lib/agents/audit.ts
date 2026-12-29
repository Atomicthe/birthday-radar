import "server-only";
import { overlap } from "../article-check";
import type { Deal } from "../deals";
import type { Offer, Source } from "../offers";
import { sameDealText } from "../drink-rules";
import { extractDeals, guessUntil, keyOf, mergeDeals, type DealItem, type DrinkState } from "./drinks";
import { isOneDay } from "./deal-sense";
import { checkClaims, type Claim, type Proof } from "./evidence";
import { extractOffers, type Extracted } from "./extract";
import { checkDeals, linkFood, mergeFoodDeals, splitDeals, type FoodDealState } from "./food-deals";
import type { GeminiSession } from "./gemini";
import { guardOffer } from "./guard";
import { findSame, mergeOffers } from "./merge";
import type { Page, PageGetter } from "./pages";
import { roster } from "./quota";
import { reviewOffers } from "./review";
import type { SeenEntry } from "./run";

/**
 * 對照巡查員：把已經收錄的優惠，一頁一頁拿回原文對（額度多出來的時候做，不佔讀新文章的時間）。
 * 一頁原文一次做完三件事：
 * ① 一般優惠：內容、期限對不對；「沒寫期限、先掛 10 天」的，看原文到底有沒有寫
 * ② 壽星優惠：每一項、期限、漏掉的使用限制
 * ③ 二次細讀：壽星懶人包一篇常寫五十家、超商優惠一篇常寫三十則，第一次讀會漏；換另一個模型再讀一次，只補還沒收錄的
 * 查的時候不碰資料庫：結論先記著，最後重新讀最新資料、一次套用（quiet.ts）。
 */
export const AUDIT_V = 1;
/** 查過的記號：deals＝優惠 id、offers＝「slug|網址」、second＝網址；值是查過的日期。flags＝要站長看的 */
export type AuditState = { v: number; deals: Record<string, string>; offers: Record<string, string>; second: Record<string, string>; flags: Record<string, { at: string; n: number; text: string }>; /** 重查可疑期限做過了（recheckGuessed） */ redo?: number; done?: { at: string; text: string }[] };
export const emptyAudit = (): AuditState => ({ v: AUDIT_V, deals: {}, offers: {}, second: {}, flags: {} });

export type Work = { url: string; day?: string; site: string; why: "guess" | "deal" | "offer" | "second"; deals: Deal[]; offers: Offer[]; /** 壽星懶人包要二次細讀 */ second: boolean; /** 一般優惠的報導要二次細讀 */ readAgain: boolean };
export type Finding = { url: string; page?: Page; deals: Map<string, Proof>; offers: Map<string, Map<number, Proof>>; extra: Extracted[]; /** 二次細讀找到的一般優惠 */ more: DealItem[]; /** 這一頁打不開：記下來，過幾天再試 */ dead?: true; secondDone?: boolean; work: Work };

const hostOf = (u: string) => (URL.canParse(u) ? new URL(u).hostname.replace(/^www\./, "") : u);
const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400_000;

/** 排工作：沒寫期限的優惠 → 其他優惠 → 壽星優惠（最近還有人提的先）→ 懶人包二次細讀（新的先） */
export function planAudit(s: { drinks: DrinkState; food: FoodDealState; offers: Offer[]; seen: Record<string, SeenEntry>; audit: AuditState }, today: string): Work[] {
  const pages = new Map<string, Work>();
  const at = (url: string, site: string, day: string | undefined, why: Work["why"]) => {
    const had = pages.get(url);
    if (had) return had;
    const w: Work = { url, site, day, why, deals: [], offers: [], second: false, readAgain: false };
    pages.set(url, w);
    return w;
  };
  const live = [...s.drinks.deals, ...s.food.deals].filter((d) => !d.sum && !s.audit.deals[d.id] && /^https?:/.test(d.src.url) && (d.until ?? today) >= today);
  for (const d of [...live].sort((a, b) => Number(Boolean(b.guess)) - Number(Boolean(a.guess)) || b.src.date.localeCompare(a.src.date))) {
    const w = at(d.src.url, d.src.site, d.src.date, d.guess ? "guess" : "deal");
    w.deals.push(d);
    w.readAgain ||= !s.audit.second[d.src.url];
  }
  // 內容來自最新的那一篇媒體報導；官網查證過的不用再拿媒體對
  for (const o of [...s.offers].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))) {
    const src = o.sources[0];
    if (!src || src.type === "official" || o.expired || (o.verifiedAt && days(today, o.verifiedAt) < 60)) continue;
    if (days(today, s.audit.offers[`${o.slug}|${src.url}`] ?? "2000-01-01") < 90) continue;
    at(src.url, src.site ?? hostOf(src.url), src.undated ? undefined : src.date, "offer").offers.push(o);
  }
  const media = new Map<string, Source>(s.offers.flatMap((o) => o.sources.filter((x) => x.type !== "official").map((x) => [x.url, x] as const)));
  for (const [url, x] of Object.entries(s.seen).sort((a, b) => b[1].at.localeCompare(a[1].at))) {
    // 第一次讀到兩家以上的才值得再讀一次；半年以上的舊文不補
    if (s.audit.second[url] || (x.offers ?? 0) < 2 || days(today, media.get(url)?.date ?? x.at) > 180) continue;
    at(url, media.get(url)?.site ?? hostOf(url), media.get(url)?.date, "second").second = true;
  }
  const rank = { guess: 0, deal: 1, offer: 2, second: 3 };
  return [...pages.values()].sort((a, b) => rank[a.why] - rank[b.why]);
}

const dealClaim = (d: Deal): Claim => ({ id: d.id, brand: d.brand, text: d.text, ...(d.until && !d.guess && { until: d.until }), ...(d.conditions && { conditions: d.conditions }) });
const offerClaims = (o: Offer): Claim[] =>
  o.perks.map((p, i) => ({ id: `${o.slug}#${i}`, brand: o.brand, text: `壽星優惠：${p.text}`, ...(o.validUntil && { until: o.validUntil }), conditions: [...o.conditions, ...(o.details ?? []).map((d) => d.v)].join("、").slice(0, 200) }));

/** 查一頁 */
export async function auditPage(ai: GeminiSession, w: Work, get: PageGetter, offers: Offer[], today: string): Promise<Finding> {
  const out: Finding = { url: w.url, deals: new Map(), offers: new Map(), extra: [], more: [], work: w };
  const page = await get(w.url, w.day);
  if (!page) return { ...out, dead: true };
  out.page = page;
  const claims = [...w.deals.map(dealClaim), ...w.offers.flatMap(offerClaims)];
  if (claims.length) {
    const proofs = await checkClaims(ai, claims, page.text, page.day);
    for (const d of w.deals) if (proofs.has(d.id)) out.deals.set(d.id, proofs.get(d.id)!);
    for (const o of w.offers) out.offers.set(o.slug, new Map(o.perks.flatMap((_, i) => (proofs.has(`${o.slug}#${i}`) ? [[i, proofs.get(`${o.slug}#${i}`)!] as const] : []))));
    // 這一篇沒寫到的，可能是另外兩篇報導寫的：都沒有才算沒有
    for (const o of w.offers) {
      const mine = out.offers.get(o.slug)!;
      const lost = offerClaims(o).filter((_, i) => mine.get(i)?.found === false);
      for (const src of lost.length ? o.sources.slice(1).filter((x) => x.type !== "official").slice(0, 2) : []) {
        const left = lost.filter((c) => !mine.get(Number(c.id.split("#")[1]))!.found);
        const other = left.length ? await get(src.url, src.undated ? undefined : src.date) : null;
        if (!other) continue;
        for (const [id, p] of await checkClaims(ai, left, other.text, other.day)) if (p.found) mine.set(Number(id.split("#")[1]), { ...p, end: "unknown" });
      }
    }
  }
  // 第一次多半是最新的 Lite 讀的：這次避開它
  const again = { job: "second" as const, avoid: roster(ai.book, "lite").slice(0, 1) };
  if (w.deals.length && w.readAgain && !page.undated && ai.pacedLeft() > 0) {
    const r = await extractDeals(ai, { title: page.title, text: page.text, date: page.day }, again);
    if (r.data) {
      out.secondDone = true;
      out.more = (await checkDeals(ai, r.data.items, page.text, page.day, today)).kept;
    }
  }
  if (w.second && ai.pacedLeft() > 0) {
    const r = await extractOffers(ai, { title: page.title, text: page.text, date: page.undated ? "網頁沒寫" : page.day }, again);
    if (r.data) {
      out.secondDone = true;
      const fresh = r.data.taiwan ? r.data.offers.filter((e) => !findSame(offers, e)) : [];
      const ok = fresh.flatMap((e) => guardOffer(e, page.text, page.html).offer ?? []);
      out.extra = ok.length ? (await reviewOffers(ai, ok, page.text)).kept : [];
    }
  }
  return out;
}

/* ───────── 套用結論（純規則，套在最新的資料上） ───────── */

type Data = { drinks: DrinkState; food: FoodDealState; offers: Offer[]; audit: AuditState };
export type Applied = { slugs: Set<string>; lists: boolean; notes: string[]; fresh: string[]; counts: { checked: number; fixed: number; removed: number; added: number } };

export function applyFindings(d: Data, list: Finding[], today: string): Applied {
  const r: Applied = { slugs: new Set(), lists: false, notes: [], fresh: [], counts: { checked: 0, fixed: 0, removed: 0, added: 0 } };
  const say = (t: string) => r.notes.push(t);
  for (const f of list) {
    if (f.dead) {
      // 打不開：不改資料；優惠算查過，壽星優惠 90 天後再試
      for (const x of f.work.deals) d.audit.deals[x.id] = today;
      for (const o of f.work.offers) d.audit.offers[`${o.slug}|${f.url}`] = today;
      if (f.work.second) d.audit.second[f.url] = today;
      continue;
    }
    for (const [id, p] of f.deals) {
      for (const state of [d.drinks, d.food]) {
        const i = state.deals.findIndex((x) => x.id === id && x.src.url === f.url);
        if (i < 0) continue;
        r.counts.checked++;
        d.audit.deals[id] = today;
        const next = fixDeal(state.deals[i], p, today);
        if (next === state.deals[i]) continue;
        r.lists = true;
        const slug = state.brands[state.deals[i].key]?.slug;
        if (slug) r.slugs.add(slug);
        const name = `${state.deals[i].brand}「${state.deals[i].text.slice(0, 24)}」`;
        const twin = next && next.text !== state.deals[i].text && state.deals.some((x, k) => k !== i && x.key === next.key && x.text === next.text);
        if (!next || twin) {
          r.counts.removed++;
          say(`${name}${twin ? "跟另一則重複" : p.found ? "已經結束" : "原文沒有"}，拿掉`);
          state.deals.splice(i, 1);
        } else {
          r.counts.fixed++;
          if (next.text !== state.deals[i].text) say(`${name}照原文改成「${next.text}」`);
          if (next.until !== state.deals[i].until) say(`${name}期限改成 ${next.guess ? "沒寫期限" : next.until}`);
          state.deals[i] = next;
        }
      }
    }
    for (const [slug, proofs] of f.offers) {
      const o = d.offers.find((x) => x.slug === slug);
      // 查的時候內容又被新文章換掉了：結論不適用
      if (!o || o.sources[0]?.url !== f.url || !proofs.size) continue;
      r.counts.checked++;
      if (proofs.size === o.perks.length) d.audit.offers[`${slug}|${f.url}`] = today;
      if (fixOffer(o, proofs, d.audit, today, say)) {
        r.counts.fixed++;
        r.slugs.add(slug);
        r.lists = true;
      }
    }
    if (f.secondDone) d.audit.second[f.url] = today;
    if (f.more.length && f.page) addMissed(d, f, today, r, say);
    if (f.extra.length && f.page) {
      const p = f.page;
      const source: Source = { title: `${f.work.site}〈${p.title.slice(0, 40)}〉`, url: p.url, date: p.day, type: "media", site: hostOf(p.url), ...(p.undated && { undated: true as const }) };
      const add = f.extra.filter((e) => !findSame(d.offers, e));
      for (const c of mergeOffers(d.offers, add, source, today)) {
        if (c.type !== "new") continue;
        r.counts.added++;
        r.fresh.push(c.slug);
        r.slugs.add(c.slug);
        r.lists = true;
        say(`二次細讀補到新品牌：${c.brand}`);
      }
    }
  }
  return r;
}

/** 二次細讀找到的一般優惠：這個品牌已經有差不多的就不加（寧可少一則，不要重複兩則） */
function addMissed(d: Data, f: Finding, today: string, r: Applied, say: (t: string) => void) {
  const near = (a: string, b: string) => sameDealText(a, b) || overlap(a, b) >= 0.5 || overlap(b, a) >= 0.5;
  const had = [...d.drinks.deals, ...d.food.deals];
  const fresh = f.more.filter((e, i) => !had.some((x) => (x.brand === e.brand || keyOf(x.brand) === keyOf(e.brand)) && near(x.text, e.text)) && !f.more.slice(0, i).some((x) => x.brand === e.brand && near(x.text, e.text)));
  if (!fresh.length) return;
  const src = { title: f.page!.title, url: f.url, date: f.page!.day, site: f.work.site };
  const ids = new Set(had.map((x) => x.id));
  const { drinks, food } = splitDeals(fresh);
  mergeDeals(d.drinks, drinks, src, f.page!.text, today);
  for (const slug of linkFood(d.food, d.offers, mergeFoodDeals(d.food, food, src, today).keys)) r.slugs.add(slug);
  const added = [...d.drinks.deals, ...d.food.deals].filter((x) => !ids.has(x.id));
  for (const x of added) d.audit.deals[x.id] = today; // 剛剛才對過原文
  if (!added.length) return;
  r.counts.added += added.length;
  r.lists = true;
  say(`二次細讀補到優惠：${added.slice(0, 4).map((x) => `${x.brand}「${x.text.slice(0, 20)}」`).join("、")}${added.length > 4 ? `等 ${added.length} 則` : ""}`);
}

/** 期限剛好是「報導日＋10 天」、又沒標「沒寫期限」：多半是舊版系統自己掛的 */
const selfMade = (d: Deal) => !d.guess && !d.sum && d.until === guessUntil(d.src.date, d.from ?? "");
/** 可疑期限以前查過也再查一次（只做一輪）。讀進來、存回去之前都要做，記號才會一致 */
export function recheckGuessed(a: AuditState, deals: Deal[]): number {
  if ((a.redo ?? 0) >= 1) return 0;
  a.redo = 1;
  const list = deals.filter((d) => selfMade(d) && a.deals[d.id]);
  for (const d of list) delete a.deals[d.id];
  return list.length;
}

/** 一般優惠：undefined＝拿掉；原物件＝不用改 */
export function fixDeal(d: Deal, p: Proof, today: string): Deal | undefined {
  if (!p.found) {
    if (p.fix) return { ...d, text: p.fix };
    // 原文有很像的一句，只是細節對不起來：不確定就留著，不要冤枉
    return p.quote && overlap(d.text, p.quote) >= 0.6 ? d : undefined;
  }
  const real = p.limits.filter(isLimit).slice(0, 2);
  const limits = !d.conditions && real.length ? { conditions: real.join("；") } : {};
  if ((p.end === "differs" || p.end === "same") && p.until) {
    if (p.until < today) return undefined;
    if (p.until === d.until && !d.guess) return "conditions" in limits ? { ...d, ...limits } : d;
    const { guess: _g, ...rest } = d;
    void _g;
    return { ...rest, ...limits, until: p.until };
  }
  // 只有一天的活動，報導那天已經過了
  if (p.end === "none" && isOneDay(d, p.quote) && d.src.date < today) return undefined;
  // 我們寫了期限、原文其實沒寫：改成「沒寫期限」，照推算的日子下架。
  // 那天原文找得到時先不動（AI 可能漏看），除非那天根本就是系統自己加 10 天算的：剛好碰到別家的日期而已
  if (p.end === "none" && !d.guess && d.until && (!p.dated || selfMade(d))) {
    const until = guessUntil(d.src.date, d.from ?? "");
    return until < today ? undefined : { ...d, ...limits, until, guess: true };
  }
  return "conditions" in limits ? { ...d, ...limits } : d;
}

/** 壽星優惠：有改就回 true。整筆都對不上的不自動刪（可能是原文改版），標出來給站長看 */
export function fixOffer(o: Offer, proofs: Map<number, Proof>, audit: AuditState, today: string, say: (t: string) => void = () => {}): boolean {
  let changed = false;
  const all = [...proofs.values()];
  const bad = [...proofs].filter(([, p]) => !p.found).map(([i]) => i);
  if (bad.length === o.perks.length) {
    audit.flags[o.slug] = { at: today, n: (audit.flags[o.slug]?.n ?? 0) + 1, text: `${o.brand}：原文找不到「${o.perks[0]?.text}」` };
    return false;
  }
  delete audit.flags[o.slug];
  if (bad.length) {
    say(`${o.brand}：「${bad.map((i) => o.perks[i].text).join("；")}」原文沒有，拿掉`);
    o.perks = o.perks.filter((_, i) => !bad.includes(i));
    changed = true;
  }
  // 期限：每一項看到的都一樣才改
  const ends = [...new Set(all.filter((p) => p.found).map((p) => (p.end === "differs" ? p.until! : p.end)))];
  if (ends.length === 1 && o.validUntil) {
    if (ends[0] === "none") {
      say(`${o.brand}：原文沒寫到 ${o.validUntil}，期限拿掉`);
      delete o.validUntil;
      changed = true;
    } else if (/^\d{4}-/.test(ends[0]) && ends[0] !== o.validUntil) {
      say(`${o.brand}：期限 ${o.validUntil} → ${ends[0]}`);
      o.validUntil = ends[0];
      changed = true;
    }
  }
  // 漏掉的使用限制：原文照抄的短句，跟已經寫的不重複才補，一次最多兩條
  const had = [...o.conditions, ...(o.details ?? []).map((x) => x.v), ...o.perks.map((p) => p.text), ...(o.advance ?? []).map((x) => x.what)].join("；");
  const more = [...new Set(all.flatMap((p) => (p.found ? p.limits : [])))].filter((x) => isLimit(x) && overlap(x, had) < 0.5).slice(0, 2);
  if (more.length) {
    o.details = [...(o.details ?? []), ...more.map((v) => ({ k: "限制", v: v.replace(/[。，；]+$/, "") }))].slice(0, 14);
    say(`${o.brand}：補上限制「${more.join("、")}」`);
    changed = true;
  }
  return changed;
}
/** 看起來真的是使用限制，不是介紹文、價錢或檔期名稱（「超值五六日活動限時三天」「任2杯80元」） */
export const isLimit = (x: string) => x.length <= 30 && /限(?!時|定|量版)|需|須|不可|不適用|不得|不含|除外|出示|憑|加入.{0,14}(?:會員|LINE)/i.test(x) && !/\d\s*元|活動|期間|推出|開跑/.test(x);

/** 記號不要一直長大：已經下架的優惠、很久以前的都清掉 */
export function trimAudit(a: AuditState, deals: Deal[], offers: Offer[], today: string) {
  const ids = new Set(deals.map((d) => d.id));
  const slugs = new Set(offers.map((o) => o.slug));
  for (const k of Object.keys(a.deals)) if (!ids.has(k)) delete a.deals[k];
  for (const k of Object.keys(a.offers)) if (!slugs.has(k.slice(0, k.indexOf("|")))) delete a.offers[k];
  for (const k of Object.keys(a.flags)) if (!slugs.has(k)) delete a.flags[k];
  for (const [k, d] of Object.entries(a.second)) if (days(today, d) > 200) delete a.second[k];
}
