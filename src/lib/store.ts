import "server-only";
import type { AskStatus } from "./asks";
import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * 資料庫：
 * - 正式環境：Neon Postgres（Vercel Marketplace 開通後自動帶入 DATABASE_URL）。
 *   和 DTA 的 Upstash 分開，一邊額度出問題不會拖垮另一邊（2026-12-16 DTA 事故的教訓）。
 * - 本機沒設定時：存成 .data/*.json，方便開發測試。
 * 用法是簡單的「鍵 → JSON」：一張 kv 表、一張 locks 表。
 * 規則：讀取失敗一律丟 StorageError，絕不當作「沒有資料」，否則頁面會被空資料蓋掉。
 */
export class StorageError extends Error {}

type Row = Record<string, unknown>;
type Runner = (text: string, params?: unknown[]) => Promise<Row[]>;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS locks (
    key TEXT PRIMARY KEY,
    until TIMESTAMPTZ NOT NULL
  )`,
  // 網友回報（👍 還有／👎 好像沒有了／📱 App 裡另有優惠）：網站只新增，agent 每輪讀新的
  `CREATE TABLE IF NOT EXISTS reports (
    id BIGSERIAL PRIMARY KEY,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    slug TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    who TEXT NOT NULL
  )`,
  // 「幫我找這家」：同一家店只有一筆；n＝這個人今天的第幾家。(day, who, n) 不能重複，同時送很多次也不會超過上限
  `CREATE TABLE IF NOT EXISTS asks (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    who TEXT NOT NULL,
    day TEXT NOT NULL,
    n INT NOT NULL,
    status TEXT NOT NULL DEFAULT 'wait',
    note TEXT NOT NULL DEFAULT '',
    slug TEXT NOT NULL DEFAULT '',
    site TEXT NOT NULL DEFAULT '',
    done_on TEXT NOT NULL DEFAULT '',
    UNIQUE (day, who, n)
  )`,
];

const dbUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
export const storeKind = () => (dbUrl() ? "postgres" : "file");

const g = globalThis as unknown as { __brDb?: Promise<Runner> };

/** 測試用：可以換成其他 Postgres（例如 PGlite） */
export function setRunnerForTest(run: Runner) {
  g.__brDb = Promise.resolve(run);
}

async function createRunner(): Promise<Runner> {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(dbUrl());
  return async (text, params = []) => (await sql.query(text, params)) as Row[];
}

const NO_TABLE = /relation "?\w+"? does not exist/i;
/** 網路閃一下、資料庫剛醒：等一下再試就好。額度用完、語法錯不在這裡（重試只會更糟） */
const TRANSIENT = /fetch failed|terminated|ECONN|ETIMEDOUT|EAI_AGAIN|socket|network|timed? ?out|connection|HTTP status 5\d\d|too many clients|starting up/i;
const HOPELESS = /quota|exceeded|402|password|authentication/i;
const RETRY_MS = [400, 1500];

/**
 * 資料庫醒著多久（估計值）：Neon 最後一次查詢後再等 5 分鐘才休眠。
 * 免費額度算的是「醒著的時間」，不是程式跑的時間 → 中間不查資料庫，跑再久也不多花。
 */
const IDLE_MS = 5 * 60_000;
const awake = { ms: 0, until: 0 };
function touch(now = Date.now()) {
  const end = now + IDLE_MS;
  awake.ms += end - Math.max(now, awake.until);
  awake.until = end;
}
export const awakeMs = () => awake.ms;

/** again＝做兩次結果也一樣的指令（讀取、整筆覆寫）才重試；新增一筆、搶鎖不重試 */
async function q(text: string, params: unknown[] = [], again = false): Promise<Row[]> {
  touch();
  for (let n = 0; ; n++) {
    try {
      g.__brDb ??= createRunner().catch((e) => {
        g.__brDb = undefined;
        throw e;
      });
      const run = await g.__brDb;
      try {
        return await run(text, params);
      } catch (e) {
        // 新資料庫還沒有表格：建好再做一次。平常不用每次開機都送建表指令
        if (!NO_TABLE.test((e as Error).message)) throw e;
        for (const stmt of SCHEMA) await run(stmt);
        return await run(text, params);
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (again && n < RETRY_MS.length && TRANSIENT.test(msg) && !HOPELESS.test(msg)) {
        await new Promise((r) => setTimeout(r, RETRY_MS[n]));
        continue;
      }
      throw new StorageError(`資料庫錯誤：${msg.slice(0, 160)}`);
    }
  }
}

export const SCHEMA_SQL = SCHEMA;

const DIR = path.join(process.cwd(), ".data");
const file = (key: string) => path.join(DIR, `${key.replace(/[^a-z0-9:_-]/gi, "_").replace(/:/g, "__")}.json`);

/** 沒有這筆 → null；連不上或資料壞掉 → 丟 StorageError */
export async function readJson<T>(key: string): Promise<T | null> {
  let text: string | null;
  if (dbUrl() || g.__brDb) {
    const rows = await q("SELECT value FROM kv WHERE key = $1", [key], true);
    text = rows.length ? String(rows[0].value) : null;
  } else {
    try {
      text = await fs.readFile(file(key), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") text = null;
      else throw new StorageError(`讀檔失敗：${key}`);
    }
  }
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new StorageError(`資料格式壞掉：${key}`);
  }
}

export async function writeJson(key: string, value: unknown) {
  const text = JSON.stringify(value);
  if (dbUrl() || g.__brDb) {
    await q("INSERT INTO kv (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [key, text], true);
  } else {
    await fs.mkdir(DIR, { recursive: true });
    const f = file(key);
    await fs.writeFile(`${f}.tmp`, text);
    await fs.rename(`${f}.tmp`, f);
  }
}

/** 一次讀很多筆（一次查詢）；沒有的鍵不會出現在結果裡。任何一筆壞掉就丟錯 */
export async function readMany(keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (dbUrl() || g.__brDb) {
    for (const r of await q("SELECT key, value FROM kv WHERE key = ANY($1)", [keys], true)) out.set(String(r.key), String(r.value));
  } else {
    for (const k of keys) {
      const v = await readJson<unknown>(k);
      if (v !== null) out.set(k, JSON.stringify(v));
    }
  }
  return out;
}

/** 一次寫很多筆：同一個指令，全部成功或全部不寫（不會優惠寫進去、分店卻沒寫到） */
export async function writeMany(rows: { key: string; text: string }[]) {
  if (!rows.length) return;
  if (dbUrl() || g.__brDb) {
    await q("INSERT INTO kv (key, value, updated_at) SELECT t.key, t.value, now() FROM unnest($1::text[], $2::text[]) AS t(key, value) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [rows.map((r) => r.key), rows.map((r) => r.text)], true);
    return;
  }
  for (const r of rows) await writeJson(r.key, JSON.parse(r.text));
}

/** 備份用：整個 kv 表（鍵 → 原始 JSON 文字）。讀不到就丟錯，不會回傳半套 */
export async function dumpAll(): Promise<{ key: string; value: string; updatedAt: string }[]> {
  if (dbUrl() || g.__brDb) {
    const rows = await q("SELECT key, value, updated_at FROM kv ORDER BY key", [], true);
    return rows.map((r) => ({ key: String(r.key), value: String(r.value), updatedAt: new Date(r.updated_at as string).toISOString() }));
  }
  let names: string[] = [];
  try {
    names = (await fs.readdir(DIR)).filter((n) => n.endsWith(".json"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new StorageError("讀資料夾失敗");
  }
  const out = [];
  for (const n of names) {
    const f = path.join(DIR, n);
    const [value, st] = await Promise.all([fs.readFile(f, "utf8"), fs.stat(f)]);
    out.push({ key: n.slice(0, -5).replace(/__/g, ":"), value, updatedAt: st.mtime.toISOString() });
  }
  return out;
}

/** 還原用：一次寫回很多筆（原始 JSON 文字，不重新編碼）；全部成功或全部不寫 */
export async function restoreAll(rows: { key: string; value: string }[]) {
  for (const r of rows) JSON.parse(r.value); // 壞掉的資料不要寫回去：先全部檢查完才動資料庫
  if (dbUrl() || g.__brDb) return writeMany(rows.map((r) => ({ key: r.key, text: r.value })));
  await fs.mkdir(DIR, { recursive: true });
  for (const r of rows) await fs.writeFile(file(r.key), r.value);
}

/* ───────── 網友回報 ───────── */
export type Report = { id: number; at: string; slug: string; kind: "ok" | "gone" | "app"; text: string; who: string };
const REPORTS_FILE = () => path.join(DIR, "_reports.jsonl");

export async function addReport(r: Omit<Report, "id" | "at">) {
  if (dbUrl() || g.__brDb) {
    await q("INSERT INTO reports (slug, kind, text, who) VALUES ($1, $2, $3, $4)", [r.slug, r.kind, r.text, r.who]);
    return;
  }
  await fs.mkdir(DIR, { recursive: true });
  const all = await reportsAfter(0).catch(() => []);
  await fs.appendFile(REPORTS_FILE(), JSON.stringify({ ...r, id: (all.at(-1)?.id ?? 0) + 1, at: new Date().toISOString() }) + "\n");
}

/** id 大於 after 的回報（舊的在前） */
export async function reportsAfter(after: number, limit = 500): Promise<Report[]> {
  if (dbUrl() || g.__brDb) {
    const rows = await q("SELECT id, at, slug, kind, text, who FROM reports WHERE id > $1 ORDER BY id LIMIT $2", [after, limit], true);
    return rows.map((r) => ({ id: Number(r.id), at: new Date(r.at as string).toISOString(), slug: String(r.slug), kind: r.kind as Report["kind"], text: String(r.text), who: String(r.who) }));
  }
  try {
    const lines = (await fs.readFile(REPORTS_FILE(), "utf8")).split("\n").filter(Boolean);
    return lines.map((l) => JSON.parse(l) as Report).filter((r) => r.id > after).slice(0, limit);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new StorageError("讀回報失敗");
  }
}

/** 清掉太舊的回報（agent 已經統計過） */
export async function pruneReports(days: number) {
  if (dbUrl() || g.__brDb) await q("DELETE FROM reports WHERE at < now() - make_interval(days => $1)", [days], true);
}

/* ───────── 幫我找這家 ───────── */
export type Ask = { key: string; name: string; who: string; day: string; n: number; status: AskStatus; note: string; slug: string; site: string; done_on: string };
const ASKS = "_asks";
const readAsks = async () => (await readJson<Ask[]>(ASKS)) ?? [];
const onPg = () => Boolean(dbUrl() || g.__brDb);
const toAsk = (r: Row) => ({ ...r, n: Number(r.n) }) as unknown as Ask;

/** 登記一家店。已經有人找過的不佔次數；mine＝這個人今天用掉幾次，total＝全站今天幾家 */
export async function addAsk(a: Pick<Ask, "key" | "name" | "who" | "day">, perPerson: number, perDay: number): Promise<{ added: boolean; ask?: Ask; mine: number; total: number }> {
  if (!onPg()) {
    const all = await readAsks();
    const mine = all.filter((x) => x.day === a.day && x.who === a.who).length;
    const total = all.filter((x) => x.day === a.day).length;
    const old = all.find((x) => x.key === a.key);
    if (old || mine >= perPerson || total >= perDay) return { added: false, ask: old, mine, total };
    const ask: Ask = { ...a, n: mine + 1, status: "wait", note: "", slug: "", site: "", done_on: "" };
    await writeJson(ASKS, [...all, ask]);
    return { added: true, ask, mine: mine + 1, total: total + 1 };
  }
  for (let i = 0; ; i++) {
    // 查和寫在同一句裡做完；兩個請求同時進來會搶到同一個 n，只有一個寫得進去，另一個重算
    const rows = await q(
      `INSERT INTO asks (key, name, who, day, n)
       SELECT $1, $2, $3, $4, c.mine + 1 FROM (SELECT count(*) FILTER (WHERE who = $3) AS mine, count(*) AS total FROM asks WHERE day = $4) c
       WHERE c.mine < $5 AND c.total < $6
       ON CONFLICT DO NOTHING RETURNING *`,
      [a.key, a.name, a.who, a.day, perPerson, perDay],
    );
    const [c] = await q("SELECT count(*) FILTER (WHERE who = $1) AS mine, count(*) AS total FROM asks WHERE day = $2", [a.who, a.day], true);
    const mine = Number(c.mine);
    const total = Number(c.total);
    if (rows.length) return { added: true, ask: toAsk(rows[0]), mine, total };
    const [ask] = await asksOf([a.key]);
    if (ask || mine >= perPerson || total >= perDay || i >= 5) return { added: false, ask, mine, total };
  }
}
export async function asksOf(keys: string[]): Promise<Ask[]> {
  if (!onPg()) return (await readAsks()).filter((x) => keys.includes(x.key));
  return (await q("SELECT * FROM asks WHERE key = ANY($1)", [keys], true)).map(toAsk);
}
/** 還沒查的在前、先登記的先查；status 不給就是全部（後台看） */
export async function listAsks(limit: number, status?: AskStatus): Promise<Ask[]> {
  if (!onPg()) return (await readAsks()).filter((x) => !status || x.status === status).sort((a, b) => (status ? a.day.localeCompare(b.day) : b.day.localeCompare(a.day))).slice(0, limit);
  return (await (status ? q("SELECT * FROM asks WHERE status = $2 ORDER BY day, n LIMIT $1", [limit, status], true) : q("SELECT * FROM asks ORDER BY day DESC, n DESC LIMIT $1", [limit], true))).map(toAsk);
}
export async function finishAsk(key: string, r: Pick<Ask, "status" | "note" | "slug" | "site" | "done_on">) {
  if (!onPg()) return writeJson(ASKS, (await readAsks()).map((x) => (x.key === key ? { ...x, ...r } : x)));
  await q("UPDATE asks SET status = $2, note = $3, slug = $4, site = $5, done_on = $6 WHERE key = $1", [key, r.status, r.note, r.slug, r.site, r.done_on], true);
}
/** 查不到的留 30 天（之後可以再請網站找一次），其他留 90 天 */
export async function pruneAsks(today: string) {
  const ago = (n: number) => new Date(Date.parse(today) - n * 86400_000).toISOString().slice(0, 10);
  if (!onPg()) {
    const all = await readAsks();
    const keep = all.filter((x) => x.day >= ago(x.status === "found" ? 90 : 30));
    if (keep.length < all.length) await writeJson(ASKS, keep);
    return;
  }
  await q("DELETE FROM asks WHERE day < $1 OR (status <> 'found' AND day < $2)", [ago(90), ago(30)], true);
}

/** 簡單的鎖：同一時間只跑一個每日流程（Vercel Cron 偶爾會重送） */
export async function tryLock(key: string, seconds: number): Promise<boolean> {
  if (!dbUrl() && !g.__brDb) return true;
  const rows = await q(
    `INSERT INTO locks (key, until) VALUES ($1, now() + make_interval(secs => $2))
     ON CONFLICT (key) DO UPDATE SET until = EXCLUDED.until WHERE locks.until < now()
     RETURNING key`,
    [key, seconds],
  );
  return rows.length > 0;
}
export async function unlock(key: string) {
  if (dbUrl() || g.__brDb) await q("DELETE FROM locks WHERE key = $1", [key], true);
}
