"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CITIES, distance } from "@/lib/geo";
import type { Offer } from "@/lib/offers";
import { saveArea, useWhere } from "@/lib/prefs";
import { fmtDist, loadRows, type Row } from "@/lib/where";
import OfferCard from "../OfferCard";
import RadiusBar, { RADII } from "../RadiusBar";
import WhereBar from "../WhereSheet";

const STOPS = RADII.filter(Boolean); // 這頁一定要有範圍，沒有「不限」

/**
 * 附近的壽星優惠：以「目前位置」或網址帶的點（?lat=&lon=&from=，例如從蛋糕店找附近餐廳）為中心，
 * 每個品牌取最近一間；沒有定位但選了地區，就列那個地區的分店。
 */
export default function NearFinder({ offers }: { offers: Offer[] }) {
  const w = useWhere();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [radius, setRadius] = useState(3);
  const [point, setPoint] = useState<{ lat: number; lon: number; from: string } | null>(null);

  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const lat = Number(u.get("lat"));
    const lon = Number(u.get("lon"));
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (lat && lon) setPoint({ lat, lon, from: u.get("from") ?? "這裡" });
    loadRows().then(setRows).catch(() => setLoadErr(true));
  }, []);

  const center = point ?? w.pos;
  const bySlug = useMemo(() => new Map(offers.map((o) => [o.slug, o])), [offers]);

  const nearby = useMemo(() => {
    if (!center || !rows) return [];
    const best = new Map<string, { row: Row; m: number }>();
    for (const r of rows) {
      if (r[4] == null || r[5] == null || !bySlug.has(r[0])) continue;
      const m = distance(center, { lat: r[4], lon: r[5] });
      if (m > radius * 1000) continue;
      const cur = best.get(r[0]);
      if (!cur || m < cur.m) best.set(r[0], { row: r, m });
    }
    return [...best.values()].sort((a, b) => a.m - b.m);
  }, [center, rows, radius, bySlug]);

  const inArea = useMemo(() => {
    if (!rows || center || !w.area) return [];
    const { city, district } = w.area;
    const m = new Map<string, Row[]>();
    for (const r of rows) if (r[2] === city && (!district || r[3] === district) && bySlug.has(r[0])) m.set(r[0], [...(m.get(r[0]) ?? []), r]);
    return [...m].sort((a, b) => offers.indexOf(bySlug.get(a[0])!) - offers.indexOf(bySlug.get(b[0])!));
  }, [rows, center, w.area, bySlug, offers]);

  const cityId = CITIES.find((c) => c.name === w.area?.city)?.id;
  const nextRadius = STOPS[STOPS.indexOf(radius) + 1];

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
        <WhereBar hint="打開定位或選地區，找你附近的壽星優惠" />
      )}

      {center && <RadiusBar value={radius} onChange={setRadius} stops={STOPS} ticks={[1, 5, 10, 20, 50]} note={rows ? `${nearby.length} 個品牌` : undefined} />}

      {loadErr && <p className="rounded-2xl bg-warn-bg p-3 text-sm text-warn">分店資料暫時載入失敗，請稍後再試。</p>}
      {!rows && !loadErr && <p className="text-sm text-mute">載入分店資料中…</p>}

      {center && rows && (
        <section className="space-y-3">
          <h2 className="font-bold">
            方圓 {radius} 公里內（{nearby.length} 個品牌）
          </h2>
          {nearby.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {nearby.map(({ row, m }) => (
                <OfferCard key={row[0]} o={bySlug.get(row[0])!} near={`${row[1]}・${row[6] >= 2 ? "約 " : ""}${fmtDist(m)}`} />
              ))}
            </div>
          ) : (
            <div className="space-y-2 text-sm text-mute">
              <p>這個範圍內還沒有已知位置的分店。</p>
              {nextRadius && (
                <button type="button" onClick={() => setRadius(nextRadius)} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">
                  放大到 {nextRadius} 公里
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-mute">「約」表示位置由地址推算或取自開放地圖（© OpenStreetMap 貢獻者），實際位置以店家為準。</p>
          <Link href={`/cake?lat=${center.lat}&lon=${center.lon}&from=${encodeURIComponent(point?.from ?? "你附近")}`} className="inline-block rounded-full border border-oat-300 bg-card px-4 py-2 text-sm">
            🎂 也找附近的蛋糕店
          </Link>
        </section>
      )}

      {/* 還沒設定地點：不要一片空白，直接給縣市可以點 */}
      {!center && !w.area && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">不想開定位？直接選縣市</h2>
          <ul className="grid grid-cols-3 gap-2 text-sm sm:grid-cols-5 lg:grid-cols-8">
            {CITIES.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => saveArea({ city: c.name })} className="w-full rounded-2xl border border-oat-300/70 bg-card py-2.5 transition hover:border-accent">{c.name}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!center && w.area && rows && (
        <section className="space-y-3">
          <div className="flex items-end justify-between">
            <h2 className="font-bold">
              {w.area.city}
              {w.area.district} 的分店（{inArea.length} 個品牌）
            </h2>
            {cityId && (
              <Link href={w.area.district ? `/area/${cityId}/${encodeURIComponent(w.area.district)}` : `/area/${cityId}`} className="text-xs text-mute underline">
                地區頁
              </Link>
            )}
          </div>
          {inArea.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {inArea.slice(0, 60).map(([slug, list]) => (
                <OfferCard key={slug} o={bySlug.get(slug)!} near={list.length === 1 ? list[0][1] : `${list.length} 間分店`} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-mute">這裡的分店資料還在整理中，每天自動更新。</p>
          )}
        </section>
      )}
    </div>
  );
}
