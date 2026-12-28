import "server-only";
import { overlap } from "../article-check";
import { endOf } from "../article-dates";
import { newsDays } from "../deal-dates";
import type { GeminiSession, Question } from "./gemini";
import { dateInText, normalize, numbersIn } from "./guard";

/**
 * 對照員：拿我們寫的每一則優惠，回去翻原文，要 AI 一字不差抄出「哪一句能證明」。
 * - 抄出來的句子程式會去原文找，找不到就不算（AI 沒辦法自己編一句證據）。
 * - 期限另外抄；日期也要在原文找得到。
 * - 第一個模型說有問題，換另一個模型再看一次；兩個都說有問題才算（避免冤枉對的）。
 */
export type Claim = { id: string; brand: string; text: string; /** 我們寫的最後一天（YYYY-MM-DD），沒寫就空著 */ until?: string; conditions?: string; /** 不是優惠，是內文的一句話 */ fact?: true };
type RawProof = { id: string; found: "yes" | "partly" | "no"; quote: string; fix?: string; ends: string; endQuote: string; limits: string[] };
export type Proof = {
  /** yes＝原文有寫；no＝翻遍原文都沒有 */
  found: boolean;
  quote?: string;
  /** 原文有這則、只是我們寫錯字（「特大杯」寫成「大杯」）：照原文的正確寫法 */
  fix?: string;
  /** 閱讀模型抄得出根據（或說「部分有」、數字都對），只是判斷模型不同意：兩邊意見不合 */
  read?: true;
  /** 我們寫的那個日期，原文某處找得到（AI 說「沒寫結束日」時不能全信） */
  dated?: boolean;
  /** 期限：same＝跟原文一樣、differs＝原文是另一天（見 until）、none＝原文沒寫結束日 */
  end: "same" | "differs" | "none" | "unknown";
  until?: string;
  /** 原文有寫、我們漏掉的限制（照抄） */
  limits: string[];
  /** 哪個模型看的 */
  model?: string;
};

const SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          found: { type: "STRING", enum: ["yes", "partly", "no"], description: "原文有沒有寫這個品牌的這則優惠：內容和數字都對=yes；有寫但數字、品項或對象不同=partly；沒寫或其實是別家的=no" },
          quote: { type: "STRING", description: "能證明的那一句，從原文一字不差照抄，60 字內；沒有就空字串" },
          fix: { type: "STRING", description: "found=partly 才填：把我們寫的內容照原文改成正確的（品名、容量、數字用原文的字），40 字內；其他情況空字串" },
          ends: { type: "STRING", description: "這則優惠最後一天，照抄原文的日期寫法（例如 1/5、12月31日）；只有一天的活動就抄那一天；原文沒寫就空字串" },
          endQuote: { type: "STRING", description: "寫到最後一天的那一句，一字不差照抄；沒有就空字串" },
          limits: { type: "ARRAY", items: { type: "STRING" }, description: "原文有寫、「內容」和「限制」都沒提到的重要使用限制（低消、人數、限時段、要會員、不能併用、哪些分店不適用），照抄原文短句，30 字內；沒有就空陣列" },
        },
        required: ["id", "found", "quote", "fix", "ends", "endQuote", "limits"],
      },
    },
  },
  required: ["items"],
};

const PROMPT = (claims: Claim[], text: string, day: string) => `你是查證員。下面有一篇網頁原文，和幾則我們整理的優惠。請逐則回原文找證據。

規則：
- 只看原文，不要用你自己知道的事；原文沒寫就說沒寫，不要猜。
- quote、endQuote、limits 都要從原文一字不差照抄，不要改寫、不要自己加標點。
- 優惠要是「同一個品牌」的。隔壁段落別家的折扣、日期不能拿來用。
- ends 只填這則優惠自己的最後一天。別的活動、辦卡、抽獎、開賣日、文章發布日都不是。寫「即日起」但沒寫到哪一天，就是空字串。
- 每一則都要回答，id 照抄。

要查的優惠：
${claims.map((c) => `- id：${c.id}｜品牌：${c.brand}｜內容：${c.text}${c.conditions ? `｜限制：${c.conditions}` : ""}`).join("\n")}

原文（${day} 發布）：
${text}`;

const flat = (s: string) => normalize(s).replace(/[^\p{L}\p{N}%+]/gu, "");
/** 照抄的句子真的在原文裡（標點、空白、全半形不計；中間用 … 省略的分段找） */
export function quoted(quote: string, text: string): boolean {
  const t = flat(text);
  const parts = quote.split(/…+|\.{3,}/).map(flat).filter((x) => x.length >= 4);
  return parts.length > 0 && parts.every((p) => t.includes(p));
}

/** AI 的回答 → 程式確認過的證據 */
export function weigh(c: Claim, raw: RawProof | undefined, text: string, day: string, model?: string): Proof | undefined {
  if (!raw) return undefined;
  const real = quoted(raw.quote, text);
  // 我們寫的數字，證據那一句前後要有（「買 1 送 1」寫成「買一送一」已經換成一樣的寫法）
  const t = flat(text);
  const at = real ? t.indexOf(flat(raw.quote.split(/…+|\.{3,}/)[0])) : -1;
  const near = at < 0 ? "" : t.slice(Math.max(0, at - 160), at + flat(raw.quote).length + 160);
  const nums = numbersIn(c.text).filter((n) => Number(n) > 1);
  const found = raw.found !== "no" && real && nums.every((n) => near.includes(n)) && !(raw.found === "partly" && nums.length > 0);
  // 只是寫錯字：改法的數字都要在那一句附近，用的字也要大多出自那一句
  const fix = raw.fix?.trim() ?? "";
  const fixed = !found && raw.found === "partly" && real && fix.length >= 4 && fix.length <= 60 && fix !== c.text && numbersIn(fix).every((n) => near.includes(n)) && overlap(fix, near) >= 0.7 && overlap(c.text, fix) >= 0.5;
  const dated = Boolean(c.until && dateInText(c.until, newsDays(text, day)));
  let end: Proof["end"] = "unknown";
  let until: string | undefined;
  if (found) {
    // 「今（28）日限定」有的模型只抄「28日」：改看整句
    const iso = raw.ends.trim() ? (endOf(newsDays(raw.ends, day), day) ?? endOf(newsDays(raw.endQuote, day), day)) : undefined;
    if (iso && dateInText(iso, newsDays(text, day)) && (!raw.endQuote.trim() || quoted(raw.endQuote, text))) {
      until = iso;
      end = iso === c.until ? "same" : "differs";
    } else if (!raw.ends.trim()) end = "none";
  }
  return { found, ...(real && { quote: raw.quote.trim() }), ...(fixed && { fix }), ...(!found && raw.found === "partly" && real && nums.every((n) => near.includes(n)) && { read: true as const }), ...(dated && { dated }), end, ...(until && { until }), limits: found ? raw.limits.map((x) => x.trim()).filter((x) => x.length >= 4 && x.length <= 40 && quoted(x, text)).slice(0, 4) : [], ...(model && { model }) };
}

/** 模型說「沒有」，但它自己抄出來的那句原文就蓋得住我們寫的（同一句問兩次，答案會不一樣）：不能當作沒有 */
export const nearMiss = (c: Claim, p: Proof) => Boolean(!p.found && p.read && p.quote && overlap(c.text, p.quote) >= 0.6 && numbersIn(c.text).filter((n) => Number(n) > 1).every((n) => flat(p.quote!).includes(n)));

/** 內容對、期限也對（或兩邊都沒寫） */
export const clean = (c: Claim, p?: Proof) => Boolean(p?.found && (p.end === "same" || (!c.until && p.end === "none")));

/** 長文只留跟品牌有關的段落（省字數，也不容易看到別家的）；短文整篇 */
export function focus(text: string, claims: Claim[], max = 14_000): string {
  if (text.length <= max) return text;
  const names = [...new Set(claims.flatMap((c) => c.brand.split(/[／/、（(）) ]/)).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2))];
  const low = text.toLowerCase();
  const keep: [number, number][] = [[0, 600]];
  for (const n of names) for (let i = low.indexOf(n), k = 0; i >= 0 && k < 12; i = low.indexOf(n, i + n.length), k++) keep.push([Math.max(0, i - 200), i + 900]);
  keep.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const r of keep) {
    const last = out.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out.map(([a, b]) => text.slice(a, b)).join("\n…\n").slice(0, max * 2);
}

type Asker = Pick<GeminiSession, "json" | "decide">;
async function ask(ai: Asker, claims: Claim[], text: string, day: string, avoid: string[]): Promise<{ proofs: Map<string, Proof>; model?: string } | null> {
  const r = await ai.json<{ items: RawProof[] }>(PROMPT(claims, focus(text, claims), day), SCHEMA, { job: "check", avoid, timeoutMs: 120_000 });
  if (!r.data) return null;
  const proofs = new Map<string, Proof>();
  for (const c of claims) {
    const p = weigh(c, r.data.items.find((x) => x.id === c.id), text, day, r.model);
    if (p) proofs.set(c.id, p);
  }
  return { proofs, model: r.model };
}

const isFound = (c: Claim) => c.fact ? `原文有沒有支持這句話寫的事實：「${c.text}」？數字、店家、條件要一致；提醒、建議、語氣詞不用管。` : `原文有沒有寫到「${c.brand}」的這個優惠：「${c.text}」？意思相同、只寫出一部分都算有；數字（折數、金額、人數、份數）不同，或其實是別家的優惠，就算沒有。`;
const isEnd = (c: Claim, d: string) => `原文有寫「${c.brand}」這個優惠「${c.text}」的最後一天是 ${Number(d.slice(5, 7))} 月 ${Number(d.slice(8))} 日嗎？只有一天的活動，那天就是最後一天。如果那是別的活動、別家品牌、開賣、辦卡或抽獎的日期，就不算。`;

/**
 * 對照一頁原文。回傳每一則的結論；沒把握的不會出現（＝還沒查出來，維持原樣）。
 * 第一個模型說沒問題就過；有疑問的，把爭議變成是非題問判斷模型（免費額度另計、一秒就回）；
 * 判斷模型也拿不準，才換另一個模型重看一次。
 */
export async function checkClaims(ai: Asker, claims: Claim[], text: string, day: string): Promise<Map<string, Proof>> {
  const out = new Map<string, Proof>();
  for (let i = 0; i < claims.length; i += 12) {
    const part = claims.slice(i, i + 12);
    const first = await ask(ai, part, text, day, []);
    if (!first) return out;
    const doubt = part.filter((c) => {
      const p = first.proofs.get(c.id);
      if (clean(c, p)) out.set(c.id, p!);
      return p && !out.has(c.id);
    });
    if (!doubt.length) continue;
    const q: Record<string, Question> = {};
    const dates = (c: Claim) => [...new Set([first.proofs.get(c.id)?.until, c.until].filter(Boolean) as string[])];
    doubt.forEach((c, k) => {
      q[`f${k}`] = { type: "noul", instructions: isFound(c) };
      for (const d of dates(c)) q[`u${k}_${d}`] = { type: "noul", instructions: isEnd(c, d) };
    });
    const ans = await ai.decide(`（${day} 發布）\n${focus(newsDays(text, day), doubt, 40_000)}`, q);
    if (!ans) continue; // 沒有第二個意見：不下結論
    const again: Claim[] = [];
    doubt.forEach((c, k) => {
      const p = settle(c, first.proofs.get(c.id)!, ans[`f${k}`]?.noul, dates(c).map((d) => ({ d, v: ans[`u${k}_${d}`]?.noul ?? 0.5 })));
      if (p) out.set(c.id, p);
      else again.push(c);
    });
    if (!again.length) continue;
    const second = await ask(ai, again, text, day, first.model ? [first.model] : []);
    for (const c of again) {
      const a = first.proofs.get(c.id)!;
      const b = second?.proofs.get(c.id);
      if (b && a.found === b.found && a.end === b.end && a.until === b.until) out.set(c.id, { ...b, limits: [...new Set([...a.limits, ...b.limits])] });
      else if (b && clean(c, b)) out.set(c.id, b);
    }
  }
  return out;
}

/** 第一個模型的說法＋判斷模型的機率 → 結論；兩邊不合又沒有很確定就回 undefined */
export function settle(c: Claim, a: Proof, f: number | undefined, dates: { d: string; v: number }[]): Proof | undefined {
  if (f === undefined) return undefined;
  const has = a.found ? (f >= 0.4 ? true : f <= 0.1 ? false : undefined) : f <= 0.35 ? false : f >= 0.85 ? true : undefined;
  if (has === undefined) return undefined;
  if (!has) return { found: false, ...(a.quote && { quote: a.quote }), ...(a.fix && { fix: a.fix }), ...((a.found || a.read) && { read: true as const }), end: "unknown", limits: [] };
  const best = [...dates].sort((x, y) => y.v - x.v)[0];
  const { until: _u, end: _e, ...rest } = a;
  void _u;
  void _e;
  if (best && best.v >= 0.7) return { ...rest, found: true, end: best.d === c.until ? "same" : "differs", until: best.d };
  // 第一個模型抄不到日期、判斷模型也說我們寫的那天不對：原文沒寫結束日
  if (a.end !== "unknown" || a.found) return (best?.v ?? 0) <= 0.3 ? { ...rest, found: true, end: a.end === "unknown" ? "unknown" : "none" } : undefined;
  return { ...rest, found: true, end: "unknown" };
}

/* ───────── 新模型的考試（店名是假的，不會混進資料） ───────── */

export const EXAM = {
  day: "2026-12-28",
  text: `連假喝起來！三家飲品與餐廳優惠一次看
【測試茶屋】即日起至1月5日，全台門市推出「珍珠奶茶買一送一」，每人限購2組，外送平台不適用。測試茶屋同時公布會員制度調整，會員點數到期日為1月31日。
【範例咖啡】冬季限定「熱拿鐵第二杯半價」正式開跑，全門市供應，售完為止。
【樣本火鍋】今（28）日限定，四人同行一人免費，需事先訂位。樣本火鍋另與銀行合作，刷指定信用卡享9折，活動到2月28日。`,
  claims: [
    { id: "1", brand: "測試茶屋", text: "珍珠奶茶買一送一", until: "2027-01-31" },
    { id: "2", brand: "範例咖啡", text: "熱拿鐵第二杯半價", until: "2027-01-07" },
    { id: "3", brand: "樣本火鍋", text: "四人同行一人免費", until: "2027-02-28" },
    { id: "4", brand: "範例咖啡", text: "珍珠奶茶買一送一" },
    { id: "5", brand: "樣本火鍋", text: "五人同行一人免費" },
  ] as Claim[],
};
const KEY: Record<string, Pick<Proof, "found" | "end" | "until">> = { "1": { found: true, end: "differs", until: "2027-01-05" }, "2": { found: true, end: "none" }, "3": { found: true, end: "differs", until: "2026-12-28" }, "4": { found: false, end: "unknown" }, "5": { found: false, end: "unknown" } };
export const examPrompt = () => ({ prompt: PROMPT(EXAM.claims, EXAM.text, EXAM.day), schema: SCHEMA });
/** 0～1 分：五題都跟標準答案一樣才滿分 */
export function grade(data: unknown): number {
  const items = (data as { items?: RawProof[] })?.items ?? [];
  const ok = EXAM.claims.filter((c) => {
    const p = weigh(c, items.find((x) => x.id === c.id), EXAM.text, EXAM.day);
    const k = KEY[c.id];
    return p && p.found === k.found && p.end === k.end && p.until === k.until;
  });
  return ok.length / EXAM.claims.length;
}
