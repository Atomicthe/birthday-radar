"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { showConditions } from "@/lib/conditions";
import { daysBetween, fmt, loadBirthday, pendingTodos, todosFor, type Birthday } from "@/lib/birthday";
import { buildIcs, downloadIcs } from "@/lib/ics";
import { periodLabel, reqOf, type Offer } from "@/lib/offers";
import { migrateSaved, claimId, useClaimed, useMembers } from "@/lib/mine";
import { planCardSpec } from "@/lib/share";
import { fromKey, loadDates, planMonth, PLAN_DATES_KEY, saveDates, usePicks, ymdKey } from "@/lib/plan";
import ShareCard from "./ShareCard";

const WD = "日一二三四五六";

/** 我的生日月攻略：勾選的品牌自動排日子，可以手動改，一鍵把整個月加到行事曆 */
export default function MyPlan({ offers }: { offers: Offer[] }) {
  const [picks, toggle, ready] = usePicks();
  const [members, toggleMember] = useMembers();
  const [claimed, toggleClaim] = useClaimed();
  const [party, setParty] = useState(0);
  const endParty = useCallback(() => setParty(0), []);
  const [b, setB] = useState<Birthday | null>(null);
  const [dates, setDates] = useState<Record<string, string>>({});
  useEffect(() => {
    migrateSaved(offers);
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
  }, [offers]);

  const picked = useMemo(() => [...new Set(picks.map((s) => offers.find((o) => o.slug === s || o.oldSlugs?.includes(s))).filter((o): o is Offer => Boolean(o)))], [picks, offers]);
  const plan = useMemo(() => (b && picked.length ? planMonth(b, picked, dates) : null), [b, picked, dates]);
  const todos = useMemo(() => (b ? todosFor(b, picked) : []), [b, picked]);

  if (!ready) return <div className="h-[166px] animate-pulse rounded-2xl bg-oat-200/60" />; // 先佔位，內容出來時下面不會往下跳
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
  // 不用 Object.groupBy：2024 年以前的 iPhone 沒有，整頁會當掉
  const days = new Map<string, typeof ok>();
  for (const i of ok) days.set(ymdKey(i.date), [...(days.get(ymdKey(i.date)) ?? []), i]);
  const byDay = [...days];
  // 生日月已開始時攻略排的是這個月，明年的事先準備不在這裡顯示
  const mine = pendingTodos(todos, members).filter((t) => t.date <= plan.bd);
  const upcomingTodos = mine.filter((t) => daysBetween(today, t.date) >= 0);
  const lateTodos = mine.filter((t) => daysBetween(today, t.date) < 0);

  const exportIcs = () => {
    const events = byDay.map(([k, list]) => ({
      date: fromKey(k),
      title: `🎂 壽星行程：${list.map((i) => i.o.brand).join("、")}`,
      desc: list.map((i) => `${i.o.brand}：${i.perk.text}（${periodLabel(i.perk)}）${showConditions(i.o.conditions).length ? `\n條件：${showConditions(i.o.conditions).join("、")}` : ""}`).join("\n\n") + "\n\n記得帶證件。優惠以官方公告為準。",
    }));
    downloadIcs(buildIcs(upcomingTodos, plan.bd, events), "我的生日月攻略.ics");
  };
  const year = plan.bd.getFullYear();
  const isClaimed = (slug: string) => claimed.has(claimId(year, slug));
  const got = ok.filter((i) => isClaimed(i.o.slug)).length;
  const claim = (slug: string) => {
    const on = !isClaimed(slug);
    toggleClaim(claimId(year, slug), on);
    // 領到了：放一下彩帶（全部領完放大一點）
    if (on) setParty(got + 1 >= ok.length ? 2 : 1);
  };
  // 攻略裡要先當會員、但還沒標「我已經是會員」的
  const notMember = picked.filter((o) => reqOf(o)?.member && !members.has(o.slug));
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
        <div className="flex flex-wrap gap-2 text-xs">
          <button type="button" onClick={exportIcs} className="rounded-full bg-accent px-3 py-1.5 font-medium text-on-accent">📅 整個月加到行事曆</button>
          {ok.length > 0 && <ShareCard spec={planCardSpec(plan.bd, ok, upcomingTodos, isClaimed, lateTodos)} label="📤 分享攻略" mode="text" />}
        </div>
      </div>
      <p className="text-xs text-mute">共 {picked.length} 家・一天最多排 2 家，離生日近的、週末優先。日子可以自己改（只能選優惠能用的日子）。</p>

      {ok.length > 0 && <Progress got={got} total={ok.length} />}
      {party > 0 && <Confetti big={party === 2} onDone={endParty} />}

      {notMember.length > 0 && (
        <div className="rounded-xl bg-oat-200/70 p-3">
          <p className="mb-1.5 text-xs font-semibold">🪪 這些要先當會員（加入了就點「已加入」）</p>
          <ul className="space-y-1.5">
            {notMember.map((o) => (
              <li key={o.slug} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">{o.brand}</span>
                {o.join && (
                  <a href={o.join.url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-on-accent">{o.join.label} ↗</a>
                )}
                <button type="button" onClick={() => toggleMember(o.slug, true)} className="rounded-full border border-oat-300 bg-card px-2.5 py-1 text-[11px]">已加入</button>
              </li>
            ))}
          </ul>
        </div>
      )}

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
                    <li key={i.o.slug} className={`flex flex-wrap items-start justify-between gap-2 ${isClaimed(i.o.slug) ? "opacity-60" : ""}`}>
                      <button
                        type="button"
                        onClick={() => claim(i.o.slug)}
                        aria-pressed={isClaimed(i.o.slug)}
                        aria-label={`${i.o.brand} ${isClaimed(i.o.slug) ? "取消已領取" : "標記為已領取"}`}
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs transition ${isClaimed(i.o.slug) ? "claim-pop border-leaf bg-leaf text-on-accent" : "border-oat-300 text-transparent hover:border-leaf"}`}
                      >
                        ✓
                      </button>
                      <div className="min-w-0 flex-1">
                        <Link href={`/brand/${i.o.slug}`} className={`font-medium hover:text-accent ${isClaimed(i.o.slug) ? "line-through" : ""}`}>{i.o.brand}</Link>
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
                        <button type="button" onClick={() => [i.o.slug, ...(i.o.oldSlugs ?? [])].filter((s) => picks.includes(s)).forEach((s) => toggle(s))} className="rounded-full px-2 py-1 text-xs text-mute hover:text-accent" aria-label={`把 ${i.o.brand} 從攻略拿掉`}>✕</button>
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

/** 已領幾家：圓形進度＋一句話 */
function Progress({ got, total }: { got: number; total: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const done = got >= total;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-oat-300/70 p-3">
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden className="shrink-0 -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className="stroke-oat-200" />
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - got / total)} className={`transition-[stroke-dashoffset] duration-700 ${done ? "stroke-leaf" : "stroke-accent"}`} />
      </svg>
      <div className="min-w-0">
        <p className="font-bold">{done ? "🎉 全部領完了！生日快樂！" : `已領 ${got} / ${total} 家`}</p>
        <p className="text-xs text-mute">{done ? "明年生日會自動重新開始。" : "去過了就點店名左邊的圓圈打勾。"}</p>
      </div>
    </div>
  );
}

/** 彩帶：幾十個 emoji 從上面灑下來，1.6 秒後消失（減少動態效果時不放） */
function Confetti({ big, onDone }: { big: boolean; onDone: () => void }) {
  const [bits] = useState(() =>
    Array.from({ length: big ? 48 : 18 }, (_, i) => ({
      e: ["🎉", "🎊", "✨", "🎂", "⭐", "🎈"][i % 6],
      x: Math.random() * 100,
      d: Math.random() * 0.4,
      r: Math.random() * 360,
      s: 0.8 + Math.random() * 0.8,
    })),
  );
  useEffect(() => {
    const t = setTimeout(onDone, 1900);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div aria-hidden className="confetti pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {bits.map((b, i) => (
        <span key={i} style={{ left: `${b.x}%`, animationDelay: `${b.d}s`, fontSize: `${b.s * 22}px`, ["--r" as string]: `${b.r}deg` }}>{b.e}</span>
      ))}
    </div>
  );
}
