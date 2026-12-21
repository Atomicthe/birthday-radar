import Link from "next/link";
import { getBranches, getOffers, sortOffers } from "@/lib/data";
import { CATEGORIES, CATEGORY_GROUPS, TAGS, usedTags, type Category } from "@/lib/offers";
import { cityStats } from "@/lib/places";
import HomeStart from "./HomeStart";
import MyBirthday from "./MyBirthday";
import OfferCard from "./OfferCard";
import TaiwanMap, { type MapCity } from "./TaiwanMap";

// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 21600;

export default async function Home() {
  const [OFFERS, BRANCHES] = await Promise.all([getOffers(), getBranches()]);
  const ranked = sortOffers(OFFERS);
  const rank = new Map(ranked.map((o, i) => [o.slug, i]));
  const bySlug = new Map(OFFERS.map((o) => [o.slug, o]));
  const stats = cityStats(OFFERS, BRANCHES);

  // 地圖：每個縣市挑最有名（來源多、有查證）的品牌，標點用該縣市的真實分店座標
  const mapCities: MapCity[] = stats.map((c) => ({
    id: c.id,
    name: c.name,
    short: c.short,
    count: c.brands.length,
    spots: [...c.brands]
      .sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9))
      .slice(0, 6)
      .map((slug) => {
        const o = bySlug.get(slug)!;
        const list = (BRANCHES[slug] ?? []).filter((b) => b.city === c.name);
        const b = list.find((x) => x.lat) ?? list[0];
        return { slug, brand: o.brand, emoji: CATEGORIES[o.category]?.emoji ?? "🍽️", perk: o.perks[0]?.text ?? "", place: b ? `${b.district} ${b.name}` : "", ...(b?.lat && { lat: b.lat, lon: b.lon }) };
      }),
  }));

  const counts = OFFERS.reduce<Record<string, number>>((a, o) => ((a[o.category] = (a[o.category] ?? 0) + 1), a), {});
  const freeMeal = sortOffers(OFFERS.filter((o) => o.tags.includes("free-meal"))).slice(0, 6);
  const fresh = [...OFFERS].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || b.lastSeen.localeCompare(a.lastSeen)).slice(0, 6);
  const branchTotal = Object.values(BRANCHES).reduce((n, l) => n + l.length, 0);
  // 地圖點縣市後展開：縣市 → 行政區 → 有分店的品牌
  const districts: Record<string, Record<string, string[]>> = {};
  for (const [slug, list] of Object.entries(BRANCHES)) {
    if (!bySlug.has(slug)) continue;
    for (const b of list) {
      const d = ((districts[b.city] ??= {})[b.district] ??= []);
      if (!d.includes(slug)) d.push(slug);
    }
  }

  return (
    <div className="space-y-10">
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
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-leaf" /> 每天自動更新・{OFFERS.length} 個品牌{branchTotal ? `・${branchTotal.toLocaleString()} 間分店` : ""}
        </p>
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight sm:text-4xl">
          壽星優惠，<span className="bg-gradient-to-r from-accent to-[color-mix(in_srgb,var(--c-accent)_60%,#d4a017)] bg-clip-text text-transparent">先看門檻</span>再出發
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-mute sm:text-base">低消多少、幾人同行、要不要提前加入會員，一眼看清楚。先告訴我們你在哪、生日哪天，再幫你挑附近能用的優惠。</p>
        <HomeStart />
      </section>

      <MyBirthday offers={OFFERS} compact />

      <section className="space-y-4 rounded-[28px] border border-oat-300/70 bg-card p-4 backdrop-blur sm:p-6">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-lg font-bold">🗺️ 各地壽星優惠</h2>
            <p className="text-xs text-mute">點縣市，直接在下面看當地品牌；顏色越深，品牌越多</p>
          </div>
          <Link href="/area" className="text-xs text-mute underline">全部地區</Link>
        </div>
        <TaiwanMap cities={mapCities} districts={districts} offers={ranked} />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold">依類別找</h2>
        {(Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[]).map((g) => (
          <div key={g} className="space-y-2">
            <p className="text-xs font-semibold tracking-wide text-mute">{CATEGORY_GROUPS[g]}</p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-8">
              {(Object.entries(CATEGORIES) as [Category, (typeof CATEGORIES)[Category]][])
                .filter(([, v]) => v.group === g)
                .map(([c, v]) => (
                  <Link key={c} href={`/category/${c}`} className={`tilt flex flex-col items-center gap-1 rounded-2xl border border-oat-300/70 bg-card px-1 py-3 text-center text-[13px] transition hover:-translate-y-0.5 hover:border-accent ${counts[c] ? "" : "opacity-55"}`}>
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
