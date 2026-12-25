"use client";

import Link from "next/link";
import { useState } from "react";
import { nameHit, similarNames } from "@/lib/near-names";
import ReportBox from "../ReportBox";
import SearchBox from "../SearchBox";

type B = { slug: string; name: string; aliases?: string[] };

/** 不用先找到那張卡片：打品牌名字就能回報 */
export default function ReportAny({ brands }: { brands: B[] }) {
  const [q, setQ] = useState("");
  const [on, setOn] = useState<B | null>(null);
  const t = q.trim();
  const hits = t ? brands.filter((b) => nameHit([b.name, ...(b.aliases ?? [])], t)) : [];
  const near = t && !hits.length ? similarNames(brands, t).flatMap((n) => brands.find((b) => b.name === n) ?? []) : [];
  const list = [...hits, ...near].slice(0, 8);
  return (
    <div className="space-y-3">
      <SearchBox value={q} onChange={(v) => (setQ(v), setOn(null))} label="找要回報的品牌" placeholder="打品牌名字，例如：西堤" />
      {t && !on && (
        <div role="group" aria-label="選品牌" className="flex flex-wrap gap-2">
          {list.map((b) => (
            <button key={b.slug} type="button" onClick={() => setOn(b)} className="rounded-full border border-oat-300 bg-card px-3 py-1.5 text-sm transition hover:border-accent">{b.name}</button>
          ))}
          {!list.length && <p role="status" className="text-xs text-mute">沒有收錄這個品牌的壽星優惠。餐廳一般優惠和超市的內容，請看那一則附的原文連結。</p>}
          {hits.length > 8 && <p className="self-center text-xs text-mute">還有 {hits.length - 8} 個，再多打一點字</p>}
        </div>
      )}
      {on && (
        <div className="space-y-2">
          <p className="flex items-center justify-between gap-2 text-sm">
            <b>{on.name}</b>
            <Link href={`/brand/${on.slug}`} prefetch={false} className="text-xs text-accent underline underline-offset-2">看它的優惠</Link>
          </p>
          <ReportBox slug={on.slug} brand={on.name} />
        </div>
      )}
    </div>
  );
}
