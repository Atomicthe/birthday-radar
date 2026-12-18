import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/site";
import BottomTabs from "./BottomTabs";

const DESC = "整理全台餐廳、火鍋、燒肉、吃到飽的壽星優惠：看清楚低消、人數、要不要先加入會員，輸入生日就幫你排出提前註冊的提醒。免註冊、資料只存在你的手機。";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}｜壽星優惠查詢與提前註冊提醒`, template: `%s｜${SITE_NAME}` },
  description: DESC,
  openGraph: { title: `${SITE_NAME}｜壽星優惠查詢`, description: DESC, type: "website", locale: "zh_TW", siteName: SITE_NAME },
  twitter: { card: "summary", title: SITE_NAME, description: DESC },
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#f7f5f0",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const NAV = [
  { href: "/offers", label: "找優惠" },
  { href: "/party", label: "聚餐找餐廳" },
  { href: "/me", label: "我的生日" },
  { href: "/about", label: "資料說明" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 border-b border-oat-300/60 bg-oat/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
          <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
            <Link href="/" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-lg">🎂</span>
              <span className="leading-tight">
                <span className="block font-bold tracking-tight">{SITE_NAME}</span>
                <span className="hidden text-[11px] text-mute sm:block">{SITE_TAGLINE}</span>
              </span>
            </Link>
            <nav className="ml-auto hidden gap-1 md:flex">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="rounded-full px-3 py-1.5 text-sm text-mute hover:bg-oat-200 hover:text-ink">
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-oat-300/60 pb-24 md:pb-0">
          <div className="mx-auto max-w-5xl space-y-1 px-4 py-6 text-xs text-mute">
            <p className="font-semibold text-ink">🎂 {SITE_NAME}</p>
            <p>優惠內容、期間與門市規定以各品牌官方公告為準，出發前請先向店家確認。本站為個人整理的非官方網站，與所列品牌無合作關係，品牌名稱屬各權利人所有。</p>
            <p>你的生日只存在這台裝置的瀏覽器裡，不會上傳。</p>
          </div>
        </footer>
        <BottomTabs />
      </body>
    </html>
  );
}
