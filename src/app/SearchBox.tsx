"use client";

import { useRef } from "react";

/**
 * 全站共用的搜尋框：有字就出現 ✕ 一鍵清掉（清完游標還在框裡，可以馬上重打）；
 * 手機鍵盤顯示「搜尋」，按了收起鍵盤，才看得到下面的結果。
 */
export default function SearchBox({ value, onChange, onDone, label, placeholder, big }: { value: string; onChange: (v: string) => void; /** 按了 Enter／搜尋，或離開搜尋框 */ onDone?: () => void; label: string; placeholder: string; /** 手搖頁比較大的框 */ big?: boolean }) {
  const box = useRef<HTMLInputElement>(null);
  return (
    <div className="relative min-w-0">
      <input
        ref={box}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // 注音選字時的 Enter 不算
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape" && value) onChange("");
        }}
        onBlur={onDone}
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder}
        className={`w-full min-w-0 border border-oat-300 bg-card pr-10 outline-none focus:border-accent ${big ? "rounded-2xl pl-4 py-2.5 text-base sm:text-sm" : "rounded-xl pl-3 py-2 text-base sm:text-sm"}`}
      />
      {!value && <kbd aria-hidden className="pointer-events-none absolute inset-y-0 right-3 my-auto hidden h-5 items-center rounded border border-oat-300 px-1.5 text-[11px] text-mute lg:flex">/</kbd>}
      {value && (
        <button type="button" aria-label="清掉搜尋的字" onPointerDown={(e) => e.preventDefault()} onClick={() => (onChange(""), box.current?.focus())} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-mute transition hover:text-ink">
          <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-oat-300 text-[11px] leading-none">✕</span>
        </button>
      )}
    </div>
  );
}
