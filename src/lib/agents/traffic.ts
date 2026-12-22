import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readJson, writeJson } from "../store";

/**
 * 流量觀察（給後台看）：GitHub Actions 每輪抓一次，存在資料庫 kv "traffic"，後台只讀資料庫（看後台不多花額度）。
 * - Vercel Web Analytics（免費方案可查）：每日瀏覽與訪客、熱門頁面、從哪裡來、裝置、國家。
 * - Vercel 額度（整個團隊共用，標出本站占多少）：一天一次，用 Vercel CLI 的 billing usage。
 * 需要 GitHub secret VERCEL_TOKEN（Vercel 帳號設定 → Tokens 建立）；沒有就略過。
 * 團隊與專案 ID 不是機密（網址上就看得到），寫在這裡，可用環境變數覆蓋。
 */

const TEAM = process.env.VERCEL_TEAM_ID || "team_EVhNpPTxYDKVHg3nZ6SsG1x1";
const PROJECT = process.env.VERCEL_PROJECT_ID || "prj_FgJb4qMWpAyfJjOpmeCcwDhKK7sS";
const PV = "vercel.analytics.page_view.count";

export type Row = { k: string; n: number };
export type UsageItem = { name: string; unit: string; used: number; included: number; percent: number; mine?: number };
export type Traffic = {
  at: string;
  daily: { d: string; views: number; visitors: number }[]; // 最近 30 天（UTC 日期）
  pages7: Row[];
  pages30: Row[];
  referrers: Row[];
  devices: Row[];
  countries: Row[];
  utm: Row[];
  usage?: { at: string; items: UsageItem[] };
  error?: string;
};

async function query(body: object, days: number): Promise<{ summary?: Record<string, unknown>[]; data?: Record<string, unknown>[]; error?: { message?: string } }> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400_000);
  const r = await fetch(`https://api.vercel.com/metrics/v1?teamId=${TEAM}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.VERCEL_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ ...body, scope: { ownerId: TEAM, projectIds: [PROJECT] }, timeRange: { start: start.toISOString(), end: end.toISOString() } }),
    signal: AbortSignal.timeout(30_000),
  });
  const j = (await r.json().catch(() => ({}))) as { summary?: Record<string, unknown>[]; data?: Record<string, unknown>[]; error?: { message?: string } };
  if (!r.ok) throw new Error(`Vercel metrics ${r.status}：${j.error?.message ?? ""}`.slice(0, 120));
  return j;
}
const views = { metric: PV, aggregation: "count" };
async function top(dim: string, days: number, limit: number): Promise<Row[]> {
  const j = await query({ metrics: { v: views }, outputs: ["v"], groupBy: [dim], orderBy: [{ metric: "v", direction: "desc" }], rowLimit: limit }, days);
  return (j.summary ?? []).map((x) => ({ k: String(x[dim] ?? ""), n: Number(x.v ?? 0) })).filter((x) => x.n > 0);
}

/** 用 Vercel CLI 讀額度（跟 `vercel billing usage` 一樣的數字）；一天一次 */
async function usage(): Promise<UsageItem[]> {
  const run = promisify(execFile);
  const { stdout } = await run("npx", ["--yes", "vercel@69", "billing", "usage", "--group-by", "project", "--json", "--token", process.env.VERCEL_TOKEN!, "--scope", TEAM], { timeout: 180_000, maxBuffer: 4_000_000, shell: process.platform === "win32" });
  const j = JSON.parse(stdout.slice(stdout.indexOf("{"))) as { allowances?: { name: string; unit: string; used: number; included: number; percentUsed: number; groups?: { id: string | null; used: number }[] }[] };
  return (j.allowances ?? []).map((a) => ({ name: a.name, unit: a.unit, used: a.used, included: a.included, percent: a.percentUsed, mine: a.groups?.find((g) => g.id === PROJECT)?.used }));
}

/** 抓流量（50 分鐘內抓過就略過）；回傳一句記錄 */
export async function collectTraffic(): Promise<string> {
  if (!process.env.VERCEL_TOKEN) return "流量：沒有 VERCEL_TOKEN，略過";
  const old = await readJson<Traffic>("traffic").catch(() => null);
  if (old && Date.now() - Date.parse(old.at) < 50 * 60_000) return "";
  try {
    // 每日分組以 UTC 日期計（API 還不支援台灣時區；台灣早上 8 點換日）
    const ts = await query({ metrics: { v: views, u: { metric: PV, aggregation: "unique", dimensions: ["visitorId"] } }, outputs: ["v", "u"], bucketSeconds: 86400 }, 30);
    const daily = (ts.data ?? []).map((x) => ({ d: String(x.timestamp).slice(0, 10), views: Number(x.v ?? 0), visitors: Number(x.u ?? 0) }));
    const [pages7, pages30, referrers, devices, countries, utm] = await Promise.all([top("requestPath", 7, 20), top("requestPath", 30, 60), top("referrerHostname", 30, 12), top("deviceType", 30, 5), top("country", 30, 8), top("utmSource", 30, 8)]);
    let u = old?.usage;
    if (!u || Date.now() - Date.parse(u.at) > 20 * 3600_000) {
      const items = await usage().catch(() => null);
      if (items?.length) u = { at: new Date().toISOString(), items };
    }
    const t: Traffic = { at: new Date().toISOString(), daily, pages7, pages30, referrers, devices, countries, utm: utm.filter((x) => x.k), ...(u && { usage: u }) };
    await writeJson("traffic", t);
    const sum = daily.slice(-7).reduce((n, x) => n + x.views, 0);
    return `流量：近 7 天 ${sum} 次瀏覽`;
  } catch (e) {
    return `流量：抓取失敗（${(e as Error).message.slice(0, 80)}）`;
  }
}
