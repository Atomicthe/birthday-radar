"use client";

import { useEffect, useState } from "react";

/** 全站的小幫手：長清單捲很遠時的「回到最上面」；電腦按 / 直接跳到搜尋框 */
export default function Handy() {
  const [far, setFar] = useState(false);
  useEffect(() => {
    const onScroll = () => setFar(window.scrollY > window.innerHeight * 2.5);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable]") || document.querySelector('[aria-modal="true"]')) return;
      const box = [...document.querySelectorAll<HTMLInputElement>('main input[inputmode="search"]')].find((x) => x.offsetParent);
      if (!box) return;
      e.preventDefault();
      box.focus();
      box.select();
      box.scrollIntoView({ block: "center", behavior: "instant" });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  if (!far) return null;
  return (
    <button
      type="button"
      aria-label="回到最上面"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
        // 鍵盤使用者：焦點也回到上面，不要還停在消失的按鈕
        document.querySelector<HTMLElement>("header a")?.focus({ preventScroll: true });
      }}
      className="pin-pop fixed bottom-[calc(env(safe-area-inset-bottom)+92px)] left-4 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-oat-300 bg-card/95 text-lg text-ink shadow-lg shadow-black/10 transition hover:border-accent md:bottom-6"
    >
      <span aria-hidden>↑</span>
    </button>
  );
}
