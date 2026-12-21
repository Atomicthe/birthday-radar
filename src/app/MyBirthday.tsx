"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { daysBetween, fmt, fmtFull, loadBirthday, nextBirthday, saveBirthday, todosFor, type Birthday } from "@/lib/birthday";
import { buildIcs, downloadIcs } from "@/lib/ics";
import type { Offer } from "@/lib/offers";

/** compact：首頁用的精簡版 */
export default function MyBirthday({ offers, compact = false }: { offers: Offer[]; compact?: boolean }) {
  const [b, setB] = useState<Birthday | null>(null);
  const [ready, setReady] = useState(false);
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
    return { today, bd, todos, left: daysBetween(today, bd) };
  }, [b, offers]);

  if (!ready) return <div className="h-40 animate-pulse rounded-2xl bg-oat-200/60" />;

  if (!b || !info) {
    const maxDay = new Date(2024, m, 0).getDate();
    return (
      <section className="rounded-2xl border border-accent/30 bg-accent-50 p-5">
        <h2 className="text-lg font-bold">你的生日是哪天？</h2>
        <p className="mt-1 text-sm text-mute">幫你算出哪些會員要「提前」加入，錯過就領不到。只存在這台裝置，不會上傳。</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <select value={m} onChange={(e) => setM(Number(e.target.value))} className="rounded-lg border border-oat-300 bg-card px-3 py-2">
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1} 月</option>
            ))}
          </select>
          <select value={Math.min(d, maxDay)} onChange={(e) => setD(Number(e.target.value))} className="rounded-lg border border-oat-300 bg-card px-3 py-2">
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
            className="rounded-full bg-accent px-5 py-2 font-medium text-white"
          >
            幫我排提醒
          </button>
        </div>
      </section>
    );
  }

  const { bd, todos, left, today } = info;
  const upcoming = todos.filter((t) => daysBetween(today, t.date) >= 0);
  const missed = todos.filter((t) => daysBetween(today, t.date) < 0);
  const shown = compact ? upcoming.slice(0, 3) : upcoming;

  return (
    <section className="space-y-4 rounded-2xl border border-accent/30 bg-accent-50 p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm text-mute">你的生日 {b.m}/{b.d}</p>
          <p className="text-2xl font-bold">{left === 0 ? "就是今天！生日快樂 🎉" : <>還有 <span className="text-accent">{left}</span> 天</>}</p>
        </div>
        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={() => downloadIcs(buildIcs(upcoming, bd), "壽星提醒.ics")}
            className="rounded-full bg-accent px-3 py-1.5 font-medium text-white"
          >
            📅 加到行事曆
          </button>
          <button type="button" onClick={() => { saveBirthday(null); setB(null); }} className="rounded-full bg-card px-3 py-1.5 text-mute">
            改生日
          </button>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold">⏰ 要提前做的事（{upcoming.length}）</h3>
        {shown.length ? (
          <ol className="space-y-2">
            {shown.map((t) => {
              const dleft = daysBetween(today, t.date);
              return (
                <li key={t.what + t.date.getTime()} className="flex gap-3 rounded-xl bg-card p-3 text-sm">
                  <div className="w-14 shrink-0 text-center">
                    <div className="font-bold">{fmt(t.date)}</div>
                    <div className={`text-[11px] ${dleft <= 7 ? "text-accent" : "text-mute"}`}>{dleft === 0 ? "今天" : `${dleft} 天後`}</div>
                  </div>
                  <div>
                    <div className="font-medium">{t.what}</div>
                    <div className="text-xs text-mute">
                      {t.offers.slice(0, 6).map((o, i) => (
                        <span key={o.slug}>
                          {i > 0 && "、"}
                          <Link href={`/brand/${o.slug}`} className="hover:text-accent">{o.brand}</Link>
                        </span>
                      ))}
                      {t.offers.length > 6 && ` 等 ${t.offers.length} 個品牌`}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-sm text-mute">目前沒有需要提前準備的事。</p>
        )}
        {compact && upcoming.length > shown.length && (
          <Link href="/me" className="mt-2 inline-block text-sm text-accent">看全部 {upcoming.length} 件 →</Link>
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
