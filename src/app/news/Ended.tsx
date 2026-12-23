"use client";
import { useSyncExternalStore } from "react";
import { taipeiToday, type DealEnd } from "@/lib/article-dates";

/**
 * 「已結束」在讀者的瀏覽器判斷：文章頁一週才重新產生一次，
 * 這樣活動一過就會標，也不用每天重新產生頁面（省 Vercel 額度）。
 */
const never = () => () => {};
const useToday = () => useSyncExternalStore(never, taipeiToday, () => "");

/** 期限標籤：過期變灰並標「已結束」 */
export function UntilTag({ text, end }: { text: string; end?: string }) {
  const today = useToday();
  const over = Boolean(end && today && end < today);
  return (
    <span className={`rounded-lg px-2 py-0.5 text-[11px] font-medium ${over ? "bg-oat-200 text-mute" : "bg-accent-50 text-accent"}`}>
      {over ? "⛔ 已結束・" : "⏰ "}
      {over ? <s>{text}</s> : text}
    </span>
  );
}

/** 文章開頭：哪些優惠已經結束 */
export function EndedNotice({ ends }: { ends: DealEnd[] }) {
  const today = useToday();
  const over = today ? ends.filter((e) => e.end && e.end < today) : [];
  if (!over.length) return null;
  const all = over.length === ends.length;
  return (
    <div role="note" className="rounded-2xl border-l-4 border-warn bg-warn-bg p-3 text-sm leading-relaxed">
      <p className="font-semibold">⛔ {all ? "這篇的優惠都已結束，內容留作參考" : `這篇有 ${over.length} 項優惠已結束，其他的看各項期限`}</p>
      {!all && <p className="mt-1">{over.slice(0, 4).map((e) => e.name).join("、")}{over.length > 4 ? "…" : ""}</p>}
    </div>
  );
}

/** 文章列表：全部優惠都過期才標 */
export function EndedBadge({ end }: { end?: string }) {
  const today = useToday();
  return end && today && end < today ? <span className="ml-1.5 rounded-lg bg-oat-200 px-2 py-0.5 font-medium">已結束</span> : null;
}
