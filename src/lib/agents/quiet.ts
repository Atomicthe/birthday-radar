import "server-only";
import { hasFix } from "../article-check";
import type { Offer } from "../offers";
import { readJson, readMany, tryLock, unlock, writeMany } from "../store";
import { sendMail } from "./alert";
import { VERIFY_V, verifyArticle, type VerifyNote } from "./article-verify";
import { applyFindings, auditPage, AUDIT_V, emptyAudit, planAudit, recheckGuessed, trimAudit, type AuditState, type Finding } from "./audit";
import { emptyDrinks, type DrinkState } from "./drinks";
import { emptyFoodDeals, type FoodDealState } from "./food-deals";
import { GeminiSession } from "./gemini";
import type { MenuState } from "./menus";
import { pageBook, type PageGetter } from "./pages";
import type { Change } from "./merge";
import { recordPerkHistory, type PageRefresh, type PerkHistory, type SeenEntry } from "./run";
import { emptyArticles, ownFacts, type Article, type ArticleState } from "./writer";

/**
 * 安靜時段：每輪跑完、等下一個整點之前的空檔，把當天用不完的免費額度拿來對原文。
 * - 開始讀一次資料、結束寫一次；中間完全不碰資料庫（Neon 會自己休眠，不多花額度）。
 * - 先驗文章，再查優惠（沒寫期限的先）、壽星優惠、懶人包二次細讀。
 * - 最後重新讀最新資料再套用結論：查的這段時間有別的流程改過，也不會被蓋掉。
 */
const KEYS = ["offers", "drinks", "food-deals", "menus", "articles", "seen", "audit"] as const;
const WORKERS = 4;
const WRITE_UP = 90_000; // 留給最後套用和存檔
type Checked = { slug: string; at: string; article: Article; check: VerifyNote };
export type QuietLog = { at: string; ms: number; text: string; notes: string[]; ai: number; decisions: number; pages: number; left: number };

const parse = <T>(m: Map<string, string>, key: string, empty: T): T => ({ ...empty, ...(JSON.parse(m.get(key) ?? "null") as T | null) });
const load = async () => {
  const m = await readMany([...KEYS, "history", "perk-history"]);
  return {
    raw: m,
    offers: JSON.parse(m.get("offers") ?? "[]") as Offer[],
    drinks: parse<DrinkState>(m, "drinks", emptyDrinks()),
    food: parse<FoodDealState>(m, "food-deals", emptyFoodDeals()),
    menus: parse<MenuState>(m, "menus", {}),
    articles: parse<ArticleState>(m, "articles", emptyArticles()),
    seen: parse<Record<string, SeenEntry>>(m, "seen", {}),
    audit: parse<AuditState>(m, "audit", emptyAudit()),
    history: JSON.parse(m.get("history") ?? "[]") as Change[],
    perks: parse<PerkHistory>(m, "perk-history", {}),
  };
};

/** 還沒驗證過的文章：等著發的先，再來是最近 45 天的；人工整篇改寫過的不用 */
export const toVerify = (list: Article[], today: string) =>
  list
    .filter((a) => (a.check?.v ?? 0) < VERIFY_V && (a.check?.tries ?? 0) < 3 && a.check?.at !== today && !hasFix(a.slug) && Date.parse(today) - Date.parse(a.date) <= 45 * 86400_000)
    .sort((a, b) => Number(Boolean(b.hold)) - Number(Boolean(a.hold)) || b.date.localeCompare(a.date));

/** 把驗證結果放回文章清單（純規則）。已經發出去的，要連續兩次沒過才下架 */
export function applyChecks(state: ArticleState, list: Checked[]): { changed: string[]; pulled: Article[]; notes: string[] } {
  const changed: string[] = [];
  const pulled: Article[] = [];
  const notes: string[] = [];
  for (const c of list) {
    const i = state.list.findIndex((a) => a.slug === c.slug && a.at === c.at);
    if (i < 0) continue;
    const old = state.list[i];
    const tries = (old.check?.tries ?? 0) + 1;
    const name = `「${old.title.slice(0, 18)}…」`;
    if (c.check.state === "hold") {
      const waiting = Boolean(old.hold);
      if (!waiting && tries < 2) {
        state.list[i] = { ...old, check: { ...c.check, v: 0, tries } };
        notes.push(`文章${name}有疑問，明天再驗一次：${c.check.notes[0]}`);
        continue;
      }
      state.list.splice(i, 1);
      state.held = { ...state.held, [old.topic]: { n: (state.held?.[old.topic]?.n ?? 0) + 1, at: c.check.at, title: old.title, why: c.check.notes } };
      notes.push(`文章${name}驗證沒過，${waiting ? "不發" : "下架"}：${c.check.notes.slice(0, 2).join("；")}`);
      if (!waiting) {
        pulled.push(old);
        changed.push(old.slug);
      }
      continue;
    }
    // 原文都打不開：先不下結論，最多試三次；等著發的就照原本的發（寫的時候原文是讀得到的）
    const check = c.check.state === "nosource" ? { ...c.check, v: tries >= 3 ? VERIFY_V : 0, tries } : c.check;
    const { hold: _h, ...base } = c.check.state === "fixed" ? { ...old, ...c.article } : old;
    void _h;
    state.list[i] = { ...base, check };
    if (old.hold || c.check.state === "fixed") changed.push(old.slug);
    if (c.check.state !== "nosource") notes.push(`文章${name}驗證${c.check.state === "pass" ? `通過（${c.check.ok} 個優惠都對）` : `改了 ${c.check.notes.length} 處：${c.check.notes.slice(0, 2).join("；")}`}`);
  }
  return { changed, pulled, notes };
}

export async function quietWork({ timeBudgetMs, onSaved, get, maxPages = 400 }: { timeBudgetMs: number; onSaved?: (r: PageRefresh) => Promise<void>; get?: PageGetter; maxPages?: number }): Promise<QuietLog> {
  const began = Date.now();
  const timeLeft = () => timeBudgetMs - (Date.now() - began);
  const today = new Date(began + 8 * 3600_000).toISOString().slice(0, 10);
  const log: QuietLog = { at: new Date(began).toISOString(), ms: 0, text: "", notes: [], ai: 0, decisions: 0, pages: 0, left: 0 };
  if (timeBudgetMs < 4 * 60_000) return { ...log, text: "時間太短，略過" };
  const d = await load();
  const ai = await new GeminiSession().init();
  ai.deadline = began + timeBudgetMs - WRITE_UP + 20_000;
  const dec0 = ai.today.decisions ?? 0;
  const page = get ?? pageBook(today);
  const go = () => timeLeft() > WRITE_UP + 45_000 && ai.pacedLeft() > 0;

  const checked: Checked[] = [];
  for (const a of toVerify(d.articles.list, today).slice(0, 6)) {
    if (timeLeft() < WRITE_UP + 60_000 || ai.remaining() <= 0) break; // 文章一定要驗，不受每輪份量限制
    const pages = (await Promise.all(a.sources.map((s) => page(s.url)))).filter((p) => p !== null);
    const r = await verifyArticle(ai, a, pages, ownFacts(a, d), today, a.sources.length - pages.length);
    checked.push({ slug: a.slug, at: a.at, ...r });
  }

  const audit = d.audit.v === AUDIT_V ? d.audit : emptyAudit();
  recheckGuessed(audit, [...d.drinks.deals, ...d.food.deals]);
  const queue = planAudit({ ...d, audit }, today);
  log.left = queue.length;
  const found: Finding[] = [];
  const busy = new Set<string>();
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      while (queue.length && go() && found.length < maxPages && ai.decisionsLeft() > 0) {
        const i = queue.findIndex((w) => !busy.has(w.site));
        if (i < 0) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        const [w] = queue.splice(i, 1);
        busy.add(w.site);
        try {
          found.push(await auditPage(ai, w, page, d.offers, today));
        } catch (e) {
          log.notes.push(`巡查 ${w.site} 出錯：${(e as Error).message.slice(0, 60)}`);
        } finally {
          busy.delete(w.site);
        }
      }
    }),
  );
  log.pages = found.filter((f) => !f.dead).length;
  log.ai = ai.calls;
  log.decisions = (ai.today.decisions ?? 0) - dec0;
  log.left = queue.length;

  // 套用：重新讀最新資料、鎖住、一次寫回
  if (checked.length || found.length) {
    let ok = false;
    for (let n = 0; n < 4 && !ok; n++) {
      ok = await tryLock("daily", 180);
      if (!ok) await new Promise((r) => setTimeout(r, 15_000));
    }
    if (!ok) return { ...log, ms: Date.now() - began, text: "別的流程正在跑，這次的結論不套用（下一輪重查）" };
    try {
      const n = await load();
      if (n.audit.v !== AUDIT_V) n.audit = emptyAudit();
      recheckGuessed(n.audit, [...n.drinks.deals, ...n.food.deals]);
      const minOffers = Math.floor(n.offers.length * 0.9);
      const a = applyChecks(n.articles, checked);
      const r = applyFindings(n, found, today);
      if (n.offers.length < minOffers) throw new Error("品牌數不正常，不存");
      trimAudit(n.audit, [...n.drinks.deals, ...n.food.deals], n.offers, today);
      log.notes.push(...a.notes, ...r.notes);
      log.text = `驗證文章 ${checked.length} 篇；對照原文 ${log.pages} 頁、${r.counts.checked} 則優惠：改 ${r.counts.fixed}、拿掉 ${r.counts.removed}、補漏 ${r.counts.added}；AI ${log.ai} 次＋判斷 ${log.decisions} 次；還有 ${log.left} 頁要查`;
      n.audit.done = [{ at: log.at, text: log.text }, ...(n.audit.done ?? [])].slice(0, 20);
      for (const slug of recordPerkHistory(n.perks, n.offers, today)) r.slugs.add(slug);
      for (const slug of r.fresh) {
        const o = n.offers.find((x) => x.slug === slug);
        if (o) n.history.unshift({ at: today, type: "new", slug, brand: o.brand, url: o.sources[0]?.url ?? "", note: "二次細讀補到" });
      }
      const now: [string, unknown][] = [["offers", n.offers], ["drinks", n.drinks], ["food-deals", n.food], ["articles", n.articles], ["audit", n.audit], ["history", n.history.slice(0, 2000)], ["perk-history", n.perks]];
      await writeMany(now.map(([key, v]) => ({ key, text: JSON.stringify(v) })).filter((x) => n.raw.get(x.key) !== x.text));
      if (r.slugs.size || r.lists || a.changed.length) await onSaved?.({ slugs: [...r.slugs], lists: r.lists, articles: a.changed }).catch((e: Error) => log.notes.push(`頁面更新失敗：${e.message.slice(0, 60)}`));
      for (const x of a.pulled) await sendMail("壽星雷達：有一篇文章下架了", `「${x.title}」（${x.date}）回原文對了兩次都對不上，已經自動下架。\n\n${n.articles.held?.[x.topic]?.why.map((w) => `・${w}`).join("\n")}\n\n後台「文章」那一欄看得到。`);
    } finally {
      await unlock("daily").catch(() => {});
    }
  } else log.text = ai.pacedLeft() > 0 ? "沒有要查的" : "這個小時的額度份量用完了";
  await ai.save();
  log.ms = Date.now() - began;
  const past = (await readJson<QuietLog[]>("quiet").catch(() => null)) ?? [];
  await writeMany([{ key: "quiet", text: JSON.stringify([{ ...log, notes: log.notes.slice(0, 40) }, ...past].slice(0, 30)) }]);
  return log;
}
