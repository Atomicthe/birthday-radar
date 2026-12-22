"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { daysBetween, fmt, loadBirthday, todosFor, type Birthday } from "@/lib/birthday";
import { buildIcs, downloadIcs } from "@/lib/ics";
import { periodLabel, type Offer } from "@/lib/offers";
import { fromKey, loadDates, planMonth, PLAN_DATES_KEY, saveDates, usePicks, ymdKey } from "@/lib/plan";

const WD = "日一二三四五六";

/** 我的生日月攻略：勾選的品牌自動排日子，可以手動改，一鍵把整個月加到行事曆 */
export default function MyPlan({ offers }: { offers: Offer[] }) {
  const [picks, toggle, ready] = usePicks();
  const [b, setB] = useState<Birthday | null>(null);
  const [dates, setDates] = useState<Record<string, string>>({});
  useEffect(() => {
    // 生日和手動改的日子都存在這台裝置
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setB(loadBirthday());
    setDates(loadDates());
    const syncB = () => setB(loadBirthday());
    const syncD = () => setDates(loadDates());
    window.addEventListener("br:birthday", syncB);
    window.addEventListener(PLAN_DATES_KEY, syncD);
    return () => {
      window.removeEventListener("br:birthday", syncB);
      window.removeEventListener(PLAN_DATES_KEY, syncD);
    };
  }, []);

  const picked = useMemo(() => picks.map((s) => offers.find((o) => o.slug === s)).filter((o): o is Offer => Boolean(o)), [picks, offers]);
  const plan = useMemo(() => (b && picked.length ? planMonth(b, picked, dates) : null), [b, picked, dates]);
  const todos = useMemo(() => (b ? todosFor(b, picked) : []), [b, picked]);

  if (!ready) return null;
  const head = <h2 className="text-lg font-bold">⭐ 我的生日月攻略</h2>;
  if (!picked.length)
    return (
      <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-5 text-sm">
        {head}
        <p className="text-mute">在優惠卡片裡點「⭐ 加入生日攻略」，這裡會依每家優惠能用的日子，幫你把整個生日月排好，再一鍵加到行事曆。</p>
        <Link href="/" className="inline-block text-accent">去挑優惠 →</Link>
      </section>
    );
  if (!b || !plan)
    return (
      <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-5 text-sm">
        {head}
        <p className="text-mute">已挑了 {picked.length} 家。先在上面填生日，就能排日子。</p>
      </section>
    );

  const today = new Date();
  const ok = plan.items.filter((i) => !i.missed);
  const missed = plan.items.filter((i) => i.missed);
  const byDay = Object.entries(Object.groupBy(ok, (i) => ymdKey(i.date))) as [string, typeof ok][];
  // 生日月已開始時攻略排的是這個月，明年的事先準備不在這裡顯示
  const mine = todos.filter((t) => t.date <= plan.bd);
  const upcomingTodos = mine.filter((t) => daysBetween(today, t.date) >= 0);
  const lateTodos = mine.filter((t) => daysBetween(today, t.date) < 0);

  const exportIcs = () => {
    const events = byDay.map(([k, list]) => ({
      date: fromKey(k),
      title: `🎂 壽星行程：${list.map((i) => i.o.brand).join("、")}`,
      desc: list.map((i) => `${i.o.brand}：${i.perk.text}（${periodLabel(i.perk)}）${i.o.conditions.length ? `\n條件：${i.o.conditions.join("、")}` : ""}`).join("\n\n") + "\n\n記得帶證件。優惠以官方公告為準。",
    }));
    downloadIcs(buildIcs(upcomingTodos, plan.bd, events), "我的生日月攻略.ics");
  };
  const setDate = (slug: string, k: string) => {
    const next = { ...loadDates() };
    if (k) next[slug] = k;
    else delete next[slug];
    saveDates(next);
  };

  return (
    <section className="space-y-4 rounded-2xl border border-oat-300/70 bg-card p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {head}
        <button type="button" onClick={exportIcs} className="rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-white">📅 整個月加到行事曆</button>
      </div>
      <p className="text-xs text-mute">共 {picked.length} 家・一天最多排 2 家，離生日近的、週末優先。日子可以自己改（只能選優惠能用的日子）。</p>

      {upcomingTodos.length > 0 && (
        <div className="rounded-xl bg-accent-50 p-3">
          <p className="mb-1 text-xs font-semibold text-accent">⏰ 出發前要先做</p>
          <ul className="space-y-0.5">
            {upcomingTodos.map((t) => (
              <li key={t.what + t.date.getTime()}>
                <b>{fmt(t.date)} 前</b>・{t.what}
                <span className="text-mute">（{t.offers.map((o) => o.brand).join("、")}）</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {lateTodos.length > 0 && <p className="text-xs text-warn">⚠️ {lateTodos.map((t) => t.offers.map((o) => o.brand).join("、")).join("、")} 的事先準備已經過了截止日，可能拿不到，可以先到 App 看看。</p>}

      <ol className="space-y-3">
        {byDay.map(([k, list]) => {
          const d = fromKey(k);
          const isBd = daysBetween(plan.bd, d) === 0;
          return (
            <li key={k} className={`rounded-xl border p-3 ${isBd ? "border-accent bg-accent-50" : "border-oat-300/70"}`}>
              <p className="mb-2 font-bold">
                {d.getMonth() + 1}/{d.getDate()}（{WD[d.getDay()]}）{isBd && " 🎂 生日當天"}
              </p>
              <ul className="space-y-2">
                {list.map((i) => {
                  const opts: string[] = [];
                  for (let x = i.start; x <= i.end && opts.length < 62; x = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)) opts.push(ymdKey(x));
                  return (
                    <li key={i.o.slug} className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <Link href={`/brand/${i.o.slug}`} className="font-medium hover:text-accent">{i.o.brand}</Link>
                        <p className="text-xs text-mute">{periodLabel(i.perk)}：{i.perk.text}</p>
                        {i.notes.map((n) => (
                          <p key={n} className="text-[11px] text-warn">{n}</p>
                        ))}
                      </div>
                      <div className="flex items-center gap-1">
                        {opts.length > 1 && (
                          <select value={ymdKey(i.date)} onChange={(e) => setDate(i.o.slug, e.target.value)} className="rounded-lg border border-oat-300 bg-card px-1.5 py-1 text-xs" aria-label={`${i.o.brand} 改日子`}>
                            {opts.map((o) => {
                              const x = fromKey(o);
                              return <option key={o} value={o}>{x.getMonth() + 1}/{x.getDate()}（{WD[x.getDay()]}）</option>;
                            })}
                          </select>
                        )}
                        <button type="button" onClick={() => toggle(i.o.slug)} className="rounded-full px-2 py-1 text-xs text-mute hover:text-accent" aria-label={`把 ${i.o.brand} 從攻略拿掉`}>✕</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
      {missed.length > 0 && (
        <p className="text-xs text-mute">這次生日已經過了可用期間：{missed.map((i) => i.o.brand).join("、")}（明年再排）。</p>
      )}
    </section>
  );
}
