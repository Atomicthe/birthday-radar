import Link from "next/link";
import { getOffers, sortOffers } from "@/lib/data";
import { CATEGORIES, TAGS, usedCategories, usedTags } from "@/lib/offers";
import MyBirthday from "./MyBirthday";
import OfferCard from "./OfferCard";

// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 21600;

export default async function Home() {
  const OFFERS = await getOffers();
  const freeMeal = sortOffers(OFFERS.filter((o) => o.tags.includes("free-meal"))).slice(0, 8);
  return (
    <div className="space-y-8">
      <section className="space-y-2 pt-2">
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">
          壽星優惠，<span className="text-accent">先看門檻</span>再出發
        </h1>
        <p className="text-sm text-mute">
          整理 {OFFERS.length} 個餐飲品牌的生日優惠：低消多少、幾人同行、要不要先加入會員，一眼看清楚。
        </p>
      </section>

      <MyBirthday offers={OFFERS} compact />

      <section className="space-y-3">
        <h2 className="font-bold">依類別找</h2>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {usedCategories(OFFERS).map((c) => (
            <Link key={c} href={`/category/${c}`} className="rounded-2xl border border-oat-300/70 bg-white/60 p-3 text-center text-sm hover:border-accent">
              <div className="text-2xl">{CATEGORIES[c].emoji}</div>
              {CATEGORIES[c].label}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {usedTags(OFFERS).map((t) => (
            <Link key={t} href={`/tag/${t}`} className="rounded-full border border-oat-300 bg-white/60 px-3 py-1.5 text-sm hover:border-accent">
              {TAGS[t].emoji} {TAGS[t].label}
            </Link>
          ))}
          <Link href="/party" className="rounded-full bg-ink px-3 py-1.5 text-sm text-white">🍻 公司聚餐找餐廳</Link>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">🆓 壽星免費吃</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {freeMeal.map((o) => (
            <OfferCard key={o.slug} o={o} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">依生日月份</h2>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {Array.from({ length: 12 }, (_, i) => (
            <Link key={i} href={`/month/${i + 1}`} className="rounded-xl border border-oat-300/70 bg-white/60 py-2 text-center text-sm hover:border-accent">
              {i + 1} 月壽星
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
