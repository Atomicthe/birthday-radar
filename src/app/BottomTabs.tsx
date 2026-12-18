"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "首頁", icon: "🏠" },
  { href: "/offers", label: "找優惠", icon: "🔍" },
  { href: "/party", label: "聚餐", icon: "🍻" },
  { href: "/me", label: "我的生日", icon: "🎂" },
];

export default function BottomTabs() {
  const path = usePathname();
  // Vercel 上重新產生的頁面，"/" 可能被看成 "/index"
  const current = path === "/index" ? "/" : path;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-oat-300/60 bg-oat/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      <div className="grid grid-cols-4">
        {TABS.map((t) => {
          const active = t.href === "/" ? current === "/" : current.startsWith(t.href);
          return (
            <Link key={t.href} href={t.href} className={`flex flex-col items-center py-2 text-[11px] ${active ? "text-accent" : "text-mute"}`}>
              <span className="text-lg leading-none">{t.icon}</span>
              <span className="mt-1">{t.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
