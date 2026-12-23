import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBranches, getOffers, sortOffers } from "@/lib/data";
import { cityById } from "@/lib/geo";
import { CATEGORIES } from "@/lib/offers";
import { mapsUrl } from "../../../OfferCard";
import OfferCard from "../../../OfferCard";

// 行政區頁：有分店資料的才會有（第一次有人看時產生，之後每 6 小時更新）
export const revalidate = 86400; // 1 天（資料更新時 agent 會另外通知重新產生；省 ISR 寫入額度）
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

async function load(city: string, district: string) {
  const c = cityById(city);
  const d = decodeURIComponent(district);
  if (!c || !/^.{1,4}[區鄉鎮市]$/.test(d)) return null;
  const [offers, branches] = await Promise.all([getOffers(), getBranches()]);
  const all = Object.values(branches)
    .flat()
    .filter((b) => b.city === c.name && b.district === d);
  if (!all.length) return null;
  // 活動已結束的品牌不列；整區剛好都結束時頁面還在（不是 404），等新的一檔
  const live = new Set(offers.filter((o) => !o.expired).map((o) => o.slug));
  const here = all.filter((b) => live.has(b.slug));
  const slugs = new Set(here.map((b) => b.slug));
  return { c, d, here, list: sortOffers(offers.filter((o) => slugs.has(o.slug))) };
}

export async function generateMetadata({ params }: { params: Promise<{ city: string; district: string }> }): Promise<Metadata> {
  const { city, district } = await params;
  const r = await load(city, district);
  if (!r) return {};
  return {
    title: `${r.c.short}${r.d}壽星優惠：${r.list.length} 個品牌分店`,
    description: `${r.c.name}${r.d}有壽星優惠的餐廳分店：${r.list.slice(0, 6).map((o) => o.brand).join("、")}等，附地址與領取條件。`,
    alternates: { canonical: `/area/${city}/${district}` },
  };
}

export default async function DistrictPage({ params }: { params: Promise<{ city: string; district: string }> }) {
  const { city, district } = await params;
  const r = await load(city, district);
  if (!r) notFound();
  return (
    <div className="space-y-6">
      <nav aria-label="目前位置" className="text-xs text-mute">
        <Link href="/area" className="underline">地區</Link> › <Link href={`/area/${city}`} className="underline">{r.c.name}</Link> › {r.d}
      </nav>
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">📍 {r.c.short}{r.d}壽星優惠</h1>
        <p className="text-sm text-mute">{r.list.length} 個品牌、{r.here.length} 間分店。想用距離找？<Link href="/" className="text-accent underline">打開定位</Link></p>
      </header>
      {!r.list.length && <p className="rounded-2xl border border-dashed border-oat-300 p-4 text-sm text-mute">這一區品牌的活動剛好都結束了，公布新的一檔後會自動更新。可以先看 <Link href={`/area/${city}`} className="text-accent underline">{r.c.name}全部</Link>。</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {r.list.map((o) => {
          const mine = r.here.filter((b) => b.slug === o.slug);
          return (
            <div key={o.slug} className="space-y-2">
              <OfferCard o={o} near={`${r.d} ${mine.length} 間`} />
              <ul className="space-y-1 px-2 text-xs text-mute">
                {mine.slice(0, 4).map((b) => (
                  <li key={b.address}>
                    {CATEGORIES[o.category]?.emoji} {b.name}・
                    <a href={mapsUrl(o, b.address)} target="_blank" rel="noopener noreferrer" className="underline">{b.address}</a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
