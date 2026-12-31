import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { taipeiToday } from "@/lib/article-dates";
import { getArticleCards, getDeals, getFestivalPhotos, getHolidays } from "@/lib/data";
import { DEFS, festivals, zoneCards, zoneOf } from "@/lib/festivals";
import { bookOf } from "@/lib/festival-photos";
import { festivalOg, ogMeta } from "@/lib/og-url";
import { crumbsLd, JsonLd } from "@/lib/seo";
import Photo, { EmojiTile } from "../../news/Photo";
import FestivalList from "../FestivalList";
import FestivalZone from "../FestivalZone";

export const dynamicParams = true;
// 資料有變動時 agent 會另外通知；日期（今天、還有幾天）在讀者的瀏覽器算
export const revalidate = 86400;
export const generateStaticParams = () => [];

type P = { params: Promise<{ id: string }> };
const defOf = (id: string) => DEFS.find((f) => f.id === id);

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { id } = await params;
  const def = defOf(id);
  if (!def) return {};
  const [data, h] = await Promise.all([getDeals(), getHolidays()]);
  const today = taipeiToday();
  const f = festivals(h, today).find((x) => x.id === id);
  const year = f ? Number(f.to.slice(0, 4)) : 0;
  const title = `${year ? `${year} ` : ""}${def.name}優惠整理：${def.blurb}`;
  const description = `${def.name}期間的餐廳、手搖、超商、超市優惠，照日期整理：哪一天能用、要不要先訂位、出處都寫清楚，每天自動更新。`;
  const open = zoneCards(data, today, h).some((c) => c.f.id === id);
  // 還沒開張的專區內容很少，先不給搜尋引擎收
  return { title, description, alternates: { canonical: `/festival/${id}` }, openGraph: ogMeta("festival", id, festivalOg(def), { title, description }), ...(!open && { robots: { index: false, follow: true } }) };
}

export default async function FestivalPage({ params }: P) {
  const { id } = await params;
  const def = defOf(id);
  if (!def) notFound();
  const [data, h, cards, photos] = await Promise.all([getDeals(), getHolidays(), getArticleCards(), getFestivalPhotos()]);
  const today = taipeiToday();
  const list = festivals(h, today);
  const f = list.find((x) => x.id === id);
  // 明年的官方日曆還沒公布（春節、端午、中秋）：先帶去節慶總覽
  if (!f) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">{def.emoji} {def.name}優惠專區</h1>
        <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">下一次的日期還沒公布，公布後會自動排進來。</p>
        <FestivalList list={list.slice(0, 6)} open={zoneCards(data, today, h).map((c) => c.f.id)} day={today} />
      </div>
    );
  }
  const z = zoneOf(f, data, today, h);
  const news = cards.filter((a) => a.date >= f.open && def.re.test(a.title) && !(a.end && a.end < today)).slice(0, 4);
  const month = Number(f.day.slice(5, 7));
  const months = [...new Set([month, Number(f.to.slice(5, 7))])];
  return (
    <div className="space-y-8">
      <JsonLd data={crumbsLd([["節慶專區", "/festival"], [def.name, `/festival/${id}`]])} />
      <FestivalZone z={z} day={today} photos={photos.books[bookOf(f)] ?? []} hero={photos.heroes[id]} />
      {news.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">📰 相關文章</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {news.map((a) => (
              <li key={a.slug} className="min-w-0">
                <Link href={`/news/${a.slug}`} className="flex h-full items-center gap-3 rounded-3xl border border-oat-300/70 bg-card p-2.5 text-sm font-semibold leading-snug transition hover:border-accent">
                  <Photo img={a.image} box={1} crop className="w-16 shrink-0 rounded-2xl">
                    <EmojiTile emoji={a.cover.emoji} small />
                  </Photo>
                  <span className="min-w-0 text-pretty">{a.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">也可以看</h2>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/deals" prefetch={false} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 transition hover:border-accent">🍽️ 平常就有的餐廳優惠</Link>
          {months.map((m) => (
            <Link key={m} href={`/month/${m}`} prefetch={false} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 transition hover:border-accent">🎂 {m} 月壽星優惠</Link>
          ))}
          <Link href="/festival" className="rounded-full border border-oat-300 bg-card px-3 py-1.5 transition hover:border-accent">📅 全部節慶</Link>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">接下來的節慶</h2>
        <FestivalList list={list.slice(0, 5)} open={zoneCards(data, today, h).map((c) => c.f.id)} day={today} skip={id} />
      </section>
      <p className="rounded-xl bg-oat-200/60 p-3 text-xs leading-relaxed text-mute">
        這裡只放寫明是節慶的、和連假短檔期的優惠；整個月都能用的在「餐廳優惠」。放假日依政府公布的辦公日曆表。過節營業時間、參加門市和數量，以店家公告為準。海報和商品圖出自各品牌官網，點圖可以看原頁。
      </p>
    </div>
  );
}
