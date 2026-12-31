import type { MetadataRoute } from "next";
import { taipeiToday } from "@/lib/article-dates";
import { getArticleCards, getBranches, getDeals, getHolidays, getOffers } from "@/lib/data";
import { zoneCards } from "@/lib/festivals";
import { usedCategories, usedTags, type Offer } from "@/lib/offers";
import { cityStats } from "@/lib/places";
import { SITE_URL } from "@/lib/site";

export const revalidate = 86400;

/** 品牌最後有變動的日期（官網查證、文章提到、第一次收錄取最新） */
const touchedAt = (o: Offer) => [o.verifiedAt, o.lastSeen, o.createdAt].filter((d): d is string => Boolean(d)).sort().at(-1);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [OFFERS, BRANCHES, ARTICLES, general, holidays] = await Promise.all([getOffers(), getBranches(), getArticleCards(), getDeals(), getHolidays()]);
  const latest = OFFERS.map(touchedAt).filter((d): d is string => Boolean(d)).sort().at(-1);
  const latestOf = (list: Offer[]) => list.map(touchedAt).filter((d): d is string => Boolean(d)).sort().at(-1) ?? latest;
  const at = (d?: string) => (d ? new Date(d) : undefined);
  const page = (path: string, lastModified?: string, priority = 0.6, changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] = "daily") => ({ url: `${SITE_URL}${path}`, lastModified: at(lastModified), changeFrequency, priority });

  const cities = cityStats(OFFERS, BRANCHES).filter((c) => c.brands.length);
  return [
    page("/", latest, 1),
    page("/deals", latest, 0.9),
    page("/market", latest, 0.8),
    page("/festival", latest, 0.7),
    ...zoneCards(general, taipeiToday(), holidays).map((c) => page(`/festival/${c.f.id}`, latest, 0.9)),
    page("/drinks", latest, 0.9),
    page("/news", ARTICLES[0]?.date ?? latest, 0.8),
    page("/party", latest, 0.7),
    page("/cake", latest, 0.7),
    page("/free", latest, 0.8),
    page("/veg", latest, 0.6),
    page("/area", latest, 0.6),
    page("/me", undefined, 0.5, "monthly"),
    page("/about", undefined, 0.3, "monthly"),
    ...usedCategories(OFFERS).map((c) => page(`/category/${c}`, latestOf(OFFERS.filter((o) => o.category === c)), 0.8)),
    ...usedTags(OFFERS).map((t) => page(`/tag/${t}`, latestOf(OFFERS.filter((o) => o.tags.includes(t))), 0.7)),
    ...Array.from({ length: 12 }, (_, i) => page(`/month/${i + 1}`, latest, 0.7, "weekly")),
    ...cities.map((c) => page(`/area/${c.id}`, latest, 0.6, "weekly")),
    // 行政區頁很多：只列 3 個品牌以上的，避免搜尋引擎爬大量冷門頁（每頁第一次被爬都算一次 ISR 寫入）
    ...cities.flatMap((c) => Object.entries(c.districts).filter(([, slugs]) => slugs.length >= 3).map(([d]) => page(`/area/${c.id}/${encodeURIComponent(d)}`, latest, 0.5, "weekly"))),
    ...ARTICLES.map((a) => page(`/news/${a.slug}`, a.date, 0.7, "monthly")),
    ...OFFERS.filter((o) => !o.expired).map((o) => page(`/brand/${o.slug}`, touchedAt(o), 0.8, "weekly")),
  ];
}
