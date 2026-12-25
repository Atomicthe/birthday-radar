import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CATEGORIES, usedCategories, type Category } from "@/lib/offers";
import { getOffers, sortOffers } from "@/lib/data";
import { categoryOg, ogMeta } from "@/lib/og-url";
import OfferBrowser from "../../OfferBrowser";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

// 新類別有資料時才會出現，所以允許之後再產生
export const dynamicParams = true;
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 86400; // 1 天（資料更新時 agent 會另外通知重新產生；省 ISR 寫入額度）

export async function generateStaticParams() {
  return usedCategories(await getOffers()).map((c) => ({ c }));
}

export async function generateMetadata({ params }: { params: Promise<{ c: string }> }): Promise<Metadata> {
  const { c } = await params;
  const cat = CATEGORIES[c as Category];
  if (!cat) return {};
  const offers = await getOffers();
  const count = offers.filter((o) => !o.expired && o.category === c).length;
  const title = `${cat.seo}整理：低消、人數、會員條件一次看`;
  const description = `全台${cat.label}品牌壽星優惠整理，標出生日當天或當月、低消、幾人同行與是否要先加入會員。`;
  return { ...(!count && { robots: { index: false } }), title, description, alternates: { canonical: `/category/${c}` }, openGraph: ogMeta("category", c, categoryOg(c as Category, count), { title, description }) };
}

export default async function CategoryPage({ params }: { params: Promise<{ c: string }> }) {
  const c = (await params).c as Category;
  const cat = CATEGORIES[c];
  if (!cat) notFound();
  const list = sortOffers((await getOffers()).filter((o) => !o.expired && o.category === c));
  return (
    <div className="space-y-4">
      <JsonLd data={[itemListLd(cat.seo, list), crumbsLd([[cat.label, `/category/${c}`]])]} />
      <h1 className="text-xl font-bold">{cat.emoji} {cat.seo}（{list.length}）</h1>
      {c === "drinks" && (
        <Link href="/drinks" className="flex items-center gap-2 rounded-2xl border border-accent/40 bg-accent-50 px-4 py-3 text-sm">
          🧋 <b>依口味找</b>：奶茶、鮮奶茶、水果茶、咖啡… <span className="ml-auto text-accent">→</span>
        </Link>
      )}
      {(c === "dessert" || c === "bakery") && (
        <Link href="/cake" className="flex items-center gap-2 rounded-2xl border border-accent/40 bg-accent-50 px-4 py-3 text-sm">
          🎂 <b>找附近的蛋糕店</b>（含沒有壽星優惠的） <span className="ml-auto text-accent">→</span>
        </Link>
      )}
      {list.length > 0 && (
        <Link href={`/?cat=${c}`} className="inline-block rounded-full border border-dashed border-oat-300 px-3 py-1.5 text-sm transition hover:border-accent">
          ➕ 跟其他類別一起看
        </Link>
      )}
      {!list.length && <p className="text-sm text-mute">這個類別還在整理中，每天自動更新。</p>}
      {list.length > 0 && <OfferBrowser offers={list} lockCat />}
    </div>
  );
}
