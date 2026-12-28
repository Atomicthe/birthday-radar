import "server-only";
import { examPrompt, grade } from "./evidence";
import { fitSchema, type GeminiSession } from "./gemini";
import { learn, newQuota, note, plus, readRefusal, short, tierOf, type QuotaBook } from "./quota";

/**
 * 模型偵察員：每天問一次 Google「現在有哪些模型」，新的先考試、考過才加入，下架的拿掉。
 * 考試＝五題假的優惠查證（找證據、抓期限、分辨別家的日期），要全對而且一分鐘內答完。
 */
const API = "https://generativelanguage.googleapis.com/v1beta";
const EXAMS_PER_DAY = 4;
const MAX_SEC = 60;
type Get = (url: string, init?: RequestInit) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** 點名：回傳新出現的模型。清單讀不到或少得離譜就不動 */
export function rollCall(book: QuotaBook, names: string[], today: string): string[] {
  const usable = names.filter(tierOf);
  if (usable.length < 3) return [];
  const added: string[] = [];
  for (const m of usable) {
    const q = book.models[m];
    if (q && q.state !== "gone") continue;
    if (q?.next && q.next > today) continue; // 清單有、但說不開放給我們：過一陣子再試
    book.models[m] = newQuota(tierOf(m)!, "new");
    added.push(m);
  }
  for (const [m, q] of Object.entries(book.models)) {
    if (q.state === "gone" || usable.includes(m)) continue;
    note(book, today, `${short(m)}：Google 清單上沒有了，不再使用`);
    Object.assign(q, { state: "gone", at: today, next: undefined });
  }
  if (added.length) note(book, today, `新模型 ${added.map(short).join("、")}：等考試`);
  return added;
}

/** 今天要考的：新的先考；沒過的、沒免費額度的、平常在用的，都是隔一段時間重考 */
export const dueExams = (book: QuotaBook, today: string) =>
  Object.entries(book.models)
    .filter(([, q]) => q.state !== "gone" && q.state !== "alias" && (q.next ?? (q.state === "new" ? today : plus(today, 1))) <= today)
    .sort((a, b) => Number(b[1].state === "new") - Number(a[1].state === "new"))
    .map(([m]) => m)
    .slice(0, EXAMS_PER_DAY);

export async function exam(book: QuotaBook, model: string, today: string, key: string, get: Get = fetch): Promise<string> {
  const q = book.models[model];
  const { prompt, schema } = examPrompt();
  const began = Date.now();
  const again = (days: number, why: string) => {
    q.next = plus(today, days);
    q.why = why;
    return `${short(model)}：${why}`;
  };
  try {
    const r = await get(`${API}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1 } }),
      signal: AbortSignal.timeout(MAX_SEC * 1000 + 10_000),
      cache: "no-store",
    });
    const body = (await r.json().catch(() => ({}))) as { modelVersion?: string; candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    if (r.status === 429) {
      const no = readRefusal(body);
      learn(book, model, no, 0, today);
      return no.noFree ? `${short(model)}：沒有免費額度` : again(1, "額度忙，明天再考");
    }
    if (r.status === 404 || r.status === 400 || r.status === 403) {
      Object.assign(q, { state: "gone", at: today });
      return again(30, `不開放（${r.status}）`);
    }
    if (r.status !== 200) return again(1, `忙線（${r.status}），明天再考`);
    // 回答的其實是另一個模型：額度算在同一個桶子裡，不能當成多一份
    const real = body.modelVersion;
    if (real && real !== model && book.models[real]) {
      Object.assign(q, { state: "alias", of: real, rpd: 0, at: today });
      return `${short(model)}：是 ${short(real)} 的別名`;
    }
    const sec = Math.round((Date.now() - began) / 1000);
    let score = 0;
    try {
      score = grade(fitSchema(JSON.parse((body.candidates?.[0]?.content?.parts ?? []).map((p) => (p.thought ? "" : (p.text ?? ""))).join("")), schema));
    } catch {}
    const failedBefore = (q.exam?.score ?? 1) < 1;
    q.exam = { score, sec, at: today };
    if (score === 1 && sec <= MAX_SEC) {
      if (q.state !== "ok") note(book, today, `${short(model)}：考試通過（${sec} 秒），加入`);
      q.state = "ok";
      return again(14, `考試通過（${sec} 秒）`);
    }
    // 平常在用的模型失常一次先留著，明天重考；連續兩次才停用
    if (q.state === "ok" && !failedBefore) return again(1, `考試 ${Math.round(score * 100)} 分，明天重考`);
    if (q.state !== "weak") note(book, today, `${short(model)}：考試 ${Math.round(score * 100)} 分、${sec} 秒，不採用`);
    q.state = "weak";
    return again(14, `考試 ${Math.round(score * 100)} 分、${sec} 秒`);
  } catch (e) {
    // 太慢等不到：新模型明天再給一次機會，兩次都這樣就兩週後再說
    return again(q.why?.startsWith("沒有回應") ? 14 : 1, `沒有回應（${(e as Error).message.slice(0, 40)}）`);
  }
}

/** 每天一次；回傳紀錄用的文字（今天做過了就是空的） */
export async function scoutModels(ai: Pick<GeminiSession, "book">, today: string, timeLeft: () => number, get: Get = fetch): Promise<string[]> {
  const key = process.env.GEMINI_API_KEY;
  const book = ai.book;
  if (!key || timeLeft() < 60_000) return [];
  if (book.listAt !== today) {
    const r = await get(`${API}/models?pageSize=1000`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(20_000), cache: "no-store" }).catch(() => null);
    if (r?.status !== 200) return ["模型點名：清單讀不到，下一輪再試"];
    const list = ((await r.json().catch(() => ({}))) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }).models ?? [];
    rollCall(book, list.filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => m.name.replace("models/", "")), today);
    book.listAt = today;
  }
  const out: string[] = [];
  for (const m of dueExams(book, today)) {
    if (timeLeft() < 90_000) break;
    out.push(await exam(book, m, today, key, get));
  }
  return out.length ? [`模型考試：${out.join("；")}`] : [];
}
