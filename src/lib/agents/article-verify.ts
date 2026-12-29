import "server-only";
import { hollow, overlap, thinHeads } from "../article-check";
import { endOf } from "../article-dates";
import { newsDays } from "../deal-dates";
import { splitEmoji } from "../share";
import { checkClaims, focus, nearMiss, type Claim, type Proof } from "./evidence";
import type { GeminiSession } from "./gemini";
import { CARD, dateInText } from "./guard";
import type { Page } from "./pages";
import type { Article, Block, Deal } from "./writer";

/**
 * 文章驗證員（第二道防線）：寫好的文章，每一張優惠卡、內文每一句寫到事實的話，都回新聞原文對一次。
 * 寫稿時的查核只比對「餵給 AI 的資料」；資料本身抄錯，它看不出來（2026-12-28 三篇文章的期限就這樣寫錯）。
 * - 原文沒寫結束日 → 日期拿掉；原文是別天 → 改成原文的；文章發出時已經結束、或原文根本沒寫 → 整張卡拿掉
 * - 標題、摘要寫到錯的日期、或把已經結束的寫成還在進行 → 用查證過的內容重寫
 * - 拿掉太多、或剩下的撐不起一篇 → 先不發，寄信給站長
 */
export const VERIFY_V = 2; // 2：標題、摘要也查「還在不在進行」（2026-12-29）
export type VerifyNote = { v: number; at: string; state: "pass" | "fixed" | "hold" | "nosource"; ok: number; notes: string[]; tries?: number };

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
type Slot = { claim: Claim; b: number; d: number; deal: Deal; /** 寫法是「1/6 起」「12/29 開賣」：是開始日，不是期限 */ start: boolean };

/** 每張優惠卡 → 一則要查的說法 */
export function cardClaims(a: Pick<Article, "layout" | "brands" | "date">): Slot[] {
  const out: Slot[] = [];
  const only = a.brands.length === 1 ? a.brands[0].name : "";
  let head = "";
  a.layout?.forEach((b, i) => {
    if (b.t === "h") head = splitEmoji(b.text).text;
    if (b.t !== "deals") return;
    b.deals.forEach((d, k) => {
      const brand = only || ([d.name, head].flatMap((s) => a.brands.find((x) => s.includes(x.name))?.name ?? [])[0] ?? d.name);
      const until = endOf(d.until, a.date);
      out.push({
        b: i,
        d: k,
        deal: d,
        start: Boolean(d.until) && !until,
        claim: { id: `${i}_${k}`, brand, text: d.name === brand ? d.offer : `${d.name}：${d.offer}`, ...(until && { until }), ...((d.tags.length || d.note) && { conditions: [...d.tags, d.note].filter(Boolean).join("、") }) },
      });
    });
  });
  return out;
}

/** 好幾頁都查過：有一頁說對就是對；日期不一樣時以比較新的報導為準；undefined＝還不能下結論 */
export function combine(list: { proof: Proof; day: string }[]): Proof | undefined {
  const found = list.filter((x) => x.proof.found).sort((x, y) => y.day.localeCompare(x.day));
  if (!found.length) return list[0]?.proof;
  return (found.find((x) => x.proof.end === "same") ?? found.find((x) => x.proof.end === "differs") ?? found.find((x) => x.proof.end === "unknown") ?? found[0]).proof;
}

type Verdict = { slot: Slot; act: "keep" | "drop" | "nodate" | "redate"; until?: string; why?: string; /** 原文要刷指定的卡，我們沒寫 */ card?: true };
export function judge(slot: Slot, p: Proof | undefined, date: string, /** 有幾頁原文打不開：沒看到不代表沒寫 */ missing = 0): Verdict {
  const c = slot.claim;
  if (!p || (missing && !p.found)) return { slot, act: "keep" };
  if (!p.found) return { slot, act: "drop", why: "原文沒有這個優惠" };
  const end = p.end === "same" ? c.until : p.end === "differs" ? p.until : undefined;
  if (end && end < date) return { slot, act: "drop", why: `${md(end)} 就結束了` };
  const card = p.limits.some((x) => CARD.test(x)) && !CARD.test(`${c.text}${c.conditions ?? ""}`) && { card: true as const };
  if (p.end === "differs" && !slot.start) return { ...card, slot, act: "redate", until: p.until, why: c.until ? `期限 ${md(c.until)} → ${md(p.until!)}` : `補上期限 ${md(p.until!)}` };
  if (p.end === "none" && c.until) return { ...card, slot, act: "nodate", why: `原文沒寫到 ${md(c.until)}` };
  return { ...card, slot, act: "keep" };
}

/** 句子裡的日期（12/28、1 月 5 日、2027/1/6） */
const DATE = /(?:\d{4}\s*[/年]\s*)?\d{1,2}\s*(?:\/|月)\s*\d{1,2}(?!\d)\s*日?/g;
const datesIn = (s: string, date: string) => (s.match(DATE) ?? []).flatMap((x) => endOf(x, date) ?? []);
/** 把一句話裡的錯日期換掉 */
const swap = (s: string, from: string, to: string, date: string) => s.replace(DATE, (x) => (endOf(x, date) === from ? md(to) + (/\s$/.test(x) ? " " : "") : x));

/** 這句話在講這張卡嗎 */
const about = (s: string, d: Deal) => overlap(splitEmoji(d.name).text, s) >= 0.6 || (overlap(d.offer, s) >= 0.7 && overlap(d.name, s) >= 0.3);

type Texts = Pick<Article, "title" | "desc" | "cover" | "sections" | "layout">;
/** 每一句看得到的文字過一次 f；回傳 null＝拿掉這句 */
function mapText(a: Texts, f: (s: string) => string | null): Pick<Article, "sections" | "layout"> {
  const all = (l: string[]) => l.flatMap((x) => f(x) ?? []);
  return {
    sections: a.sections.map((s) => ({ h: s.h, p: all(s.p), items: all(s.items) })).filter((s) => s.p.length || s.items.length),
    layout: a.layout?.flatMap((b): Block[] => {
      if (b.t === "h" || "deals" in b) return [b];
      if ("items" in b) {
        const items = all(b.items);
        return items.length ? [{ ...b, items }] : [];
      }
      const text = f(b.text);
      return text ? [{ ...b, text }] : [];
    }),
  };
}

/** 套用結論（純規則）。badHead＝標題、摘要、封面還留著錯的東西，要重寫 */
export function applyVerdicts(a: Article, verdicts: Verdict[], badDates: Set<string>, badText: Set<string>, badNotes: Set<string> = new Set()): { article: Article; notes: string[]; dropped: number; badHead: boolean } {
  const notes = verdicts.filter((v) => v.act !== "keep" || v.card).map((v) => `「${v.slot.deal.name} ${v.slot.deal.offer}」${[v.why, v.card && "補上要刷指定的卡"].filter(Boolean).join("，")}`);
  const gone = verdicts.filter((v) => v.act === "drop");
  const moved = verdicts.filter((v) => v.act === "redate" && v.slot.claim.until);
  const undated = verdicts.filter((v) => v.act === "nodate");
  const good = verdicts.filter((v) => v.act === "keep");
  /** 沒問題＝原句；日期換過＝新句；要拿掉＝null */
  const fix = (s: string): string | null => {
    if (badText.has(s)) return null;
    // 只在講被拿掉的那張卡（不是順便提到留下來的）
    if (gone.some((v) => about(s, v.slot.deal)) && !good.some((v) => about(s, v.slot.deal))) return null;
    let out = s;
    for (const v of moved) if (about(s, v.slot.deal) || !good.some((g) => g.slot.claim.until === v.slot.claim.until)) out = swap(out, v.slot.claim.until!, v.until!, a.date);
    const left = datesIn(out, a.date);
    if (left.some((d) => badDates.has(d))) return null;
    if (undated.some((v) => left.includes(v.slot.claim.until!) && (about(s, v.slot.deal) || !good.some((g) => g.slot.claim.until === v.slot.claim.until)))) return null;
    return out;
  };
  const byKey = new Map(verdicts.map((v) => [v.slot.claim.id, v]));
  const cut = mapText(a, fix);
  let layout = a.layout?.flatMap((b, i): Block[] => {
    if (b.t !== "deals") return [b];
    const deals = b.deals.flatMap((d, k): Deal[] => {
      const v = byKey.get(`${i}_${k}`);
      if (v?.act === "drop") return [];
      const tags = v?.card ? ["需指定聯名卡", ...d.tags].slice(0, 4) : d.tags;
      const note = badNotes.has(`${i}_${k}`) ? "" : v && v.act !== "keep" ? (fix(d.note) ?? "") : d.note;
      if (!v || v.act === "keep") return [{ ...d, tags, note }];
      return [{ ...d, tags, note, until: v.act === "nodate" ? "" : `到 ${md(v.until!)}` }];
    });
    return deals.length ? [{ ...b, deals }] : [];
  });
  layout &&= mapText({ ...a, layout }, fix).layout;
  // 底下已經空了的小標一起拿掉
  if (layout) {
    const empty = new Set(thinHeads(layout));
    const had = new Set(thinHeads(a.layout ?? []));
    let skip = false;
    layout = layout.filter((b) => {
      if (b.t === "h") skip = empty.has(b.text) && !had.has(b.text);
      return !skip;
    });
  }
  const headBad = (s: string) => fix(s) !== s;
  const badHead = [a.title, a.desc, a.cover.headline, a.cover.sub].some(headBad);
  const lost = gone.map((v) => v.slot.deal);
  const keepPhoto = (p?: { about?: string }) => !p?.about || !lost.some((d) => about(p.about!, d));
  const photos = a.photos?.filter(keepPhoto);
  const article: Article = { ...a, sections: cut.sections, ...(layout && { layout }), ...(photos && { photos }) };
  if (!keepPhoto(a.image)) {
    article.image = photos?.[0];
    if (article.image) article.photos = photos!.slice(1);
    else delete article.image;
  }
  return { article, notes, dropped: gone.length, badHead };
}

const HEAD_SCHEMA = { type: "OBJECT", properties: { title: { type: "STRING", description: "32 字以內" }, desc: { type: "STRING", description: "80 字以內" }, headline: { type: "STRING", description: "封面大字，14 字以內" }, sub: { type: "STRING", description: "封面副標，24 字以內" } }, required: ["title", "desc", "headline", "sub"] };
/** 用查證過的內容重寫標題、摘要、封面；寫出內容裡沒有的數字就不用 */
async function rewriteHead(ai: Pick<GeminiSession, "json">, a: Article): Promise<Article | undefined> {
  const body = JSON.stringify(a.layout?.length ? a.layout : a.sections);
  const r = await ai.json<{ title: string; desc: string; headline: string; sub: string }>(
    `下面是一篇美食優惠文章查證後的內容。原本的標題「${a.title}」和摘要「${a.desc}」有寫錯的日期或已經拿掉的優惠，請依照下面的內容重寫標題、摘要、封面大字和副標。只能用下面有的事實和數字；日期寫「12/28」；不要寫「今天」「明天」；不要提到查證或更正。\n\n${body.slice(0, 8000)}`,
    HEAD_SCHEMA,
    { job: "write" },
  );
  const d = r.data;
  if (!d?.title.trim() || !d.desc.trim()) return undefined;
  const ok = new Set((body + a.date).match(/\d+/g)?.map(Number));
  if (([d.title, d.desc, d.headline, d.sub].join(" ").match(/\d+/g) ?? []).some((n) => Number(n) > 10 && !ok.has(Number(n)))) return undefined;
  return { ...a, title: d.title.slice(0, 40), desc: d.desc.slice(0, 120), cover: { ...a.cover, headline: d.headline.slice(0, 30), sub: d.sub.slice(0, 40) } };
}

/** 句子（不是卡片）裡的日期：每個都要在原文找得到；dates＝找不到的，ask＝找得到、要再確認沒有張冠李戴的句子 */
function dateLines(a: Article, pages: Page[], /** 卡片已經對過原文的日期 */ known: Set<string>): { dates: Set<string>; ask: string[] } {
  const lines = [...new Set([a.title, a.desc, ...(a.layout ?? []).flatMap((b) => (b.t === "h" || "deals" in b ? [] : "items" in b ? b.items : [b.text])), ...a.sections.flatMap((s) => [...s.p, ...s.items])])];
  const dates = new Set<string>();
  const ask: string[] = [];
  const texts = pages.map((p) => newsDays(p.text, p.day));
  for (const s of lines) {
    const ds = datesIn(s, a.date);
    if (ds.every((d) => known.has(d))) continue;
    const wrong = ds.filter((d) => d !== a.date && !known.has(d) && !texts.some((t) => dateInText(d, t)));
    wrong.forEach((d) => dates.add(d));
    if (!wrong.length) ask.push(s);
  }
  return { dates, ask };
}

/** 有寫到事實、沒寫日期的句子（價錢、人數、份數、限制）；純提醒、語氣句不用查 */
const FACT = /\d|[一二兩三四五六七八九十百]\s?(?:家|杯|人|位|元|折|份|組|張|次|桌)|免費|只有|唯一|全台|限|不可|不能|不適用|必須|需要?|才能|會員/;
export const factLines = (a: Pick<Article, "layout" | "sections" | "date">): string[] =>
  [...new Set([...(a.layout ?? []).flatMap((b) => (b.t === "h" || "deals" in b ? [] : "items" in b ? b.items : [b.text])), ...a.sections.flatMap((s) => [...s.p, ...s.items])])].filter((s) => splitEmoji(s).text.length >= 8 && !datesIn(s, a.date).length && FACT.test(s));

/**
 * 內文每一句有沒有根據：所有原文放在一起，判斷模型（免費、另計）先掃過每一句，分數低的再請閱讀模型回原文找證據。
 * 判斷模型偶爾會冤枉對的（實測 69 則錯 1 則、「12/28 截止：多項外送活動」這種總結句常說不算），所以閱讀模型也找不到根據才拿掉。
 * 判斷模型沒回答不能當作沒問題：整批交給閱讀模型查。
 */
async function badLines(ai: Pick<GeminiSession, "json" | "decide">, a: Article, pages: Page[], dated: string[], facts: string[]): Promise<Set<string>> {
  const lines = [
    ...dated.map((s) => ({ s, fact: false, q: `上面的報導支持這句話裡的日期嗎：「${s}」？那個日期在原文裡要是同一件事的日期（同一家、同一個活動）。日期其實是別的活動的，或原文沒寫，就不算；標「官網資料」的日期不算。由幾篇合起來看得出來的算有。` })),
    ...facts.map((s) => ({ s, fact: true, q: `上面的原文有沒有支持這句話寫的事實：「${s}」？店家、品項、數字、條件要一致；數字不同，或其實是別家的，就算沒有。由幾篇合起來看得出來、算得出來的算有；提醒、建議、語氣詞不用管。` })),
  ];
  if (!lines.length) return new Set();
  const brands = a.brands.map((b) => ({ id: "", brand: b.name, text: "" }));
  const each = Math.floor(36_000 / pages.length); // 判斷模型每分鐘只收 5 萬個 token
  const all = pages.map((p) => `【${p.url ? `${p.day} 的報導` : "官網資料"}】\n${p.text.length <= each ? newsDays(p.text, p.day) : focus(newsDays(p.text, p.day), brands, each / 2).slice(0, each)}`).join("\n\n");
  const low: Claim[] = [];
  for (let i = 0; i < lines.length; i += 30) {
    const part = lines.slice(i, i + 30);
    const ans = await ai.decide(all, Object.fromEntries(part.map((x, k) => [`t${k}`, { type: "noul" as const, instructions: x.q }])));
    part.forEach((x, k) => {
      if ((ans?.[`t${k}`]?.noul ?? 0) < 0.2) low.push({ id: `t${i + k}`, brand: a.brands.find((b) => x.s.includes(b.name))?.name ?? a.brands[0]?.name ?? "", text: x.s, ...(x.fact && { fact: true as const }) });
    });
  }
  const news = pages.filter((p) => p.url);
  const bad = new Set([...(await unproven(ai, low.filter((c) => !c.fact), news)), ...(await unproven(ai, low.filter((c) => c.fact), pages))]);
  return new Set(low.filter((c) => bad.has(c.id)).map((c) => c.text));
}

/**
 * 標題、摘要、封面沒寫日期，卻說某個優惠還有：文章發出那天真的還能用嗎？
 * （2026-12-29：「特大杯99元優惠持續中」，原文寫 12/28 最後一天。）
 * 正著問、反著問都說有問題才算；算了也只是用查證過的內容重寫，不會拿掉優惠。
 */
export async function staleHead(ai: Pick<GeminiSession, "decide">, a: Article, pages: Page[]): Promise<Set<string>> {
  const news = pages.filter((p) => p.url);
  const lines = [...new Set([a.title, a.desc, a.cover.headline, a.cover.sub])].filter((s) => s && /優惠|買.送|半價|免費|特價|折|元/.test(s) && !datesIn(s, a.date).length);
  if (!lines.length || !news.length) return new Set();
  const brands = a.brands.map((b) => ({ id: "", brand: b.name, text: "" }));
  const each = Math.floor(36_000 / news.length);
  const all = news.map((p) => `【${p.day} 的報導】\n${p.text.length <= each ? newsDays(p.text, p.day) : focus(newsDays(p.text, p.day), brands, each / 2).slice(0, each)}`).join("\n\n");
  const day = `${Number(a.date.slice(5, 7))} 月 ${Number(a.date.slice(8))} 日`;
  const ans = await ai.decide(all, Object.fromEntries(lines.flatMap((s, i) => [
    [`y${i}`, { type: "noul" as const, instructions: `有一篇 ${day} 發出的文章寫：「${s}」。照上面的報導，這句話提到的每一個優惠，在 ${day} 當天都還能用嗎？` }],
    [`n${i}`, { type: "noul" as const, instructions: `有一篇 ${day} 發出的文章寫：「${s}」。照上面的報導，這句話提到的優惠裡，有沒有哪一個在 ${day} 之前就已經結束了（最後一天早於 ${day}）？` }],
  ])));
  return new Set(lines.filter((_, i) => (ans?.[`y${i}`]?.noul ?? 1) <= 0.3 && (ans?.[`n${i}`]?.noul ?? 0) >= 0.7));
}

/** 判斷模型給低分的，請閱讀模型回原文找根據；兩邊都說沒有才算（有一邊找得到、或沒有結論，就留著） */
async function unproven(ai: Pick<GeminiSession, "json" | "decide">, low: Claim[], pages: Page[]): Promise<Set<string>> {
  if (!low.length) return new Set();
  const near = (c: Claim, p: Page) => overlap(splitEmoji(c.text).text, p.text);
  // 內文的句子：抄出來的證據要蓋得住那句話（只抄到同一段的價錢，證明不了「全台只有台南一家」）
  const covers = (c: Claim, quote = "") => !c.fact || overlap(splitEmoji(c.text).text, quote) >= 0.35;
  const keep = new Set<string>();
  for (const { p } of pages.map((p) => ({ p, n: Math.max(...low.map((c) => near(c, p))) })).sort((x, y) => y.n - x.n).slice(0, 4)) {
    const todo = low.filter((c) => !keep.has(c.id) && near(c, p) >= 0.2);
    if (!todo.length) continue;
    const r = await checkClaims(ai, todo, newsDays(p.text, p.day), p.day);
    for (const c of todo) {
      const x = r.get(c.id);
      if (!x || ((x.found || x.read) && covers(c, x.quote))) keep.add(c.id);
    }
  }
  return new Set(low.filter((c) => !keep.has(c.id)).map((c) => c.id));
}

/** 卡片的補充說明有沒有根據（「含爆米花桶」其實是另一個禮盒的）；沒有就把那句補充拿掉，優惠留著 */
async function badNotes(ai: Pick<GeminiSession, "json" | "decide">, slots: Slot[], pages: Page[]): Promise<Set<string>> {
  const best = new Map<string, number>();
  const list = slots.filter((s) => s.deal.note.trim().length >= 4);
  for (const p of pages) {
    const part = list.filter((s) => (best.get(s.claim.id) ?? 0) < 0.4 && overlap(s.claim.text, p.text) >= 0.4);
    if (!part.length) continue;
    const q = Object.fromEntries(part.map((s, i) => [`n${i}`, { type: "noul" as const, instructions: `原文有寫到「${s.claim.brand}」的「${s.deal.name} ${s.deal.offer}」是這樣嗎：「${s.deal.note}」？意思相同、可以從原文的價錢算出來都算；如果那是別的商品或別的活動的內容，就不算。` }]));
    const ans = await ai.decide(focus(p.text, part.map((s) => s.claim), 40_000), q);
    if (ans) part.forEach((s, i) => best.set(s.claim.id, Math.max(best.get(s.claim.id) ?? 0, ans[`n${i}`]?.noul ?? 0.5)));
  }
  return unproven(ai, list.filter((s) => (best.get(s.claim.id) ?? 1) < 0.1).map((s) => ({ id: s.claim.id, brand: s.claim.brand, text: s.deal.note })), pages);
}

/**
 * 驗證一篇。pages＝新聞原文；own＝我們自己的資料（官網菜單價錢、壽星優惠），只能證明價錢和優惠內容。
 * 回傳新的文章（沒改就是原本那篇）和紀錄；state＝hold 的不能發。
 */
export async function verifyArticle(ai: Pick<GeminiSession, "json" | "decide">, a: Article, pages: Page[], own: string, today: string, missing = 0): Promise<{ article: Article; check: VerifyNote }> {
  const done = (state: VerifyNote["state"], ok: number, notes: string[], article = a) => ({ article, check: { v: VERIFY_V, at: today, state, ok, notes: notes.slice(0, 12), ...(a.check?.tries && { tries: a.check.tries }) } });
  if (!pages.length) return done("nosource", 0, ["原文都打不開"]);
  const slots = cardClaims(a);
  const seen = new Map<string, { proof: Proof; day: string }[]>();
  const all: Page[] = [...pages].sort((x, y) => y.day.localeCompare(x.day));
  if (own) all.push({ url: "", title: "", html: "", text: own, day: a.date });
  // 一次查三頁；已經確定對的不用再問
  const queue = [...all];
  await Promise.all([1, 2, 3].map(async () => {
    for (let p = queue.shift(); p; p = queue.shift()) await look(p);
  }));
  async function look(p: Page) {
    const todo = slots.filter((s) => combine(seen.get(s.claim.id) ?? [])?.end !== "same" && overlap(s.claim.text, p.text) >= 0.4).map((s) => s.claim);
    if (!todo.length) return;
    for (const [id, proof] of await checkClaims(ai, todo, p.text, p.day)) {
      // 自己的資料只看有沒有這回事，日期不算數（日期就是我們自己可能抄錯的地方）
      const x = p.url ? proof : { ...proof, end: "unknown" as const };
      seen.set(id, [...(seen.get(id) ?? []), { proof: x, day: p.day }]);
    }
  }
  const verdicts = slots.map((s) => {
    const list = seen.get(s.claim.id) ?? [];
    // 每一頁都沒有相近的內容，連問都不用問：原文沒有
    const nowhere = !list.length && all.every((p) => overlap(s.claim.text, p.text) < 0.4);
    const p = nowhere ? { found: false, end: "unknown" as const, limits: [] } : combine(list);
    if (p && !p.found && list.some((x) => nearMiss(s.claim, x.proof))) return { slot: s, act: "keep" } as Verdict;
    return judge(s, p, a.date, missing);
  });
  const known = new Set(verdicts.flatMap((v) => (v.act === "redate" ? [v.until!] : v.act === "keep" && v.slot.claim.until && seen.get(v.slot.claim.id)?.some((x) => x.proof.end === "same") ? [v.slot.claim.until] : [])));
  const wrongNotes = missing ? new Set<string>() : await badNotes(ai, slots.filter((_, i) => verdicts[i].act !== "drop"), all);
  const lines = missing ? { dates: new Set<string>(), ask: [] } : dateLines(a, pages, known);
  const wrongText = missing ? new Set<string>() : await badLines(ai, a, all, lines.ask, factLines(a));
  const stale = missing ? new Set<string>() : await staleHead(ai, a, all);
  const r = applyVerdicts(a, verdicts, lines.dates, new Set([...wrongText, ...stale]), wrongNotes);
  const ok = verdicts.filter((v) => v.act === "keep").length;
  const notes = [...r.notes, ...slots.filter((s) => wrongNotes.has(s.claim.id)).map((s) => `「${s.deal.name}」的補充「${s.deal.note}」沒有根據`), ...[...lines.dates].map((d) => `原文找不到 ${md(d)}`), ...[...stale].map((s) => `有優惠已經結束：「${s.slice(0, 40)}」`), ...[...wrongText].map((s) => `${lines.ask.includes(s) ? "日期對不上" : "原文沒有根據，拿掉"}：「${s.slice(0, 40)}」`)];
  if (!notes.length) return done("pass", ok, missing ? [`${missing} 頁原文打不開，內文的句子沒查`] : []);
  const left = slots.length - r.dropped;
  if (slots.length && (left < 1 || r.dropped * 2 > slots.length)) return done("hold", ok, [`${slots.length} 個優惠有 ${r.dropped} 個對不上`, ...notes]);
  if (r.article.layout ? hollow(r.article.layout) : !r.article.sections.length) return done("hold", ok, ["拿掉錯的之後沒有內容了", ...notes]);
  if (!r.badHead) return done("fixed", ok, notes, r.article);
  const head = await rewriteHead(ai, r.article);
  return head ? done("fixed", ok, [...notes, "標題或摘要重寫"], head) : done("hold", ok, ["標題或摘要有錯，重寫沒成功", ...notes]);
}
