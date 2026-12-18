import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CATEGORIES, usedCategories, type Category } from "@/lib/offers";
import { getOffers, sortOffers } from "@/lib/data";
import OfferCard from "../../OfferCard";

// 新類別有資料時才會出現，所以允許之後再產生
export const dynamicParams = true;
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 21600;

export async function generateStaticParams() {
  return usedCategories(await getOffers()).map((c) => ({ c }));
}

export async function generateMetadata({ params }: { params: Promise<{ c: string }> }): Promise<Metadata> {
  const { c } = await params;
  const cat = CATEGORIES[c as Category];
  if (!cat) return {};
  const offers = await getOffers();
  const empty = !offers.some((o) => o.category === c);
  return {
    ...(empty && { robots: { index: false } }),
    title: `${cat.seo}整理：低消、人數、會員條件一次看`,
    description: `全台${cat.label}品牌壽星優惠整理，標出生日當天或當月、低消、幾人同行與是否要先加入會員。`,
    alternates: { canonical: `/category/${c}` },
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
      {!list.length && <p className="text-sm text-mute">這個類別還在整理中，每天自動更新。</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((o) => <OfferCard key={o.slug} o={o} />)}
      </div>
    </div>
  );
}
