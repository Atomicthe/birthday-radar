import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBranches, getOffer, getOffers } from "@/lib/data";
import { CITIES } from "@/lib/geo";
import { CATEGORIES, DIET_LABEL, periodLabel, TAGS } from "@/lib/offers";
import { REPORT_URL, SITE_URL } from "@/lib/site";
import OfferCard, { mapsUrl, PartyChips, VerifyBadge } from "../../OfferCard";

// 新收錄的品牌不用重新部署，第一次有人看時產生
export const dynamicParams = true;
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 86400; // 1 天（資料更新時 agent 會另外通知重新產生；省 ISR 寫入額度）

// 建置時不預先產生品牌頁（有人看才產生並快取），每次部署少寫幾百個 ISR 檔
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const o = await getOffer((await params).slug);
  if (!o) return {};
  const first = o.perks.map((p) => `${periodLabel(p)}${p.text}`).join("；");
  return {
    title: `${o.brand} 壽星優惠・生日優惠條件`,
    description: `${o.brand}壽星優惠：${first}。條件：${o.conditions.join("、")}。`.slice(0, 150),
    alternates: { canonical: `/brand/${o.slug}` },
  };
}

export default async function BrandPage({ params }: { params: Promise<{ slug: string }> }) {
  const o = await getOffer((await params).slug);
  if (!o) notFound();
  const branches = (await getBranches())[o.slug] ?? [];
  const order = new Map(CITIES.map((c, i) => [c.name, i]));
  const branchesByCity = Object.entries(Object.groupBy(branches, (b) => b.city)).sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99)) as [string, typeof branches][];
  const OFFERS = await getOffers();
  const cat = CATEGORIES[o.category];
  const related = OFFERS.filter((x) => x.slug !== o.slug && (x.group ? x.group === o.group : x.category === o.category)).slice(0, 4);

  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      { "@type": "Question", name: `${o.brand}壽星有什麼優惠？`, acceptedAnswer: { "@type": "Answer", text: o.perks.map((p) => `${periodLabel(p)}：${p.text}`).join("。") } },
      { "@type": "Question", name: `${o.brand}壽星優惠要什麼條件？`, acceptedAnswer: { "@type": "Answer", text: o.conditions.join("。") || "未載明" } },
    ],
  };
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "首頁", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: cat.label, item: `${SITE_URL}/category/${o.category}` },
      { "@type": "ListItem", position: 3, name: o.brand, item: `${SITE_URL}/brand/${o.slug}` },
    ],
  };

  return (
    <article className="space-y-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([faq, crumbs]).replace(/</g, "\\u003c") }} />
      <nav className="text-xs text-mute">
        <Link href="/">首頁</Link> / <Link href={`/category/${o.category}`}>{cat.label}</Link> / {o.brand}
      </nav>
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{o.brand} 壽星優惠</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
          <span>{cat.emoji} {cat.label}</span>
          {o.group && <span>・{o.group}</span>}
          {o.tags.map((t) => (
            <Link key={t} href={`/tag/${t}`} className="rounded-md bg-oat-200 px-2 py-0.5">{TAGS[t].label}</Link>
          ))}
          <VerifyBadge o={o} />
        </div>
      </header>

      <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-5">
        <h2 className="font-semibold">🎁 優惠內容</h2>
        <ul className="space-y-2">
          {o.perks.map((p, i) => (
            <li key={i} className="flex gap-2">
              <span className="h-fit shrink-0 rounded-md bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent">{periodLabel(p)}</span>
              <span>{p.text}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-5">
        <h2 className="font-semibold">📋 領取條件</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {o.conditions.map((c) => <li key={c}>{c}</li>)}
        </ul>
        {o.advance?.length ? (
          <div className="mt-3 rounded-xl bg-accent-50 p-3 text-sm">
            <p className="font-medium">⏰ 要先做：</p>
            <ul className="mt-1 list-disc pl-5">
              {o.advance.map((a) => (
                <li key={a.what}>
                  {a.what}
                  {a.kind === "beforeMonth" && "（生日月開始前）"}
                  {a.kind === "prevMonthDay" && `（生日前一個月 ${a.day} 日發券，之前要完成）`}
                  {a.kind === "daysBefore" && `（用餐 ${a.days} 天前）`}
                </li>
              ))}
            </ul>
            <Link href="/me" className="mt-2 inline-block text-accent">輸入生日，算出我的截止日 →</Link>
          </div>
        ) : null}
      </section>

      <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-5">
        <h2 className="font-semibold">🍻 聚餐資訊</h2>
        {o.diet && o.diet !== "normal" && <p className="text-sm text-leaf">{DIET_LABEL[o.diet]}（素食種類請向店家確認）</p>}
        <PartyChips o={o} />
        <p className="text-xs text-mute">包廂與包廂低消依分店不同，訂位時請向分店確認。</p>
      </section>

      {o.details?.length ? (
        <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-5">
          <h2 className="font-semibold">📋 細節</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {o.details.map((d) => (
              <div key={d.k + d.v} className="contents">
                <dt className="text-mute">{d.k}</dt>
                <dd>{d.v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {branchesByCity.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-oat-300/70 bg-card p-5">
          <h2 className="font-semibold">🏪 分店（{branches.length}）</h2>
          {branchesByCity.map(([city, list]) => (
            <details key={city} className="expand" open={branchesByCity.length <= 2}>
              <summary className="flex items-center justify-between py-1 text-sm font-medium">
                <span>
                  {city} <span className="text-mute">{list.length}</span>
                </span>
                <span className="chev text-mute transition-transform duration-300">▾</span>
              </summary>
              <ul className="space-y-1.5 pb-2 pt-1 text-sm">
                {list.map((b) => (
                  <li key={b.address} className="flex flex-wrap gap-x-2">
                    <span className="font-medium">{b.name}</span>
                    <a href={mapsUrl(o, b.address)} target="_blank" rel="noopener noreferrer" className="text-mute underline">{b.address}</a>
                    {b.phone && <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} className="text-mute">☎ {b.phone}</a>}
                  </li>
                ))}
              </ul>
            </details>
          ))}
          <p className="text-xs text-mute">分店資料來自品牌官網（{branches[0]?.at} 整理），營業狀況請以官網為準。</p>
        </section>
      )}

      <div className="flex flex-wrap gap-2 text-sm">
        {o.website && (
          <a href={o.website} target="_blank" rel="noopener noreferrer" className="rounded-full border border-oat-300 px-4 py-2">🌐 官網</a>
        )}
        <a href={mapsUrl(o)} target="_blank" rel="noopener noreferrer" className="rounded-full bg-ink px-4 py-2 text-oat">📍 Google 地圖找分店</a>
        {REPORT_URL && (
          <a href={`${REPORT_URL}${REPORT_URL.includes("?") ? "&" : "?"}brand=${encodeURIComponent(o.brand)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-oat-200 px-4 py-2">
            ⚠️ 回報過期／有誤
          </a>
        )}
      </div>

      <section className="space-y-1 text-xs text-mute">
        <p className="font-semibold text-ink">資料來源（{o.sources.length}）</p>
        <ul className="space-y-0.5">
          {o.sources.slice(0, 8).map((s) => (
            <li key={s.url}>
              {s.date}・<a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">{s.title}</a>
            </li>
          ))}
        </ul>
        <p>{o.verifiedAt ? `最後官方查證 ${o.verifiedAt}。` : "尚未與官方公告核對，內容可能已變動。"}優惠以品牌官方公告為準。</p>
      </section>

      {related.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">{o.group ? `${o.group}其他品牌` : `其他${cat.label}壽星優惠`}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {related.map((x) => <OfferCard key={x.slug} o={x} />)}
          </div>
        </section>
      )}
    </article>
  );
}
