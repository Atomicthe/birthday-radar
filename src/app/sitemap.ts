import type { MetadataRoute } from "next";
import { OFFERS, usedCategories, usedTags } from "@/lib/offers";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/", "/offers", "/party", "/me", "/about",
    ...OFFERS.map((o) => `/brand/${o.slug}`),
    ...usedCategories().map((c) => `/category/${c}`),
    ...usedTags().map((t) => `/tag/${t}`),
    ...Array.from({ length: 12 }, (_, i) => `/month/${i + 1}`),
  ];
  return paths.map((p) => ({ url: `${SITE_URL}${p}` }));
}
