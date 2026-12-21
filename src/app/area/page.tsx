import type { Metadata } from "next";
import Link from "next/link";
import { getBranches, getOffers } from "@/lib/data";
import { cityStats } from "@/lib/places";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "各縣市壽星優惠：台北、台中、高雄…依地區找",
  description: "依縣市、行政區找有壽星優惠的餐廳與店家分店，台北大同區、台中西屯區、高雄左營區等都能查。",
  alternates: { canonical: "/area" },
};

const REGIONS: [string, string[]][] = [
  ["北部", ["taipei", "new-taipei", "keelung", "taoyuan", "hsinchu-city", "hsinchu", "yilan"]],
  ["中部", ["miaoli", "taichung", "changhua", "nantou", "yunlin"]],
  ["南部", ["chiayi-city", "chiayi", "tainan", "kaohsiung", "pingtung"]],
  ["東部與離島", ["hualien", "taitung", "penghu", "kinmen", "lienchiang"]],
];

export default async function AreaIndex() {
  const [offers, branches] = await Promise.all([getOffers(), getBranches()]);
  const stats = new Map(cityStats(offers, branches).map((c) => [c.id, c]));
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">🗺️ 依地區找壽星優惠</h1>
        <p className="text-sm text-mute">
          分店資料來自各品牌官網，每天自動更新。想找身邊的？<Link href="/near" className="text-accent underline">打開定位找附近</Link>
        </p>
      </header>
      {REGIONS.map(([region, ids]) => (
        <section key={region} className="space-y-2">
          <h2 className="text-sm font-semibold text-mute">{region}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {ids.map((id) => {
              const c = stats.get(id)!;
              return (
                <Link key={id} href={`/area/${id}`} className={`rounded-2xl border border-oat-300/70 bg-card p-3 transition hover:border-accent ${c.brands.length ? "" : "opacity-55"}`}>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-mute">
                    {c.brands.length} 個品牌{c.branches ? `・${c.branches} 間分店` : ""}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
