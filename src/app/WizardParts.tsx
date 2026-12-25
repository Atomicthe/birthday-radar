import Link from "next/link";

/** 「幫我選」共用的外觀：有壽星（Wizard）和沒有壽星（deals/DealWizard）長得一樣 */

/** 魔法棒＋星星：固定圖示（不用表情符號，各平台長得一樣） */
function WandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20 14.5 9.5" />
      <path d="m13 8 3 3" />
      <path d="M18 2.5v3M16.5 4h3" />
      <path d="M20 9.5v2M19 10.5h2" />
      <path d="M9.5 3v2M8.5 4h2" />
    </svg>
  );
}

/** 右下角的浮動按鈕 */
export function WizFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="wiz-fab fixed bottom-[calc(env(safe-area-inset-bottom)+92px)] right-4 z-40 flex items-center gap-2 rounded-full bg-gradient-to-br from-accent dark:from-[color-mix(in_srgb,var(--c-accent)_72%,#000)] to-[color-mix(in_srgb,var(--c-accent)_70%,#000)] py-2 pl-2 pr-4 text-sm font-semibold text-white shadow-lg shadow-accent/30 ring-1 ring-white/20 transition hover:scale-105 active:scale-95 md:bottom-8"
      aria-label="幫我選"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20">
        <WandIcon />
      </span>
      幫我選
    </button>
  );
}

export function WizHead({ n, onBack }: { n: number; onBack?: () => void }) {
  return (
    <div className="mb-3 flex items-center justify-between text-xs text-mute">
      <span>
        符合 <b className="text-base text-accent">{n}</b> 家
      </span>
      {onBack && (
        <button type="button" onClick={onBack} className="underline">
          ← 上一題
        </button>
      )}
    </div>
  );
}

export type WizOpt = { key: string; emoji: string; label: string; href?: string; n: number };
export function WizCards<T extends WizOpt>({ options, onPick, onLeave, chosen }: { options: T[]; onPick: (o: T) => void; onLeave: () => void; /** 可以多選的題目：目前選了哪些 */ chosen?: string[] }) {
  const box = "wiz-card flex flex-col items-start gap-1 rounded-3xl border border-oat-300 bg-card p-4 text-left";
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {options.map((o) =>
        o.href ? (
          <Link key={o.key} href={o.href} onClick={onLeave} className={box}>
            <span className="text-3xl">{o.emoji}</span>
            <span className="font-semibold">{o.label}</span>
            <span className="text-[11px] text-mute">換一頁 →</span>
          </Link>
        ) : (
          <button key={o.key} type="button" aria-pressed={chosen ? chosen.includes(o.key) : undefined} onClick={() => onPick(o)} className={`${box} relative ${chosen?.includes(o.key) ? "border-accent bg-accent-50 ring-1 ring-accent" : ""}`}>
            {chosen?.includes(o.key) && <span aria-hidden className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">✓</span>}
            <span className="text-3xl">{o.emoji}</span>
            <span className="font-semibold">{o.label}</span>
            <span className="text-[11px] text-mute">{o.n} 家</span>
          </button>
        ),
      )}
    </div>
  );
}

/** 多選題的下一步：沒選＝都可以 */
export function WizNext({ n, picked, onNext }: { n: number; picked: number; onNext: () => void }) {
  return (
    <button type="button" onClick={onNext} className="w-full rounded-2xl bg-accent py-3 font-semibold text-on-accent">
      {picked ? `選好了（${picked} 類，${n} 家）→` : "都可以，下一題 →"}
    </button>
  );
}
