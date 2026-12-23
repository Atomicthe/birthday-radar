"use client";

import { useEffect, useState } from "react";
import { loadBirthday } from "@/lib/birthday";

/** 訂閱「m 月壽星」日曆：只用月份，訂一次之後新的提醒會自己出現在手機日曆 */
export default function CalendarSubscribe({ month }: { month?: number }) {
  const [m, setM] = useState(month ?? 1);
  const [host, setHost] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // 網址和生日只在瀏覽器端拿得到
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHost(window.location.host);
    if (!month) {
      const b = loadBirthday();
      if (b) setM(b.m);
    }
  }, [month]);
  const path = `/ics/${m}.ics`;
  const webcal = `webcal://${host}${path}`;
  const https = `https://${host}${path}`;
  const btn = "rounded-full px-3 py-1.5 text-xs font-medium";
  return (
    <section className="space-y-2 rounded-2xl border border-oat-300/70 bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">🔔 訂閱「{m} 月壽星」日曆</p>
        {!month && (
          <select value={m} onChange={(e) => setM(Number(e.target.value))} className="rounded-lg border border-oat-300 bg-card px-2 py-1 text-xs" aria-label="生日月份">
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1} 月</option>
            ))}
          </select>
        )}
      </div>
      <p className="text-xs text-mute">訂一次就好：之後有品牌新增「要提前註冊」，會自動出現在你的手機日曆（每年重複）。只用月份，不需要生日。</p>
      {host && (
        <div className="flex flex-wrap gap-2">
          <a href={webcal} className={`${btn} bg-accent text-on-accent`}>iPhone／Mac 訂閱</a>
          <a href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener noreferrer" className={`${btn} border border-oat-300`}>Google 日曆訂閱</a>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(https).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            className={`${btn} border border-oat-300`}
          >
            {copied ? "已複製 ✓" : "複製網址"}
          </button>
        </div>
      )}
    </section>
  );
}
