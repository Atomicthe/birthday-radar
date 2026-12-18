import "server-only";
import { readJson, writeJson } from "../store";

/**
 * Gemini 免費 API（做法同 DTA）：結構化 JSON、模型輪替、只算成功的呼叫、每日自家上限。
 * - 量大的整理工作先用 Flash Lite（免費每天各約 500 次），忙線才借 Flash（每天各約 20 次）。
 * - Google 搜尋（grounding）在免費方案沒有額度（2026-12-19 實測 429），所以不用。
 * - 額度以「Google 專案」計算：這個網站最好用自己的專案金鑰，才不會搶到其他網站。
 */
const LITE = ["gemini-flash-lite-latest", "gemini-3.1-flash-lite"];
const FLASH = ["gemini-3.6-flash", "gemini-3-flash-preview"];

const taipeiDay = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

export type Usage = Record<string, { calls: Record<string, number>; exhausted: string[]; failures: number; tokens: number }>;
const USAGE_KEY = "gemini-usage";

export const dailyCap = () => Number(process.env.AI_DAILY_CAP || 120);

async function loadUsage(): Promise<Usage> {
  return (await readJson<Usage>(USAGE_KEY)) ?? {};
}

export async function usedToday() {
  const u = (await loadUsage())[taipeiDay()];
  return u ? Object.values(u.calls).reduce((a, b) => a + b, 0) : 0;
}

/** 這次執行的用量先存在記憶體，結束時一次寫回（省資料庫指令） */
export class GeminiSession {
  private usage: Usage = {};
  private day = taipeiDay();
  calls = 0;
  async init() {
    this.usage = await loadUsage();
    // 只留 30 天
    for (const d of Object.keys(this.usage)) if (d < new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)) delete this.usage[d];
    this.usage[this.day] ??= { calls: {}, exhausted: [], failures: 0, tokens: 0 };
    return this;
  }
  get today() {
    return this.usage[this.day];
  }
  remaining() {
    return Math.max(0, dailyCap() - Object.values(this.today.calls).reduce((a, b) => a + b, 0));
  }
  async save() {
    await writeJson(USAGE_KEY, this.usage);
  }

  async json<T>(prompt: string, schema: object, { useFlash = true }: { useFlash?: boolean } = {}): Promise<{ data?: T; model?: string; error?: string }> {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return { error: "缺少 GEMINI_API_KEY" };
    if (this.remaining() <= 0) return { error: `今天的自家上限 ${dailyCap()} 次已用完` };
    const order = [...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []), ...LITE, ...(useFlash ? FLASH : [])].filter(
      (m, i, a) => a.indexOf(m) === i && !this.today.exhausted.includes(m),
    );
    const errors: string[] = [];
    for (const model of order) {
      for (const thinking of [true, false]) {
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1, ...(thinking && { thinkingConfig: { thinkingLevel: "low" } }) },
            }),
            signal: AbortSignal.timeout(90_000),
            cache: "no-store",
          });
          const json = await res.json().catch(() => ({}));
          if (res.status === 400 && thinking) continue; // 不支援 thinkingLevel → 不帶再試
          if (res.status !== 200) {
            this.today.failures++;
            if (res.status === 429 && /PerDay|per day/i.test(JSON.stringify(json))) this.today.exhausted.push(model);
            errors.push(`${model}: ${res.status} ${String(json?.error?.message ?? "").split("\n")[0].slice(0, 80)}`);
            break;
          }
          this.today.calls[model] = (this.today.calls[model] ?? 0) + 1;
          this.today.tokens += Number(json?.usageMetadata?.totalTokenCount ?? 0);
          this.calls++;
          const text: string = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
          // 模型偶爾鬼打牆重複同一段，超長就當失敗
          if (text.length > 60_000) {
            errors.push(`${model}: 回應過長`);
            break;
          }
          return { data: JSON.parse(text) as T, model };
        } catch (e) {
          this.today.failures++;
          errors.push(`${model}: ${(e as Error).message.slice(0, 80)}`);
          break;
        }
      }
    }
    return { error: errors.join("；") || "沒有可用的模型（今天的免費額度可能用完了）" };
  }
}
