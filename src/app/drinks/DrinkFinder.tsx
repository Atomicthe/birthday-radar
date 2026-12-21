"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { DrinkData } from "@/lib/data";
import { distance } from "@/lib/geo";
import { STYLES, type Offer } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { fmtDist } from "@/lib/where";
import WhereBar from "../WhereSheet";
import { BirthdayDrinks, chip, FLAVOR_EMOJI, RADII } from "./BirthdayDrinks";

type Mode = "deals" | "near" | "birthday";
type Deal = DrinkData["deals"][number];
type DrinkRow = [string, string, string, string, number, number];

const MODES: { key: Mode; label: string; emoji: string }[] = [
  { key: "deals", label: "本週優惠", emoji: "🔥" },
  { key: "near", label: "附近手搖", emoji: "📍" },
  { key: "birthday", label: "壽星優惠", emoji: "🎂" },
];
const KIND: Record<Deal["kind"], { label: string; emoji: string }> = {
  bogo: { label: "買一送一", emoji: "2️⃣" },
  second: { label: "第二杯優惠", emoji: "🥤" },
  off: { label: "折扣・特價", emoji: "💸" },
  free: { label: "免費", emoji: "🆓" },
  points: { label: "集點・加購", emoji: "🎟️" },
  other: { label: "其他", emoji: "✨" },
};
const CHANNEL: Record<Deal["channel"], string> = { store: "限門市", delivery: "限外送平台", app: "限 App／會員", any: "" };
const WEEK = "日一二三四五六";

/** 台灣今天的日期與星期 */
function taipeiToday() {
  const d = new Date(Date.now() + 8 * 3600_000);
  return { day: d.toISOString().slice(0, 10), dow: d.getUTCDay() };
}
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

let rowsPromise: Promise<DrinkRow[]> | null = null;
function loadDrinkRows() {
  rowsPromise ??= fetch("/api/drink-branches")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("分店資料載入失敗"))))
    .then((j) => j.rows as DrinkRow[])
    .catch((e) => {
      rowsPromise = null;
      throw e;
    });
  return rowsPromise;
}

/** 每個品牌離你最近的分店（有定位用距離；只選縣市就看那個縣市有沒有） */
function useNearest() {
  const w = useWhere();
  const [rows, setRows] = useState<DrinkRow[] | null>(null);
  useEffect(() => {
    loadDrinkRows().then(setRows).catch(() => setRows([]));
  }, []);
  const nearest = useMemo(() => {
    const out = new Map<string, { name: string; m: number; lat: number; lon: number }>();
    if (!rows) return out;
    for (const r of rows) {
      if (w.pos) {
        const m = distance(w.pos, { lat: r[4], lon: r[5] });
        if (m < (out.get(r[0])?.m ?? Infinity)) out.set(r[0], { name: r[1], m, lat: r[4], lon: r[5] });
      } else if (w.area && r[2] === w.area.city && (!w.area.district || r[3] === w.area.district) && !out.has(r[0])) out.set(r[0], { name: r[1], m: -1, lat: r[4], lon: r[5] });
    }
    return out;
  }, [rows, w.pos, w.area]);
  return { w, rows, nearest, hasWhere: Boolean(w.pos || w.area) };
}

function Flavors({ brands, value, onChange }: { brands: DrinkData["brands"]; value: string[]; onChange: (v: string[]) => void }) {
  const count = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of brands) for (const s of b.styles ?? []) m.set(s, (m.get(s) ?? 0) + 1);
    return m;
  }, [brands]);
  const list = (STYLES.drinks ?? []).filter((s) => count.get(s));
  if (!list.length) return null;
  return (
    <section className="space-y-2">
      <p className="text-xs font-semibold text-mute">口味（可以複選）</p>
      <div className="flex flex-wrap gap-2">
        {list.map((f) => (
          <button key={f} type="button" onClick={() => onChange(value.includes(f) ? value.filter((x) => x !== f) : [...value, f])} className={chip(value.includes(f))}>
            {FLAVOR_EMOJI[f] ?? "🥤"} {f}
          </button>
        ))}
      </div>
    </section>
  );
}

function Radius({ value, onChange }: { value: number; onChange: (r: number) => void }) {
  return (
    <section className="space-y-2">
      <p className="text-xs font-semibold text-mute">距離</p>
      <div className="flex flex-wrap gap-2">
        {RADII.map((r) => (
          <button key={r} type="button" className={chip(value === r)} onClick={() => onChange(r)}>
            {r ? `${r} 公里` : "不限"}
          </button>
        ))}
      </div>
    </section>
  );
}

/** 🔥 本週優惠：所有手搖優惠（不限壽星） */
function DealsView({ data }: { data: DrinkData }) {
  const { w, rows, nearest, hasWhere } = useNearest();
  const [kind, setKind] = useState<Deal["kind"] | "">("");
  const [todayOnly, setTodayOnly] = useState(true);
  const [channel, setChannel] = useState<Deal["channel"] | "">("");
  const [flavors, setFlavors] = useState<string[]>([]);
  const [radius, setRadius] = useState(0);
  const [{ day, dow }] = useState(taipeiToday);
  const brand = useMemo(() => new Map(data.brands.map((b) => [b.key, b])), [data.brands]);

  const usable = (d: Deal) => (!d.from || d.from <= day) && (!d.until || d.until >= day) && (!d.days?.length || d.days.includes(dow));
  const list = useMemo(() => {
    const out = data.deals.filter((d) => {
      if (kind && d.kind !== kind) return false;
      if (todayOnly && !usable(d)) return false;
      if (channel && d.channel !== channel && d.channel !== "any") return false;
      if (flavors.length && !flavors.some((f) => brand.get(d.key)?.styles?.includes(f))) return false;
      if (hasWhere && rows && w.pos && radius) {
        const n = nearest.get(d.key);
        if (!n || n.m > radius * 1000) return false;
      }
      if (hasWhere && rows && !w.pos && !nearest.has(d.key)) return false;
      return true;
    });
    const dist = (d: Deal) => nearest.get(d.key)?.m ?? Infinity;
    return out.sort((a, b) => Number(usable(b)) - Number(usable(a)) || dist(a) - dist(b) || (a.until ?? "9").localeCompare(b.until ?? "9"));
    // usable 只依賴 day、dow
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.deals, kind, todayOnly, channel, flavors, brand, hasWhere, rows, w.pos, radius, nearest, day, dow]);

  const kinds = (Object.keys(KIND) as Deal["kind"][]).filter((k) => data.deals.some((d) => d.kind === k));

  if (!data.deals.length) return <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">手搖優惠整理中：agent 每小時會讀新的「手搖飲優惠」文章，第一批大約一天內出現。</p>;

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <p className="text-xs font-semibold text-mute">優惠方式</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(!kind)} onClick={() => setKind("")}>不限</button>
          {kinds.map((k) => (
            <button key={k} type="button" className={chip(kind === k)} onClick={() => setKind(kind === k ? "" : k)}>
              {KIND[k].emoji} {KIND[k].label}
            </button>
          ))}
        </div>
      </section>
      <section className="space-y-2">
        <p className="text-xs font-semibold text-mute">什麼時候・在哪裡用</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(todayOnly)} onClick={() => setTodayOnly(!todayOnly)}>
            ✅ 今天（星期{WEEK[dow]}）能用
          </button>
          {(["store", "delivery", "app"] as const).map((c) => (
            <button key={c} type="button" className={chip(channel === c)} onClick={() => setChannel(channel === c ? "" : c)}>
              {c === "store" ? "🏪 門市" : c === "delivery" ? "🛵 外送" : "📱 App"}
            </button>
          ))}
        </div>
      </section>
      <Flavors brands={data.brands} value={flavors} onChange={setFlavors} />
      {w.pos && <Radius value={radius} onChange={setRadius} />}

      <section id="results" className="space-y-3">
        <h2 className="font-bold">
          <span className="text-accent">{list.length}</span> 則優惠{hasWhere && !rows ? "（載入分店中…）" : ""}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((d) => {
            const n = nearest.get(d.key);
            const b = brand.get(d.key);
            const ok = usable(d);
            return (
              <article key={d.id} className={`reveal space-y-2 rounded-3xl border bg-card p-4 ${ok ? "border-oat-300/70" : "border-dashed border-oat-300 opacity-70"}`}>
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-2xl">{KIND[d.kind].emoji}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{d.brand}</p>
                    <p className="text-sm leading-snug">{d.text}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className={`rounded-lg px-2 py-0.5 font-medium ${ok ? "bg-leaf/12 text-leaf" : "bg-oat-200 text-mute"}`}>
                    {d.from && d.from > day ? `${md(d.from)} 開始` : ok ? "今天能用" : "今天不適用"}
                    {d.until ? `・到 ${md(d.until)}` : ""}
                  </span>
                  {d.days?.length ? <span className="rounded-lg bg-oat-200 px-2 py-0.5 text-mute">限星期{d.days.map((x) => WEEK[x]).join("、")}</span> : null}
                  {CHANNEL[d.channel] && <span className="rounded-lg bg-oat-200 px-2 py-0.5 text-mute">{CHANNEL[d.channel]}</span>}
                  {n && <span className="rounded-lg bg-accent-50 px-2 py-0.5 font-medium text-accent">📍 {n.m >= 0 ? `${n.name}・${fmtDist(n.m)}` : n.name}</span>}
                  {b?.slug && (
                    <Link href={`/brand/${b.slug}`} className="rounded-lg bg-accent-50 px-2 py-0.5 text-accent">
                      🎂 也有壽星優惠
                    </Link>
                  )}
                </div>
                {d.conditions && <p className="text-xs text-mute">條件：{d.conditions}</p>}
                <p className="text-[11px] text-mute">
                  來源：
                  <a href={d.src.url} target="_blank" rel="noopener noreferrer" className="underline">
                    {d.src.site.replace(/^www\./, "")}
                  </a>
                  （{d.src.date}）
                </p>
              </article>
            );
          })}
        </div>
        {!list.length && (
          <div className="space-y-2 py-6 text-center text-sm text-mute">
            <p>沒有符合的優惠。</p>
            <button type="button" onClick={() => (setKind(""), setChannel(""), setFlavors([]), setTodayOnly(false), setRadius(0))} className="rounded-full bg-accent px-4 py-2 font-medium text-white">
              清除條件
            </button>
          </div>
        )}
      </section>
      <p className="text-[11px] text-mute">優惠整理自媒體報導，活動常提早結束或部分門市不參加，出發前請以品牌公告為準。</p>
    </div>
  );
}

/** 📍 附近手搖：附近有哪些手搖品牌（不管有沒有優惠） */
function NearView({ data }: { data: DrinkData }) {
  const { w, rows, nearest, hasWhere } = useNearest();
  const [flavors, setFlavors] = useState<string[]>([]);
  const [radius, setRadius] = useState(1);
  const [onlyDeal, setOnlyDeal] = useState(false);
  const [{ day }] = useState(taipeiToday);
  const dealCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of data.deals) if (!d.until || d.until >= day) m.set(d.key, (m.get(d.key) ?? 0) + 1);
    return m;
  }, [data.deals, day]);

  const list = useMemo(
    () =>
      data.brands
        .map((b) => ({ b, n: nearest.get(b.key) }))
        .filter(({ b, n }) => n && (!w.pos || !radius || n.m <= radius * 1000) && (!flavors.length || flavors.some((f) => b.styles?.includes(f))) && (!onlyDeal || dealCount.get(b.key) || b.slug))
        .sort((a, b) => (a.n!.m ?? 0) - (b.n!.m ?? 0) || (b.b.count ?? 0) - (a.b.count ?? 0)),
    [data.brands, nearest, w.pos, radius, flavors, onlyDeal, dealCount],
  );

  if (!hasWhere) return <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">先在上面設定地點（打開定位或選縣市），就會列出附近的手搖品牌。</p>;

  return (
    <div className="space-y-5">
      <Flavors brands={data.brands} value={flavors} onChange={setFlavors} />
      {w.pos && <Radius value={radius} onChange={setRadius} />}
      <button type="button" className={chip(onlyDeal)} onClick={() => setOnlyDeal(!onlyDeal)}>
        🔥 只看有優惠的（本週優惠或壽星優惠）
      </button>
      <section className="space-y-3">
        <h2 className="font-bold">
          附近 <span className="text-accent">{list.length}</span> 個手搖品牌{!rows ? "（載入中…）" : ""}
        </h2>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {list.map(({ b, n }) => (
            <li key={b.key} className="reveal flex items-center gap-3 rounded-3xl border border-oat-300/70 bg-card p-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-2xl">{FLAVOR_EMOJI[b.styles?.[0] ?? ""] ?? "🧋"}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                  {b.name}
                  {n!.m >= 0 && <span className="ml-1.5 text-sm font-bold text-accent">{fmtDist(n!.m)}</span>}
                </p>
                <p className="truncate text-[11px] text-mute">
                  {n!.name}
                  {b.styles?.length ? `・${b.styles.join("、")}` : ""}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                  {dealCount.get(b.key) ? <span className="rounded-full bg-accent-50 px-2 py-0.5 text-accent">🔥 {dealCount.get(b.key)} 則優惠</span> : null}
                  {b.slug && (
                    <Link href={`/brand/${b.slug}`} className="rounded-full bg-accent-50 px-2 py-0.5 text-accent">
                      🎂 壽星優惠
                    </Link>
                  )}
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name} ${n!.name} ${n!.lat},${n!.lon}`)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-oat-200 px-2 py-0.5 text-mute hover:text-accent">
                    🗺️ 地圖・營業時間
                  </a>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {rows && !list.length && <p className="text-sm text-mute">這附近還沒有收錄到手搖品牌的分店，試試放大範圍。</p>}
      </section>
      <p className="text-[11px] text-mute">分店位置：品牌官網與 © OpenStreetMap 貢獻者，可能不完整或已歇業。</p>
    </div>
  );
}

export default function DrinkFinder({ offers, data }: { offers: Offer[]; data: DrinkData }) {
  const [mode, setMode] = useState<Mode>("deals");
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("mode");
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (m === "near" || m === "birthday" || m === "deals") setMode(m);
  }, []);
  const pick = (m: Mode) => {
    setMode(m);
    const u = new URL(window.location.href);
    u.searchParams.set("mode", m);
    window.history.replaceState(null, "", u);
  };
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-oat-200/70 p-1" role="tablist">
        {MODES.map((m) => (
          <button key={m.key} type="button" role="tab" aria-selected={mode === m.key} onClick={() => pick(m.key)} className={`rounded-xl py-2 text-sm font-semibold transition ${mode === m.key ? "bg-card text-accent shadow-sm" : "text-mute"}`}>
            {m.emoji} {m.label}
          </button>
        ))}
      </div>
      <WhereBar hint="設定地點，只看附近喝得到的" />
      {mode === "deals" && <DealsView data={data} />}
      {mode === "near" && <NearView data={data} />}
      {mode === "birthday" && <BirthdayDrinks offers={offers} />}
    </div>
  );
}
