import "server-only";

/**
 * 額度管理員：Google 不提供「查免費上限」的 API（只有登入 AI Studio 才看得到），所以從 Google 的回應自己學。
 * - 每天點名一次可用的模型：新模型先考試，考過才用；下架、沒有免費額度的自動跳過；別名（-latest）跟本尊共用額度，不重複算。
 * - 被擋（429）時讀 Google 附的上限數字（quotaValue）；沒附數字就用「今天成功幾次才被擋」推算。
 * - 上限照每個模型分開記，調度員用它算今天一共能用幾次、每件工作分到多少。
 * 這個檔案只有規則，不連網路、不碰資料庫（點名和考試在 scout.ts）。
 */

/** lite＝量大的整理工作；flash＝寫文章、官網查證；extra＝新一代或開源模型，考過才幫忙對照原文 */
export type Tier = "lite" | "flash" | "extra";
export type ModelState = "ok" | "new" | "alias" | "nofree" | "gone" | "weak";
export type ModelQuota = {
  tier: Tier;
  state: ModelState;
  /** 每天最多幾次 */
  rpd: number;
  /** 每分鐘最多幾次 */
  rpm: number;
  /** 上限怎麼來的：google＝拒絕訊息寫的、learned＝用到被擋推算的、guess＝還沒被擋過，先用一般值 */
  src: "google" | "learned" | "guess";
  /** 別名：跟哪個模型共用額度 */
  of?: string;
  /** 上限最後一次更新 */
  at?: string;
  /** 一天最多成功過幾次 */
  best?: number;
  /** 考試：幾分、花幾秒、哪天考的、下次哪天再考 */
  exam?: { score: number; sec: number; at: string };
  next?: string;
  why?: string;
};
export type QuotaBook = { models: Record<string, ModelQuota>; decision: Pick<ModelQuota, "rpd" | "rpm" | "src" | "at"> & { /** 每分鐘最多幾個 token（2026-12-28 Google 的拒絕訊息寫的） */ tpm: number }; listAt?: string; log: { at: string; text: string }[] };

const BASE: Record<Tier, { rpd: number; rpm: number }> = { lite: { rpd: 500, rpm: 15 }, flash: { rpd: 20, rpm: 5 }, extra: { rpd: 20, rpm: 5 } };
const SEED: [string, Tier][] = [
  ["gemini-3.5-flash-lite", "lite"],
  ["gemini-3.1-flash-lite", "lite"],
  ["gemini-3.8-flash", "flash"],
  ["gemini-3.7-flash", "flash"],
  ["gemini-3.6-flash", "flash"],
  ["gemini-3.5-flash", "flash"],
  ["gemini-3-flash-preview", "flash"],
];
export const newQuota = (tier: Tier, state: ModelState): ModelQuota => ({ tier, state, ...BASE[tier], src: "guess" });
export const emptyBook = (): QuotaBook => ({ models: Object.fromEntries(SEED.map(([m, t]) => [m, newQuota(t, "ok")])), decision: { rpd: 10_000, rpm: 200, tpm: 50_000, src: "guess" }, log: [] });
/** 資料庫讀到的（可能是舊版、缺欄位）補齊 */
export const fitBook = (b: Partial<QuotaBook> | null | undefined): QuotaBook => {
  const base = emptyBook();
  return { ...base, ...b, models: { ...base.models, ...b?.models }, decision: { ...base.decision, ...b?.decision }, log: b?.log ?? [] };
};

/** 能拿來整理文字的模型是哪一級；圖片、語音、影片、研究專用，還有 -latest 別名都不用 */
export function tierOf(name: string): Tier | undefined {
  if (/latest|image|tts|audio|live|embed|robotics|computer|transcribe|custom|omni|research|preview-\d|decision/.test(name)) return undefined;
  if (/^gemini-\d+(\.\d+)?-flash-lite$/.test(name)) return "lite";
  if (/^gemini-\d+(\.\d+)?-flash(-preview)?$/.test(name)) return "flash";
  // 新一代不叫 flash／pro（gemini-helium、gemini-4-hydrogen）；gemma 是開源模型
  if (/^gemini-(\d+(\.\d+)?-)?(?!pro\b|flash\b)[a-z]+$/.test(name) || /^gemma-\d+(\.\d+)?-.+-it$/.test(name)) return "extra";
  return undefined;
}

/* ───────── 讀懂 Google 的拒絕訊息 ───────── */

export type Refusal = { /** 今天的額度用完 */ perDay: boolean; /** 這一分鐘太快 */ perMinute: boolean; /** 這個模型根本沒有免費額度 */ noFree: boolean; rpd?: number; rpm?: number; /** 每分鐘幾個 token */ tpm?: number; /** 被擋的是字數不是次數：不能拿來推算次數上限 */ byTokens?: true; /** Google 說幾毫秒後再試 */ retryMs?: number };
type Violation = { quotaId?: string; quotaValue?: string | number };
export function readRefusal(body: unknown): Refusal {
  const err = (body as { error?: { message?: string; details?: Record<string, unknown>[] } })?.error;
  const list = (err?.details ?? []).flatMap((d) => (Array.isArray(d.violations) ? (d.violations as Violation[]) : []));
  const hit = (re: RegExp) => list.find((v) => re.test(v.quotaId ?? ""));
  const num = (v?: Violation) => (v?.quotaValue === undefined || !Number.isFinite(Number(v.quotaValue)) ? undefined : Number(v.quotaValue));
  const day = hit(/Request.*PerDay/i);
  const minute = hit(/Request.*PerMinute/i);
  const msg = err?.message ?? "";
  // 上限是 0 的時候 Google 不附數字，而且每天、每分鐘四種限制一次全列出來
  const zero = /limit:\s*0\b/.test(msg) || (Boolean(day && minute) && num(day) === undefined && num(minute) === undefined);
  // 判斷模型沒有細節，數字寫在句子裡：「(limit: 50000 input tokens per minute on Free Tier). Please retry in 3s」
  const said = msg.match(/limit:\s*([\d,]+)\s+(?:input\s+)?(tokens|requests)\s+per\s+(minute|day)/i);
  const n = said ? Number(said[1].replace(/,/g, "")) : 0;
  const inMsg = n > 0 ? (said![2].toLowerCase() === "tokens" ? (said![3].toLowerCase() === "minute" ? { tpm: n } : {}) : said![3].toLowerCase() === "minute" ? { rpm: n } : { rpd: n }) : {};
  const again = msg.match(/retry in ([\d.]+)\s*(ms|s|m)\b/i);
  const wait = again && !list.length ? `${parseFloat(again[1]) * (again[2] === "ms" ? 0.001 : again[2] === "m" ? 60 : 1)}s` : (err?.details ?? []).map((d) => String(d.retryDelay ?? "")).find(Boolean);
  const tokenDay = !day && Boolean(hit(/Token.*PerDay/i));
  const perDay = Boolean(day) || tokenDay || (!list.length && /PerDay|per day/i.test(JSON.stringify(body ?? "")));
  return {
    noFree: zero,
    perDay: perDay && !zero,
    perMinute: !perDay && !zero,
    ...inMsg,
    ...(num(day) !== undefined && { rpd: num(day) }),
    ...(num(minute) !== undefined && { rpm: num(minute) }),
    ...(tokenDay && { byTokens: true as const }),
    ...(wait && { retryMs: Math.round(parseFloat(wait) * 1000) || undefined }),
  };
}

export const note = (book: QuotaBook, at: string, text: string) => {
  book.log = [{ at, text }, ...book.log.filter((x) => x.text !== text)].slice(0, 30);
};
export const short = (m: string) => m.replace(/^gemini-/, "");

/** 被擋了：更新這個模型的上限。calls＝今天成功幾次 */
export function learn(book: QuotaBook, model: string, r: Refusal, calls: number, today: string) {
  const q = book.models[model];
  if (!q) return;
  if (r.noFree) {
    note(book, today, `${short(model)}：沒有免費額度，不用了（兩週後再看一次）`);
    Object.assign(q, { state: "nofree", rpd: 0, src: "google", at: today, next: plus(today, 14) });
    return;
  }
  if (r.rpm && r.rpm !== q.rpm) {
    note(book, today, `${short(model)}：每分鐘上限 ${q.rpm} → ${r.rpm} 次`);
    q.rpm = r.rpm;
  }
  if (!r.perDay || r.byTokens) return;
  // 沒附數字：成功次數太少的多半是剛重置還沒生效，不能當成上限
  const rpd = r.rpd ?? (calls >= Math.min(10, q.rpd / 2) ? calls : undefined);
  if (rpd === undefined) return;
  if (rpd !== q.rpd) note(book, today, `${short(model)}：每天上限 ${q.rpd} → ${rpd} 次（${r.rpd !== undefined ? "Google 寫的" : "用到被擋推算的"}）`);
  Object.assign(q, { rpd, src: r.rpd !== undefined ? "google" : "learned", at: today });
}
/** 成功了：比記錄的上限還多，表示上限調高了 */
export function noteSuccess(book: QuotaBook, model: string, calls: number, today: string) {
  const q = book.models[model];
  if (!q) return;
  q.best = Math.max(q.best ?? 0, calls);
  if (calls > q.rpd) Object.assign(q, { rpd: calls, src: "learned", at: today });
}

export const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);

/* ───────── 今天還能用幾次 ───────── */

type Day = { calls: Record<string, number>; exhausted: string[] };
/** 這一級能用的模型，好的（新的）在前 */
export const roster = (book: QuotaBook, tier: Tier) =>
  Object.entries(book.models)
    .filter(([, q]) => q.tier === tier && q.state === "ok")
    .map(([m]) => m)
    .sort((a, b) => version(b) - version(a) || a.localeCompare(b));
const version = (m: string) => Number(m.match(/\d+(\.\d+)?/)?.[0] ?? 0);

/** 一個模型今天還剩幾次；上限是猜的，用到猜的數字還沒被擋就繼續試 */
export function leftOf(book: QuotaBook, day: Day, model: string, today: string): number {
  const q = book.models[model];
  if (!q || q.state !== "ok" || day.exhausted.includes(model)) return 0;
  const left = q.rpd - (day.calls[model] ?? 0);
  // Google 寫的數字用到就停（不浪費一次失敗）；兩週沒更新的再往上試，免得上限調高了不知道
  const sure = q.src === "google" && Boolean(q.at) && q.at! > plus(today, -14);
  return sure ? Math.max(0, left) : Math.max(1, left);
}
/** 每天一共能用幾次（各模型上限加總） */
export const capacity = (book: QuotaBook, tiers: Tier[] = ["lite", "flash", "extra"]) => Object.values(book.models).reduce((n, q) => n + (q.state === "ok" && tiers.includes(q.tier) ? q.rpd : 0), 0);
export const usedOf = (day: Day | undefined) => (day ? Object.values(day.calls).reduce((a, b) => a + b, 0) : 0);

/* ───────── 分配：哪件工作可以用哪一級、用多少 ───────── */

/** read＝讀新文章、write＝寫文章、official＝官網查證、look＝看圖片（菜單、活動照）、check＝對照原文、second＝第二次細讀、sort＝分類整理 */
export type Job = "read" | "write" | "official" | "look" | "check" | "second" | "sort";
export const JOB_LABEL: Record<Job, string> = { read: "讀新文章", write: "寫文章", official: "官網查證", look: "看圖片", check: "對照原文", second: "二次細讀", sort: "分類整理" };
/** Flash 一天才幾十次：平常留給寫文章；額度日的最後四小時（台灣約 11～15 點，文章已經寫完）開放給所有工作用完 */
export const FLASH_KEEP = 6;
export const lastHours = (hour: number) => hour >= 20;
export function orderFor(book: QuotaBook, day: Day, job: Job, today: string, hour: number, avoid: string[] = []): string[] {
  const has = (m: string) => !avoid.includes(m) && leftOf(book, day, m, today) > 0;
  const spare = (m: string) => has(m) && (lastHours(hour) || leftOf(book, day, m, today) > FLASH_KEEP);
  const [lite, flash, extra] = (["lite", "flash", "extra"] as const).map((t) => roster(book, t));
  if (job === "write") return [...flash.filter(has), ...lite.filter(has)];
  // 對照原文、二次細讀：Lite 用完還有新一代模型可以接（實測準，但一次要四十幾秒）
  if (job === "check" || job === "second") return [...lite.filter(has), ...extra.filter(has), ...flash.filter(spare)];
  if (job === "official") return [...flash.filter(spare), ...lite.filter(has)];
  return [...lite.filter(has), ...flash.filter(spare)];
}

/** 到下一輪開始前可以用掉幾次（ahead＝大約隔幾小時才有下一輪）：照時間平均，最後四小時全開 */
export const allowance = (cap: number, hour: number, boost = 1, ahead = 1) => (lastHours(hour) ? cap : Math.min(cap, Math.floor(((cap * Math.min(24, hour + ahead)) / 24) * boost)));
