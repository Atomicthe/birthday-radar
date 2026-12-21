"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { loadBirthday, saveBirthday } from "@/lib/birthday";
import { markOnboarded, onboarded, useWhere, whereLabel } from "@/lib/prefs";
import { Sheet, WherePicker } from "./WhereSheet";

const GOALS = [
  { href: "/offers", emoji: "🔍", label: "全部優惠", sub: "依附近、類別、送什麼篩" },
  { href: "/offers?tag=free-meal", emoji: "🆓", label: "壽星免費吃", sub: "幾人同行壽星免費" },
  { href: "/party", emoji: "🍻", label: "公司聚餐", sub: "人數、低消、有沒有壽星" },
  { href: "/cake", emoji: "🎂", label: "生日蛋糕", sub: "附近蛋糕店" },
  { href: "/veg", emoji: "🥬", label: "素食", sub: "蔬食與有素食選項" },
  { href: "/drinks", emoji: "🧋", label: "手搖優惠", sub: "買一送一、附近手搖" }, // 「附近」在底部分頁就有
] as const;

/** 第一次來：地點（可略過）→ 生日（可略過）→ 想找什麼 */
function Onboarding({ open, onClose, goTo }: { open: boolean; onClose: () => void; goTo: (href: string) => void }) {
  const [step, setStep] = useState(0);
  const [m, setM] = useState(1);
  const [d, setD] = useState(1);
  const maxDay = new Date(2024, m, 0).getDate();
  const close = () => {
    markOnboarded();
    onClose();
  };
  return (
    <Sheet open={open} onClose={close} title={["① 你在哪裡附近？", "② 你的生日是？", "③ 想找什麼？"][step]}>
      <div className="mb-4 flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-accent" : "bg-oat-300"}`} />
        ))}
      </div>
      {step === 0 && <WherePicker onDone={() => setStep(1)} />}
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-mute">用來提醒你哪些會員要「提前」加入，錯過就領不到。只存在這台裝置。</p>
          <div className="flex gap-2">
            <select value={m} onChange={(e) => setM(Number(e.target.value))} className="flex-1 rounded-xl border border-oat-300 bg-card px-3 py-2.5">
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>{i + 1} 月</option>
              ))}
            </select>
            <select value={Math.min(d, maxDay)} onChange={(e) => setD(Number(e.target.value))} className="flex-1 rounded-xl border border-oat-300 bg-card px-3 py-2.5">
              {Array.from({ length: maxDay }, (_, i) => (
                <option key={i} value={i + 1}>{i + 1} 日</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                saveBirthday({ m, d: Math.min(d, maxDay) });
                window.dispatchEvent(new Event("br:birthday"));
                setStep(2);
              }}
              className="flex-1 rounded-2xl bg-ink px-4 py-2.5 text-sm font-semibold text-oat"
            >
              好了
            </button>
            <button type="button" onClick={() => setStep(2)} className="rounded-2xl border border-oat-300 px-4 py-2.5 text-sm text-mute">
              先略過
            </button>
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="grid grid-cols-2 gap-2.5">
          {GOALS.map((g) => (
            <button
              key={g.href}
              type="button"
              onClick={() => {
                markOnboarded();
                goTo(g.href);
              }}
              className="wiz-card flex flex-col items-start gap-0.5 rounded-3xl border border-oat-300 bg-card p-4 text-left"
            >
              <span className="text-3xl">{g.emoji}</span>
              <span className="font-semibold">{g.label}</span>
              <span className="text-[11px] text-mute">{g.sub}</span>
            </button>
          ))}
          <button type="button" onClick={close} className="col-span-2 py-2 text-sm text-mute underline">
            先逛逛首頁
          </button>
        </div>
      )}
    </Sheet>
  );
}

/** 首頁的快捷按鈕：還沒設定地點就先問（可以略過），再帶到那一頁 */
export default function HomeStart() {
  const router = useRouter();
  const w = useWhere();
  const [ask, setAsk] = useState<string | null>(null);
  const [intro, setIntro] = useState(false);

  useEffect(() => {
    // 第一次來（沒設定過地點也沒生日）才自動打開引導
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!onboarded() && !loadBirthday()) setIntro(true);
  }, []);

  const go = (href: string) => {
    if (!w.pos && !w.area && href !== "/near") return setAsk(href);
    router.push(href);
  };

  return (
    <>
      <div className="grid grid-cols-3 gap-2 pt-1 sm:flex sm:flex-wrap">
        {GOALS.map((g, i) => (
          <button
            key={g.href}
            type="button"
            onClick={() => go(g.href)}
            className={`flex flex-col items-center gap-0.5 rounded-2xl px-3 py-2.5 text-sm font-medium transition hover:-translate-y-0.5 sm:flex-row sm:gap-1.5 sm:rounded-full sm:py-2 ${i === 0 ? "bg-accent text-white shadow-sm shadow-accent/30" : "border border-oat-300 bg-card hover:border-accent"}`}
          >
            <span className="text-xl sm:text-base">{g.emoji}</span>
            {g.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-mute">
        {whereLabel(w) ? (
          <>
            📍 目前地點：<b className="text-ink">{whereLabel(w)}</b>・
            <button type="button" onClick={() => setAsk("")} className="underline">更改</button>
          </>
        ) : (
          <button type="button" onClick={() => setAsk("")} className="underline">📍 設定地點，只看你附近的優惠</button>
        )}
      </p>
      <Sheet open={ask !== null} onClose={() => setAsk(null)} title="先告訴我你在哪裡附近">
        <WherePicker
          onDone={() => {
            const href = ask;
            setAsk(null);
            if (href) router.push(href);
          }}
          skipLabel={ask ? "不限地點，直接看" : "先略過"}
        />
      </Sheet>
      <Onboarding open={intro} onClose={() => setIntro(false)} goTo={(href) => { setIntro(false); router.push(href); }} />
    </>
  );
}
