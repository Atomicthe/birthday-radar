"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { itemKey, type Priced, type Want } from "@/lib/my-items";
import { TOAST, toggleItem, useItems, type Toast } from "@/lib/use-items";

/** 「比價」按了要放什麼（由頁面給）；比價框裡面的商品不再給一次，才不會一層包一層 */
export const CompareSlot = createContext<((i: Priced) => ReactNode) | null>(null);

/**
 * 每一項商品下方：比價、追蹤降價、收藏。開關前後一樣寬，按了旁邊的字不會動。
 * 比價直接在這一項下面展開；外層已經有自己的展開（單家清單）就用外層的。放在會換行的 flex 裡。
 */
export function ItemButtons({ i, open: outer, onOpen }: { i: Priced; open?: boolean; onOpen?: () => void }) {
  const slot = useContext(CompareSlot);
  const [mineOpen, setMineOpen] = useState(false);
  const open = onOpen ? Boolean(outer) : mineOpen;
  const list = useItems();
  const k = itemKey(i);
  const mine = list.find((x) => x.k === k);
  const one = (what: Want, emoji: string, label: string) => {
    const on = Boolean(mine?.[what]);
    return (
      <button type="button" data-item={what} aria-pressed={on} aria-label={`${label}：${i.n}`} onClick={() => toggleItem(i, what)} className={pill(on)}>
        <span aria-hidden className={on ? "" : "opacity-60 grayscale"}>{emoji}</span>
        {label}
      </button>
    );
  };
  return (
    <>
      <span className="ml-auto flex shrink-0 gap-1.5">
        {slot && (
          <button type="button" data-item="compare" aria-expanded={open} aria-label={`比價：${i.n}`} onClick={onOpen ?? (() => setMineOpen(!mineOpen))} className={pill(open)}>
            <span aria-hidden className={open ? "" : "opacity-60 grayscale"}>⚖️</span>
            比價
          </button>
        )}
        {one("bell", "🔔", "追蹤")}
        {one("fav", "❤️", "收藏")}
      </span>
      {slot && !onOpen && open && <span className="block w-full">{slot(i)}</span>}
    </>
  );
}

const pill = (on: boolean) => `flex items-center gap-0.5 whitespace-nowrap rounded-full border px-2 py-1 text-[11px] font-medium leading-4 transition ${on ? "border-accent bg-accent-50 text-accent" : "border-oat-300 bg-card text-mute hover:border-accent"}`;

/** 按了以後畫面下方的一句話，幾秒後自己消失 */
export function ItemToast() {
  const [t, setT] = useState<(Toast & { at: number }) | null>(null);
  useEffect(() => {
    const on = (e: Event) => setT({ ...(e as CustomEvent<Toast>).detail, at: Date.now() });
    window.addEventListener(TOAST, on);
    return () => window.removeEventListener(TOAST, on);
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(null), t.undo ? 6000 : 3500);
    return () => clearTimeout(id);
  }, [t]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-40 flex justify-center px-4 md:bottom-6">
      {t && (
        <span key={t.at} className="pointer-events-auto flex items-center gap-3 rounded-full bg-ink px-4 py-2.5 text-xs font-medium text-oat shadow-lg">
          {t.text}
          {t.undo && <button type="button" onClick={() => (t.undo!(), setT(null))} className="font-bold underline underline-offset-2">復原</button>}
        </span>
      )}
    </div>
  );
}
