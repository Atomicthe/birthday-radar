import Link from "next/link";
import { getArticleCards, getBranches, getLastRun, getOffers, sortOffers } from "@/lib/data";
import { TAGS, usedTags } from "@/lib/offers";
import { cityStats } from "@/lib/places";
import MyBirthday from "./MyBirthday";
import HowTo from "./HowTo";
import OfferBrowser from "./OfferBrowser";
import { JsonLd, websiteLd } from "@/lib/seo";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;

export const metadata = { alternates: { canonical: "/" } };

/** 其他找法的捷徑（附近、找優惠已經合併在首頁） */
const SHORTCUTS = [
  { href: "/free", emoji: "🆓", label: "免消費" },
  { href: "/drinks", emoji: "🧋", label: "手搖優惠" },
  { href: "/cake", emoji: "🎂", label: "生日蛋糕" },
  { href: "/party", emoji: "🍻", label: "聚餐" },
  { href: "/veg", emoji: "🥬", label: "素食" },
  { href: "/news", emoji: "📰", label: "壽星雷達報" },
];

/** 頁面產生當下往回算 7 天（ISR 頁面，不在瀏覽器重算） */
const withinWeek = (iso: string) => Date.now() - Date.parse(iso) < 7 * 86400_000;

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export default async function Home() {
  const [OFFERS, BRANCHES, lastRun, ARTICLES] = await Promise.all([getOffers(), getBranches(), getLastRun(), getArticleCards()]);
  const live = OFFERS.filter((o) => !o.expired);
  const branchTotal = Object.values(BRANCHES).reduce((n, l) => n + l.length, 0);
  const perkTotal = live.reduce((n, o) => n + o.perks.length, 0);
  const cityTotal = cityStats(OFFERS, BRANCHES).filter((c) => c.brands.length).length;
  const official = OFFERS.filter((o) => o.verifiedAt).length;
  const sourceTotal = new Set(OFFERS.flatMap((o) => o.sources.map((s) => s.url))).size;
  const thisWeek = live.filter((o) => o.createdAt && withinWeek(o.createdAt)).length;
  const stats = [
    { n: live.length, unit: "個品牌", sub: thisWeek && thisWeek < live.length ? `本週新增 ${thisWeek} 個` : "每小時自動增加" },
    { n: perkTotal, unit: "項壽星優惠", sub: "免費、折扣、送禮" },
    { n: branchTotal, unit: "間分店", sub: cityTotal ? `遍布 ${cityTotal} 個縣市` : "依距離找" },
    { n: sourceTotal, unit: "篇來源", sub: official ? `${official} 個已對照官網` : "媒體與官網" },
  ];

  return (
    <div className="space-y-8">
      <JsonLd data={websiteLd()} />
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
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-leaf" /> 每小時自動更新{lastRun ? `・最後更新 ${fmtTime(lastRun)}` : ""}
        </p>
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight sm:text-4xl">
          壽星優惠，<span className="bg-gradient-to-r from-accent to-[color-mix(in_srgb,var(--c-accent)_60%,#d4a017)] bg-clip-text text-transparent">先看門檻</span>再出發
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-mute sm:text-base">
          {live.length} 個品牌、{perkTotal} 項壽星優惠，低消多少、幾人同行、要不要先加入會員一眼看清楚。先挑類別逛逛；設定地點就會由近到遠排。
        </p>
        <div className="flex flex-wrap gap-2">
          {SHORTCUTS.map((x) => (
            <Link key={x.href} href={x.href} className="shrink-0 rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">
              {x.emoji} {x.label}
            </Link>
          ))}
        </div>
        <HowTo />
      </section>

      {/* 找優惠＋附近：類別格子、地點（可略過）、條件與結果都在首頁 */}
      <OfferBrowser offers={sortOffers(OFFERS)} home />

      <MyBirthday offers={OFFERS} compact />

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
                  <span className="text-2xl">{a.cover.emoji}</span>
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

      <section aria-label="收錄數量" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {stats.map((x) => (
          <div key={x.unit} className="reveal rounded-3xl border border-oat-300/70 bg-card px-4 py-3.5">
            <p className="text-[28px] font-extrabold leading-none tracking-tight tabular-nums text-accent">{x.n.toLocaleString()}</p>
            <p className="mt-1 text-sm font-semibold">{x.unit}</p>
            <p className="text-[11px] text-mute">{x.sub}</p>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">更多找法</h2>
        <div className="flex flex-wrap gap-2">
          <Link href="/area" className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">🗺️ 依縣市・行政區</Link>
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
    </div>
  );
}
