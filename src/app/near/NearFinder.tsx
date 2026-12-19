"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CITIES, distance, normCity } from "@/lib/geo";
import type { Offer } from "@/lib/offers";
import OfferCard from "../OfferCard";
import { loadPos, savePos } from "@/lib/where";

// [品牌, 店名, 縣市, 行政區, 緯度, 經度, 精度(1 精確 2 路段 0 無), 地址]
type Row = [string, string, string, string, number | null, number | null, 0 | 1 | 2, string];
const RADII = [1, 3, 5, 10];

const fmtDist = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} 公尺` : `${(m / 1000).toFixed(1)} 公里`);

export default function NearFinder({ offers }: { offers: Offer[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [status, setStatus] = useState("");
  const [radius, setRadius] = useState(1);
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");

  useEffect(() => {
    // 7 天內定位過就直接用（只存在這台裝置）
    const saved = loadPos();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setPos({ lat: saved.lat, lon: saved.lon });
    fetch("/api/branches")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setRows(j.rows))
      .catch(() => setLoadErr(true));
  }, []);

  const locate = () => {
    if (!navigator.geolocation) return setStatus("這個瀏覽器不支援定位，請改用下面選地區。");
    setStatus("定位中…");
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const here = { lat: p.coords.latitude, lon: p.coords.longitude };
        savePos(here.lat, here.lon); // 其他頁的卡片也能顯示最近分店
        setPos(here);
        setStatus("");
        // 內政部國土測繪中心：座標 → 縣市、行政區（在你的瀏覽器直接查，不經過本站）
        try {
          const x = await fetch(`https://api.nlsc.gov.tw/other/TownVillagePointQuery/${here.lon}/${here.lat}/4326`).then((r) => r.text());
          const cty = x.match(/<ctyName>([^<]+)/)?.[1];
          const town = x.match(/<townName>([^<]+)/)?.[1];
          if (cty) setCity(normCity(cty));
          if (town) setDistrict(town);
        } catch {}
      },
      (e) => setStatus(e.code === 1 ? "你沒有允許定位。可以到瀏覽器設定開啟，或改用下面選地區。" : "定位失敗，請稍後再試或改用下面選地區。"),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 300_000 },
    );
  };

  const bySlug = useMemo(() => new Map(offers.map((o) => [o.slug, o])), [offers]);
  const districtsOf = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const r of rows ?? []) {
      if (!bySlug.has(r[0])) continue;
      const d = m.get(r[2]) ?? new Map();
      d.set(r[3], (d.get(r[3]) ?? 0) + 1);
      m.set(r[2], d);
    }
    return m;
  }, [rows, bySlug]);

  // 依距離：每個品牌取最近的一間
  const nearby = useMemo(() => {
    if (!pos || !rows) return [];
    const best = new Map<string, { row: Row; m: number }>();
    for (const r of rows) {
      if (r[4] == null || r[5] == null || !bySlug.has(r[0])) continue;
      const m = distance(pos, { lat: r[4], lon: r[5] });
      if (m > radius * 1000) continue;
      const cur = best.get(r[0]);
      if (!cur || m < cur.m) best.set(r[0], { row: r, m });
    }
    return [...best.values()].sort((a, b) => a.m - b.m);
  }, [pos, rows, radius, bySlug]);

  // 依行政區（包含還沒有座標的分店）
  const inDistrict = useMemo(() => {
    if (!rows || !city) return [];
    const m = new Map<string, Row[]>();
    for (const r of rows) if (r[2] === city && (!district || r[3] === district) && bySlug.has(r[0])) m.set(r[0], [...(m.get(r[0]) ?? []), r]);
    return [...m].sort((a, b) => offers.indexOf(bySlug.get(a[0])!) - offers.indexOf(bySlug.get(b[0])!));
  }, [rows, city, district, bySlug, offers]);

  const cityId = CITIES.find((c) => c.name === city)?.id;

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-3xl border border-oat-300/70 bg-card p-4 backdrop-blur">
        <button type="button" onClick={locate} className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-accent/30 transition hover:brightness-110 sm:w-auto">
          📍 用我現在的位置
        </button>
        {status && <p className="text-sm text-mute">{status}</p>}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-mute">範圍</span>
          {RADII.map((r) => (
            <button key={r} type="button" onClick={() => setRadius(r)} className={`rounded-full border px-3 py-1 transition ${radius === r ? "border-accent bg-accent-50 font-semibold text-accent" : "border-oat-300"}`}>
              {r} 公里
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <select value={city} onChange={(e) => { setCity(e.target.value); setDistrict(""); }} className="rounded-xl border border-oat-300 bg-oat px-3 py-2">
            <option value="">選縣市</option>
            {CITIES.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}{districtsOf.get(c.name) ? `（${[...districtsOf.get(c.name)!.values()].reduce((a, b) => a + b, 0)}）` : ""}
              </option>
            ))}
          </select>
          <select value={district} onChange={(e) => setDistrict(e.target.value)} disabled={!city} className="rounded-xl border border-oat-300 bg-oat px-3 py-2 disabled:opacity-50">
            <option value="">全部行政區</option>
            {[...(districtsOf.get(city) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([d, n]) => (
              <option key={d} value={d}>{d}（{n}）</option>
            ))}
          </select>
        </div>
      </div>

      {loadErr && <p className="rounded-2xl bg-warn-bg p-3 text-sm text-warn">分店資料暫時載入失敗，請稍後再試。</p>}
      {!rows && !loadErr && <p className="text-sm text-mute">載入分店資料中…</p>}

      {pos && rows && (
        <section className="space-y-3">
          <h2 className="font-bold">
            方圓 {radius} 公里內（{nearby.length} 個品牌）
          </h2>
          {nearby.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {nearby.map(({ row, m }) => (
                <OfferCard key={row[0]} o={bySlug.get(row[0])!} near={`${row[1]}・${row[6] === 2 ? "約 " : ""}${fmtDist(m)}`} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-mute">這個範圍內還沒有已知座標的分店，試試放大範圍，或看下面同行政區的分店。</p>
          )}
          <p className="text-xs text-mute">「約」表示座標只到路段（由地址推算，© OpenStreetMap 貢獻者），實際位置以店家為準。</p>
        </section>
      )}

      {city && rows && (
        <section className="space-y-3">
          <div className="flex items-end justify-between">
            <h2 className="font-bold">
              {city}{district} 的分店（{inDistrict.length} 個品牌）
            </h2>
            {cityId && <Link href={district ? `/area/${cityId}/${encodeURIComponent(district)}` : `/area/${cityId}`} className="text-xs text-mute underline">地區頁</Link>}
          </div>
          {inDistrict.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {inDistrict.slice(0, 60).map(([slug, list]) => (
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
