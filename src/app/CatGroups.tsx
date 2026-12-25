"use client";

import { useState, type ReactNode } from "react";

export type Group<T> = {
  key: string;
  emoji: string;
  label: string;
  items: T[];
  /** 這一類有幾家不知道分店位置（列在最下面那一區） */
  unplaced?: number;
  /** 0 家的時候：放寬什麼就有 */
  relax?: { label: string; n: number; go: () => void };
};

/**
 * 一次選了好幾類：依類別分開列（順序照選的順序），每類先放幾張，其他的在原地展開。
 * 有壽星、沒有壽星兩邊共用。
 */
export default function CatGroups<T>({ groups, card, first = 6 }: { groups: Group<T>[]; card: (x: T) => ReactNode; first?: number }) {
  const [open, setOpen] = useState<string[]>([]);
  return (
    <div className="space-y-6">
      <nav aria-label="跳到類別" className="flex flex-wrap gap-1.5">
        {groups.map((g) => (
          <a key={g.key} href={`#cat-${g.key}`} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">
            {g.emoji} {g.label} <b className={g.items.length ? "text-accent" : "text-mute"}>{g.items.length}</b>
          </a>
        ))}
      </nav>
      {groups.map((g) => {
        const list = open.includes(g.key) || g.items.length <= first + 2 ? g.items : g.items.slice(0, first);
        return (
          <section key={g.key} aria-labelledby={`cat-${g.key}`} className="space-y-3">
            <h3 id={`cat-${g.key}`} className="scroll-mt-20 text-base font-bold">
              {g.emoji} {g.label} <span className="text-sm font-normal text-mute">{g.items.length} 家</span>
            </h3>
            {g.items.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">{list.map(card)}</div>
            ) : (
              <p className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-oat-300 px-4 py-3 text-sm text-mute">
                {g.unplaced ? `這一帶沒有確定的店，另有 ${g.unplaced} 家位置未收錄，列在最下面。` : "照目前的條件，這一類沒有。"}
                {g.relax && (
                  <button type="button" onClick={g.relax.go} className="rounded-full bg-accent px-3 py-1.5 font-medium text-on-accent">
                    {g.relax.label} {g.relax.n} 家
                  </button>
                )}
              </p>
            )}
            {list.length < g.items.length && (
              <button type="button" onClick={() => setOpen([...open, g.key])} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">
                看{g.label}其他 {g.items.length - list.length} 家 ▾
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
