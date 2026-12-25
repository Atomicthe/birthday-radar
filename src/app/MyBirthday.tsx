"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { daysBetween, doneTodos, fmt, fmtFull, loadBirthday, nextBirthday, pendingTodos, saveBirthday, todoItems, todosFor, type Birthday, type TodoItem } from "@/lib/birthday";
import { buildIcs, downloadIcs } from "@/lib/ics";
import { useMembers } from "@/lib/mine";
import { birthMonthNow, usableNow } from "@/lib/usable-now";
import type { Offer } from "@/lib/offers";
import TodoGroups, { TodoRow } from "./TodoGroups";
import UsableNow from "./UsableNow";

/** compact：首頁用的精簡版 */
export default function MyBirthday({ offers, compact = false }: { offers: Offer[]; compact?: boolean }) {
  const [b, setB] = useState<Birthday | null>(null);
  const [ready, setReady] = useState(false);
  const [members, toggleMember] = useMembers();
  const [m, setM] = useState(1);
  const [d, setD] = useState(1);

  useEffect(() => {
    // 讀 localStorage 只能在瀏覽器端做
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setB(loadBirthday());
    setReady(true);
    // 首頁引導填了生日，這裡跟著更新
    const sync = () => setB(loadBirthday());
    window.addEventListener("br:birthday", sync);
    return () => window.removeEventListener("br:birthday", sync);
  }, []);

  const info = useMemo(() => {
    if (!b) return null;
    const today = new Date();
    const bd = nextBirthday(b, today);
    const todos = todosFor(b, offers, today);
    return { today, bd, todos, left: daysBetween(today, bd), month: birthMonthNow(b, today) };
  }, [b, offers]);
  const now = useMemo(() => (b && !compact ? usableNow(b, offers, members) : null), [b, offers, members, compact]);

  if (!ready) return <div className="h-[170px] animate-pulse rounded-2xl bg-oat-200/60" />;

  if (!b || !info) {
    const maxDay = new Date(2024, m, 0).getDate();
    return (
      <section className="rounded-2xl border border-accent/30 bg-accent-50 p-5">
        <h2 className="text-lg font-bold">你的生日是哪天？</h2>
        <p className="mt-1 text-sm text-mute">幫你算出哪些會員要「提前」加入，錯過就領不到。只存在這台裝置，不會上傳。</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <select value={m} aria-label="生日月份" onChange={(e) => setM(Number(e.target.value))} className="rounded-lg border border-oat-300 bg-card px-3 py-2">
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1} 月</option>
            ))}
          </select>
          <select value={Math.min(d, maxDay)} aria-label="生日日期" onChange={(e) => setD(Number(e.target.value))} className="rounded-lg border border-oat-300 bg-card px-3 py-2">
            {Array.from({ length: maxDay }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1} 日</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const nb = { m, d: Math.min(d, maxDay) };
              saveBirthday(nb);
              setB(nb);
            }}
            className="rounded-full bg-accent px-5 py-2 font-medium text-on-accent"
          >
            幫我排提醒
          </button>
        </div>
      </section>
    );
  }

  const { bd, todos, left, today, month } = info;
  // 已經是會員的不用再提醒，也不算「來不及」
  const pending = pendingTodos(todos, members);
  const upcoming = pending.filter((t) => daysBetween(today, t.date) >= 0);
  const missed = pending.filter((t) => daysBetween(today, t.date) < 0);
  const items = todoItems(upcoming);
  const done = todoItems(doneTodos(todos, members));
  const onDone = (t: TodoItem, on: boolean) => t.offers.forEach((o) => toggleMember(o.slug, on));

  return (
    <section className="space-y-4 rounded-2xl border border-accent/30 bg-accent-50 p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm text-mute">你的生日 {b.m}/{b.d}{month?.passed && "，生日月還沒過完"}</p>
          <p className="text-2xl font-bold">
            {left === 0 ? "就是今天！生日快樂 🎉" : month?.passed ? <>優惠還能用 <span className="text-accent">{daysBetween(today, month.end) + 1}</span> 天</> : <>還有 <span className="text-accent">{left}</span> 天</>}
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={() => downloadIcs(buildIcs(upcoming, bd), "壽星提醒.ics")}
            className="rounded-full bg-accent px-3 py-1.5 font-medium text-on-accent"
          >
            📅 加到行事曆
          </button>
          <button type="button" onClick={() => { saveBirthday(null); setB(null); }} className="rounded-full bg-card px-3 py-1.5 text-mute">
            改生日
          </button>
        </div>
      </div>

      {/* 首頁只放一行：有壽星、沒有壽星兩邊看起來一樣 */}
      {compact && month && (
        <Link href="/me#now" prefetch={false} className="flex items-center justify-between gap-2 rounded-2xl border border-oat-300/70 bg-card px-4 py-3 text-sm transition hover:border-accent">
          <span>🎉 <b>生日月到 {fmt(month.end)}</b>，看現在就能用的優惠</span>
          <span aria-hidden className="text-accent">→</span>
        </Link>
      )}
      {now && now.direct.length + now.join.length > 0 && <UsableNow direct={now.direct} join={now.join} today={today} />}

      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="font-bold">⏰ {month?.passed ? "下一次生日要" : "要"}提前做的事</h2>
          <p className="text-xs text-mute">
            還有 <b className="text-ink">{items.length}</b> 件{done.length > 0 && <>・已完成 <b className="text-leaf">{done.length}</b> 件</>}
          </p>
        </div>
        {!items.length ? (
          <p className="rounded-2xl bg-card p-4 text-sm text-mute">{done.length ? "🎉 該準備的都做完了，等生日去領就好。" : left === 0 || (now && now.direct.length > 0) ? "不用再準備了，直接去用就好。" : "目前沒有需要提前準備的事。"}</p>
        ) : compact ? (
          <ul className="divide-y divide-oat-300/50 rounded-2xl border border-oat-300/70 bg-card px-4 py-1">
            {items.slice(0, 3).map((t) => (
              <TodoRow key={t.key} t={t} today={today} onDone={onDone} />
            ))}
          </ul>
        ) : (
          <>
            <p className="text-xs text-mute">做完的點左邊圓圈打勾，之後就不再提醒，也會記到「我的會員」。</p>
            <TodoGroups items={items} today={today} onDone={onDone} />
          </>
        )}
        {compact && items.length > 3 && (
          <Link href="/me" prefetch={false} className="inline-block text-sm text-accent">看全部 {items.length} 件 →</Link>
        )}
        {!compact && done.length > 0 && (
          <details className="rounded-2xl border border-oat-300/70 bg-card px-4 text-sm">
            <summary className="cursor-pointer py-3 font-medium text-leaf">✅ 已完成（{done.length}）</summary>
            <ul className="divide-y divide-oat-300/50 border-t border-oat-300/50">
              {done.map((t) => (
                <TodoRow key={t.key} t={t} today={today} onDone={onDone} done />
              ))}
            </ul>
          </details>
        )}
      </div>

      {!compact && missed.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-mute">已經來不及的（{missed.length}）</summary>
          <ul className="mt-2 space-y-1 text-xs text-mute">
            {missed.map((t) => (
              <li key={t.what + t.date.getTime()}>
                {fmtFull(t.date)}・{t.what}（{t.offers.map((o) => o.brand).join("、")}）
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-mute">有些品牌新會員註冊後會立即或隔天發券，還是可以去 App 看看。</p>
        </details>
      )}
    </section>
  );
}
