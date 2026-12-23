"use client";

import { useMembers } from "@/lib/mine";

/** 卡片展開後的會員列：要先當會員的優惠，可以標「我已經是會員」，官網有入會連結就直接放 */
export default function MemberRow({ slug, brand, join, tier }: { slug: string; brand: string; join?: { url: string; label: string }; tier?: boolean }) {
  const [members, toggle, ready] = useMembers();
  if (!ready) return null;
  const on = members.has(slug);
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-2xl p-3 ${on ? "bg-leaf/10" : "bg-oat-200/70"}`}>
      <p className="min-w-0 flex-1 text-xs">
        {on ? (
          <span className="font-semibold text-leaf">✅ 你已經是{brand}的會員{tier ? "（請確認等級符合）" : ""}，生日時直接到 App／帳戶看券</span>
        ) : (
          <span className="text-mute">{tier ? "🏅 要達到特定會員等級才有（例如金卡、VIP），新加入的會員可能拿不到" : `🪪 這個優惠要先成為會員${join ? "，官網有入會入口" : ""}`}</span>
        )}
      </p>
      {!on && join && (
        <a href={join.url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-on-accent">
          {join.label} ↗
        </a>
      )}
      <button type="button" onClick={() => toggle(slug)} aria-pressed={on} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-xs">
        {on ? "取消標記" : "我已經是會員"}
      </button>
    </div>
  );
}
