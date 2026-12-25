import { monthDeadline } from "@/lib/birthday";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOffers, sortOffers } from "@/lib/data";
import { monthOg, ogMeta } from "@/lib/og-url";
import { nextYm, trustOf, usableIn, type Offer } from "@/lib/offers";
import CalendarSubscribe from "../../CalendarSubscribe";
import MonthTodos from "../../MonthTodos";
import CardList from "../../CardList";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

export const dynamicParams = true; // 設 false 時，打錯的網址會出現渲染錯誤
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 86400; // 1 天（資料更新時 agent 會另外通知重新產生；省 ISR 寫入額度）

export function generateStaticParams() {
  return Array.from({ length: 12 }, (_, i) => ({ m: String(i + 1) }));
}

const parse = (s: string) => {
  const m = Number(s);
  return String(m) === s && Number.isInteger(m) && m >= 1 && m <= 12 ? m : null;
};

export async function generateMetadata({ params }: { params: Promise<{ m: string }> }): Promise<Metadata> {
  const m = parse((await params).m);
  if (!m) return {};
  const title = `${m}月壽星優惠：${m}月生日要先加入哪些會員`;
  const description = `${m}月生日壽星優惠整理，並列出${m === 1 ? 12 : m - 1}月就要先註冊會員、先下載 App 的品牌，避免錯過壽星券。`;
  return { title, description, alternates: { canonical: `/month/${m}` }, openGraph: ogMeta("month", String(m), monthOg(m), { title, description }) };
}

export default async function MonthPage({ params }: { params: Promise<{ m: string }> }) {
  const m = parse((await params).m);
  if (!m) notFound();
  const ym = nextYm(m);
  // 只限別的月份的不列；活動在那之前就結束的另外放（多半會換成新的一檔，但現在還不知道）
  const all = sortOffers(await getOffers()).filter((o) => usableIn({ ...o, validUntil: undefined }, ym));
  const OFFERS = all.filter((o) => trustOf(o) !== "stale" && usableIn(o, ym));
  const EARLIER = all.filter((o) => trustOf(o) !== "stale" && !usableIn(o, ym));
  const prev = m === 1 ? 12 : m - 1;
  const lastDay = new Date(m === 1 ? Number(ym.slice(0, 4)) - 1 : Number(ym.slice(0, 4)), prev, 0).getDate();

  const prevYm = `${m === 1 ? Number(ym.slice(0, 4)) - 1 : ym.slice(0, 4)}-${String(prev).padStart(2, "0")}`;

  // 依截止日分組（與年份無關，只看前一個月的幾號）
  const groups = new Map<string, { day: number; what: string; offers: Offer[] }>();
  for (const o of [...OFFERS, ...EARLIER]) {
    for (const a of o.advance ?? []) {
      if (a.kind === "daysBefore") continue;
      const day = monthDeadline(a, lastDay);
      const key = `${day}|${a.what}`;
      const g = groups.get(key) ?? { day, what: a.what, offers: [] };
      g.offers.push(o);
      groups.set(key, g);
    }
  }
  const todo = [...groups.values()].sort((a, b) => a.day - b.day || b.offers.length - a.offers.length);

  return (
    <div className="space-y-6">
      <JsonLd data={[itemListLd(`${m} 月壽星優惠`, OFFERS), crumbsLd([[`${m} 月壽星`, `/month/${m}`]])]} />
      <h1 className="text-xl font-bold">{m} 月壽星優惠</h1>
      <section className="space-y-2 rounded-2xl border border-accent/30 bg-accent-50 p-5">
        <h2 className="font-semibold">⏰ {m} 月壽星，{prev} 月就要先做的事</h2>
        <MonthTodos prev={prev} list={todo.map((g) => ({ due: `${prevYm}-${String(g.day).padStart(2, "0")}`, day: g.day, what: g.what, brands: g.offers.map((o) => ({ slug: o.slug, brand: o.brand })) }))} />
        <Link href="/me" className="inline-block text-sm text-accent">輸入完整生日、加到行事曆 →</Link>
      </section>
      <CalendarSubscribe month={m} />
      <section className="space-y-3">
        <h2 className="font-bold">{m} 月壽星可以用的優惠（{OFFERS.length}）</h2>
        <CardList className="sm:grid-cols-2" items={OFFERS.map((o) => ({ o }))} />
      </section>
      {EARLIER.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">目前這一檔在 {m} 月前就結束（{EARLIER.length}）</h2>
          <p className="text-sm text-mute">這些品牌常常換新的一檔再辦，公布後會自動更新；{m} 月要用之前再回來看一次。</p>
          <CardList className="sm:grid-cols-2" first={10} items={EARLIER.map((o) => ({ o }))} />
        </section>
      )}
    </div>
  );
}
