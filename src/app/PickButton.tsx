"use client";

import Link from "next/link";
import { local } from "@/lib/local";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePicks } from "@/lib/plan";

const HINTED = "br:pick-hinted";

/** 「我的生日」分頁的按鈕（手機在底部、電腦在上方選單），找看得到的那個 */
const meTab = () =>
  [...document.querySelectorAll<HTMLElement>('[data-tour="tab-me"], [data-tour="nav-me"]')].find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) ?? null;

/** 一顆星星從按鈕飛到「我的生日」，分頁跳一下（每次加入都有，讓人知道東西去哪了） */
function fly(from: HTMLElement) {
  const to = meTab();
  if (!to || matchMedia("(prefers-reduced-motion: reduce)").matches) return to;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const x0 = a.left + 18;
  const y0 = a.top + a.height / 2 - 14;
  const x1 = b.left + b.width / 2 - 14;
  const y1 = b.top + b.height / 2 - 16;
  const star = document.createElement("span");
  star.textContent = "⭐";
  star.setAttribute("aria-hidden", "true");
  Object.assign(star.style, { position: "fixed", left: "0", top: "0", zIndex: "90", fontSize: "28px", pointerEvents: "none", filter: "drop-shadow(0 4px 6px rgb(0 0 0 / .3))" });
  document.body.appendChild(star);
  // 往上拋再落到分頁上（拋物線）
  const peak = Math.min(y0, y1) - 120;
  star
    .animate(
      [
        { transform: `translate(${x0}px, ${y0}px) scale(1) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${x0 + (x1 - x0) * 0.35}px, ${peak}px) scale(1.5) rotate(120deg)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${x1}px, ${y1}px) scale(0.6) rotate(300deg)`, opacity: 0.9 },
      ],
      { duration: 850, easing: "cubic-bezier(0.45, 0, 0.25, 1)" },
    )
    .finished.finally(() => {
      star.remove();
      to.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.25) translateY(-4px)" }, { transform: "scale(0.95)" }, { transform: "scale(1)" }],
        { duration: 500, easing: "ease-out" },
      );
    });
  return to;
}

/** 第一次加入時的說明：會跑到「我的生日」，那邊可以排日子、加行事曆 */
function FirstHint({ onClose, atTop }: { onClose: () => void; atTop: boolean }) {
  useEffect(() => {
    const t = setTimeout(onClose, 9000);
    return () => clearTimeout(t);
  }, [onClose]);
  return createPortal(
    <div
      role="status"
      className={`pick-hint fixed inset-x-3 z-[85] mx-auto max-w-sm rounded-3xl border border-accent/40 bg-oat-200 p-4 ring-4 ring-accent/10 shadow-2xl shadow-black/30 ${atTop ? "top-20" : "bottom-[88px] sm:bottom-6"}`}
    >
      <p className="font-bold">⭐ 加進你的生日攻略了！</p>
      <p className="mt-1 text-sm leading-relaxed text-mute">
        挑好的店都會收在
        <b className="text-ink">「🎂 我的生日」</b>
        {atTop ? "（上方選單）" : "（下面這顆）"}：會依每家優惠能用的日子，幫你把整個生日月排好，還能一鍵加到行事曆、提醒你先加會員。
      </p>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm">
        <button type="button" onClick={onClose} className="rounded-full px-3 py-1.5 text-mute">
          知道了
        </button>
        <Link href="/me" onClick={onClose} className="rounded-full bg-accent px-4 py-1.5 font-semibold text-on-accent">
          去排行程 →
        </Link>
      </div>
      <span aria-hidden className={`pick-hint-arrow absolute text-2xl ${atTop ? "-top-7 right-10" : "-bottom-7 right-[12%] sm:hidden"}`}>
        {atTop ? "👆" : "👇"}
      </span>
    </div>,
    document.body,
  );
}

/** 「加入我的生日攻略」：勾選清單只存在這台裝置 */
export default function PickButton({ slug, className = "" }: { slug: string; className?: string }) {
  const [picks, toggle, ready] = usePicks();
  const [hint, setHint] = useState<null | { atTop: boolean }>(null);
  const on = picks.includes(slug);
  return (
    <>
      <button
        type="button"
        disabled={!ready}
        aria-pressed={on}
        onClick={(e) => {
          // 卡片本身點了會展開／收起，這顆按鈕不要觸發
          e.preventDefault();
          e.stopPropagation();
          toggle(slug);
          if (on) return;
          const to = fly(e.currentTarget);
          if (local.getItem(HINTED) !== "1") {
            local.setItem(HINTED, "1");
            const atTop = to ? to.getBoundingClientRect().top < window.innerHeight / 2 : false;
            setTimeout(() => setHint({ atTop }), 700);
          }
        }}
        className={`rounded-full px-3 py-1.5 font-medium transition ${on ? "bg-accent text-on-accent" : "border border-accent/50 text-accent"} ${className}`}
      >
        {on ? "✓ 已加入生日攻略" : "⭐ 加入生日攻略"}
      </button>
      {hint && <FirstHint atTop={hint.atTop} onClose={() => setHint(null)} />}
    </>
  );
}
