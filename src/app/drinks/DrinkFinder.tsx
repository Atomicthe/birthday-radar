"use client";

import { useEffect, useMemo, useState } from "react";
import { distance } from "@/lib/geo";
import { STYLES, type Offer, type Period } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { fmtDist, loadRows, type Row } from "@/lib/where";
import OfferCard from "../OfferCard";
import WhereBar from "../WhereSheet";

const FLAVOR_EMOJI: Record<string, string> = {
  純茶: "🍵",
  奶茶: "🧋",
  鮮奶茶: "🥛",
  水果茶: "🍑",
  "果汁・冰沙": "🍹",
  咖啡: "☕",
  "黑糖・珍珠": "⚫",
  "多多・檸檬": "🍋",
  "芋頭・穀物": "🍠",
  "氣泡・特調": "🫧",
};

/** 優惠方式：從優惠文字判斷（一個品牌可以同時符合好幾種） */
const DEALS = [
  { key: "free", label: "免費一杯", emoji: "🆓", re: /免費|招待|請你喝|送(一|1)杯|贈(一|1)杯|兌換.{0,4}(杯|飲)/ },
  { key: "bogo", label: "買一送一", emoji: "2️⃣", re: /買一送一|買1送1|第二杯|第2杯|兩杯/ },
  { key: "off", label: "折扣・特價", emoji: "💸", re: /折|折扣|半價|特價|優惠價|\d+\s*元/ },
  { key: "up", label: "升級・加料", emoji: "⬆️", re: /升級|加料|大杯|免費加/ },
] as const;

const WHEN: { key: string; label: string; periods: Period[] }[] = [
  { key: "day", label: "只限生日當天", periods: ["day"] },
  { key: "window", label: "生日前後幾天", periods: ["window", "week"] },
  { key: "month", label: "整個生日月", periods: ["month"] },
];

const RADII = [1, 3, 5, 10, 0];
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-white" : "border-oat-300 bg-card hover:bg-oat-200"}`;

export default function DrinkFinder({ offers }: { offers: Offer[] }) {
  const w = useWhere();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [flavors, setFlavors] = useState<string[]>([]);
  const [deal, setDeal] = useState("");
  const [when, setWhen] = useState("");
  const [radius, setRadius] = useState(3);

  useEffect(() => {
    loadRows().then(setRows).catch(() => setRows([]));
  }, []);

  const flavorCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of offers) for (const s of o.styles ?? []) m.set(s, (m.get(s) ?? 0) + 1);
    return m;
  }, [offers]);
  const flavorList = (STYLES.drinks ?? []).filter((s) => flavorCount.get(s));

  // 每個品牌離你最近的分店
  const nearest = useMemo(() => {
    const out = new Map<string, { name: string; m: number }>();
    if (!rows) return out;
    for (const r of rows) {
      if (w.pos) {
        if (r[4] == null || r[5] == null) continue;
        const m = distance(w.pos, { lat: r[4], lon: r[5] });
        if (m < (out.get(r[0])?.m ?? Infinity)) out.set(r[0], { name: r[1], m });
      } else if (w.area && r[2] === w.area.city && (!w.area.district || r[3] === w.area.district) && !out.has(r[0])) out.set(r[0], { name: r[1], m: -1 });
    }
    return out;
  }, [rows, w.pos, w.area]);

  const hasWhere = Boolean(w.pos || w.area);
  const list = useMemo(() => {
    const d = DEALS.find((x) => x.key === deal);
    const p = WHEN.find((x) => x.key === when);
    const out = offers.filter((o) => {
      if (flavors.length && !flavors.some((f) => o.styles?.includes(f))) return false;
      if (d && !o.perks.some((k) => d.re.test(k.text))) return false;
      if (p && !o.perks.some((k) => p.periods.includes(k.period))) return false;
      if (hasWhere && rows) {
        const n = nearest.get(o.slug);
        if (!n) return false;
        if (w.pos && radius && n.m > radius * 1000) return false;
      }
      return true;
    });
    if (w.pos) out.sort((a, b) => (nearest.get(a.slug)?.m ?? Infinity) - (nearest.get(b.slug)?.m ?? Infinity));
    return out;
  }, [offers, flavors, deal, when, hasWhere, rows, nearest, w.pos, radius]);

  const toggle = (f: string) => setFlavors((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f]));
  const mapsHere = w.pos ? `https://www.google.com/maps/search/${encodeURIComponent("手搖飲")}/@${w.pos.lat},${w.pos.lon},16z` : "https://www.google.com/maps/search/" + encodeURIComponent("手搖飲");

  return (
    <div className="space-y-5">
      <WhereBar hint="設定地點，只看附近喝得到的" />

      <section className="space-y-2">
        <p className="text-xs font-semibold text-mute">想喝什麼口味？（可以複選）</p>
        {flavorList.length ? (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {flavorList.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => toggle(f)}
                className={`tilt flex flex-col items-center gap-0.5 rounded-2xl border px-1 py-2.5 text-center text-[13px] transition ${flavors.includes(f) ? "border-accent bg-accent-50 font-semibold text-accent" : "border-oat-300/70 bg-card hover:border-accent"}`}
              >
                <span className="tilt-emoji text-2xl">{FLAVOR_EMOJI[f] ?? "🥤"}</span>
                <span className="leading-tight">{f}</span>
                <span className="text-[11px] text-mute">{flavorCount.get(f)} 家</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="rounded-2xl bg-oat-200/60 p-3 text-xs text-mute">口味分類整理中，先用下面的條件找。</p>
        )}
      </section>

      <section className="space-y-2">
        <p className="text-xs font-semibold text-mute">怎麼優惠</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(!deal)} onClick={() => setDeal("")}>不限</button>
          {DEALS.map((d) => (
            <button key={d.key} type="button" className={chip(deal === d.key)} onClick={() => setDeal(deal === d.key ? "" : d.key)}>
              {d.emoji} {d.label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <p className="text-xs font-semibold text-mute">什麼時候能用</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(!when)} onClick={() => setWhen("")}>不限</button>
          {WHEN.map((x) => (
            <button key={x.key} type="button" className={chip(when === x.key)} onClick={() => setWhen(when === x.key ? "" : x.key)}>
              {x.label}
            </button>
          ))}
        </div>
      </section>

      {w.pos && (
        <section className="space-y-2">
          <p className="text-xs font-semibold text-mute">距離</p>
          <div className="flex flex-wrap gap-2">
            {RADII.map((r) => (
              <button key={r} type="button" className={chip(radius === r)} onClick={() => setRadius(r)}>
                {r ? `${r} 公里` : "不限"}
              </button>
            ))}
          </div>
        </section>
      )}

      <section id="results" className="space-y-3">
        <h2 className="font-bold">
          符合 <span className="text-accent">{list.length}</span> 家{hasWhere && !rows ? "（載入分店中…）" : ""}
        </h2>
        {list.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((o) => {
              const n = nearest.get(o.slug);
              return <OfferCard key={o.slug} o={o} near={n ? (n.m >= 0 ? `${n.name}・${fmtDist(n.m)}` : n.name) : undefined} />;
            })}
          </div>
        ) : (
          <div className="space-y-2 py-6 text-center text-sm text-mute">
            <p>沒有符合的手搖飲優惠。</p>
            {(flavors.length > 0 || deal || when) && (
              <button type="button" onClick={() => (setFlavors([]), setDeal(""), setWhen(""))} className="rounded-full bg-accent px-4 py-2 font-medium text-white">
                清除條件
              </button>
            )}
          </div>
        )}
      </section>

      <a href={mapsHere} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-3xl border border-dashed border-oat-300 p-4 text-sm transition hover:border-accent">
        <span className="text-2xl">🗺️</span>
        <span className="flex-1">
          <b>附近其他飲料店</b>
          <span className="block text-xs text-mute">沒有壽星優惠也想喝？在 Google 地圖看{w.pos ? "你附近" : ""}所有手搖飲</span>
        </span>
        <span className="text-mute">↗</span>
      </a>
      <p className="text-[11px] text-mute">口味是依各品牌主要賣的飲品整理，個別門市品項可能不同；優惠內容以店家公告為準。</p>
    </div>
  );
}
