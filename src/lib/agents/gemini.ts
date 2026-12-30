import "server-only";
import { readMany, writeJson } from "../store";
import { ROUND_HOURS } from "./pace";
import { allowance, capacity, fitBook, JOB_LABEL, learn, leftOf, note, noteSuccess, orderFor, readRefusal, usedOf, type Job, type QuotaBook } from "./quota";

/**
 * Gemini 免費 API（做法同 DTA）：結構化 JSON、模型輪替、只算成功的呼叫、每日自家上限。
 * - 用哪個模型、每天能用幾次由額度管理員決定（quota.ts）：上限從 Google 的回應學，每天自動更新；新模型考過試才加入（scout.ts）。
 * - 量大的整理工作先用 Flash Lite（免費每天各約 500 次），忙線才借 Flash（每天各約 20 次，平常留給寫文章）。
 * - Google 搜尋（grounding）在免費方案沒有額度（2026-12-19 實測 429），所以不用。
 * - 額度以「Google 專案」計算：這個網站最好用自己的專案金鑰，才不會搶到其他網站。
 */
/** 判斷專用模型（只回答是／否、選擇題的機率）：免費每天 10,000 次、每分鐘 200 次，跟上面的額度分開 */
const DECISION = "gemini-decision-2";
/** 一張圖大約的 token（medium 解析度，排隊用；實際用量以回傳的為準） */
const IMAGE_TOKENS = 1_200;
/** 留 5% 不用到頂 */
export const decisionCap = (book?: QuotaBook) => Number(process.env.DECISION_DAILY_CAP) || Math.floor((book?.decision.rpd ?? 10_000) * 0.95);

/** Google 免費額度在美西午夜（台灣 15:00／16:00）重置，用量也照美西日期算 */
export const quotaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
export const quotaHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(new Date()));
const lastCall = new Map<string, number>();
/** 判斷模型最近一分鐘送了多少 token（它卡的是每分鐘字數，不是次數） */
let spent: { at: number; n: number }[] = [];
/** 不支援 thinkingLevel 的模型 */
const noThinking = new Set<string>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Usage = Record<string, { calls: Record<string, number>; exhausted: string[]; failures: number; tokens: number; decisions?: number; decisionFails?: number; /** 各工作用了幾次 */ jobs?: Partial<Record<Job, number>>; /** 這一天的上限加總（回頭看用了幾成） */ cap?: number }>;
export type Question = { type: "noul"; instructions: string; criteria?: { true_description: string; false_description: string } } | { type: "choice"; instructions: string; criteria: Record<string, string> };
export type Answer = { type: "noul" | "choice"; noul?: number; choice?: string; probabilities?: Record<string, number>; confidence: number };
const USAGE_KEY = "gemini-usage";
export const QUOTA_KEY = "quota";
/** 每天一共能用幾次＝各模型上限加總；AI_DAILY_CAP 有設就不超過它 */
export const dailyCap = (book: QuotaBook) => Math.min(Number(process.env.AI_DAILY_CAP) || Infinity, capacity(book));
type JsonOpts = {
  /** 這是哪件工作：決定用哪一級的模型，也用來統計額度花在哪裡 */ job?: Job;
  /** 不要用這些模型（要另一個模型的第二意見） */ avoid?: string[];
  /** 一起送給 AI 看的圖片（base64）；有圖片時不開思考（實測 Flash 看圖＋思考常超過 90 秒） */ images?: { mimeType: string; data: string }[];
  /** 每次呼叫最多等幾毫秒 */ timeoutMs?: number;
};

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
  /** 額度簿：每個模型的上限（用到被擋時會更新） */
  book: QuotaBook = fitBook(null);
  calls = 0;
  /** 這次執行的截止時間（毫秒時間戳）：快到了就不再重試、不發新的呼叫 */
  deadline = Infinity;
  /** 調度員設定：呼叫間隔倍數（忙線時放慢）、次要工作額度倍數（落後時追上） */
  gapFactor = 1;
  paceBoost = 1;
  /** 替安靜時段（對照原文）留幾次，這一輪的次要工作不能用 */
  keep = 0;
  /** 今天的文章還沒寫：最後四小時也替它留著 Flash（輪數少，寫文章常常就在這時候） */
  holdFlash = false;
  private left = () => this.deadline - Date.now();
  async init() {
    const had = await readMany([USAGE_KEY, QUOTA_KEY]);
    this.usage = JSON.parse(had.get(USAGE_KEY) ?? "{}") as Usage;
    this.book = fitBook(JSON.parse(had.get(QUOTA_KEY) ?? "null") as QuotaBook | null);
    this.savedText = had.get(USAGE_KEY) ?? "";
    this.savedBook = had.get(QUOTA_KEY) ?? "";
    // 只留 30 天
    for (const d of Object.keys(this.usage)) if (d < new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)) delete this.usage[d];
    this.usage[this.day] ??= { calls: {}, exhausted: [], failures: 0, tokens: 0 };
    return this;
  }
  get today() {
    return this.usage[this.day];
  }
  /** 今天還能用幾次（所有能用的模型加起來） */
  remaining() {
    const left = Object.keys(this.book.models).reduce((n, m) => n + leftOf(this.book, this.today, m, this.day), 0);
    return Math.max(0, Math.min(left, (Number(process.env.AI_DAILY_CAP) || Infinity) - usedOf(this.today)));
  }
  private savedText = "";
  private savedBook = "";
  async save() {
    // 沒變就不寫（省 Neon）
    this.today.cap = dailyCap(this.book);
    const text = JSON.stringify(this.usage);
    if (text !== this.savedText) await writeJson(USAGE_KEY, this.usage);
    this.savedText = text;
    const book = JSON.stringify(this.book);
    if (book !== this.savedBook) await writeJson(QUOTA_KEY, this.book);
    this.savedBook = book;
  }

  /**
   * 額度平均分配（學 DTA）：次要工作（重新分類、AI 找官網、讀官網、對照原文）
   * 只能用到「到下一輪開始前」的份量，避免前幾輪就用光；最後四小時全開，當天的額度不留到過期。讀新文章不受限。
   */
  pacedLeft() {
    return Math.max(0, Math.min(this.remaining(), allowance(dailyCap(this.book), quotaHour(), this.paceBoost, ROUND_HOURS) - usedOf(this.today)) - this.keep);
  }
  decisionsLeft() {
    return this.decisionOff ? 0 : Math.max(0, decisionCap(this.book) - (this.today.decisions ?? 0));
  }

  private decisionOff = false;
  private lastDecision = 0;
  /** 排隊等到這一分鐘還放得下 n 個 token；時間不夠就回 undefined */
  private async tokens(n: number, cap: number) {
    for (;;) {
      const now = Date.now();
      spent = spent.filter((x) => x.at > now - 60_000);
      if (!spent.length || spent.reduce((a, x) => a + x.n, 0) + n <= cap) break;
      const wait = spent[0].at + 60_000 - now + 100;
      if (this.left() < wait + 20_000) return undefined;
      await sleep(wait);
    }
    const mine = { at: Date.now(), n };
    spent.push(mine);
    return mine;
  }
  /**
   * Gemini Decision 2：一次問好幾個是非題／選擇題，回傳機率。可以附一張圖一起問。
   * 失敗回傳 null（呼叫的地方要有「沒有判斷結果」時的做法）。
   */
  async decide(input: string, questions: Record<string, Question>, image?: { mimeType: string; data: string }): Promise<Record<string, Answer> | null> {
    const key = process.env.GEMINI_API_KEY;
    if (!key || !this.decisionsLeft() || !input.trim()) return null;
    const tpm = Math.floor(this.book.decision.tpm * 0.9);
    const asked = JSON.stringify(questions).length;
    const text = input.slice(0, Math.max(2_000, tpm - asked)); // 中文一個字大約 0.8 個 token，用 1 估比較保險
    for (let attempt = 0; attempt < 4; attempt++) {
      const mine = await this.tokens(Math.min(tpm, text.length + asked + (image ? IMAGE_TOKENS : 0)), tpm);
      if (!mine || this.left() < 20_000) return null;
      const wait = this.lastDecision + 350 - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastDecision = Date.now();
      try {
        const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ model: DECISION, input: image ? [{ type: "text", text }, { type: "image", data: image.data, mime_type: image.mimeType, resolution: "medium" }] : text, questions }),
          signal: AbortSignal.timeout(Math.max(5_000, Math.min(60_000, this.left() - 10_000))),
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.answers) {
          this.today.decisions = (this.today.decisions ?? 0) + 1;
          mine.n = Number(json.usage?.total_input_tokens) || mine.n;
          return json.answers as Record<string, Answer>;
        }
        this.today.decisionFails = (this.today.decisionFails ?? 0) + 1;
        if (res.status === 429) {
          const r = readRefusal(json);
          if (r.perDay || r.noFree) this.decisionOff = true;
          if (r.rpd && r.rpd !== this.book.decision.rpd) {
            note(this.book, this.day, `判斷模型：每天上限 ${this.book.decision.rpd} → ${r.rpd} 次（Google 寫的）`);
            Object.assign(this.book.decision, { rpd: r.rpd, src: "google", at: this.day });
          }
          if (r.tpm && r.tpm !== this.book.decision.tpm) {
            note(this.book, this.day, `判斷模型：每分鐘上限 ${this.book.decision.tpm} → ${r.tpm} 個 token（Google 寫的）`);
            this.book.decision.tpm = r.tpm;
          }
          if (!this.decisionOff) {
            await sleep(Math.min(60_000, (r.retryMs ?? 5_000 * (attempt + 1)) + 500));
            continue;
          }
        }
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

  async json<T>(prompt: string, schema: object, { job = "sort", avoid = [], images = [], timeoutMs = 90_000 }: JsonOpts = {}): Promise<{ data?: T; model?: string; error?: string }> {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return { error: "缺少 GEMINI_API_KEY" };
    if (this.remaining() <= 0) return { error: `今天的免費額度用完了（用了 ${usedOf(this.today)} 次）` };
    if (this.left() < 25_000) return { error: "這次執行的時間快到了" };
    const ready = (m: string) => (lastCall.get(m) ?? 0) + this.gap(m);
    const tier = (m: string) => this.book.models[m]?.tier;
    // 同一級的模型輪流用（先用等最短的），速度加倍；寫文章照品質排，不輪流
    const plan = orderFor(this.book, this.today, job, this.day, this.holdFlash ? Math.min(quotaHour(), 19) : quotaHour(), avoid);
    const order = job === "write" ? plan : [...new Set(plan.map(tier))].flatMap((t) => plan.filter((m) => tier(m) === t).sort((a, b) => ready(a) - ready(b)));
    if (process.env.GEMINI_MODEL && !avoid.includes(process.env.GEMINI_MODEL)) order.unshift(process.env.GEMINI_MODEL);
    const errors: string[] = [];
    // 所有模型都忙線（503／每分鐘上限）時，整輪等一下再試，最多 3 輪
    for (let round = 0; round < 3; round++) {
      if (round) {
        if (this.left() < round * 20_000 + 40_000) break; // 時間不夠等了
        await sleep(round * 20_000);
      }
      const busy = errors.length;
      const r = await this.tryModels<T>(key, prompt, schema, order, errors, job, images, timeoutMs);
      if (r) return r;
      const onlyBusy = errors.slice(busy).every((e) => / (503|429|500|502|504) /.test(e) || /aborted|timeout|fetch failed/i.test(e));
      if (!onlyBusy || order.every((m) => this.today.exhausted.includes(m))) break;
    }
    return { error: errors.join("；") || `沒有可用的模型（${JOB_LABEL[job]}；今天的免費額度可能用完了）` };
  }
  /** 同一個模型兩次呼叫之間至少隔多久（照每分鐘上限，多留 7%） */
  private gap = (m: string) => (64_500 / (this.book.models[m]?.rpm ?? 5)) * this.gapFactor;

  /** 被拒絕：學上限，決定這個模型今天還用不用 */
  private refused(model: string, body: unknown) {
    const r = readRefusal(body);
    const calls = this.today.calls[model] ?? 0;
    learn(this.book, model, r, calls, this.day);
    const rpd = this.book.models[model]?.rpd ?? 0;
    // 額度日剛開始就說用完：多半是還沒重置（實際碰過晚一小時），先休息半小時，不要整天不用
    if (r.perDay && quotaHour() < 2 && calls < rpd / 2) lastCall.set(model, Date.now() + 30 * 60_000);
    else if (r.perDay || r.noFree) this.today.exhausted.push(model);
    else lastCall.set(model, Date.now() + Math.min(60_000, Math.max(15_000, r.retryMs ?? 0)));
  }

  private async tryModels<T>(key: string, prompt: string, schema: object, order: string[], errors: string[], job: Job, images: { mimeType: string; data: string }[] = [], timeoutMs = 90_000): Promise<{ data: T; model: string } | null> {
    for (const [i, model] of order.entries()) {
      if (this.today.exhausted.includes(model)) continue;
      for (const thinking of images.length || noThinking.has(model) ? [false] : [true, false]) {
        // 先預約時段再等：同時進行的工作不會擠在同一個模型上
        const slot = Math.max(Date.now(), (lastCall.get(model) ?? 0) + this.gap(model));
        const wait = slot - Date.now();
        // 這個模型要等很久：換下一個
        if (wait > this.left() - 20_000 || (wait > 45_000 && i < order.length - 1)) {
          errors.push(`${model}: 429 休息中`);
          break;
        }
        lastCall.set(model, slot);
        if (wait > 0) await sleep(wait);
        // Lite 平常 1～3 秒就回，偶爾會卡住不回（實測卡滿兩分鐘）：短的工作 35 秒沒回就換下一個
        const quick = (job === "check" || job === "sort") && !images.length && this.book.models[model]?.tier === "lite";
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              contents: [{ parts: [...images.map((i) => ({ inlineData: i })), { text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1, ...(thinking && { thinkingConfig: { thinkingLevel: "low" } }) },
            }),
            signal: AbortSignal.timeout(Math.max(5_000, Math.min(quick ? 35_000 : timeoutMs, this.left() - 10_000))),
            cache: "no-store",
          });
          const json = await res.json().catch(() => ({}));
          if (res.status === 400 && thinking) {
            noThinking.add(model); // 不支援 thinkingLevel → 不帶再試，之後也不帶
            continue;
          }
          if (res.status !== 200) {
            this.today.failures++;
            if (res.status === 429) this.refused(model, json);
            else if (res.status === 404) this.today.exhausted.push(model); // 模型已不開放 → 今天不再試（明天點名會更新）
            else if (res.status >= 500) lastCall.set(model, Date.now() + 15_000); // 忙線：這個模型先休息
            errors.push(`${model}: ${res.status} ${String(json?.error?.message ?? "").split("\n")[0].slice(0, 80)}`);
            break;
          }
          this.today.calls[model] = (this.today.calls[model] ?? 0) + 1;
          noteSuccess(this.book, model, this.today.calls[model], this.day);
          (this.today.jobs ??= {})[job] = (this.today.jobs[job] ?? 0) + 1;
          this.today.tokens += Number(json?.usageMetadata?.totalTokenCount ?? 0);
          this.calls++;
          const text: string = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string; thought?: boolean }) => (p.thought ? "" : (p.text ?? ""))).join("") ?? "";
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
