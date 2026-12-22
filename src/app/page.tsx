import Link from "next/link";
import { getArticleCards, getBranches, getLastRun, getOffers, sortOffers } from "@/lib/data";
import { CATEGORIES, CATEGORY_GROUPS, TAGS, usedTags, type Category } from "@/lib/offers";
import { cityStats } from "@/lib/places";
import HomeStart from "./HomeStart";
import MyBirthday from "./MyBirthday";
import OfferCard from "./OfferCard";
import { JsonLd, websiteLd } from "@/lib/seo";

// 平常每天最多重新產生一次（資料有變動時 agent 會另外通知，最多每 6 小時）；資料庫連不上時保留上一版
export const revalidate = 86400;

export const metadata = { alternates: { canonical: "/" } };

/** 頁面產生當下往回算 7 天（ISR 頁面，不在瀏覽器重算） */
const withinWeek = (iso: string) => Date.now() - Date.parse(iso) < 7 * 86400_000;

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export default async function Home() {
  const [OFFERS, BRANCHES, lastRun, ARTICLES] = await Promise.all([getOffers(), getBranches(), getLastRun(), getArticleCards()]);
  const live = OFFERS.filter((o) => !o.expired);
  const counts = OFFERS.reduce<Record<string, number>>((a, o) => ((a[o.category] = (a[o.category] ?? 0) + 1), a), {});
  const freeMeal = sortOffers(OFFERS.filter((o) => o.tags.includes("free-meal"))).slice(0, 6);
  const fresh = [...OFFERS].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || b.lastSeen.localeCompare(a.lastSeen)).slice(0, 6);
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
    <div className="space-y-10">
      <JsonLd data={websiteLd()} />
      <section className="relative space-y-3 pt-1">
        {/* 視差：捲動時食物以不同速度飄動（瀏覽器不支援就靜止；減少動態時關閉） */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-6 -z-10 h-[340px] overflow-hidden">
          {[
            ["🍰", "left-[4%] top-4 text-4xl", "px-slow"],
            ["🍲", "right-[6%] top-2 text-5xl", "px-fast"],
            ["🥩", "right-[22%] top-36 text-3xl", "px-mid"],
            ["🧋", "left-[38%] top-56 text-3xl", "px-fast"],
            ["🍣", "left-[70%] top-60 text-4xl", "px-slow"],
            ["🎂", "left-[16%] top-48 text-5xl", "px-mid"],
            ["🍻", "right-[2%] top-48 text-3xl", "px-slow"],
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
        <p className="max-w-2xl text-sm leading-relaxed text-mute sm:text-base">低消多少、幾人同行、要不要提前加入會員，一眼看清楚。先告訴我們你在哪、生日哪天，再幫你挑附近能用的優惠。</p>
        <HomeStart />
      </section>

      <section aria-label="收錄數量" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {stats.map((x) => (
          <div key={x.unit} className="reveal rounded-3xl border border-oat-300/70 bg-card px-4 py-3.5">
            <p className="text-[28px] font-extrabold leading-none tracking-tight tabular-nums text-accent">{x.n.toLocaleString()}</p>
            <p className="mt-1 text-sm font-semibold">{x.unit}</p>
            <p className="text-[11px] text-mute">{x.sub}</p>
          </div>
        ))}
      </section>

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

      <section className="space-y-4">
        <h2 className="text-lg font-bold">依類別找</h2>
        {(Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[])
          // 0 家的類別不顯示；整組都是 0 就連標題一起隱藏
          .filter((g) => Object.entries(CATEGORIES).some(([c, v]) => v.group === g && counts[c]))
          .map((g) => (
          <div key={g} className="space-y-2">
            <p className="text-xs font-semibold tracking-wide text-mute">{CATEGORY_GROUPS[g]}</p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-8">
              {(Object.entries(CATEGORIES) as [Category, (typeof CATEGORIES)[Category]][])
                .filter(([c, v]) => v.group === g && counts[c])
                .map(([c, v]) => (
                  <Link key={c} href={`/category/${c}`} className={`tilt flex flex-col items-center gap-1 rounded-2xl border border-oat-300/70 bg-card px-1 py-3 text-center text-[13px] transition hover:-translate-y-0.5 hover:border-accent`}>
                    <span className="tilt-emoji text-2xl">{v.emoji}</span>
                    <span className="font-medium leading-tight">{v.label}</span>
                    <span className="text-[11px] text-mute">{counts[c] ?? 0} 家</span>
                  </Link>
                ))}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {usedTags(OFFERS).map((t) => (
            <Link key={t} href={`/tag/${t}`} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">
              {TAGS[t].emoji} {TAGS[t].label}
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">🆓 壽星免費吃</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {freeMeal.map((o) => (
            <OfferCard key={o.slug} o={o} branchCount={BRANCHES[o.slug]?.length} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">✨ 最新收錄</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fresh.map((o) => (
            <OfferCard key={o.slug} o={o} branchCount={BRANCHES[o.slug]?.length} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">依生日月份</h2>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12">
          {Array.from({ length: 12 }, (_, i) => (
            <Link key={i} href={`/month/${i + 1}`} className="rounded-2xl border border-oat-300/70 bg-card py-2.5 text-center text-sm transition hover:border-accent">
              {i + 1} 月
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
