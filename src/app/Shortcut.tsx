/** 首頁捷徑的一格：圖示、名稱、一句說明。手機 4 格一排、電腦 8 格一排，大小都一樣 */
export const SHORTCUT = "group flex min-w-0 flex-col items-center gap-1 rounded-2xl px-0.5 py-2 text-center transition hover:bg-oat-200/70";

export function ShortcutFace({ emoji, label, sub }: { emoji: string; label: string; sub: string }) {
  return (
    <>
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-50 text-xl transition group-hover:scale-110">{emoji}</span>
      <span className="text-[13px] font-semibold leading-tight">{label}</span>
      <span className="text-[11px] leading-tight text-mute">{sub}</span>
    </>
  );
}
