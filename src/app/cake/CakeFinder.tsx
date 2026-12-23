"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { distance } from "@/lib/geo";
import type { Offer } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { fmtDist, loadRows, type Row } from "@/lib/where";
import OfferCard from "../OfferCard";
import WhereBar from "../WhereSheet";

type Shop = { id: string; name: string; lat: number; lon: number; m: number; kind: Kind };
type Kind = "cake" | "bread" | "sweet";
const RADII = [1, 2, 3, 5];
const KIND_LABEL: Record<Kind, { label: string; emoji: string }> = {
  cake: { label: "蛋糕・甜點", emoji: "🍰" },
  bread: { label: "麵包・烘焙", emoji: "🥐" },
  sweet: { label: "巧克力・糖果", emoji: "🍫" },
};
const CAKE_NAME = /蛋糕|甜點|甜品|cake|pâtisserie|patisserie|pastry|sweets|dessert|塔|泡芙|千層/i;

/** 地圖資料的類型 → 我們的分類；不是賣甜點的回 null */
function kindOf(e: { category: string; type: string; name: string }): Kind | null {
  if (/雞蛋糕/.test(e.name)) return null; // 路邊雞蛋糕不是生日蛋糕
  if (e.type === "pastry") return "cake";
  if (e.type === "bakery") return CAKE_NAME.test(e.name) ? "cake" : "bread";
  if (e.type === "confectionery" || e.type === "chocolate") return CAKE_NAME.test(e.name) ? "cake" : "sweet";
  if (e.category === "amenity" && e.type === "cafe" && CAKE_NAME.test(e.name)) return "cake";
  return null;
}

/**
 * 開放地圖（OpenStreetMap）的地點搜尋，在你的瀏覽器直接查（遵守使用規範：每秒最多 1 次）。
 * 每次查詢最多回 50 筆，所以「bakery」把範圍切成 4 塊分別查，再加上中文關鍵字；查到一批就先顯示。
 * 結果在這個分頁存 1 天，換頁回來不用重查。
 */
async function bakeriesNear(lat: number, lon: number, r: number, onBatch: (list: Omit<Shop, "m">[]) => void): Promise<void> {
  const cacheKey = `br:cake:${lat.toFixed(3)},${lon.toFixed(3)},${r}`;
  try {
    const c = JSON.parse(sessionStorage.getItem(cacheKey) ?? "null") as { at: number; list: Omit<Shop, "m">[] } | null;
    if (c && Date.now() - c.at < 86400_000) return onBatch(c.list);
  } catch {}
  const dLat = r / 111_000;
  const dLon = r / (111_000 * Math.cos((lat * Math.PI) / 180));
  const box = (x0: number, y0: number, x1: number, y1: number) => `${x0},${y1},${x1},${y0}`;
  const [W, E, S, N] = [lon - dLon, lon + dLon, lat - dLat, lat + dLat];
  const full = box(W, S, E, N);
  const quads = [box(W, lat, lon, N), box(lon, lat, E, N), box(W, S, lon, lat), box(lon, S, E, lat)];
  const plan: [string, string][] = [...quads.map((b) => ["bakery", b] as [string, string]), ["蛋糕", full], ["甜點", full], ["烘焙", full], ["cake", full], ["麵包", full]];
  const out = new Map<string, Omit<Shop, "m">>();
  let ok = false;
  for (const [q, vb] of plan) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=50&bounded=1&accept-language=zh-TW&viewbox=${vb}&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) {
        ok = true;
        const list = (await res.json()) as { osm_type: string; osm_id: number; lat: string; lon: string; name: string; category: string; type: string }[];
        for (const e of list) {
          const kind = e.name ? kindOf(e) : null;
          if (kind) out.set(`${e.osm_type}${e.osm_id}`, { id: `${e.osm_type}${e.osm_id}`, name: e.name, lat: Number(e.lat), lon: Number(e.lon), kind });
        }
        onBatch([...out.values()]);
      }
    } catch {}
    await new Promise((res) => setTimeout(res, 1100));
  }
  if (!ok) throw new Error("地圖資料暫時查不到，請稍後再試");
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), list: [...out.values()] }));
  } catch {}
}

/** 蛋糕店：①有壽星優惠的甜點品牌（本站資料）②附近所有蛋糕店（開放地圖，在你的瀏覽器直接查） */
export default function CakeFinder({ sweet }: { sweet: Offer[] }) {
  const w = useWhere();
  const [point, setPoint] = useState<{ lat: number; lon: number; from: string } | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [rowsErr, setRowsErr] = useState(false);
  const [radius, setRadius] = useState(3);
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [kind, setKind] = useState<Kind | "">("");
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
    let alive = true;
    // 換中心點或範圍時重新查
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShops(null);
    setErr("");
    setSearching(true);
    bakeriesNear(cLat, cLon, radius * 1000, (list) => {
      if (alive) setShops(list.map((s) => ({ ...s, m: distance({ lat: cLat, lon: cLon }, s) })).filter((s) => s.m <= radius * 1000).sort((a, b) => a.m - b.m));
    })
      .catch((e: Error) => alive && setErr(e.message))
      .finally(() => alive && setSearching(false));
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
            <button key={r} type="button" onClick={() => setRadius(r)} className={`rounded-full border px-3 py-1 transition ${radius === r ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card"}`}>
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
              <button type="button" onClick={() => setKind("")} className={`rounded-full border px-3 py-1 text-sm transition ${!kind ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card"}`}>
                全部 {shops.length}
              </button>
              {(Object.keys(KIND_LABEL) as Kind[])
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
                .filter((s) => !kind || s.kind === kind)
                .slice(0, 60)
                .map((s) => (
                  <li key={s.id} className="reveal flex items-center gap-3 rounded-3xl border border-oat-300/70 bg-card p-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-2xl">{KIND_LABEL[s.kind].emoji}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{s.name}</p>
                      <p className="text-[11px] text-mute">
                        {KIND_LABEL[s.kind].label}・<b className="text-accent">{fmtDist(s.m)}</b>
                      </p>
                      <div className="mt-1 flex gap-1.5 text-[11px]">
                        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.lat},${s.lon}`)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-oat-200 px-2 py-0.5 text-mute hover:text-accent">
                          🗺️ 地圖・電話
                        </a>
                        <Link href={`/near?lat=${s.lat}&lon=${s.lon}&from=${encodeURIComponent(s.name)}`} className="rounded-full bg-oat-200 px-2 py-0.5 text-mute hover:text-accent">
                          🍽️ 附近壽星餐廳
                        </Link>
                      </div>
                    </div>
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
          <p className="text-[11px] text-mute">蛋糕店名單來自開放地圖（© OpenStreetMap 貢獻者），不一定完整、也可能已歇業；有沒有壽星優惠請向店家確認。</p>
        </section>
      )}
    </div>
  );
}
