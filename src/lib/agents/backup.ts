import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { dumpAll, readJson, writeJson } from "../store";

/**
 * 備份 agent（停機教訓第 4 條：資料要有一份放在資料庫以外）
 * - 每天一次，在 GitHub Actions 跑 agent 時順便做（資料庫本來就醒著，不多花 Neon 額度）
 * - 整個 kv 表 → gzip → AES-256-GCM 加密 → 存成 GitHub Actions 的成品（artifact），保留 30 天
 * - repo 是公開的，成品別人也看得到，所以一定加密；沒有金鑰就不備份（絕不上傳明文）
 * - 金鑰：BACKUP_KEY，沒設就用 CRON_SECRET（本機 .env.local 也有一份，還原時用）
 * 還原：scripts/restore.mts
 */

const MAGIC = Buffer.from("BRB1");
const EVERY_MS = 20 * 3600_000; // 一天一次（留一點彈性：每小時跑的排程不會剛好 24 小時）
export type BackupRow = { key: string; value: string; updatedAt: string };
export type BackupState = { at: string; keys: number; bytes: number; file: string };

const secret = () => process.env.BACKUP_KEY || process.env.CRON_SECRET || "";
const keyOf = (s: string) => createHash("sha256").update(`birthday-radar-backup:${s}`).digest();

export function encrypt(rows: BackupRow[], pass = secret()): Buffer {
  if (!pass) throw new Error("沒有備份金鑰（BACKUP_KEY 或 CRON_SECRET）");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(pass), iv);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify({ v: 1, at: new Date().toISOString(), rows }))), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

export function decrypt(buf: Buffer, pass = secret()): { at: string; rows: BackupRow[] } {
  if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error("不是壽星雷達的備份檔");
  const d = createDecipheriv("aes-256-gcm", keyOf(pass), buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(16, 32));
  let plain: Buffer;
  try {
    plain = Buffer.concat([d.update(buf.subarray(32)), d.final()]);
  } catch {
    throw new Error("解不開：金鑰不對，或檔案壞了");
  }
  const j = JSON.parse(gunzipSync(plain).toString("utf8"));
  return { at: j.at, rows: j.rows };
}

/** 到時間就備份一次；回傳一句給執行紀錄看的話 */
export async function maybeBackup(dir: string, force = false): Promise<string> {
  if (!secret()) return "備份：沒有金鑰（BACKUP_KEY／CRON_SECRET），略過";
  const last = await readJson<BackupState>("backup-at");
  if (!force && last && Date.now() - Date.parse(last.at) < EVERY_MS) return `備份：${last.at.slice(0, 16)} 做過了`;
  const rows = await dumpAll();
  if (!rows.some((r) => r.key === "offers")) throw new Error("備份：資料庫裡沒有 offers，不備份（避免空備份蓋掉好的）");
  const buf = encrypt(rows);
  // 自我檢查：解得回來、筆數一樣，才算備份成功
  const back = decrypt(buf);
  if (back.rows.length !== rows.length) throw new Error("備份：自我檢查失敗");
  await fs.mkdir(dir, { recursive: true });
  const name = `birthday-radar-${new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)}.brb`;
  await fs.writeFile(path.join(dir, name), buf);
  const state: BackupState = { at: new Date().toISOString(), keys: rows.length, bytes: buf.length, file: name };
  await writeJson("backup-at", state);
  return `備份：${rows.length} 筆、${(buf.length / 1024).toFixed(0)} KB → ${name}`;
}
