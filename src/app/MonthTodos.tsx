"use client";

import Link from "next/link";
import { useToday } from "@/lib/use-day";

type Todo = { /** 哪一天前（YYYY-MM-DD） */ due: string; day: number; what: string; brands: { slug: string; brand: string }[] };

/** 「幾月壽星，前一個月要先做的事」：還來得及的照日期排，過了的收在下面，不要一打開就看到已經來不及的 */
export default function MonthTodos({ prev, list }: { prev: number; list: Todo[] }) {
  const today = useToday();
  const soon = list.filter((t) => t.due >= today);
  const late = list.filter((t) => t.due < today);
  const left = (due: string) => Math.round((Date.parse(due) - Date.parse(today)) / 86400_000);
  const row = (t: Todo) => {
    const n = left(t.due);
    return (
      <li key={t.due + t.what} className="rounded-xl bg-card p-3">
        <span className="font-bold">{prev}/{t.day} 前</span>
        {n >= 0 && n <= 7 && <span className="ml-1.5 rounded-md bg-warn-bg px-1.5 py-0.5 text-[11px] font-semibold text-warn">{n === 0 ? "今天最後一天" : `剩 ${n} 天`}</span>}
        ・{t.what}
        <div className="text-xs leading-relaxed text-mute">
          {t.brands.map((b, i) => (
            <span key={b.slug}>
              {i > 0 && "、"}
              <Link href={`/brand/${b.slug}`} prefetch={false} className="underline decoration-oat-300 underline-offset-2">{b.brand}</Link>
            </span>
          ))}
        </div>
      </li>
    );
  };
  return (
    <>
      <ol className="space-y-2 text-sm">{soon.map(row)}</ol>
      {!soon.length && list.length > 0 && <p className="text-sm text-mute">這個月要先做的事都過了期限，下面是原本的清單；有些品牌晚一點加入也還有，去之前先問店家。</p>}
      {late.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-mute underline decoration-oat-300 underline-offset-2">已經過了期限的 {late.length} 項</summary>
          <ol className="mt-2 space-y-2 opacity-70">{late.map(row)}</ol>
        </details>
      )}
    </>
  );
}
