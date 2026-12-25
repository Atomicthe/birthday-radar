"use client";

import { useRef, useState } from "react";
import { taipeiToday } from "@/lib/article-dates";
import { describeBackup, makeBackup, mergeBackup, readBackup, type Backup } from "@/lib/backup";
import { local } from "@/lib/local";

/** 換手機：存成檔案 → 在新手機打開。資料不經過網站 */
export default function MoveData() {
  const [msg, setMsg] = useState("");
  const [got, setGot] = useState<Backup | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const save = async () => {
    const b = makeBackup((k) => local.getItem(k), taipeiToday());
    if (!Object.keys(b.data).length) return setMsg("這台還沒有存任何東西。");
    const f = new File([JSON.stringify(b)], `壽星雷達備份-${b.at}.json`, { type: "application/json" });
    try {
      // 手機：直接跳出分享選單，傳給自己最快
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f], title: "壽星雷達備份" });
        return setMsg(`✅ 已傳出：${describeBackup(b)}`);
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setMsg(`✅ 已存成檔案：${describeBackup(b)}`);
  };
  const open = async (f?: File) => {
    if (!f) return;
    const b = f.size < 500_000 ? readBackup(await f.text().catch(() => "")) : null;
    setGot(b);
    setMsg(b ? "" : "這不是壽星雷達的備份檔。");
  };
  const apply = () => {
    if (!got) return;
    for (const [k, v] of Object.entries(mergeBackup((x) => local.getItem(x), got))) local.setItem(k, v);
    window.location.reload();
  };
  return (
    <details className="expand group rounded-2xl border border-oat-300/70 bg-card text-sm">
      <summary className="flex cursor-pointer items-center justify-between gap-2 p-5 font-bold">
        <span>📱 換手機、換瀏覽器</span>
        <span className="chev text-xs text-mute transition-transform duration-300">▾</span>
      </summary>
      <div className="space-y-3 border-t border-oat-300/60 p-5">
        <p className="text-mute">生日、攻略、會員、超市收藏都只存在這台裝置。存成一個檔案，在新手機打開這一頁選那個檔案，就會接著用。檔案不會傳到網站。</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={save} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">📤 存成備份檔</button>
          <button type="button" onClick={() => file.current?.click()} className="rounded-full border border-oat-300 bg-card px-4 py-2">📥 讀取備份檔</button>
          <input ref={file} type="file" accept=".json,application/json" aria-label="選備份檔" className="hidden" onChange={(e) => (open(e.target.files?.[0]), (e.target.value = ""))} />
        </div>
        {got && (
          <div className="space-y-2 rounded-xl bg-oat-200/70 p-3">
            <p>{got.at && `${got.at} 的備份：`}{describeBackup(got)}</p>
            <p className="text-xs text-mute">清單會跟這台原本的合在一起，不會蓋掉；生日用備份檔裡的。</p>
            <div className="flex gap-2">
              <button type="button" onClick={apply} className="rounded-full bg-accent px-4 py-1.5 font-medium text-on-accent">放進這台</button>
              <button type="button" onClick={() => setGot(null)} className="rounded-full border border-oat-300 bg-card px-4 py-1.5">不要</button>
            </div>
          </div>
        )}
        <p role="status" className="min-h-5 text-xs text-mute">{msg}</p>
      </div>
    </details>
  );
}
