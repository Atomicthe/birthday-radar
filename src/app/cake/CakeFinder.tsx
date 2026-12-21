"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { distance } from "@/lib/geo";
import type { Offer } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { fmtDist, loadRows, type Row } from "@/lib/where";
import OfferCard from "../OfferCard";
import WhereBar from "../WhereSheet";

type Shop = { id: string; name: string; lat: number; lon: number; m: number; kind: string };
const RADII = [1, 2, 3, 5];
const KIND: Record<string, string> = { bakery: "麵包・蛋糕", pastry: "甜點・蛋糕", confectionery: "糖果・甜點" };

/** 開放地圖（OpenStreetMap）的地點搜尋：在你的瀏覽器直接查，範圍框內的烘焙坊與蛋糕店（兩次查詢間隔 1.1 秒，遵守使用規範） */
async function bakeriesNear(lat: number, lon: number, r: number): Promise<Omit<Shop, "m">[]> {
  const dLat = r / 111_000;
  const dLon = r / (111_000 * Math.cos((lat * Math.PI) / 180));
  const box = `${lon - dLon},${lat + dLat},${lon + dLon},${lat - dLat}`;
  const out = new Map<string, Omit<Shop, "m">>();
  let ok = false;
  for (const q of ["bakery", "蛋糕"]) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=50&bounded=1&accept-language=zh-TW&viewbox=${box}&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      ok = true;
      const list = (await res.json()) as { osm_type: string; osm_id: number; lat: string; lon: string; name: string; category: string; type: string }[];
      for (const e of list) {
        if (e.category !== "shop" || !KIND[e.type] || !e.name || /雞蛋糕/.test(e.name)) continue;
        out.set(`${e.osm_type}${e.osm_id}`, { id: `${e.osm_type}${e.osm_id}`, name: e.name, lat: Number(e.lat), lon: Number(e.lon), kind: KIND[e.type] });
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1100));
  }
  if (!ok) throw new Error("地圖資料暫時查不到，請稍後再試");
  return [...out.values()];
}

/** 蛋糕店：①有壽星優惠的甜點品牌（本站資料）②附近所有蛋糕店（開放地圖，在你的瀏覽器直接查） */
export default function CakeFinder({ sweet }: { sweet: Offer[] }) {
  const w = useWhere();
  const [point, setPoint] = useState<{ lat: number; lon: number; from: string } | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [radius, setRadius] = useState(2);
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const lat = Number(u.get("lat"));
    const lon = Number(u.get("lon"));
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (lat && lon) setPoint({ lat, lon, from: u.get("from") ?? "這裡" });
    loadRows().then(setRows).catch(() => setRows([]));
  }, []);

  const center = point ?? w.pos;
  const cLat = center?.lat;
  const cLon = center?.lon;

  useEffect(() => {
    if (cLat == null || cLon == null) return;
    let alive = true;
    // 換中心點或範圍時重新查
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShops(null);
    setErr("");
    bakeriesNear(cLat, cLon, radius * 1000)
      .then((list) => alive && setShops(list.map((s) => ({ ...s, m: distance({ lat: cLat, lon: cLon }, s) })).filter((s) => s.m <= radius * 1000).sort((a, b) => a.m - b.m)))
      .catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [cLat, cLon, radius]);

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

      {center && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-mute">範圍</span>
          {RADII.map((r) => (
            <button key={r} type="button" onClick={() => setRadius(r)} className={`rounded-full border px-3 py-1 transition ${radius === r ? "border-accent bg-accent text-white" : "border-oat-300 bg-card"}`}>
              {r} 公里
            </button>
          ))}
        </div>
      )}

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
            <p className="text-sm text-mute">{rows ? "附近還沒有已知分店的甜點品牌。" : "載入中…"}</p>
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
          <h2 className="font-bold">🍰 附近的蛋糕店（{radius} 公里內）</h2>
          {err && <p className="text-sm text-warn">{err}</p>}
          {!shops && !err && <p className="text-sm text-mute">查詢中…</p>}
          {shops && !shops.length && <p className="text-sm text-mute">這個範圍內地圖上沒有蛋糕店，試試放大範圍。</p>}
          {shops && shops.length > 0 && (
            <ol className="divide-y divide-oat-300/60 overflow-hidden rounded-3xl border border-oat-300/70 bg-card">
              {shops.slice(0, 40).map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="text-xl">🍰</span>
                  <div className="min-w-0 flex-1">
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.lat},${s.lon}`)}`} target="_blank" rel="noopener noreferrer" className="block truncate font-medium underline decoration-oat-300 underline-offset-2">
                      {s.name}
                    </a>
                    <span className="text-[11px] text-mute">{s.kind}</span>
                  </div>
                  <Link href={`/near?lat=${s.lat}&lon=${s.lon}&from=${encodeURIComponent(s.name)}`} className="shrink-0 rounded-full bg-oat-200 px-2 py-0.5 text-[11px] text-mute hover:text-accent">
                    🍽️ 附近餐廳
                  </Link>
                  <span className="w-16 shrink-0 text-right font-semibold tabular-nums text-accent">{fmtDist(s.m)}</span>
                </li>
              ))}
            </ol>
          )}
          <p className="text-[11px] text-mute">蛋糕店名單來自開放地圖（© OpenStreetMap 貢獻者），不一定完整、也可能已歇業；有沒有壽星優惠請向店家確認。</p>
        </section>
      )}
    </div>
  );
}
