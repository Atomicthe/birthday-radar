import "server-only";
import { readJson, writeJson } from "../store";

/**
 * Gemini 免費 API（做法同 DTA）：結構化 JSON、模型輪替、只算成功的呼叫、每日自家上限。
 * - 量大的整理工作先用 Flash Lite（免費每天各約 500 次），忙線才借 Flash（每天各約 20 次）。
 * - Google 搜尋（grounding）在免費方案沒有額度（2026-12-19 實測 429），所以不用。
 * - 額度以「Google 專案」計算：這個網站最好用自己的專案金鑰，才不會搶到其他網站。
 */
// 每個模型的免費額度各自計算 → 模型越多，每天能做的事越多（某個模型沒有免費額度時會自動標成用完、跳過）
const LITE = ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];
const FLASH = ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3-flash-preview"];
/** 判斷專用模型（只回答是／否、選擇題的機率）：免費每天 10,000 次、每分鐘 200 次，跟上面的額度分開 */
const DECISION = "gemini-decision-2";
export const decisionCap = () => Number(process.env.DECISION_DAILY_CAP || 9500);

/** Google 免費額度在美西午夜（台灣 15:00／16:00）重置，用量也照美西日期算 */
const quotaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
/** 每分鐘上限：Flash Lite 15 次、Flash 5 次 → 同一個模型兩次呼叫之間至少隔這麼久 */
const GAP_MS = (m: string) => (m.includes("lite") ? 4_300 : 12_500);
const lastCall = new Map<string, number>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Usage = Record<string, { calls: Record<string, number>; exhausted: string[]; failures: number; tokens: number; decisions?: number; decisionFails?: number }>;
export type Question = { type: "noul"; instructions: string; criteria?: { true_description: string; false_description: string } } | { type: "choice"; instructions: string; criteria: Record<string, string> };
export type Answer = { type: "noul" | "choice"; noul?: number; choice?: string; probabilities?: Record<string, number>; confidence: number };
const USAGE_KEY = "gemini-usage";

// 自家上限（這個網站自己的 Google 專案）：真正的上限由各模型的免費額度決定，用完會自動跳過
export const dailyCap = () => Number(process.env.AI_DAILY_CAP || 3000);

async function loadUsage(): Promise<Usage> {
  return (await readJson<Usage>(USAGE_KEY)) ?? {};
}

export async function usedToday() {
  const u = (await loadUsage())[quotaDay()];
  return u ? Object.values(u.calls).reduce((a, b) => a + b, 0) : 0;
}

type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema; required?: string[]; enum?: string[] };
class ShapeError extends Error {}
/**
 * 把 AI 的回答整理成說好的格式：少欄位補空值、型別不對的項目丟掉、最外層就不對則算失敗（換模型再試）。
 * 所有 agent 都從這裡拿資料，後面的程式就不會因為少一個陣列而整篇當掉。
 */
export function fitSchema(v: unknown, schema: Schema, top = true): unknown {
  const bad = () => {
    if (top) throw new ShapeError("回答的格式不對");
    return undefined;
  };
  switch (schema.type) {
    case "OBJECT": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return bad();
      const src = v as Record<string, unknown>;
      if (top && Object.keys(schema.properties ?? {}).every((k) => src[k] === undefined)) return bad();
      const out: Record<string, unknown> = {};
      for (const [k, s] of Object.entries(schema.properties ?? {})) {
        const x = src[k] === undefined || src[k] === null ? undefined : fitSchema(src[k], s, false);
        if (x !== undefined) out[k] = x;
        else if (s.enum && schema.required?.includes(k)) {
          // 選項以外的答案：有「不確定」這種選項就用它，沒有就整項不要
          const neutral = ["unknown", "none", "other", "restaurant"].find((n) => s.enum!.includes(n));
          if (!neutral) return bad();
          out[k] = neutral;
        } else if (schema.required?.includes(k)) out[k] = s.type === "ARRAY" ? [] : s.type === "BOOLEAN" ? false : s.type === "INTEGER" || s.type === "NUMBER" ? 0 : s.type === "OBJECT" ? fitSchema({}, s, false) : "";
      }
      return out;
    }
    case "ARRAY":
      return Array.isArray(v) ? v.map((x) => fitSchema(x, schema.items ?? {}, false)).filter((x) => x !== undefined) : bad();
    case "STRING":
      if (schema.enum) return typeof v === "string" && schema.enum.includes(v) ? v : bad();
      return typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "") : typeof v === "number" ? String(v) : bad();
    case "INTEGER":
    case "NUMBER": {
      const n = typeof v === "string" && v.trim() ? Number(v) : v;
      return typeof n === "number" && Number.isFinite(n) ? (schema.type === "INTEGER" ? Math.round(n) : n) : bad();
    }
    case "BOOLEAN":
      return typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : bad();
    default:
      return v;
  }
}

/** 這次執行的用量先存在記憶體，結束時一次寫回（省資料庫指令） */
export class GeminiSession {
  private usage: Usage = {};
  private day = quotaDay();
  calls = 0;
  /** 這次執行的截止時間（毫秒時間戳）：快到了就不再重試、不發新的呼叫 */
  deadline = Infinity;
  /** 調度員設定：呼叫間隔倍數（忙線時放慢）、次要工作額度倍數（落後時追上） */
  gapFactor = 1;
  paceBoost = 1;
  private left = () => this.deadline - Date.now();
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
  private savedText = "";
  async save() {
    // 沒變就不寫（省 Neon）
    const text = JSON.stringify(this.usage);
    if (text === this.savedText) return;
    await writeJson(USAGE_KEY, this.usage);
    this.savedText = text;
  }

  /**
   * 額度平均分配（學 DTA）：每小時都有一輪，次要工作（重新分類、AI 找官網、讀官網）
   * 只能用到「到目前這個小時為止」的份量，避免前幾個小時就用光；讀新文章不受限。
   */
  pacedLeft() {
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(new Date()));
    const used = Object.values(this.today.calls).reduce((a, b) => a + b, 0);
    return Math.max(0, Math.min(this.remaining(), Math.floor(((dailyCap() * (hour + 1)) / 24) * this.paceBoost) - used));
  }

  private decisionOff = false;
  private lastDecision = 0;
  /**
   * Gemini Decision 2：一次問好幾個是非題／選擇題，回傳機率。
   * 失敗回傳 null（呼叫的地方要有「沒有判斷結果」時的做法）。
   */
  async decide(input: string, questions: Record<string, Question>): Promise<Record<string, Answer> | null> {
    const key = process.env.GEMINI_API_KEY;
    if (!key || this.decisionOff || (this.today.decisions ?? 0) >= decisionCap() || !input.trim()) return null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.left() < 20_000) return null;
      const wait = this.lastDecision + 350 - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastDecision = Date.now();
      try {
        const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ model: DECISION, input: input.slice(0, 200_000), questions }),
          signal: AbortSignal.timeout(Math.max(5_000, Math.min(60_000, this.left() - 10_000))),
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.answers) {
          this.today.decisions = (this.today.decisions ?? 0) + 1;
          return json.answers as Record<string, Answer>;
        }
        this.today.decisionFails = (this.today.decisionFails ?? 0) + 1;
        if (res.status === 429 && /PerDay|per day/i.test(JSON.stringify(json))) this.decisionOff = true;
        if (res.status === 400 || res.status === 403 || res.status === 404 || this.decisionOff) return null; // 內容被擋、沒權限：不重試
        await sleep(5_000 * (attempt + 1));
      } catch {
        this.today.decisionFails = (this.today.decisionFails ?? 0) + 1;
        await sleep(3_000);
      }
    }
    return null;
  }

  /** 單一是非題：回傳「是」的機率，失敗回傳 null */
  async yes(input: string, instructions: string) {
    const a = await this.decide(input, { q: { type: "noul", instructions } });
    return a?.q?.noul ?? null;
  }

  async json<T>(
    prompt: string,
    schema: object,
    {
      useFlash = true,
      preferFlash = false,
      images = [],
      timeoutMs = 90_000,
    }: {
      useFlash?: boolean;
      /** 需要品質的工作（官網查證）先用 Flash */ preferFlash?: boolean;
      /** 一起送給 AI 看的圖片（base64）；有圖片時不開思考（實測 Flash 看圖＋思考常超過 90 秒） */ images?: { mimeType: string; data: string }[];
      /** 每次呼叫最多等幾毫秒 */ timeoutMs?: number;
    } = {},
  ): Promise<{ data?: T; model?: string; error?: string }> {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return { error: "缺少 GEMINI_API_KEY" };
    if (this.remaining() <= 0) return { error: `今天的自家上限 ${dailyCap()} 次已用完` };
    if (this.left() < 25_000) return { error: "這次執行的時間快到了" };
    const ready = (m: string) => (lastCall.get(m) ?? 0) + GAP_MS(m) * this.gapFactor;
    const lite = [...LITE].sort((a, b) => ready(a) - ready(b)); // 兩個 Lite 輪流用，速度加倍
    const order = [...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []), ...(preferFlash ? FLASH : []), ...lite, ...(useFlash && !preferFlash ? FLASH : [])].filter(
      (m, i, a) => a.indexOf(m) === i && !this.today.exhausted.includes(m),
    );
    const errors: string[] = [];
    // 所有模型都忙線（503／每分鐘上限）時，整輪等一下再試，最多 3 輪
    for (let round = 0; round < 3; round++) {
      if (round) {
        if (this.left() < round * 20_000 + 40_000) break; // 時間不夠等了
        await sleep(round * 20_000);
      }
      const busy = errors.length;
      const r = await this.tryModels<T>(key, prompt, schema, order, errors, images, timeoutMs);
      if (r) return r;
      const onlyBusy = errors.slice(busy).every((e) => / (503|429|500|502|504) /.test(e) || /aborted|timeout|fetch failed/i.test(e));
      if (!onlyBusy || order.every((m) => this.today.exhausted.includes(m))) break;
    }
    return { error: errors.join("；") || "沒有可用的模型（今天的免費額度可能用完了）" };
  }

  private async tryModels<T>(key: string, prompt: string, schema: object, order: string[], errors: string[], images: { mimeType: string; data: string }[] = [], timeoutMs = 90_000): Promise<{ data: T; model: string } | null> {
    for (const model of order) {
      if (this.today.exhausted.includes(model)) continue;
      for (const thinking of images.length ? [false] : [true, false]) {
        // 先預約時段再等：同時進行的工作不會擠在同一個模型上
        const slot = Math.max(Date.now(), (lastCall.get(model) ?? 0) + GAP_MS(model) * this.gapFactor);
        if (slot - Date.now() > this.left() - 20_000) return null;
        lastCall.set(model, slot);
        if (slot > Date.now()) await sleep(slot - Date.now());
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              contents: [{ parts: [...images.map((i) => ({ inlineData: i })), { text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1, ...(thinking && { thinkingConfig: { thinkingLevel: "low" } }) },
            }),
            signal: AbortSignal.timeout(Math.max(5_000, Math.min(timeoutMs, this.left() - 10_000))),
            cache: "no-store",
          });
          const json = await res.json().catch(() => ({}));
          if (res.status === 400 && thinking) continue; // 不支援 thinkingLevel → 不帶再試
          if (res.status !== 200) {
            this.today.failures++;
            // 每日額度用完、或模型已不開放（404）→ 今天不再試這個模型
            if ((res.status === 429 && /PerDay|per day/i.test(JSON.stringify(json))) || res.status === 404) this.today.exhausted.push(model);
            else if (res.status === 429 || res.status >= 500) lastCall.set(model, Date.now() + 15_000); // 忙線：這個模型先休息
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
          try {
            return { data: fitSchema(JSON.parse(text), schema) as T, model };
          } catch (e) {
            errors.push(`${model}: ${e instanceof ShapeError ? e.message : "JSON 格式錯誤"}`);
            break;
          }
        } catch (e) {
          this.today.failures++;
          errors.push(`${model}: ${(e as Error).message.slice(0, 80)}`);
          break;
        }
      }
    }
    return null;
  }
}
