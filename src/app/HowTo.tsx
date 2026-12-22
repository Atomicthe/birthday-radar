"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const KEY = "br:howto-done";

const STEPS = [
  { emoji: "🍽️", title: "挑類別", text: "點下面的類別格子（手機只先放最熱門的 7 類，點「全部類別」看全部）。格子上的數字是目前條件下有幾家符合，0 家的會自動藏起來。" },
  { emoji: "📍", title: "設定地點（可略過）", text: "打開定位或選縣市、行政區，優惠就會由近到遠排，還能選幾公里內。位置只在你的手機上計算，不會上傳。" },
  { emoji: "🔎", title: "看門檻", text: "每張卡片寫著生日當天或當月、低消、幾人同行、要不要先加入會員。點卡片會往下展開完整條件和資料來源；「✓ 官方查證」代表已對照官網。" },
  { emoji: "🎂", title: "填生日，提前準備", text: "在「我的生日」填上生日，會列出哪些會員要提前加入、錯過就領不到，還能一鍵加到行事曆。生日只存在這台裝置。" },
];

const MORE = [
  { href: "/drinks", text: "🧋 手搖：附近手搖店的壽星優惠，還有各家價目表、甜度冰塊規定" },
  { href: "/party", text: "🍻 聚餐：輸入人數、低消、要不要包廂，找適合同事或朋友慶生的店" },
  { href: "/cake", text: "🎂 生日蛋糕：附近的蛋糕店，可以接著找那附近的餐廳" },
  { href: "/news", text: "📰 文章：新品、聯名、本週和本月的壽星必吃整理" },
];

/** 首頁的使用方法：第一次來展開，按「知道了」後收成一行，隨時可以再打開 */
export default function HowTo() {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // 讀 localStorage 只能在瀏覽器端做
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(localStorage.getItem(KEY) !== "1");
    setReady(true);
  }, []);

  const close = () => {
    localStorage.setItem(KEY, "1");
    setOpen(false);
  };

  if (!ready) return null;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-mute underline">
        ❓ 使用方法
      </button>
    );

  return (
    <section aria-label="使用方法" className="space-y-3 rounded-3xl border border-accent/30 bg-accent-50/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-bold">👋 第一次來？4 步驟找到壽星優惠</h2>
        <button type="button" onClick={close} className="shrink-0 text-xs text-mute underline">
          收起來
        </button>
      </div>
      <ol className="space-y-2.5">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 text-sm leading-relaxed">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-card text-base">{s.emoji}</span>
            <span>
              <b>
                {i + 1}. {s.title}
              </b>
              <span className="block text-mute">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="space-y-1.5 border-t border-oat-300/70 pt-3 text-[13px]">
        <p className="text-xs font-semibold text-mute">其他找法</p>
        {MORE.map((m) => (
          <Link key={m.href} href={m.href} className="block text-ink hover:text-accent">
            {m.text}
          </Link>
        ))}
      </div>
      <button type="button" onClick={close} className="w-full rounded-2xl bg-ink py-2.5 text-sm font-semibold text-oat">
        知道了，開始找
      </button>
    </section>
  );
}
