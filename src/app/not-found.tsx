import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "找不到這個頁面", robots: { index: false } };

const GO = [
  { href: "/", emoji: "🎂", label: "壽星優惠", sub: "找品牌、看條件" },
  { href: "/deals", emoji: "🍽️", label: "一般優惠", sub: "不用生日也能用" },
  { href: "/market", emoji: "🛒", label: "超市優惠", sub: "特價比單價" },
  { href: "/drinks", emoji: "🧋", label: "手搖雷達", sub: "本週買一送一" },
  { href: "/area", emoji: "📍", label: "依地區找", sub: "選你的縣市" },
  { href: "/news", emoji: "📰", label: "優惠文章", sub: "每天整理" },
];

/** 舊連結、打錯網址、活動下架的品牌：直接給可以去的地方，不要只有一句找不到 */
export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <p className="text-4xl" aria-hidden>🔍</p>
      <h1 className="mt-3 text-lg font-bold">找不到這個頁面</h1>
      <p className="mt-2 text-sm leading-relaxed text-mute">可能是網址打錯了，或是這家的優惠已經下架。你存的生日、收藏都還在。</p>
      {/* 直接送到首頁的搜尋，不用 JavaScript 也能用 */}
      <form action="/" className="mt-5 flex gap-2">
        <input name="q" type="search" enterKeyHint="search" aria-label="搜尋品牌" placeholder="想找哪一家？例如：麥當勞" className="min-w-0 flex-1 rounded-full border border-oat-300 bg-card px-4 py-2.5 text-base outline-none focus:border-accent sm:text-sm" />
        <button className="shrink-0 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent">搜尋</button>
      </form>
      <ul className="mt-5 grid grid-cols-2 gap-2 text-left">
        {GO.map((x) => (
          <li key={x.href}>
            <Link href={x.href} prefetch={false} className="block rounded-2xl border border-oat-300/70 bg-card px-4 py-3 transition hover:border-accent">
              <span className="block text-sm font-semibold"><span aria-hidden>{x.emoji} </span>{x.label}</span>
              <span className="text-xs text-mute">{x.sub}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
