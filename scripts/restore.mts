// 從備份檔還原（備份檔在 GitHub → Actions → 任一次 daily-agent → Artifacts 下載，解壓後是 .brb 檔）
//
// 先看內容（不寫資料庫，解開成 backup-restore/ 資料夾裡一筆一個 JSON）：
//   node --env-file=.env.local --conditions=react-server --import tsx scripts/restore.mts 備份檔.brb
// 確定要寫回資料庫（DATABASE_URL 指到哪個就寫哪個；只寫指定的鍵可加 --only=offers,branches）：
//   node --env-file=.env.local --conditions=react-server --import tsx scripts/restore.mts 備份檔.brb --write
// 金鑰：BACKUP_KEY，沒設就用 CRON_SECRET（跟 GitHub Secrets 裡的一樣）
import { promises as fs } from "node:fs";
import path from "node:path";
import { decrypt } from "../src/lib/agents/backup.ts";
import { restoreAll, storeKind } from "../src/lib/store.ts";

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error("用法：restore.mts <備份檔.brb> [--write] [--only=鍵1,鍵2]");
  process.exit(1);
}
const only = flags.find((f) => f.startsWith("--only="))?.slice(7).split(",").filter(Boolean);
const { at, rows: all } = decrypt(await fs.readFile(file));
const rows = only ? all.filter((r) => only.includes(r.key)) : all;
console.log(`備份時間 ${at}，共 ${all.length} 筆${only ? `，這次只處理 ${rows.length} 筆` : ""}`);
for (const r of rows) console.log(`- ${r.key}（${(r.value.length / 1024).toFixed(1)} KB，最後更新 ${r.updatedAt.slice(0, 16)}）`);

if (flags.includes("--write")) {
  console.log(`\n寫回 ${storeKind() === "postgres" ? "Neon 資料庫（DATABASE_URL）" : "本機 .data/ 資料夾"}…`);
  await restoreAll(rows);
  console.log("完成。網站頁面會在下一次 agent 跑完後換成還原的資料。");
} else {
  const out = path.resolve("backup-restore");
  await fs.mkdir(out, { recursive: true });
  for (const r of rows) await fs.writeFile(path.join(out, `${r.key.replace(/[^a-z0-9_-]/gi, "_")}.json`), r.value);
  console.log(`\n已解開到 ${out}（沒有寫資料庫；確定要還原再加 --write）`);
}
