import "server-only";
import { CITIES, cityByName } from "./geo";
import { mayBeIn, type Branch, type Offer } from "./offers";

/** 每個縣市有哪些品牌（分店資料＋文章提到的縣市），給地圖、地區頁用 */
export type CityStat = { id: string; name: string; short: string; brands: string[]; branches: number; districts: Record<string, string[]> };

export function cityStats(offers: Offer[], branches: Record<string, Branch[]>): CityStat[] {
  // 活動已結束的不算，數字才跟找優惠、附近一致
  offers = offers.filter((o) => !o.expired);
  const live = new Set(offers.map((o) => o.slug));
  const map = new Map(CITIES.map((c) => [c.name, { ...c, brands: new Set<string>(), branches: 0, districts: new Map<string, Set<string>>() }]));
  for (const [slug, list] of Object.entries(branches)) {
    if (!live.has(slug)) continue;
    for (const b of list) {
      const c = map.get(b.city);
      if (!c) continue;
      c.brands.add(slug);
      c.branches++;
      if (!c.districts.has(b.district)) c.districts.set(b.district, new Set());
      c.districts.get(b.district)!.add(slug);
    }
  }
  for (const o of offers)
    for (const name of o.cities ?? []) {
      const c = cityByName(name);
      if (c && mayBeIn(o, c.name, Boolean(branches[o.slug]?.length))) map.get(c.name)!.brands.add(o.slug);
    }
  return [...map.values()].map((c) => ({
    id: c.id,
    name: c.name,
    short: c.short,
    brands: [...c.brands],
    branches: c.branches,
    districts: Object.fromEntries([...c.districts].sort((a, b) => b[1].size - a[1].size).map(([d, s]) => [d, [...s]])),
  }));
}
