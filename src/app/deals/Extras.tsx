"use client";

import { useState } from "react";
import { kindOfQuery } from "@/lib/compare";
import { MAX_EXTRA, type Extra } from "@/lib/extras-list";
import { addExtras, dropExtra, tickExtra } from "@/lib/use-extras";

/** 買菜清單裡自己加的：打字就加，一次可以好幾樣；有特價的直接帶去看哪家便宜 */
export default function Extras({ list, kinds, onLook }: { list: Extra[]; /** 目前有得比的 */ kinds: Set<string>; /** 看這樣東西哪家便宜 */ onLook: (kind: string) => void }) {
  const [text, setText] = useState("");
  const full = list.length >= MAX_EXTRA;
  const add = () => {
    if (addExtras(text).length || !text.trim()) setText("");
  };
  return (
    <section aria-label="自己加的東西">
      <h3 className="flex items-baseline justify-between text-sm font-semibold">
        <span>✏️ 自己加的{list.length > 0 && ` ${list.length} 項`}</span>
        <span className="text-xs font-normal text-mute">沒有特價的也能記</span>
      </h3>
      <ul>
        {list.map((x) => {
          const kind = x.got ? undefined : kindOfQuery(x.t, true);
          const look = kind && kinds.has(kind.key) ? kind : undefined;
          return (
            <li key={x.t} className={`flex items-center gap-2.5 border-b border-oat-300/50 py-2 last:border-0 ${x.got ? "opacity-55" : ""}`}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[13px]">
                <input type="checkbox" checked={Boolean(x.got)} onChange={(e) => tickExtra(x.t, e.target.checked)} aria-label={`買到了：${x.t}`} className="h-5 w-5 shrink-0 accent-[var(--c-accent)]" />
                <span className={`min-w-0 break-words [overflow-wrap:anywhere] ${x.got ? "line-through" : ""}`}>{x.t}</span>
              </label>
              {look && <button type="button" onClick={() => onLook(look.key)} className="shrink-0 rounded-full border border-accent/40 px-2.5 py-1 text-[11px] font-medium text-accent">{look.emoji} 看哪家便宜</button>}
              <button type="button" aria-label={`拿掉：${x.t}`} onClick={() => dropExtra(x.t)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-mute hover:text-ink">✕</button>
            </li>
          );
        })}
      </ul>
      <form onSubmit={(e) => (e.preventDefault(), add())} className="mt-2 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} disabled={full} maxLength={200} enterKeyHint="done" autoComplete="off" aria-label="加一樣要買的東西" placeholder={full ? `最多 ${MAX_EXTRA} 項` : "例如：蔥、蛋、垃圾袋"} className="min-w-0 flex-1 rounded-xl border border-oat-300 bg-card px-3 py-2 text-base outline-none focus:border-accent sm:text-sm" />
        <button type="submit" disabled={full || !text.trim()} className="shrink-0 rounded-xl border border-accent px-4 text-sm font-medium text-accent disabled:border-oat-300 disabled:text-mute">加入</button>
      </form>
    </section>
  );
}
