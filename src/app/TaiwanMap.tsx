"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import MAP from "@/lib/taiwan-map.json";
import type { Offer } from "@/lib/offers";
import OfferCard from "./OfferCard";

/** 首頁台灣地圖：有資料的縣市上色，輪流跳出各地的壽星優惠品牌（標點只用真的座標，沒有就標在縣市中心並註明） */
export type MapCity = { id: string; name: string; short: string; count: number; spots: Spot[] };
export type Spot = { slug: string; brand: string; emoji: string; perk: string; place: string; lat?: number; lon?: number };

const P = MAP.proj as unknown as { K: number; COS: number; lon0: number; lat0: number; shift: Record<string, [number, number]> };
function project(lat: number, lon: number, city: string) {
  const [dl, dt] = P.shift[city] ?? [0, 0];
  return [(lon + dl - P.lon0) * P.COS * P.K, (P.lat0 - (lat + dt)) * P.K];
}

/** districts：縣市 → 行政區 → 有分店的品牌；offers：依排名排好的全部品牌（點縣市後在地圖下方展開） */
export default function TaiwanMap({ cities, districts, offers }: { cities: MapCity[]; districts: Record<string, Record<string, string[]>>; offers: Offer[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const [dist, setDist] = useState("");
  const pick = (name: string) => {
    setSel(sel === name ? null : name);
    setDist("");
    setTimeout(() => document.getElementById("map-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  };
  const byName = useMemo(() => new Map(cities.map((c) => [c.name, c])), [cities]);
  // 輪播順序：各縣市輪流，每次換一個品牌
  const reel = useMemo(() => {
    const withData = cities.filter((c) => c.spots.length).sort((a, b) => b.count - a.count);
    const out: { city: MapCity; spot: Spot }[] = [];
    const max = Math.max(0, ...withData.map((c) => c.spots.length));
    for (let i = 0; i < Math.min(max, 6); i++) for (const c of withData) if (c.spots[i]) out.push({ city: c, spot: c.spots[i] });
    return out;
  }, [cities]);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => {
    if (paused || reel.length < 2) return;
    const t = setInterval(() => setI((n) => (n + 1) % reel.length), 2600);
    return () => clearInterval(t);
  }, [paused, reel.length]);

  const cur = reel[i % Math.max(1, reel.length)];
  const curCounty = MAP.counties.find((c) => c.name === cur?.city.name);
  const [px, py] = cur?.spot.lat && cur.spot.lon ? project(cur.spot.lat, cur.spot.lon, cur.city.name) : [curCounty?.cx ?? 0, curCounty?.cy ?? 0];
  const maxCount = Math.max(1, ...cities.map((c) => c.count));
  const hovered = hover ? byName.get(hover) : null;

  const selCity = sel ? byName.get(sel) : null;
  const ds = sel ? Object.entries(districts[sel] ?? {}).sort((a, b) => b[1].length - a[1].length) : [];
  const inSel = sel ? new Set(dist ? districts[sel]?.[dist] ?? [] : Object.values(districts[sel] ?? {}).flat()) : new Set<string>();
  const selOffers = offers.filter((o) => inSel.has(o.slug));

  return (
    <div className="space-y-4">
    <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="relative mx-auto w-full max-w-[340px]">
        <svg viewBox={MAP.viewBox} className="h-auto w-full drop-shadow-sm" role="img" aria-label="台灣各縣市壽星優惠地圖">
          {MAP.counties.map((c) => {
            const d = byName.get(c.name);
            const n = d?.count ?? 0;
            const active = cur?.city.name === c.name || hover === c.name;
            const mix = n ? 25 + Math.round((n / maxCount) * 60) : 0;
            return (
              <g key={c.name} role="button" tabIndex={0} aria-label={`${c.name}：${n} 個品牌`} onClick={() => pick(c.name)} onKeyDown={(e) => e.key === "Enter" && pick(c.name)}>
                <path
                  d={c.d}
                  onMouseEnter={() => setHover(c.name)}
                  onMouseLeave={() => setHover(null)}
                  style={{ fill: active || sel === c.name ? "var(--c-accent)" : n ? `color-mix(in srgb, var(--c-accent) ${mix}%, var(--c-map))` : "var(--c-map)", transition: "fill .35s" }}
                  stroke="var(--c-map-line)"
                  strokeWidth={0.6}
                  strokeLinejoin="round"
                  className="cursor-pointer"
                />
              </g>
            );
          })}
          {cur && (
            <g key={i} pointerEvents="none">
              <circle cx={px} cy={py} r={3} fill="none" stroke="var(--c-accent)" strokeWidth={1.2} className="ripple" />
              <g className="pin-pop">
                <circle cx={px} cy={py} r={4.2} fill="var(--c-bg)" stroke="var(--c-accent)" strokeWidth={1.6} />
                <circle cx={px} cy={py} r={1.8} fill="var(--c-accent)" />
              </g>
            </g>
          )}
        </svg>
        {hovered && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-xl border border-oat-300 bg-card px-3 py-1.5 text-xs shadow backdrop-blur">
            <b>{hovered.name}</b>・{hovered.count} 個品牌
          </div>
        )}
      </div>

      <div className="space-y-3">
        {cur ? (
          <Link key={i} href={`/brand/${cur.spot.slug}`} className="float-in block rounded-3xl border border-oat-300/70 bg-card p-4 shadow-sm backdrop-blur transition hover:border-accent/50">
            <p className="text-xs text-mute">
              📍 {cur.city.name}
              {cur.spot.place ? `・${cur.spot.place}` : ""}
            </p>
            <p className="mt-1 text-lg font-bold">
              {cur.spot.emoji} {cur.spot.brand}
            </p>
            <p className="mt-1 line-clamp-2 text-sm text-mute">{cur.spot.perk}</p>
          </Link>
        ) : (
          <div className="rounded-3xl border border-dashed border-oat-300 p-4 text-sm text-mute">各地分店資料整理中，每天自動更新。</div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {cities
            .filter((c) => c.count)
            .sort((a, b) => b.count - a.count)
            .map((c) => (
              <button key={c.id} type="button" onClick={() => pick(c.name)} className={`rounded-full border px-2.5 py-1 text-xs transition ${sel === c.name ? "border-accent bg-accent text-white" : cur?.city.id === c.id ? "border-accent bg-accent-50 text-accent" : "border-oat-300 hover:border-accent"}`}>
                {c.short} <span className={sel === c.name ? "" : "text-mute"}>{c.count}</span>
              </button>
            ))}
          <Link href="/near" className="rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-oat">📍 找我附近</Link>
        </div>
      </div>
    </div>
    {sel && (
      <div id="map-panel" className="float-in scroll-mt-20 space-y-3 rounded-3xl border border-accent/30 bg-accent-50/50 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">📍 {sel}{dist}（{selOffers.length} 個品牌）</h3>
          <div className="flex shrink-0 gap-3 text-xs">
            {selCity && <Link href={dist ? `/area/${selCity.id}/${encodeURIComponent(dist)}` : `/area/${selCity.id}`} className="text-mute underline">地區頁</Link>}
            <button type="button" onClick={() => setSel(null)} className="text-mute">收起 ✕</button>
          </div>
        </div>
        {ds.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setDist("")} className={`rounded-full border px-2.5 py-1 text-xs ${!dist ? "border-accent bg-accent text-white" : "border-oat-300 bg-card"}`}>全部</button>
            {ds.map(([d, slugs]) => (
              <button key={d} type="button" onClick={() => setDist(d)} className={`rounded-full border px-2.5 py-1 text-xs ${dist === d ? "border-accent bg-accent text-white" : "border-oat-300 bg-card"}`}>
                {d} <span className="opacity-60">{slugs.length}</span>
              </button>
            ))}
          </div>
        )}
        {selOffers.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {selOffers.slice(0, 9).map((o) => (
              <OfferCard key={o.slug} o={o} near={dist ? `${dist}` : sel.slice(0, 2)} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-mute">這裡的分店資料還在整理中，每天自動更新。</p>
        )}
        {selOffers.length > 9 && selCity && (
          <Link href={dist ? `/area/${selCity.id}/${encodeURIComponent(dist)}` : `/area/${selCity.id}`} className="block rounded-2xl border border-oat-300 bg-card py-2.5 text-center text-sm">看全部 {selOffers.length} 個 →</Link>
        )}
      </div>
    )}
    </div>
  );
}
