"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// 首頁＝找優惠＋附近（類別、地點、條件都在首頁）；文章獨立一個分頁
const TABS = [
  { href: "/", label: "找優惠", icon: "🔍" },
  { href: "/market", label: "超市", icon: "🛒" },
  { href: "/drinks", label: "手搖", icon: "🧋" },
  { href: "/party", label: "聚餐", icon: "🍻" },
  { href: "/news", label: "文章", icon: "📰" },
  { href: "/me", label: "我的生日", icon: "🎂" },
];
/** 這些頁面也算在「找優惠」底下 */
const UNDER_HOME = ["/category", "/tag", "/month", "/brand", "/area", "/near", "/offers", "/veg", "/free", "/cake", "/deals", "/festival"];

export default function BottomTabs() {
  const path = usePathname();
  // Vercel 上重新產生的頁面，"/" 可能被看成 "/index"
  const current = path === "/index" ? "/" : path;
  return (
    <nav className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+10px)] z-40 rounded-3xl border border-oat-300/70 bg-oat/85 shadow-lg shadow-black/10 backdrop-blur-xl backdrop-saturate-150 md:hidden">
      <div className="grid grid-cols-6">
        {TABS.map((t) => {
          const active = t.href === "/" ? current === "/" || UNDER_HOME.some((p) => current.startsWith(p)) : current.startsWith(t.href);
          return (
            <Link key={t.href} href={t.href} data-tour={`tab${t.href.replace("/", "-") || "-home"}`} className={`relative flex flex-col items-center py-2 text-[11px] transition ${active ? "text-accent" : "text-mute"}`}>
              {active && <span className="absolute inset-x-3 top-1 h-[calc(100%-8px)] rounded-2xl bg-accent-50" />}
              <span className="relative text-lg leading-none">{t.icon}</span>
              <span className="relative mt-1 font-medium">{t.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
