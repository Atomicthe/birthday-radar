import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOffers, sortOffers } from "@/lib/data";
import type { Offer } from "@/lib/offers";
import CalendarSubscribe from "../../CalendarSubscribe";
import OfferCard from "../../OfferCard";
import { crumbsLd, itemListLd, JsonLd } from "@/lib/seo";

export const dynamicParams = false;
// 每 6 小時最多重新產生一次；資料庫連不上時保留上一版
export const revalidate = 86400; // 1 天（資料更新時 agent 會另外通知重新產生；省 ISR 寫入額度）

export function generateStaticParams() {
  return Array.from({ length: 12 }, (_, i) => ({ m: String(i + 1) }));
}

const parse = (s: string) => {
  const m = Number(s);
  return Number.isInteger(m) && m >= 1 && m <= 12 ? m : null;
};

export async function generateMetadata({ params }: { params: Promise<{ m: string }> }): Promise<Metadata> {
  const m = parse((await params).m);
  if (!m) return {};
  return {
    title: `${m}月壽星優惠：${m}月生日要先加入哪些會員`,
    description: `${m}月生日壽星優惠整理，並列出${m === 1 ? 12 : m - 1}月就要先註冊會員、先下載 App 的品牌，避免錯過壽星券。`,
    alternates: { canonical: `/month/${m}` },
  };
}

export default async function MonthPage({ params }: { params: Promise<{ m: string }> }) {
  const m = parse((await params).m);
  if (!m) notFound();
  const OFFERS = sortOffers(await getOffers());
  const prev = m === 1 ? 12 : m - 1;
  const lastDay = new Date(2027, prev, 0).getDate();

  // 依截止日分組（與年份無關，只看前一個月的幾號）
  const groups = new Map<string, { day: number; what: string; offers: Offer[] }>();
  for (const o of OFFERS) {
    for (const a of o.advance ?? []) {
      if (a.kind === "daysBefore") continue;
      const day = a.kind === "beforeMonth" ? lastDay : a.day - 1;
      const key = `${day}|${a.what}`;
      const g = groups.get(key) ?? { day, what: a.what, offers: [] };
      g.offers.push(o);
      groups.set(key, g);
    }
  }
  const todo = [...groups.values()].sort((a, b) => a.day - b.day);

  return (
    <div className="space-y-6">
      <JsonLd data={[itemListLd(`${m} 月壽星優惠`, OFFERS), crumbsLd([[`${m} 月壽星`, `/month/${m}`]])]} />
      <h1 className="text-xl font-bold">{m} 月壽星優惠</h1>
      <section className="space-y-2 rounded-2xl border border-accent/30 bg-accent-50 p-5">
        <h2 className="font-semibold">⏰ {m} 月壽星，{prev} 月就要先做的事</h2>
        <ol className="space-y-2 text-sm">
          {todo.map((g) => (
            <li key={g.day + g.what} className="rounded-xl bg-card p-3">
              <span className="font-bold">{prev}/{g.day} 前</span>・{g.what}
              <div className="text-xs text-mute">{g.offers.map((o) => o.brand).join("、")}</div>
            </li>
          ))}
        </ol>
        <Link href="/me" className="inline-block text-sm text-accent">輸入完整生日、加到行事曆 →</Link>
      </section>
      <CalendarSubscribe month={m} />
      <section className="space-y-3">
        <h2 className="font-bold">{m} 月壽星可以用的優惠（{OFFERS.length}）</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {OFFERS.map((o) => <OfferCard key={o.slug} o={o} />)}
        </div>
      </section>
    </div>
  );
}
