import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CATEGORIES, usedCategories, type Category } from "@/lib/offers";
import { getOffers, sortOffers } from "@/lib/data";
import OfferCard from "../../OfferCard";

export const dynamicParams = false;
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 21600;

export async function generateStaticParams() {
  return usedCategories(await getOffers()).map((c) => ({ c }));
}

export async function generateMetadata({ params }: { params: Promise<{ c: string }> }): Promise<Metadata> {
  const cat = CATEGORIES[(await params).c as Category];
  if (!cat) return {};
  return {
    title: `${cat.seo}整理：低消、人數、會員條件一次看`,
    description: `全台${cat.label}品牌壽星優惠整理，標出生日當天或當月、低消、幾人同行與是否要先加入會員。`,
    alternates: { canonical: `/category/${(await params).c}` },
  };
}

export default async function CategoryPage({ params }: { params: Promise<{ c: string }> }) {
  const c = (await params).c as Category;
  const cat = CATEGORIES[c];
  if (!cat) notFound();
  const list = sortOffers((await getOffers()).filter((o) => o.category === c));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{cat.emoji} {cat.seo}（{list.length}）</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((o) => <OfferCard key={o.slug} o={o} />)}
      </div>
    </div>
  );
}
