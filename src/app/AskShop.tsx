"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ASK_PER_PERSON, askKey, cleanShop, type AskReply } from "@/lib/asks";
import { local } from "@/lib/local";

/** 「幫我找這家」：搜尋不到的店，登記給每小時的機器人去查。次數由伺服器照 IP 算，這裡存的只是方便看進度 */
const KEY = "br:asks";
type Mine = AskReply;
const load = (): Mine[] => {
  try {
    const x = JSON.parse(local.getItem(KEY) ?? "[]");
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};
const post = async (body: object) => {
  const r = await fetch("/api/find", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(r.status === 429 ? "按太多次了，過幾分鐘再試" : "暫時送不出去，請稍後再試");
  return r.json();
};
const DONE = new Set(["found", "none", "bad"]);

const say = (r: AskReply) =>
  r.status === "wait" ? "已經排進去，通常 1～3 小時內有結果，難找的要一兩天。晚點再搜尋一次就看得到。"
  : r.status === "found" ? "找到了，已經加進網站。"
  : r.status === "none" ? `查過了：${r.note || "查不到"}。`
  : r.status === "have" ? `網站已經有這家${r.note ? `，${r.note}` : ""}。`
  : r.status === "limit" ? `今天的 ${ASK_PER_PERSON} 次用完了，明天可以再找。同一個網路（Wi-Fi）的人會算在一起。`
  : r.status === "full" ? "今天大家請網站找的店已經滿了，明天再來找。"
  : r.note || "看起來不是店名，換個寫法再試試。";

function Result({ r }: { r: AskReply }) {
  return (
    <span>
      {say(r)}
      {r.href && <Link href={r.href} prefetch={false} className="ml-1 font-medium text-accent underline underline-offset-2">看這家</Link>}
      {r.site && !r.href && <a href={r.site} target="_blank" rel="noopener noreferrer" className="ml-1 text-accent underline underline-offset-2">去官網看</a>}
    </span>
  );
}

export default function AskShop({ q }: { q: string }) {
  const name = cleanShop(q);
  const [mine, setMine] = useState<Mine[]>([]);
  const [now, setNow] = useState<{ q: string; r: AskReply } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const save = (list: Mine[]) => {
    local.setItem(KEY, JSON.stringify(list.slice(0, 10)));
    setMine(list.slice(0, 10));
  };
  useEffect(() => {
    const old = load();
    // 找過的店存在這台裝置
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMine(old);
    const open = old.filter((x) => !DONE.has(x.status)).map((x) => x.name);
    if (open.length)
      post({ check: open })
        .then(({ items }: { items: AskReply[] }) => save(old.map((x) => ({ ...x, ...items.find((i) => i.name === x.name) }))))
        .catch(() => {}); // 看不到最新進度就先顯示上次的
  }, []);

  if (!name) return null;
  const ask = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = (await post({ name })) as AskReply;
      setNow({ q: name, r });
      if (r.left !== undefined) setLeft(r.left);
      if (["wait", "found", "none"].includes(r.status)) save([{ ...r, name }, ...load().filter((x) => askKey(x.name) !== askKey(name))]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const same = mine.find((x) => askKey(x.name) === askKey(name));
  const r = now?.q === name ? now.r : same;
  const others = mine.filter((x) => x !== same);
  return (
    <div data-ask className="mx-auto max-w-md space-y-2 rounded-2xl border border-dashed border-oat-300 bg-card p-4 text-left text-sm">
      <p className="font-semibold text-ink">🔎 請網站幫你找「{name}」</p>
      {r ? (
        <p role="status" className="leading-relaxed text-mute"><Result r={r} /></p>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-mute">如果這是一家店，機器人會去找它的官網、看有沒有壽星優惠，查證過才加進網站；查不到也會告訴你。</p>
          <button type="button" disabled={busy} onClick={ask} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent disabled:opacity-50">{busy ? "送出中…" : "幫我找這家"}</button>
        </>
      )}
      {err && <p role="alert" className="text-xs text-warn">{err}</p>}
      <p className="text-[11px] text-mute">{left === null ? `每人每天可以找 ${ASK_PER_PERSON} 家` : `今天還可以找 ${left} 家`}；網站已經有的、別人找過的不扣次數。</p>
      {others.length > 0 && (
        <details className="text-xs text-mute">
          <summary className="cursor-pointer">你請網站找過的店（{others.length}）</summary>
          <ul className="mt-2 space-y-1.5">
            {others.map((x) => (
              <li key={x.name}><b className="text-ink">{x.name}</b>：<Result r={x} /></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
