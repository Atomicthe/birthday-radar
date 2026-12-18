import Link from "next/link";
import { CATEGORIES, PERIOD_LABEL, trustOf, type Offer } from "@/lib/offers";

export function mapsUrl(o: Offer) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.brand.split("／")[0])}`;
}

const ROOM_LABEL = { yes: "有包廂", some: "部分分店有包廂", no: "無包廂" } as const;

export function PartyChips({ o }: { o: Offer }) {
  const p = o.party ?? {};
  const chips: string[] = [];
  if (p.minSpend) chips.push(`低消 $${p.minSpend.toLocaleString()}`);
  if (p.minPeople) chips.push(`${p.minPeople} 人以上`);
  if (p.maxPeople) chips.push(`上限 ${p.maxPeople} 人`);
  if (p.serviceFee) chips.push(`服務費 ${p.serviceFee}%`);
  chips.push(p.room ? ROOM_LABEL[p.room] : "包廂未確認");
  if (p.roomPeople) chips.push(`包廂 ${p.roomPeople}`);
  if (p.roomMinSpend) chips.push(`包廂低消 ${p.roomMinSpend}`);
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <span key={c} className={`rounded-md px-2 py-0.5 text-[11px] ${c.includes("未確認") ? "bg-oat-200 text-mute" : "bg-leaf/10 text-leaf"}`}>
          {c}
        </span>
      ))}
    </div>
  );
}

export function VerifyBadge({ o }: { o: Offer }) {
  const t = trustOf(o);
  const tip = `最近一次有來源提到：${o.lastSeen}，共 ${o.sources.length} 個來源`;
  if (t === "official") return <span className="shrink-0 rounded-md bg-leaf/10 px-2 py-0.5 text-[11px] text-leaf">✓ {o.verifiedAt} 官方查證</span>;
  if (t === "multi") return <span className="shrink-0 rounded-md bg-sky-100 px-2 py-0.5 text-[11px] text-sky-800" title={tip}>{o.sources.length} 個來源・{o.lastSeen.slice(0, 7)}</span>;
  if (t === "stale") return <span className="shrink-0 rounded-md bg-zinc-200 px-2 py-0.5 text-[11px] text-zinc-600" title={tip}>可能已過期・{o.lastSeen.slice(0, 7)}</span>;
  return <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800" title={tip}>待查證・{o.lastSeen.slice(0, 7)} 媒體資料</span>;
}

export default function OfferCard({ o }: { o: Offer }) {
  const cat = CATEGORIES[o.category];
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-oat-300/70 bg-white/70 p-4 shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
      <header className="flex items-start justify-between gap-2">
        <div>
          <Link href={`/brand/${o.slug}`} className="text-base font-bold hover:text-accent">
            {o.brand}
          </Link>
          <p className="text-xs text-mute">
            {cat.emoji} {cat.label}
            {o.group ? `・${o.group}` : ""}
          </p>
        </div>
        <VerifyBadge o={o} />
      </header>
      <ul className="space-y-1.5">
        {o.perks.map((p, i) => (
          <li key={i} className="flex gap-2 text-sm">
            <span className="h-fit shrink-0 rounded-md bg-accent-50 px-1.5 py-0.5 text-[11px] font-medium text-accent">{PERIOD_LABEL[p.period]}</span>
            <span>{p.text}</span>
          </li>
        ))}
      </ul>
      <PartyChips o={o} />
      {o.advance?.length ? (
        <p className="text-xs text-mute">⏰ 要先做：{o.advance.map((a) => (a.kind === "daysBefore" ? `${a.what}（${a.days} 天前）` : a.what)).join("、")}</p>
      ) : null}
      <footer className="mt-auto flex gap-2 pt-1 text-xs">
        <Link href={`/brand/${o.slug}`} className="rounded-full bg-oat-200 px-3 py-1.5 hover:bg-oat-300">完整條件</Link>
        <a href={mapsUrl(o)} target="_blank" rel="noopener noreferrer" className="rounded-full bg-oat-200 px-3 py-1.5 hover:bg-oat-300">
          📍 地圖找分店
        </a>
      </footer>
    </article>
  );
}
