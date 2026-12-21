import type { MetadataRoute } from "next";
import { getOffers } from "@/lib/data";
import { usedCategories, usedTags } from "@/lib/offers";
import { SITE_URL } from "@/lib/site";

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const OFFERS = await getOffers();
  const paths = [
    "/", "/offers", "/party", "/me", "/about", "/near", "/area", "/veg", "/cake", "/drinks",
    ...OFFERS.map((o) => `/brand/${o.slug}`),
    ...usedCategories(OFFERS).map((c) => `/category/${c}`),
    ...usedTags(OFFERS).map((t) => `/tag/${t}`),
    ...Array.from({ length: 12 }, (_, i) => `/month/${i + 1}`),
  ];
  return paths.map((p) => ({ url: `${SITE_URL}${p}` }));
}
