"use client";

import { usePicks } from "@/lib/plan";

/** 「加入我的生日攻略」：勾選清單只存在這台裝置 */
export default function PickButton({ slug, className = "" }: { slug: string; className?: string }) {
  const [picks, toggle, ready] = usePicks();
  const on = picks.includes(slug);
  return (
    <button
      type="button"
      disabled={!ready}
      aria-pressed={on}
      onClick={(e) => {
        // 卡片本身點了會展開／收起，這顆按鈕不要觸發
        e.preventDefault();
        e.stopPropagation();
        toggle(slug);
      }}
      className={`rounded-full px-3 py-1.5 font-medium transition ${on ? "bg-accent text-white" : "border border-accent/50 text-accent"} ${className}`}
    >
      {on ? "✓ 已加入生日攻略" : "⭐ 加入生日攻略"}
    </button>
  );
}
