import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import Link from "next/link";
import "./globals.css";
import { SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/site";
import { taipeiToday } from "@/lib/article-dates";
import { THEME_SCRIPT } from "@/lib/theme";
import BottomTabs from "./BottomTabs";
import Handy from "./Handy";
import Offline from "./Offline";
import ThemeToggle from "./ThemeToggle";

const DESC = "整理全台餐廳、火鍋、燒肉、吃到飽、甜點、手搖飲、住宿的壽星優惠：看清楚低消、人數、要不要先加入會員；依縣市、行政區、你附近 1 公里找。免註冊、資料只存在你的手機。";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}｜全台壽星優惠查詢・附近餐廳・提前註冊提醒`, template: `%s｜${SITE_NAME}` },
  description: DESC,
  // 這裡不能寫 title、description：子頁面會沿用，變成每一頁分享出去都是首頁的標題。不寫的話 Next.js 會用那一頁自己的
  openGraph: { type: "website", locale: "zh_TW", siteName: SITE_NAME },
  twitter: { card: "summary_large_image" },
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" },
  formatDetection: { telephone: false },
  // Google Search Console 驗證：驗證成功後也不要移除
  verification: { google: "ffF9iNpmcKyejtpRzgtPr5qHP2Y_iZJ-XPDvUwlE_xA" },
  keywords: ["壽星優惠", "生日優惠", "生日當月優惠", "壽星免費", "生日餐廳", "手搖飲優惠", "買一送一", "慶生餐廳", "會員生日禮"],
};

export const viewport: Viewport = {
  themeColor: "#f7f5f0",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const NAV = [
  { href: "/", label: "找優惠" },
  { href: "/area", label: "依地區" },
  { href: "/market", label: "超市" },
  { href: "/drinks", label: "手搖" },
  { href: "/party", label: "聚餐" },
  { href: "/news", label: "文章" },
  { href: "/me", label: "我的生日" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW" data-day={taipeiToday()} className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 border-b border-oat-300/60 bg-oat/75 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150">
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-[color-mix(in_srgb,var(--c-accent)_70%,#000)] text-lg shadow-sm shadow-accent/30">🎂</span>
              <span className="leading-tight">
                <span className="block text-[17px] font-bold tracking-tight">{SITE_NAME}</span>
                <span className="hidden text-[11px] text-mute sm:block">{SITE_TAGLINE}</span>
              </span>
            </Link>
            <nav className="ml-auto hidden items-center gap-0.5 md:flex">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} data-tour={`nav${n.href.replace("/", "-")}`} className="rounded-full px-3 py-1.5 text-sm text-mute transition hover:bg-oat-200 hover:text-ink">
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto md:ml-2">
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:py-7">{children}</main>
        <footer className="border-t border-oat-300/60 pb-28 md:pb-0">
          <div className="mx-auto grid max-w-6xl gap-4 px-4 py-8 text-xs leading-relaxed text-mute sm:grid-cols-[1.4fr_1fr]">
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-ink">🎂 {SITE_NAME}</p>
              <p>優惠內容、期間與門市規定以各品牌官方公告為準，出發前請先向店家確認。本站為個人整理的非官方網站，與所列品牌無合作關係，品牌名稱屬各權利人所有。</p>
              <p>你的生日與位置只在你的手機上使用，不會上傳。網站只用 Vercel Web Analytics 統計匿名的瀏覽次數（不用 cookie）。</p>
            </div>
            <div className="space-y-1.5">
              <p className="font-semibold text-ink">資料與圖資</p>
              <p>行政區查詢：內政部國土測繪中心。分店約略座標：© OpenStreetMap 貢獻者（ODbL）。超市、超商分店另參考經濟部「全國 5 大超商資料集」（政府資料開放授權）與各品牌官網。</p>
              <p>
                <Link href="/about" className="underline">資料來源與回報</Link>
              </p>
            </div>
          </div>
        </footer>
        <BottomTabs />
        <Handy />
        <Offline />
        {/* 流量統計（Vercel Web Analytics）：只記匿名的瀏覽次數，不用 cookie、不記生日和位置 */}
        <Analytics />
      </body>
    </html>
  );
}
