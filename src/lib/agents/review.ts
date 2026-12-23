import "server-only";
import type { Extracted } from "./extract";
import type { GeminiSession, Question } from "./gemini";
import { numbersNear } from "./guard";

/** 期限的問法：要帶優惠內容、寫明哪些寫法算（2026-12-23 用 10 組正反例比過，舊的短問法會把對的期限拿掉、把「辦卡到 2/28」當真） */
export const untilQuestion = (brand: string, perks: { text: string }[], until: string) =>
  `原文寫「${brand}」這個優惠：「${perks.slice(0, 2).map((p) => p.text).join("；")}」，最後一天是 ${Number(until.slice(5, 7))} 月 ${Number(until.slice(8, 10))} 日嗎？寫「即日起至」「某日至某日期間」「生日在某日至某日的人」、或整個活動到那天，都算；年份沒寫不影響。但如果那天是辦卡、報名、購買或其他活動的期限，或是別家品牌的，就不算。`;

/**
 * 審核員（學 DTA 的獨立檢查 agent）：規則查核（guard）通過後，再用 Gemini Decision 2 對照原文確認一次。
 * - 每一項優惠：「原文真的說這個品牌給壽星這個優惠嗎？」低於 0.35 就刪
 * - 期限：「真的是這家的期限嗎？」低於 0.35 就不寫期限（寫錯會讓還在辦的優惠被藏起來）
 * - 整個品牌：「這是給壽星的優惠，不是一般促銷或信用卡優惠嗎？」低於 0.3 就整筆不收
 * 判斷服務暫時不能用時，只靠規則查核（不會因此卡住）。
 */
export async function reviewOffers(ai: GeminiSession, offers: Extracted[], articleText: string): Promise<{ kept: Extracted[]; dropped: string[] }> {
  const dropped: string[] = [];
  if (!offers.length) return { kept: offers, dropped };
  const questions: Record<string, Question> = {};
  offers.forEach((o, i) => {
    // 不要問「是不是專門給壽星的」：同一篇還寫了冬至、跨年促銷的品牌會被答成不是，整家漏掉（實測千葉火鍋 0.04 → 0.99）
    questions[`b${i}`] = { type: "noul", instructions: `原文有寫「${o.brand}」給壽星（生日當天、當週或當月）的優惠嗎？同一家另外有一般促銷不影響；但只有一般促銷、節慶活動，或要刷指定銀行信用卡才有的，不算。` };
    o.perks.forEach((p, j) => {
      questions[`p${i}_${j}`] = { type: "noul", instructions: `原文有沒有寫到「${o.brand}」給壽星的這個優惠：「${p.text}」？字句不用一模一樣，意思相同、只寫出其中一部分條件都算有；但數字（折數、人數、金額、份數）不同，或其實是別家的優惠，就算沒有。` };
    });
    if (o.validUntil) questions[`u${i}`] = { type: "noul", instructions: untilQuestion(o.brand, o.perks, o.validUntil) };
  });
  // 一次最多問 60 題，太多就分批
  const keys = Object.keys(questions);
  const answers: Record<string, number> = {};
  for (let i = 0; i < keys.length; i += 60) {
    const part = Object.fromEntries(keys.slice(i, i + 60).map((k) => [k, questions[k]]));
    const a = await ai.decide(articleText.slice(0, 60_000), part);
    if (!a) return { kept: offers, dropped }; // 判斷服務不能用：維持規則查核的結果
    for (const [k, v] of Object.entries(a)) if (typeof v.noul === "number") answers[k] = v.noul;
  }
  const kept: Extracted[] = [];
  offers.forEach((o, i) => {
    if ((answers[`b${i}`] ?? 1) < 0.3) {
      dropped.push(`${o.brand}：審核員判斷不是壽星優惠（${answers[`b${i}`].toFixed(2)}）`);
      return;
    }
    const perks = o.perks.filter((p, j) => {
      const v = answers[`p${i}_${j}`] ?? 1;
      // 數字不在這個品牌附近：可能抄到隔壁那家的，標準拉高
      const need = numbersNear([o.brand, ...o.brand.split(/[／/、]/), ...o.aliases], p.text, articleText) ? 0.35 : 0.65;
      if (v < need) dropped.push(`${o.brand}：審核員對不上「${p.text}」（${v.toFixed(2)}）`);
      return v >= need;
    });
    const wrongDate = o.validUntil && (answers[`u${i}`] ?? 1) < 0.35;
    if (wrongDate) dropped.push(`${o.brand}：期限 ${o.validUntil} 不是這家的（${answers[`u${i}`].toFixed(2)}）`);
    if (perks.length) kept.push({ ...o, perks, ...(wrongDate && { validUntil: "" }) });
  });
  return { kept, dropped };
}
