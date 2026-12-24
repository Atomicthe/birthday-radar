"use client";

import { useEffect, useMemo, useState } from "react";
import { distance } from "@/lib/geo";
import type { CakeData } from "@/lib/cakes";
import { bakeriesNear, KIND_LABEL, loadCakes, mergeShops, type NearShop, type Shop, type ShopKind } from "@/lib/cake-shops";
import type { Offer } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { fmtDist, loadRows, type Row } from "@/lib/where";
import { ShopCard } from "../CakeShop";
import OfferCard from "../OfferCard";
import RadiusBar from "../RadiusBar";
import WhereBar from "../WhereSheet";

const STOPS = [1, 2, 3, 4, 5]; // 開放地圖一次查太大範圍會很慢，最多 5 公里

/** 蛋糕店：①有壽星優惠的甜點品牌（本站資料）②附近所有蛋糕店（開放地圖，在你的瀏覽器直接查） */
export default function CakeFinder({ sweet }: { sweet: Offer[] }) {
  const w = useWhere();
  const [point, setPoint] = useState<{ lat: number; lon: number; from: string } | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [rowsErr, setRowsErr] = useState(false);
  const [radius, setRadius] = useState(3);
  const [osm, setOsm] = useState<Shop[] | null>(null);
  const [cakes, setCakes] = useState<CakeData | null>(null);
  const [priced, setPriced] = useState(false);
  const [searching, setSearching] = useState(false);
  const [kind, setKind] = useState<ShopKind | "">("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const lat = Number(u.get("lat"));
    const lon = Number(u.get("lon"));
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (lat && lon) setPoint({ lat, lon, from: u.get("from") ?? "這裡" });
    loadRows().then(setRows).catch(() => setRowsErr(true));
  }, []);

  const center = point ?? w.pos;
  const cLat = center?.lat;
  const cLon = center?.lon;

  useEffect(() => {
    if (cLat == null || cLon == null) return;
    const stop = new AbortController();
    // 換中心點或範圍時重新查
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOsm(null);
    setErr("");
    setSearching(true);
    loadCakes().then(setCakes).catch(() => {}); // 載不到就只顯示店名和地圖
    bakeriesNear(cLat, cLon, radius * 1000, (list) => !stop.signal.aborted && setOsm(list), { full: true, signal: stop.signal })
      .catch((e: Error) => !stop.signal.aborted && setErr(e.message))
      .finally(() => !stop.signal.aborted && setSearching(false));
    return () => stop.abort();
  }, [cLat, cLon, radius]);

  const shops = useMemo<NearShop[] | null>(() => (osm && cLat != null && cLon != null ? mergeShops({ lat: cLat, lon: cLon }, radius * 1000, osm, rows, cakes) : null), [osm, cLat, cLon, radius, rows, cakes]);
  const hasPrice = (s: NearShop) => Boolean(s.brand && cakes?.brands.some((b) => b.key === s.brand));
  const nPriced = shops?.filter(hasPrice).length ?? 0;

  const sweetSlugs = useMemo(() => new Set(sweet.map((o) => o.slug)), [sweet]);
  const bySlug = useMemo(() => new Map(sweet.map((o) => [o.slug, o])), [sweet]);
  const brandsNear = useMemo(() => {
    if (!rows) return [];
    const best = new Map<string, { row: Row; m: number }>();
    for (const r of rows) {
      if (!sweetSlugs.has(r[0])) continue;
      if (center) {
        if (r[4] == null || r[5] == null) continue;
        const m = distance(center, { lat: r[4], lon: r[5] });
        if (m > Math.max(radius, 5) * 1000) continue;
        if (m < (best.get(r[0])?.m ?? Infinity)) best.set(r[0], { row: r, m });
      } else if (w.area && r[2] === w.area.city && (!w.area.district || r[3] === w.area.district) && !best.has(r[0])) best.set(r[0], { row: r, m: -1 });
    }
    return [...best.values()].sort((a, b) => a.m - b.m);
  }, [rows, center, radius, w.area, sweetSlugs]);

  return (
    <div className="space-y-5">
      {point ? (
        <div className="flex items-center gap-2 rounded-2xl border border-accent/40 bg-accent-50 px-3 py-2.5 text-sm">
          <span className="text-lg">📍</span>
          <span className="min-w-0 flex-1 truncate">
            <b>{point.from}</b> 附近
          </span>
          <button type="button" onClick={() => setPoint(null)} className="shrink-0 text-xs font-medium text-accent">
            改用我的位置
          </button>
        </div>
      ) : (
        <WhereBar hint="打開定位，找附近的蛋糕店" />
      )}

      {/* 每次改距離都要查開放地圖：停下來 0.6 秒才查，拉的過程不查 */}
      {center && <RadiusBar value={radius} onChange={setRadius} stops={STOPS} ticks={STOPS} wait={600} />}

      <section className="space-y-3">
        <h2 className="font-bold">🎁 有壽星優惠的甜點品牌{center || w.area ? "（附近）" : ""}</h2>
        {center || w.area ? (
          brandsNear.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {brandsNear.map(({ row, m }) => (
                <OfferCard key={row[0]} o={bySlug.get(row[0])!} near={m >= 0 ? `${row[1]}・${fmtDist(m)}` : row[1]} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-mute">{rowsErr ? "分店資料載入失敗，請重新整理再試。" : rows ? "附近還沒有已知分店的甜點品牌。" : "載入中…"}</p>
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sweet.slice(0, 12).map((o) => (
              <OfferCard key={o.slug} o={o} />
            ))}
          </div>
        )}
      </section>

      {center && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="font-bold">
              🍰 附近的蛋糕店・烘焙坊 <span className="text-accent">{shops?.length ?? 0}</span> 家
              <span className="ml-1 text-xs font-normal text-mute">{radius} 公里內{searching ? "・還在找…" : ""}</span>
            </h2>
          </div>
          {shops && shops.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {nPriced > 0 && (
                <button type="button" aria-pressed={priced} onClick={() => setPriced(!priced)} className={`rounded-full border px-3 py-1 text-sm transition ${priced ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card"}`}>
                  💰 看得到口味和價格 {nPriced}
                </button>
              )}
              <button type="button" onClick={() => setKind("")} className={`rounded-full border px-3 py-1 text-sm transition ${!kind ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card"}`}>
                全部 {shops.length}
              </button>
              {(Object.keys(KIND_LABEL) as ShopKind[])
                .filter((k) => shops.some((s) => s.kind === k))
                .map((k) => (
                  <button key={k} type="button" onClick={() => setKind(kind === k ? "" : k)} className={`rounded-full border px-3 py-1 text-sm transition ${kind === k ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card"}`}>
                    {KIND_LABEL[k].emoji} {KIND_LABEL[k].label} {shops.filter((s) => s.kind === k).length}
                  </button>
                ))}
            </div>
          )}
          {err && <p className="text-sm text-warn">{err}</p>}
          {!shops && !err && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[76px] animate-pulse rounded-3xl bg-oat-200/70" />
              ))}
            </div>
          )}
          {shops && !shops.length && !searching && <p className="text-sm text-mute">這個範圍內地圖上沒有蛋糕店，試試放大範圍，或用下面的 Google 地圖找。</p>}
          {shops && shops.length > 0 && (
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {shops
                .filter((s) => (!kind || s.kind === kind) && (!priced || !nPriced || hasPrice(s)))
                .slice(0, 60)
                .map((s) => (
                  <li key={s.id} className="reveal min-w-0">
                    <ShopCard s={s} data={cakes} near />
                  </li>
                ))}
            </ul>
          )}
          <a
            href={`https://www.google.com/maps/search/${encodeURIComponent("蛋糕店")}/@${center.lat},${center.lon},15z`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-3xl border border-dashed border-oat-300 p-4 text-sm transition hover:border-accent"
          >
            <span className="text-2xl">🔎</span>
            <span className="flex-1">
              <b>還想看更多？</b>
              <span className="block text-xs text-mute">開放地圖不一定收錄每一家，在 Google 地圖看這附近所有蛋糕店（有評價和營業時間）</span>
            </span>
            <span className="text-mute">↗</span>
          </a>
          <p className="text-[11px] text-mute">蛋糕店名單來自開放地圖（© OpenStreetMap 貢獻者），不一定完整、也可能已歇業；招牌、口味和價格來自各品牌官網，以門市為準。</p>
        </section>
      )}
    </div>
  );
}
