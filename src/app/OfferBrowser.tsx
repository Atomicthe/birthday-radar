"use client";

import { useMemo, useState } from "react";
import { CATEGORIES, TAGS, type Category, type Offer, type Tag } from "@/lib/offers";
import OfferCard from "./OfferCard";

type Props = { offers: Offer[]; party?: boolean };

const chip = (on: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-white" : "border-oat-300 bg-white/60 text-ink hover:bg-oat-200"}`;

export function matchesParty(o: Offer, people: number, budget: number, room: "any" | "need") {
  const p = o.party ?? {};
  if (people && p.minPeople && p.minPeople > people) return false;
  if (people && p.maxPeople && p.maxPeople < people) return false;
  if (budget && p.minSpend && p.minSpend > budget) return false;
  if (room === "need" && p.room !== "yes" && p.room !== "some") return false;
  return true;
}

export default function OfferBrowser({ offers: OFFERS, party = false }: Props) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Category | "">("");
  const [tag, setTag] = useState<Tag | "">("");
  const [period, setPeriod] = useState<"" | "day" | "month">("");
  const [noAdvance, setNoAdvance] = useState(false);
  const [people, setPeople] = useState(party ? 6 : 0);
  const [budget, setBudget] = useState(0); // 0 = 不限
  const [room, setRoom] = useState<"any" | "need">("any");

  const cats = useMemo(() => [...new Set(OFFERS.map((o) => o.category))], [OFFERS]);
  const list = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return OFFERS.filter((o) => {
      if (kw && !`${o.brand} ${o.group ?? ""}`.toLowerCase().includes(kw)) return false;
      if (cat && o.category !== cat) return false;
      if (tag && !o.tags.includes(tag)) return false;
      if (period && !o.perks.some((p) => p.period === period)) return false;
      if (noAdvance && o.advance?.some((a) => a.kind !== "daysBefore")) return false;
      return matchesParty(o, people, budget, room);
    });
  }, [OFFERS, q, cat, tag, period, noAdvance, people, budget, room]);

  const roomKnown = OFFERS.filter((o) => o.party?.room).length;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-oat-300/70 bg-white/50 p-4">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜尋品牌，例如：原燒、饗食天堂"
          className="w-full rounded-xl border border-oat-300 bg-white px-3 py-2 text-sm outline-none focus:border-accent"
        />

        {party && (
          <div className="grid gap-3 rounded-xl bg-accent-50/60 p-3 sm:grid-cols-3">
            <label className="text-sm">
              <span className="mb-1 block text-xs text-mute">幾個人</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPeople((n) => Math.max(1, n - 1))} className="h-8 w-8 rounded-full bg-white">－</button>
                <span className="w-10 text-center text-lg font-bold">{people}</span>
                <button type="button" onClick={() => setPeople((n) => Math.min(40, n + 1))} className="h-8 w-8 rounded-full bg-white">＋</button>
              </div>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-mute">壽星優惠低消不超過</span>
              <select value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="w-full rounded-lg border border-oat-300 bg-white px-2 py-1.5">
                <option value={0}>不限</option>
                <option value={500}>$500</option>
                <option value={1000}>$1,000</option>
                <option value={2000}>$2,000</option>
                <option value={3000}>$3,000</option>
              </select>
            </label>
            <div className="text-sm">
              <span className="mb-1 block text-xs text-mute">包廂</span>
              <div className="flex gap-2">
                <button type="button" className={chip(room === "any")} onClick={() => setRoom("any")}>不需要</button>
                <button type="button" className={chip(room === "need")} onClick={() => setRoom("need")}>要包廂</button>
              </div>
            </div>
            {room === "need" && roomKnown === 0 && (
              <p className="text-xs text-amber-800 sm:col-span-3">包廂資料還在蒐集中（常依分店不同），目前還沒有確認過的餐廳。訂位前請直接打電話問分店。</p>
            )}
          </div>
        )}

        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          <button type="button" className={chip(!cat)} onClick={() => setCat("")}>全部類別</button>
          {cats.map((c) => (
            <button type="button" key={c} className={chip(cat === c)} onClick={() => setCat(cat === c ? "" : c)}>
              {CATEGORIES[c].emoji} {CATEGORIES[c].label}
            </button>
          ))}
        </div>
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          {(Object.keys(TAGS) as Tag[]).map((t) => (
            <button type="button" key={t} className={chip(tag === t)} onClick={() => setTag(tag === t ? "" : t)}>
              {TAGS[t].emoji} {TAGS[t].label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(period === "day")} onClick={() => setPeriod(period === "day" ? "" : "day")}>生日當天</button>
          <button type="button" className={chip(period === "month")} onClick={() => setPeriod(period === "month" ? "" : "month")}>整個生日月</button>
          <button type="button" className={chip(noAdvance)} onClick={() => setNoAdvance(!noAdvance)}>不用先加入會員</button>
        </div>
      </div>

      <p className="text-sm text-mute">共 {list.length} 個品牌</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((o) => (
          <OfferCard key={o.slug} o={o} />
        ))}
      </div>
      {!list.length && <p className="py-10 text-center text-mute">沒有符合的優惠，試著放寬條件。</p>}
    </div>
  );
}
