import Link from "next/link";
import { getArticleCards, getDeals, getHolidays, getLastRun, getOffers, getReach } from "@/lib/data";
import { zoneCards } from "@/lib/festivals";
import { TAGS, usedTags } from "@/lib/offers";
import { taipeiToday } from "@/lib/article-dates";
import type { QA } from "@/lib/faq";
import Faq from "./Faq";
import FestivalBanner from "./FestivalBanner";
import HomePriceAlert from "./HomePriceAlert";
import { forTodos } from "@/lib/birthday";
import HowTo from "./HowTo";
import MyBirthday from "./MyBirthday";
import { SHORTCUT, ShortcutFace } from "./Shortcut";
import Photo, { EmojiTile } from "./news/Photo";

/** 頁面產生當下往回算 7 天（ISR 頁面，不在瀏覽器重算） */
const withinWeek = (iso: string) => Date.now() - Date.parse(iso) < 7 * 86400_000;

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/**
 * 首頁的外框（介紹、數字、捷徑、下方文章與更多找法）。
 * 「有壽星」（/）和「沒有壽星」（/deals）共用同一份：切換時只有中間的優惠內容會變。
 */
export default async function HomeShell({ birthday, faq, children }: { birthday: boolean; faq: QA[]; children: React.ReactNode }) {
  const [OFFERS, lastRun, ARTICLES, REACH, general, holidays] = await Promise.all([getOffers(), getLastRun(), getArticleCards(), getReach(), getDeals(), getHolidays()]);
  const today = taipeiToday();
  const live = OFFERS.filter((o) => !o.expired);
  const thisWeek = live.filter((o) => o.createdAt && withinWeek(o.createdAt)).length;
  // 數字都從資料算，跟點進去看到的一致；0 的不顯示
  const reach = [
    { n: REACH.media.length + REACH.official.length, unit: "個網站", sub: "新聞、美食、官網" },
    { n: REACH.brands, unit: "個品牌", sub: thisWeek && thisWeek < live.length ? `本週新增 ${thisWeek} 個` : "每天自動增加" },
    { n: REACH.deals, unit: "則優惠", sub: "壽星＋不用生日" },
    { n: REACH.branches, unit: "間分店", sub: "可以依距離找" },
  ].filter((x) => x.n > 0);
  const veg = live.filter((o) => o.diet === "veg" || o.diet === "veg-option").length;
  /** 還能查什麼：7 個功能＋使用方法，剛好兩排。太少的數字沒有參考價值，改放說明 */
  const more = [
    { href: "/free", emoji: "🆓", label: "免消費", sub: "壽星直接領" },
    { href: "/drinks", emoji: "🧋", label: "手搖飲", sub: "優惠・價目表" },
    { href: "/cake", emoji: "🎂", label: "生日蛋糕", sub: "附近哪裡買" },
    { href: "/party", emoji: "🍻", label: "聚餐", sub: "依人數找" },
    { href: "/veg", emoji: "🥬", label: "素食", sub: veg >= 5 ? `${veg} 家可選` : "蛋奶素・全素" },
    { href: "/market", emoji: "🛒", label: "超市優惠", sub: "本檔特價" },
    { href: "/news", emoji: "📰", label: "雷達報", sub: "每週必吃整理" },
  ];

  return (
    <div className="space-y-8">
      {/* 有追蹤超市商品、而且真的降價才會出現 */}
      <HomePriceAlert day={today} />
      {/* 節慶專區開著才出現（跨年、春節、連假…） */}
      <FestivalBanner cards={zoneCards(general, today, holidays)} day={today} />
      <section className="relative space-y-3 pt-1">
        {/* 視差：捲動時食物以不同速度飄動（瀏覽器不支援就靜止；減少動態時關閉） */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-6 -z-10 h-[240px] overflow-hidden">
          {[
            ["🍰", "left-[4%] top-4 text-4xl", "px-slow"],
            ["🍲", "right-[6%] top-2 text-5xl", "px-fast"],
            ["🥩", "right-[22%] top-32 text-3xl", "px-mid"],
            ["🧋", "left-[38%] top-40 text-3xl", "px-fast"],
            ["🎂", "left-[16%] top-36 text-5xl", "px-mid"],
            ["🍻", "right-[2%] top-36 text-3xl", "px-slow"],
          ].map(([e, pos, speed]) => (
            <span key={e} className={`px-layer absolute opacity-[0.16] blur-[0.3px] ${pos} ${speed}`}>{e}</span>
          ))}
        </div>
        <p className="inline-flex items-center gap-1.5 rounded-full border border-oat-300 bg-card px-3 py-1 text-xs text-mute">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-leaf" /> 每天自動更新好幾次{lastRun ? `・最後更新 ${fmtTime(lastRun)}` : ""}
        </p>
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight sm:text-4xl">
          {birthday ? "壽星優惠" : "餐廳優惠"}，<span className="bg-gradient-to-r from-accent to-[color-mix(in_srgb,var(--c-accent)_60%,#d4a017)] bg-clip-text text-transparent">{birthday ? "先看門檻" : "先看期限"}</span>再出發
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-mute sm:text-base">
          每天巡好幾輪 {REACH.media.length} 個新聞與美食網站，再對照品牌官網，把散在各處的優惠整理成一頁。低消多少、幾人同行、要不要先加會員，一眼看清楚。
        </p>
        {reach.length === 4 && (
          <dl aria-label="收錄範圍" className="grid max-w-2xl grid-cols-4 divide-x divide-oat-300/70 rounded-3xl border border-oat-300/70 bg-card py-3 text-center">
            {reach.map((x) => (
              <div key={x.unit} className="flex flex-col-reverse justify-end px-1">
                <dt className="text-xs font-semibold sm:text-sm">
                  {x.unit}
                  <span className="hidden text-[11px] font-normal text-mute sm:block">{x.sub}</span>
                </dt>
                <dd className="text-xl font-extrabold leading-tight tracking-tight tabular-nums text-accent sm:text-[28px]">{x.n.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="max-w-2xl text-xs leading-relaxed text-mute">
          整理自 {REACH.media.slice(0, 4).join("、")}等 {REACH.media.length} 個媒體{REACH.official.length ? `、${REACH.official.length} 個品牌官網` : ""}的公開資訊，每一則都附出處。
          <Link href="/about#sources" className="whitespace-nowrap text-accent underline underline-offset-2">看查了哪些網站</Link>
        </p>
        {/* 一個框裡兩排圖示，跟下面一格一格的「類別」分得開 */}
        <div className="grid grid-cols-4 gap-y-1 rounded-3xl border border-oat-300/70 bg-card p-2 lg:grid-cols-8">
          <nav aria-label="還可以查" className="contents">
            {more.map((x) => (
              <Link key={x.href} href={x.href} prefetch={false} className={SHORTCUT}>
                <ShortcutFace emoji={x.emoji} label={x.label} sub={x.sub} />
              </Link>
            ))}
          </nav>
          <HowTo general={!birthday} />
        </div>
      </section>

      {children}

      {/* 沒有壽星那邊用不到整份壽星優惠：只送「要先準備的」會用到的欄位 */}
      <MyBirthday offers={birthday ? live : live.filter((o) => o.advance?.length).map(forTodos)} compact />

      {ARTICLES.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold">📰 壽星雷達報</h2>
            <Link href="/news" className="text-sm text-accent">
              全部文章 →
            </Link>
          </div>
          <ul className="space-y-2">
            {ARTICLES.slice(0, 3).map((a) => (
              <li key={a.slug}>
                <Link href={`/news/${a.slug}`} className="flex items-center gap-3 rounded-2xl border border-oat-300/70 bg-card p-3 transition hover:border-accent/40">
                  <Photo img={a.image} box={1} crop className="h-14 w-14 shrink-0 rounded-xl">
                    <EmojiTile emoji={a.cover.emoji} small />
                  </Photo>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{a.title}</span>
                    <span className="block text-[11px] text-mute">
                      {a.cover.kicker}・{a.date.slice(5).replace("-", "/")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">更多找法</h2>
        <div className="flex flex-wrap gap-2">
          {usedTags(OFFERS).map((t) => (
            <Link key={t} href={`/tag/${t}`} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">
              {TAGS[t].emoji} {TAGS[t].label}
            </Link>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12">
          {Array.from({ length: 12 }, (_, i) => (
            <Link key={i} href={`/month/${i + 1}`} className="rounded-2xl border border-oat-300/70 bg-card py-2.5 text-center text-sm transition hover:border-accent">
              {i + 1} 月壽星
            </Link>
          ))}
        </div>
      </section>

      <Faq list={faq} />
    </div>
  );
}
