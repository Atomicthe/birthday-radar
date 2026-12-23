import "server-only";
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

/** again＝做兩次結果也一樣的指令（讀取、整筆覆寫）才重試；新增一筆、搶鎖不重試 */
async function q(text: string, params: unknown[] = [], again = false): Promise<Row[]> {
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
