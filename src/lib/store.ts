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
  const run: Runner = async (text, params = []) => (await sql.query(text, params)) as Row[];
  for (const stmt of SCHEMA) await run(stmt);
  return run;
}

async function q(text: string, params: unknown[] = []): Promise<Row[]> {
  try {
    g.__brDb ??= createRunner().catch((e) => {
      g.__brDb = undefined;
      throw e;
    });
    return await (await g.__brDb)(text, params);
  } catch (e) {
    throw new StorageError(`資料庫錯誤：${(e as Error).message.slice(0, 160)}`);
  }
}

export const SCHEMA_SQL = SCHEMA;

const DIR = path.join(process.cwd(), ".data");
const file = (key: string) => path.join(DIR, `${key.replace(/[^a-z0-9:_-]/gi, "_").replace(/:/g, "__")}.json`);

/** 沒有這筆 → null；連不上或資料壞掉 → 丟 StorageError */
export async function readJson<T>(key: string): Promise<T | null> {
  let text: string | null;
  if (dbUrl() || g.__brDb) {
    const rows = await q("SELECT value FROM kv WHERE key = $1", [key]);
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
    await q("INSERT INTO kv (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [key, text]);
  } else {
    await fs.mkdir(DIR, { recursive: true });
    const f = file(key);
    await fs.writeFile(`${f}.tmp`, text);
    await fs.rename(`${f}.tmp`, f);
  }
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
  if (dbUrl() || g.__brDb) await q("DELETE FROM locks WHERE key = $1", [key]);
}
