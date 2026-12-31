import type { Metadata } from "next";
import Link from "next/link";
import { photoSite } from "@/lib/article-photo";
import { getArticleCards } from "@/lib/data";
import { crumbsLd, JsonLd } from "@/lib/seo";
import Cover from "./Cover";
import Photo from "./Photo";
import { EndedBadge } from "./Ended";

export const revalidate = 604800; // 新文章發出時 agent 會通知更新（tag "articles"）

export const metadata: Metadata = {
  title: "壽星雷達報：本週必喝、本月壽星必吃、品牌新品",
  description: "每週必喝必吃優惠、每月壽星必吃清單、手搖與餐廳品牌新品和買一送一整理，跟進活動延長或提早結束。",
  alternates: { canonical: "/news" },
};

const LABEL = { daily: "新品・優惠", followup: "跟進", weekly: "本週必喝必吃", monthly: "本月壽星", prep: "壽星提醒", festival: "節慶特輯" } as const;

export default async function NewsPage() {
  const list = await getArticleCards();
  return (
    <div className="space-y-5">
      <JsonLd data={crumbsLd([["壽星雷達報", "/news"]])} />
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">📰 壽星雷達報</h1>
        <p className="text-sm text-mute">每週一「本週必喝必吃」、每月初「本月壽星必吃」，加上品牌新品、買一送一，有後續會跟進。</p>
      </header>
      {!list.length && <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">第一篇整理中，很快就會出現。</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {list.map((a, n) => (
          <Link key={a.slug} href={`/news/${a.slug}`} className="reveal group block overflow-hidden rounded-3xl border border-oat-300/70 bg-card transition hover:border-accent/40 hover:shadow-md">
            <Photo img={a.image} box={1200 / 630} eager={n < 2}>
              <Cover a={a} small />
            </Photo>
            <div className="space-y-1 p-4">
              <p className="text-[11px] text-mute">
                {LABEL[a.kind]}・{a.date.slice(5).replace("-", "/")}
                <EndedBadge end={a.end} />
                {/* 照片有顯示才寫出處；變成 emoji 就不寫 */}
                {a.image && <span className="hidden group-has-[[data-photo=ok]]:inline">・圖：{photoSite(a.image)}官網</span>}
              </p>
              <h2 className="font-bold leading-snug">{a.title}</h2>
              <p className="line-clamp-2 text-sm text-mute">{a.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
