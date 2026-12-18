import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OFFERS, TAGS, usedTags, type Tag } from "@/lib/offers";
import OfferCard from "../../OfferCard";

export const dynamicParams = false;

export function generateStaticParams() {
  return usedTags().map((t) => ({ t }));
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
  const list = OFFERS.filter((o) => o.tags.includes(t));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{tag.emoji} {tag.label}的壽星優惠（{list.length}）</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((o) => <OfferCard key={o.slug} o={o} />)}
      </div>
    </div>
  );
}
