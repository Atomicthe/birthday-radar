"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CakeData } from "@/lib/cakes";
import { bakeriesNear, loadCakes, mergeShops, type Shop } from "@/lib/cake-shops";
import { useWhere } from "@/lib/prefs";
import { askPos, loadRows, nearest, type Row } from "@/lib/where";
import { ShopCard } from "./CakeShop";

const FIRST = 5;
const NEAR = 1500;
const FAR = 3000;
const short = (brand: string) => brand.split("／")[0];

/**
 * 餐廳卡片裡的「找附近蛋糕」：在卡片內展開，不跳頁。
 * 以餐廳的分店為中心（有定位就用最近的分店，沒有就選縣市和分店），點開才查地圖；關掉就停。
 */
export default function NearbyCakes({ slug, brand, rows: given, open, onOpen, at, onAt }: { slug: string; brand: string; /** 這個品牌的分店（一般優惠頁自己帶） */ rows?: Row[] | null; open: boolean; onOpen: (v: boolean) => void; at: Row | null; onAt: (r: Row | null) => void }) {
  const w = useWhere();
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState<Row[] | null>(null); // 全站分店：找本站收錄的甜點店用
  const [cakes, setCakes] = useState<CakeData | null>(null);
  const [city, setCity] = useState("");
  const [pick, setPick] = useState(false); // 有定位時，改選別間分店
  const [msg, setMsg] = useState("");
  const [found, setFound] = useState<{ key: string; list: Shop[]; done: boolean; err: string }>({ key: "", list: [], done: false, err: "" });
  const [far, setFar] = useState(false);
  const [more, setMore] = useState(false);
  const [priced, setPriced] = useState(false); // 只看有口味和價格的

  useEffect(() => {
    if (!open) return;
    loadRows().then(setAll).catch(() => setAll([])); // 載不到就只用地圖上的店
    loadCakes().then(setCakes).catch(() => {});
  }, [open]);

  const rows = given === undefined ? all : given;
  const mine = useMemo(() => (rows ?? []).filter((r) => r[0] === slug && r[4] != null && r[5] != null), [rows, slug]);
  const close = useMemo(() => (w.pos ? nearest(mine, slug, w.pos).map((x) => x.row) : []), [mine, slug, w.pos]);
  const cities = useMemo(() => [...new Set(mine.map((r) => r[2]))], [mine]);
  const inCity = city || (w.area && cities.includes(w.area.city) ? w.area.city : cities.length === 1 ? cities[0] : "");
  const row = at ?? close[0] ?? (mine.length === 1 ? mine[0] : null);
  // 這個品牌沒有分店座標：改用使用者的位置
  const center = row ? { lat: row[4]!, lon: row[5]!, label: `${short(brand)} ${row[1]}` } : rows && !mine.length && w.pos ? { lat: w.pos.lat, lon: w.pos.lon, label: "你的位置" } : null;
  const lat = center?.lat;
  const lon = center?.lon;
  const r = far ? FAR : NEAR;
  const key = `${lat},${lon},${r}`;

  useEffect(() => {
    if (!open || lat == null || lon == null) return;
    const stop = new AbortController();
    const set = (x: { list?: Shop[]; done?: boolean; err?: string }) => !stop.signal.aborted && setFound((o) => ({ ...(o.key === key ? o : { list: [], done: false, err: "" }), ...x, key }));
    bakeriesNear(lat, lon, r, (list) => set({ list }), { signal: stop.signal })
      .then(() => set({ done: true }))
      .catch((e: Error) => set({ done: true, err: e.message }));
    return () => stop.abort();
  }, [open, lat, lon, r, key]);

  const now = found.key === key ? found : { key, list: [], done: false, err: "" };
  const shops = useMemo(() => {
    if (lat == null || lon == null) return [];
    const l = mergeShops({ lat, lon }, r, now.list, all, cakes).filter((s) => s.kind !== "sweet");
    // 賣蛋糕的在前，麵包店不一定有生日蛋糕，排後面
    return [...l.filter((s) => s.kind === "cake"), ...l.filter((s) => s.kind === "bread")];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lon, r, found, all, cakes]);

  const known = useMemo(() => shops.filter((s) => cakes?.brands.some((b) => b.key === s.brand)), [shops, cakes]);
  const list = priced && known.length ? known : shops;

  const choose = (x: Row | null) => {
    onAt(x);
    setMore(false);
    setFar(false);
  };
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs transition ${on ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card hover:border-accent"}`;
  const sel = "min-w-0 flex-1 rounded-xl border border-oat-300 bg-card px-2 py-2 text-sm";

  return (
    <div ref={box} className={`rounded-2xl border transition ${open ? "border-transparent bg-oat-200/60" : "border-accent/40 bg-accent-50"}`}>
      <button type="button" aria-expanded={open} aria-controls={uid} onClick={() => onOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold">
        <span aria-hidden>🎂</span>
        <span className="flex-1">
          找附近蛋糕
          <span className="ml-1.5 text-xs font-normal text-mute">招牌・口味・價格</span>
        </span>
        <span aria-hidden className={`text-xs text-mute transition-transform duration-300 ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      {open && (
        <div id={uid} className="space-y-3 px-3 pb-3">
          {!rows && <p className="text-xs text-mute">載入分店中…</p>}

          {/* 哪一間分店附近 */}
          {rows && close.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="哪一間分店附近">
              {close.map((x) => (
                <button key={`${x[4]},${x[5]}`} type="button" aria-pressed={!pick && row === x} onClick={() => { setPick(false); choose(x); }} className={chip(row === x)}>
                  {x[1]}
                </button>
              ))}
              {at && !close.includes(at) && !pick && (
                <button type="button" aria-pressed onClick={() => setPick(true)} className={chip(true)}>
                  {at[1]}
                </button>
              )}
              {mine.length > close.length && (
                <button type="button" aria-expanded={pick} onClick={() => setPick(!pick)} className={chip(false)}>
                  其他分店
                </button>
              )}
            </div>
          )}
          {rows && (pick || (!close.length && mine.length > 1)) && (
            <div className="space-y-2">
              {!close.length && <p className="text-xs text-mute">要去哪一間？選好就找那附近的蛋糕店。</p>}
              <div className="flex gap-2">
                {cities.length > 1 && (
                  <select aria-label="縣市" value={inCity} onChange={(e) => { setCity(e.target.value); choose(null); }} className={sel}>
                    <option value="">選縣市</option>
                    {cities.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
                <select aria-label="分店" value={at ? String(mine.indexOf(at)) : ""} disabled={!inCity} onChange={(e) => choose(e.target.value ? mine[Number(e.target.value)] : null)} className={`${sel} disabled:opacity-50`}>
                  <option value="">選分店</option>
                  {mine.map((x, i) => x[2] === inCity && (
                    <option key={i} value={i}>
                      {x[1]}
                      {x[3] ? `（${x[3]}）` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          {rows && !w.pos && !at && (mine.length !== 1) && (
            <button type="button" onClick={() => { setMsg("定位中…"); askPos().then(() => setMsg("")).catch((e: Error) => setMsg(e.message)); }} className="w-full rounded-full border border-dashed border-oat-300 bg-card px-3 py-2 text-xs font-medium transition hover:border-accent">
              📍 {msg || (mine.length ? "用我的位置，自動選最近的分店" : "用我的位置找附近的蛋糕店")}
            </button>
          )}

          {center && (
            <>
              <p className="text-xs text-mute" role="status">
                <b className="text-ink">{center.label}</b> 附近 {r / 1000} 公里：
                {shops.length ? `${shops.length} 家` : now.done ? (now.err ? "" : "地圖上沒有蛋糕店") : ""}
                {!now.done && "　找店中…"}
              </p>
              {now.err && !shops.length && <p className="text-xs text-warn">{now.err}</p>}
              {!shops.length && !now.done && <div className="h-16 animate-pulse rounded-2xl bg-oat-200/70" />}
              {known.length > 0 && known.length < shops.length && (
                <button type="button" aria-pressed={priced} onClick={() => setPriced(!priced)} className={chip(priced)}>
                  💰 只看有招牌和價格的 {known.length} 家
                </button>
              )}
              {shops.length > 0 && (
                <ul className="space-y-2">
                  {list.slice(0, more ? 40 : FIRST).map((s) => (
                    <li key={s.id}>
                      <ShopCard s={s} data={cakes} />
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-1.5">
                {!more && list.length > FIRST && (
                  <button type="button" onClick={() => setMore(true)} className={chip(false)}>
                    再看 {Math.min(list.length, 40) - FIRST} 家
                  </button>
                )}
                {!far && now.done && (
                  <button type="button" onClick={() => setFar(true)} className={chip(false)}>
                    放大到 3 公里
                  </button>
                )}
                <a href={`https://www.google.com/maps/search/${encodeURIComponent("蛋糕店")}/@${center.lat},${center.lon},15z`} target="_blank" rel="noopener noreferrer" className={chip(false)}>
                  Google 地圖看更多 ↗
                </a>
              </div>
              <p className="text-[11px] text-mute">店家位置來自開放地圖（© OpenStreetMap 貢獻者），不一定完整；招牌和價格來自各品牌官網。</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
