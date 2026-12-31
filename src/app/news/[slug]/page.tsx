import { DEFS } from "@/lib/festivals";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { dealEnds } from "@/lib/article-dates";
import { articleSources, type ShownSource } from "@/lib/article-sources";
import { getArticle, getArticleCards } from "@/lib/data";
import { newsOg, ogMeta } from "@/lib/og-url";
import { crumbsLd, JsonLd } from "@/lib/seo";
import { marketOf } from "@/lib/market";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import Cover, { TONE } from "../Cover";
import ShareCard from "../../ShareCard";
import { articleCardSpec } from "@/lib/share";
import ArticleBody from "../ArticleBody";
import { EndedNotice } from "../Ended";
import Photo from "../Photo";

/** 超市、超商沒有品牌頁：連到超市優惠那一頁 */
const shop = (name: string) => {
  const m = marketOf(name);
  return m && `/market?${m.cat === "store" ? "cat=store&" : ""}q=${encodeURIComponent(m.name.split("（")[0])}`;
};

// 文章發出後內容不變；有新文章時 agent 通知更新（tag "articles"）
export const revalidate = 604800;
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const a = await getArticle(slug);
  if (!a) return {};
  return {
    title: a.title,
    description: a.desc,
    alternates: { canonical: `/news/${a.slug}` },
    openGraph: { ...ogMeta("news", a.slug, newsOg(a, TONE[a.kind] ?? TONE.daily), { title: a.title, description: a.desc }), type: "article", publishedTime: a.at, ...(a.image && { images: [{ url: a.image.url, alt: a.image.alt }] }) },
  };
}

const Sources = ({ list }: { list: ShownSource[] }) => (
  <ul className="space-y-0.5">
    {list.map((s) => (
      <li key={s.url} className="[overflow-wrap:anywhere]">
        {s.site}：
        <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">
          {s.title || "看原文"}
        </a>
      </li>
    ))}
  </ul>
);

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await getArticle(slug);
  if (!a) notFound();
  const cards = await getArticleCards();
  // 節慶特輯：連到那個節慶的專區
  const zone = a.kind === "festival" ? DEFS.find((f) => f.id === a.topic.split(":")[1]) : undefined;
  const from = articleSources(a.sources, a.brands.map((b) => b.name));
  const prev = a.prev ? cards.find((x) => x.slug === a.prev) : undefined;
  const later = cards.filter((x) => x.prev === a.slug);
  const more = cards.filter((x) => x.slug !== a.slug && !later.includes(x)).slice(0, 4);
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    description: a.desc,
    datePublished: a.at,
    dateModified: a.updated ?? a.at,
    inLanguage: "zh-Hant-TW",
    author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    mainEntityOfPage: `${SITE_URL}/news/${a.slug}`,
    ...(a.image && { image: [a.image, ...(a.photos ?? [])].map((p) => p.url) }),
  };
  return (
    <article className="mx-auto max-w-2xl space-y-5">
      <JsonLd data={[ld, crumbsLd([["壽星雷達報", "/news"], [a.title, `/news/${a.slug}`]])]} />
      <nav aria-label="目前位置" className="text-xs text-mute">
        <Link href="/news" className="underline">
          壽星雷達報
        </Link>{" "}
        › {a.date.replace(/-/g, "/")}
      </nav>
      <Photo img={a.image} box={1200 / 630} eager caption className="rounded-3xl">
        <Cover a={a} />
      </Photo>
      <header className="space-y-2">
        <h1 className="text-2xl font-extrabold leading-snug">{a.title}</h1>
        <p className="text-sm text-mute">
          {a.date.replace(/-/g, "/")}・{SITE_NAME}
          {a.updated && "・內容已更新"}
        </p>
        {a.layout?.length ? <p className="leading-relaxed text-mute">{a.desc}</p> : <p className="rounded-2xl bg-accent-50 p-3 text-sm">💡 {a.desc}</p>}
        <ShareCard spec={articleCardSpec(a, TONE[a.kind] ?? TONE.daily)} label="📤 分享這篇" className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm hover:border-accent" />
      </header>
      <EndedNotice ends={dealEnds(a)} />
      {prev && (
        <p className="text-sm">
          📌 前情提要：
          <Link href={`/news/${prev.slug}`} className="underline">
            {prev.title}
          </Link>
        </p>
      )}
      {later.length > 0 && (
        <p className="rounded-2xl border border-accent/40 p-3 text-sm">
          🔔 有後續：
          {later.map((x) => (
            <Link key={x.slug} href={`/news/${x.slug}`} className="underline">
              {x.title}
            </Link>
          ))}
        </p>
      )}
      <ArticleBody a={a} tone={TONE[a.kind] ?? TONE.daily} />
      {zone && (
        <Link href={`/festival/${zone.id}`} className="flex items-center gap-3 rounded-3xl px-4 py-3 font-semibold text-white" style={{ backgroundImage: `linear-gradient(120deg, ${zone.tone[0]}, ${zone.tone[1]})` }}>
          <span aria-hidden className="text-2xl">{zone.emoji}</span>
          <span className="min-w-0 flex-1">照日期看全部{zone.name}優惠</span>
          <span aria-hidden>→</span>
        </Link>
      )}
      <div className="flex flex-col items-center gap-2 rounded-3xl bg-accent-50 p-4 text-center text-sm">
        <p className="font-semibold">🎉 覺得有用？傳給{zone ? "要一起過節" : "要過生日"}的朋友</p>
        <ShareCard spec={articleCardSpec(a, TONE[a.kind] ?? TONE.daily)} label="📤 分享給朋友" className="rounded-full bg-accent px-4 py-2 font-semibold text-on-accent" />
      </div>
      {a.brands.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-mute">文中品牌</h2>
          <div className="flex flex-wrap gap-2">
            {a.brands.map((b) => (
              <Link
                key={b.name}
                href={shop(b.name) ?? (b.slug ? `/brand/${b.slug}` : b.key ? `/drinks?view=menu&b=${encodeURIComponent(b.key)}` : `/?q=${encodeURIComponent(b.name)}`)}
                className="rounded-full border border-oat-300 bg-card px-3 py-1 text-sm hover:border-accent"
              >
                {b.name} →
              </Link>
            ))}
          </div>
        </section>
      )}
      {a.sources.length > 0 && (
        <section className="space-y-1 text-[12px] text-mute">
          <p className="font-semibold">資料來源</p>
          <Sources list={from.main} />
          {from.other.length > 0 && (
            <details>
              <summary className="cursor-pointer py-1">其他參考 {from.other.length} 篇（主題不同，裡面提到相關優惠）</summary>
              <Sources list={from.other} />
            </details>
          )}
          <p>優惠常提早結束或部分門市不參加，出發前請以店家公告為準。</p>
        </section>
      )}
      {more.length > 0 && (
        <section className="space-y-2 border-t border-oat-300/60 pt-4">
          <h2 className="font-bold">更多文章</h2>
          <ul className="space-y-1.5 text-sm">
            {more.map((x) => (
              <li key={x.slug}>
                <Link href={`/news/${x.slug}`} className="hover:text-accent">
                  {x.cover.emoji} {x.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
