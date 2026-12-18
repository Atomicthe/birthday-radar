import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TAGS, usedTags, type Tag } from "@/lib/offers";
import { getOffers, sortOffers } from "@/lib/data";
import OfferCard from "../../OfferCard";

export const dynamicParams = false;
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 21600;

export async function generateStaticParams() {
  return usedTags(await getOffers()).map((t) => ({ t }));
}

export async function generateMetadata({ params }: { params: Promise<{ t: string }> }): Promise<Metadata> {
  const tag = TAGS[(await params).t as Tag];
  if (!tag) return {};
  return {
    title: `${tag.label}的壽星優惠：${tag.seo}`,
    description: `整理「${tag.label}」類型的壽星優惠，附低消、人數與會員條件。`,
    alternates: { canonical: `/tag/${(await params).t}` },
  };
}

export default async function TagPage({ params }: { params: Promise<{ t: string }> }) {
  const t = (await params).t as Tag;
  const tag = TAGS[t];
  if (!tag) notFound();
  const list = sortOffers((await getOffers()).filter((o) => o.tags.includes(t)));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{tag.emoji} {tag.label}的壽星優惠（{list.length}）</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((o) => <OfferCard key={o.slug} o={o} />)}
      </div>
    </div>
  );
}
