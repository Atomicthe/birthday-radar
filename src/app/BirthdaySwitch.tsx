"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * 「這次有壽星嗎？」兩邊版面完全一樣，點了只換內容：停在原本的捲動位置、按鈕馬上變色。
 * 手指碰到（或滑鼠移到）才先載入另一邊，沒有要換的人不多花流量。
 */
export default function BirthdaySwitch({ birthday, cats = [], counts }: { birthday: boolean; cats?: string[]; counts: { birthday: number; general: number } }) {
  const router = useRouter();
  const [to, setTo] = useState<boolean | null>(null);
  const now = to ?? birthday;
  // 選好的類別帶過去；超市、超商只有「沒有壽星」那邊有
  const both = cats.filter((c) => c !== "store" && c !== "market");
  const q = both.length ? `?cat=${both.join(",")}` : "";
  const item = (side: boolean, path: string, label: string, sub: string) => {
    const href = `${path}${q}`;
    const warm = () => side !== birthday && router.prefetch(href);
    return (
      <Link
        href={href}
        prefetch={false}
        scroll={false}
        onPointerEnter={warm}
        onPointerDown={warm}
        onClick={(e) => {
          if (side === birthday) e.preventDefault();
          else if (!e.metaKey && !e.ctrlKey) setTo(side); // 另開分頁時這頁不變
        }}
        aria-current={now === side ? "page" : undefined}
        className={`rounded-2xl px-3 py-2.5 text-center transition ${now === side ? "bg-accent text-on-accent shadow-sm" : "text-ink hover:bg-oat-200"}`}
      >
        <span className="block text-[15px] font-bold">{label}</span>
        <span className={`block text-[11px] ${now === side ? "" : "text-mute"}`}>{sub}</span>
      </Link>
    );
  };
  return (
    <nav aria-label="這次有沒有壽星" className="space-y-1.5">
      <p className="text-xs font-semibold text-mute">這次有壽星嗎？</p>
      <div className="grid grid-cols-2 gap-1 rounded-3xl border border-oat-300/70 bg-card p-1">
        {item(true, "/", "🎂 有壽星", `${counts.birthday} 個品牌的生日優惠`)}
        {item(false, "/deals", "🍽️ 沒有壽星", counts.general ? `${counts.general} 個品牌的一般優惠` : "一般優惠整理中")}
      </div>
    </nav>
  );
}
