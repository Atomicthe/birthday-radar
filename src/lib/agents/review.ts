import "server-only";
import type { Extracted } from "./extract";
import type { GeminiSession, Question } from "./gemini";

/**
 * 審核員（學 DTA 的獨立檢查 agent）：規則查核（guard）通過後，再用 Gemini Decision 2 對照原文確認一次。
 * - 每一項優惠：「原文真的說這個品牌給壽星這個優惠嗎？」低於 0.35 就刪
 * - 整個品牌：「這是給壽星的優惠，不是一般促銷或信用卡優惠嗎？」低於 0.3 就整筆不收
 * 判斷服務暫時不能用時，只靠規則查核（不會因此卡住）。
 */
export async function reviewOffers(ai: GeminiSession, offers: Extracted[], articleText: string): Promise<{ kept: Extracted[]; dropped: string[] }> {
  const dropped: string[] = [];
  if (!offers.length) return { kept: offers, dropped };
  const questions: Record<string, Question> = {};
  offers.forEach((o, i) => {
    questions[`b${i}`] = { type: "noul", instructions: `原文介紹的「${o.brand}」優惠，是專門給壽星（生日當天、當週或當月）的優惠嗎？一般促銷、節慶活動、銀行信用卡持卡人優惠都不算。` };
    o.perks.forEach((p, j) => {
      questions[`p${i}_${j}`] = { type: "noul", instructions: `原文有寫「${o.brand}」給壽星這個優惠嗎：「${p.text}」？內容和數字都要跟原文一致。` };
    });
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
      if (v < 0.35) dropped.push(`${o.brand}：審核員對不上「${p.text}」（${v.toFixed(2)}）`);
      return v >= 0.35;
    });
    if (perks.length) kept.push({ ...o, perks });
  });
  return { kept, dropped };
}
