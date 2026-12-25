"use client";

import SearchBox from "./SearchBox";
import TypoHint from "./TypoHint";
import { nameHit, similarNames } from "@/lib/near-names";
import { useMemo, useState } from "react";
import { CATEGORIES, reqOf, type Offer } from "@/lib/offers";
import { searchKey } from "@/lib/drink-rules";
import { useMembers } from "@/lib/mine";

/**
 * 我的會員：要先當會員才拿得到的優惠，列成清單讓使用者勾「我已經是會員」。
 * 勾了之後：找優惠可以只看「我的會員能用」、生日月攻略會提醒還沒加入的。
 */
export default function MyMembers({ offers }: { offers: Offer[] }) {
  const [members, toggle, ready] = useMembers();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const need = useMemo(
    () => offers.filter((o) => reqOf(o)?.member).sort((a, b) => Number(Boolean(b.join)) - Number(Boolean(a.join)) || a.brand.localeCompare(b.brand, "zh-Hant")),
    [offers],
  );
  if (!need.length) return null;
  if (!ready) return <div className="h-[540px] animate-pulse rounded-2xl bg-oat-200/60" />;
  const kw = searchKey(q);
  const mine = need.filter((o) => members.has(o.slug));
  const rest = need.filter((o) => !members.has(o.slug) && (!kw || nameHit([o.brand, ...(o.aliases ?? [])], q)));
  const shown = open || kw ? rest : rest.slice(0, 12);
  const free = offers.filter((o) => !reqOf(o)?.member).length;

  const row = (o: Offer) => {
    const on = members.has(o.slug);
    return (
      <li key={o.slug} className="flex items-center gap-2">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
          <input type="checkbox" checked={on} onChange={() => toggle(o.slug)} className="h-4 w-4 accent-[var(--color-accent)]" />
          <span className="truncate">{CATEGORIES[o.category]?.emoji} {o.brand}</span>
        </label>
        {!on && o.join && (
          <a href={o.join.url} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-full border border-oat-300 px-2 py-0.5 text-[11px] text-accent">
            {o.join.label} ↗
          </a>
        )}
      </li>
    );
  };

  return (
    <section className="space-y-3 rounded-2xl border border-oat-300/70 bg-card p-5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">🪪 我的會員</h2>
        <p className="text-xs text-mute">
          已是 <b className="text-ink">{mine.length}</b> 家的會員・生日能直接用 <b className="text-ink">{free + mine.length}</b> 家
        </p>
      </div>
      <p className="text-xs text-mute">勾選你已經加入的會員（只存在這台裝置）。找優惠時可以只看「我的會員能用」，生日月攻略也會提醒還沒加入的。</p>
      {mine.length > 0 && <ul className="grid gap-1.5 rounded-xl bg-leaf/10 p-3 sm:grid-cols-2">{mine.map(row)}</ul>}
      <SearchBox value={q} onChange={setQ} label="搜尋要先加會員的品牌" placeholder={`搜尋要先加會員的 ${need.length} 個品牌`} />
      <ul className="grid gap-1.5 sm:grid-cols-2">{shown.map(row)}</ul>
      {!kw && rest.length > shown.length && (
        <button type="button" onClick={() => setOpen(true)} className="w-full rounded-xl border border-oat-300 py-2 text-xs">看全部 {rest.length} 個</button>
      )}
      {kw && !rest.length && (
        <div className="space-y-2 text-center text-xs text-mute">
          <p>{offers.some((o) => nameHit([o.brand, ...(o.aliases ?? [])], q)) ? `「${q}」不用先加入會員就能用，或是你已經勾選了。` : `沒有找到「${q}」。`}</p>
          <TypoHint names={similarNames(need.map((o) => ({ name: o.brand, aliases: o.aliases })), q).filter((n) => !searchKey(n).includes(kw))} onPick={setQ} />
        </div>
      )}
    </section>
  );
}
