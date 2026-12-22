import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getArticle, getArticleCards } from "@/lib/data";
import { crumbsLd, JsonLd } from "@/lib/seo";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import Cover, { TONE } from "../Cover";
import ShareCard from "../../ShareCard";
import { articleCardSpec, splitEmoji } from "@/lib/share";
import OfficialImage from "../OfficialImage";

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
    openGraph: { type: "article", title: a.title, description: a.desc, publishedTime: a.at, ...(a.image && { images: [{ url: a.image.url, alt: a.image.alt }] }) },
  };
}

/** 小標題沒有 emoji 的（舊文章），依內容補一個，段落比較好找 */
const HEAD_ICONS: [RegExp, string][] = [
  [/價|元|划算|省|折/, "💰"],
  [/日期|時間|截止|期間|什麼時候|檔期/, "📅"],
  [/會員|App|APP|註冊|加入/, "📱"],
  [/門市|分店|地點|哪裡|外送/, "📍"],
  [/注意|提醒|限制|條件/, "⚠️"],
  [/怎麼|步驟|攻略|技巧|建議/, "✅"],
  [/新品|口味|推薦|必喝|必吃/, "🆕"],
  [/壽星|生日/, "🎂"],
  [/結論|總結|重點/, "💡"],
];
const headIcon = (h: string) => splitEmoji(h).icon ?? HEAD_ICONS.find(([r]) => r.test(h))?.[1] ?? "✨";
const startsWithEmoji = (s: string) => Boolean(splitEmoji(s).icon);

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await getArticle(slug);
  if (!a) notFound();
  const cards = await getArticleCards();
  const prev = a.prev ? cards.find((x) => x.slug === a.prev) : undefined;
  const later = cards.filter((x) => x.prev === a.slug);
  const more = cards.filter((x) => x.slug !== a.slug && !later.includes(x)).slice(0, 4);
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    description: a.desc,
    datePublished: a.at,
    dateModified: a.at,
    inLanguage: "zh-Hant-TW",
    author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    mainEntityOfPage: `${SITE_URL}/news/${a.slug}`,
    ...(a.image && { image: [a.image.url] }),
  };
  return (
    <article className="mx-auto max-w-2xl space-y-5">
      <JsonLd data={[ld, crumbsLd([["壽星雷達報", "/news"], [a.title, `/news/${a.slug}`]])]} />
      <nav className="text-xs text-mute">
        <Link href="/news" className="underline">
          壽星雷達報
        </Link>{" "}
        › {a.date.replace(/-/g, "/")}
      </nav>
      <div className="overflow-hidden rounded-3xl">
        <Cover a={a} />
      </div>
      <header className="space-y-2">
        <h1 className="text-2xl font-extrabold leading-snug">{a.title}</h1>
        <p className="text-sm text-mute">
          {a.date.replace(/-/g, "/")}・{SITE_NAME}
        </p>
        <p className="rounded-2xl bg-accent-50 p-3 text-sm">💡 {a.desc}</p>
        <ShareCard spec={articleCardSpec(a, TONE[a.kind] ?? TONE.daily)} label="🖼️ 分享這篇的字卡" className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm hover:border-accent" />
      </header>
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
      {a.image && <OfficialImage img={a.image} />}
      {a.sections.map((s) => (
        <section key={s.h} className="space-y-2">
          <h2 className="flex items-start gap-2 text-lg font-bold">
            <span aria-hidden>{headIcon(s.h)}</span>
            <span>{splitEmoji(s.h).text}</span>
          </h2>
          {s.p.map((p) => (
            <p key={p} className="leading-relaxed">
              {p}
            </p>
          ))}
          {s.items.length > 0 && (
            <ul className="space-y-1.5">
              {s.items.map((x) => {
                const e = splitEmoji(x);
                return (
                  <li key={x} className="flex gap-2 rounded-xl bg-oat-200/50 px-3 py-2">
                    <span aria-hidden className="shrink-0">{startsWithEmoji(x) ? e.icon : "✅"}</span>
                    <span>{e.text}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
      <div className="flex flex-col items-center gap-2 rounded-3xl bg-accent-50 p-4 text-center text-sm">
        <p className="font-semibold">🎉 覺得有用？傳給要過生日的朋友</p>
        <ShareCard spec={articleCardSpec(a, TONE[a.kind] ?? TONE.daily)} label="🖼️ 做成字卡分享" className="rounded-full bg-accent px-4 py-2 font-semibold text-white" />
      </div>
      {a.brands.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-mute">文中品牌</h2>
          <div className="flex flex-wrap gap-2">
            {a.brands.map((b) => (
              <Link
                key={b.name}
                href={b.slug ? `/brand/${b.slug}` : b.key ? `/drinks?view=menu&b=${encodeURIComponent(b.key)}` : `/?q=${encodeURIComponent(b.name)}`}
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
          <ul className="space-y-0.5">
            {a.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">
                  {s.site.replace(/^www\./, "")}
                </a>
                ：{s.title}
              </li>
            ))}
          </ul>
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
