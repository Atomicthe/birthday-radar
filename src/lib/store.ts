import "server-only";
import { promises as fs } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants } from "node:zlib";

/**
 * 資料庫（做法同 DTA）：
 * - 正式環境：Upstash Redis（REST）。Vercel Marketplace 開通後自動帶入 KV_REST_API_URL / KV_REST_API_TOKEN。
 * - 本機沒設定時：存成 .data/*.json，方便開發測試。
 * 規則：讀取失敗一律丟 StorageError，絕不當作「沒有資料」，否則頁面會被空資料蓋掉。
 * 內容用 brotli 壓縮，省 Upstash 每月流量。
 */
export class StorageError extends Error {}

const PREFIX = "br:"; // 若和其他網站共用同一個 Upstash 資料庫，也不會撞名

const conf = () => {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
};
export const storeKind = () => (conf() ? "redis" : "file");

/** 用 Node 原生連線而不用 fetch：Next.js 會攔截 fetch，影響「故障時保留上一版頁面」 */
function post(url: string, token: string, body: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = (url.startsWith("http://") ? http : https).request(
      url,
      { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, signal: AbortSignal.timeout(20_000) },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function cmd<T>(...args: string[]): Promise<T> {
  const c = conf()!;
  let r: { status: number; text: string };
  try {
    r = await post(c.url, c.token, JSON.stringify(args));
  } catch (e) {
    throw new StorageError(`Redis 連線失敗：${(e as Error).message}`);
  }
  let json: { result?: T; error?: string } = {};
  try {
    json = JSON.parse(r.text);
  } catch {}
  if (r.status !== 200 || json.error || json.result === undefined) throw new StorageError(`Redis ${r.status} ${json.error ?? ""}`.trim());
  return json.result;
}

const br = promisify(brotliCompress);
const unbr = promisify(brotliDecompress);
const pack = async (s: string) => (await br(Buffer.from(s), { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })).toString("base64");
const unpack = async (s: string) => (await unbr(Buffer.from(s, "base64"))).toString("utf8");

const DIR = path.join(process.cwd(), ".data");
const file = (key: string) => path.join(DIR, `${key.replace(/[^a-z0-9:_-]/gi, "_").replace(/:/g, "__")}.json`);

/** 沒有這筆 → null；連不上或資料壞掉 → 丟 StorageError */
export async function readJson<T>(key: string): Promise<T | null> {
  let text: string | null;
  if (conf()) {
    const raw = await cmd<string | null>("GET", PREFIX + key);
    try {
      text = raw === null ? null : await unpack(raw);
    } catch {
      throw new StorageError(`資料解壓失敗：${key}`);
    }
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
  if (conf()) {
    await cmd("SET", PREFIX + key, await pack(text));
  } else {
    await fs.mkdir(DIR, { recursive: true });
    const f = file(key);
    await fs.writeFile(`${f}.tmp`, text);
    await fs.rename(`${f}.tmp`, f);
  }
}

/** 簡單的鎖：同一時間只跑一個每日流程（Vercel Cron 偶爾會重送） */
export async function tryLock(key: string, seconds: number): Promise<boolean> {
  if (!conf()) return true;
  const r = await cmd<string | null>("SET", `${PREFIX}lock:${key}`, String(Date.now()), "NX", "EX", String(seconds));
  return r === "OK";
}
export async function unlock(key: string) {
  if (conf()) await cmd("DEL", `${PREFIX}lock:${key}`);
}
