import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBranches, getOffers, sortOffers } from "@/lib/data";
import { CITIES, cityById } from "@/lib/geo";
import { cityStats } from "@/lib/places";
import OfferCard from "../../OfferCard";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

export const revalidate = 86400; // 1 天（資料更新時 agent 會另外通知重新產生；省 ISR 寫入額度）
export const dynamicParams = false;

export function generateStaticParams() {
  return CITIES.map((c) => ({ city: c.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ city: string }> }): Promise<Metadata> {
  const { city } = await params;
  const c = cityById(city);
  if (!c) return {};
  const stat = cityStats(await getOffers(), await getBranches()).find((s) => s.id === city);
  return {
    title: `${c.short}壽星優惠：${c.name}各區餐廳生日優惠整理`,
    description: `${c.name}有壽星優惠的餐廳與店家分店，依行政區整理，標出低消、人數與會員條件。`,
    alternates: { canonical: `/area/${city}` },
    ...(!stat?.brands.length && { robots: { index: false } }),
  };
}

export default async function CityPage({ params }: { params: Promise<{ city: string }> }) {
  const { city } = await params;
  const c = cityById(city);
  if (!c) notFound();
  const [offers, branches] = await Promise.all([getOffers(), getBranches()]);
  const stat = cityStats(offers, branches).find((s) => s.id === city)!;
  const list = sortOffers(offers.filter((o) => stat.brands.includes(o.slug)));
  const districts = Object.entries(stat.districts);
  return (
    <div className="space-y-6">
      <nav aria-label="目前位置" className="text-xs text-mute">
        <Link href="/area" className="underline">地區</Link> › {c.name}
      </nav>
      <header className="space-y-1">
        <JsonLd data={[itemListLd(`${c.name}壽星優惠`, list), crumbsLd([["地區", "/area"], [c.name, `/area/${city}`]])]} />
        <h1 className="text-2xl font-bold">📍 {c.name}壽星優惠</h1>
        <p className="text-sm text-mute">
          {list.length} 個品牌{stat.branches ? `、${stat.branches} 間分店` : ""}有資料。
        </p>
      </header>
      {districts.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-mute">依行政區</h2>
          <div className="flex flex-wrap gap-2">
            {districts.map(([d, slugs]) => (
              <Link key={d} href={`/area/${city}/${encodeURIComponent(d)}`} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">
                {d} <span className="text-mute">{slugs.length}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {list.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((o) => {
            const n = (branches[o.slug] ?? []).filter((b) => b.city === c.name).length;
            return <OfferCard key={o.slug} o={o} near={n ? `${c.short} ${n} 間分店` : undefined} />;
          })}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-oat-300 p-4 text-sm text-mute">{c.name}的分店資料還在整理中，每天自動更新。全台連鎖品牌可以先看<Link href="/" className="text-accent underline">全部優惠</Link>。</p>
      )}
    </div>
  );
}
