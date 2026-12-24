import Link from "next/link";
import type { Deal } from "@/lib/deals";
import BrandDeals from "./BrandDeals";
import { DealSources } from "./DealLine";
import CardPlaces from "./CardPlaces";
import PickButton from "./PickButton";
import ReportBox from "./ReportBox";
import ShareCard from "./ShareCard";
import EndsNote from "./EndsNote";
import MemberRow from "./MemberRow";
import { offerCardSpec } from "@/lib/share";
import { agoLabel, birthMonths, CATEGORIES, CLAIM_WAYS, claimWays, costOf, COST_LABEL, daysAgo, DIET_LABEL, ended, periodLabel, reqOf, trustOf, type Offer } from "@/lib/offers";

export function mapsUrl(o: Offer, where = "") {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.brand.split("／")[0]} ${where}`.trim())}`;
}

const ROOM_LABEL = { yes: "有包廂", some: "部分分店有包廂", no: "無包廂" } as const;

export function PartyChips({ o }: { o: Offer }) {
  const p = o.party ?? {};
  const chips: { t: string; known: boolean }[] = [];
  if (p.minSpend) chips.push({ t: `低消 $${p.minSpend.toLocaleString()}`, known: true });
  if (p.minPeople) chips.push({ t: `${p.minPeople} 人以上`, known: true });
  if (p.maxPeople) chips.push({ t: `上限 ${p.maxPeople} 人`, known: true });
  if (p.serviceFee) chips.push({ t: `服務費 ${p.serviceFee}%`, known: true });
  // 包廂沒查到就不顯示（目前多數品牌查不到，顯示「未確認」只是雜訊）
  if (p.room) chips.push({ t: ROOM_LABEL[p.room], known: true });
  if (p.roomPeople) chips.push({ t: `包廂 ${p.roomPeople}`, known: true });
  if (p.roomMinSpend) chips.push({ t: `包廂低消 ${p.roomMinSpend}`, known: true });
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <span key={c.t} className={`rounded-lg px-2 py-0.5 text-[11px] font-medium ${c.known ? "bg-leaf/12 text-leaf" : "bg-oat-200 text-mute"}`}>
          {c.t}
        </span>
      ))}
    </div>
  );
}

/** 門檻：只標「確定不用」的（零門檻三個都不用時合成一個） */
export function ReqChips({ o }: { o: Offer }) {
  const r = reqOf(o);
  if (!r) return null;
  const no = [!r.spend && "免消費", !r.member && "免會員", !r.booking && "免預約"].filter((x): x is string => Boolean(x));
  const tier = r.tier ? <span className="rounded-lg bg-warn-bg px-2 py-0.5 text-[11px] font-medium text-warn" title="要達到特定會員等級（例如金卡、VIP）才有，新加入的會員可能拿不到">🏅 限會員等級</span> : null;
  if (!no.length) return tier;
  const cls = "rounded-lg bg-sky/12 px-2 py-0.5 text-[11px] font-medium text-sky";
  if (no.length === 3) return <span className={cls}>🙌 零門檻</span>;
  return (
    <>
      {no.map((t) => (
        <span key={t} className={cls}>{t}</span>
      ))}
      {tier}
    </>
  );
}

export function VerifyBadge({ o }: { o: Offer }) {
  const t = trustOf(o);
  const tip = `最近一次有來源提到：${o.lastSeen}，共 ${o.sources.length} 個來源`;
  const cls = "shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-medium";
  if (t === "official") return <span className={`${cls} bg-leaf/15 text-leaf`}>✓ 官方查證</span>;
  if (t === "multi") return <span className={`${cls} bg-sky/12 text-sky`} title={tip}>{o.sources.length} 個來源</span>;
  if (t === "stale") return <span className={`${cls} bg-oat-200 text-mute`} title={tip}>{ended(o) ? "活動已結束" : "可能已過期"}</span>;
  return <span className={`${cls} bg-warn-bg text-warn`} title={tip}>待查證</span>;
}

/** 需消費／折扣（免消費已經由 ReqChips 標了） */
function CostChip({ o }: { o: Offer }) {
  const c = costOf(o);
  if (!c || c === "free") return null;
  return <span className="rounded-lg bg-oat-200 px-2 py-0.5 text-[11px] font-medium text-mute">{COST_LABEL[c]}</span>;
}

/** 怎麼領（從條件文字判斷） */
function ClaimWays({ o }: { o: Offer }) {
  const ways = claimWays(o);
  if (!ways.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-semibold text-mute">怎麼領</span>
      {ways.map((w) => (
        <span key={w} className="rounded-lg border border-oat-300 px-2 py-0.5 text-[11px]">{CLAIM_WAYS[w].label}</span>
      ))}
    </div>
  );
}

/** 資料新不新：官網最後確認日，或最近一次有來源提到的日期 */
function Freshness({ o }: { o: Offer }) {
  const d = o.verifiedAt ?? o.lastSeen;
  if (!d) return null;
  const n = daysAgo(d);
  return (
    // 頁面每天重新產生，打開時「幾天前」可能跟產生時差一天：只有這行允許不同
    <p suppressHydrationWarning className={`text-xs ${n > 180 ? "text-warn" : "text-mute"}`}>
      {o.verifiedAt ? "🔎 官網最後確認" : "🗞️ 最近一次有來源提到"}：{d}（{agoLabel(n)}）{n > 180 ? "・資料比較舊，出發前請先確認" : ""}
    </p>
  );
}

const ADV = (a: NonNullable<Offer["advance"]>[number]) =>
  a.kind === "beforeMonth" ? "生日月前" : a.kind === "prevMonthDay" ? `前一個月 ${a.day} 日前` : `${a.days} 天前`;

/** 優惠卡片：點卡片任何地方，直接在卡片內往下展開完整條件 */
export default function OfferCard({ o, branchCount, near, noBirthday = false, deals, day = "" }: { o: Offer; branchCount?: number; near?: string; /** 聚餐沒有壽星：以聚餐資訊和一般優惠為主 */ noBirthday?: boolean; deals?: Deal[]; day?: string }) {
  const cat = CATEGORIES[o.category] ?? CATEGORIES.restaurant;
  return (
    <details className="expand reveal group w-full min-w-0 rounded-3xl border border-oat-300/70 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur transition hover:border-accent/40 hover:shadow-md open:border-accent/40 open:shadow-md">
      <summary className="flex flex-col gap-3 p-4 sm:p-5">
        <header className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-oat-200 text-xl">{cat.emoji}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-bold leading-snug sm:text-base">{o.brand}</h3>
              <VerifyBadge o={o} />
            </div>
            {birthMonths(o).length > 0 && <p className="mt-0.5 text-xs font-medium text-warn">📅 只限 {birthMonths(o).join("、")} 月壽星</p>}
            <p className="mt-0.5 truncate text-xs text-mute">
              {cat.label}
              {o.group ? `・${o.group}` : ""}
              {near ? `・${near}` : branchCount ? `・${branchCount} 間分店` : ""}
            </p>
          </div>
        </header>

        {noBirthday ? (
          <>
            <PartyChips o={o} />
            {deals?.length ? <BrandDeals deals={deals} day={day} title="現在的優惠（不用生日）" link={false} /> : null}
          </>
        ) : (
        <ul className="space-y-1.5">
          {o.perks.map((p, i) => (
            <li key={i} className="flex gap-2 text-sm leading-relaxed">
              <span className="mt-0.5 h-fit shrink-0 rounded-md bg-accent-50 px-1.5 py-0.5 text-[11px] font-semibold text-accent">{periodLabel(p)}</span>
              <span>{p.text}</span>
            </li>
          ))}
        </ul>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {o.diet && o.diet !== "normal" && <span className="rounded-lg bg-leaf/12 px-2 py-0.5 text-[11px] font-medium text-leaf">{DIET_LABEL[o.diet]}</span>}
          {!noBirthday && <ReqChips o={o} />}
          {!noBirthday && <CostChip o={o} />}
          {!noBirthday && <PartyChips o={o} />}
        </div>

        <div className="flex items-center justify-between text-xs font-medium text-mute">
          <span>{o.advance?.length ? "⏰ 要先準備・" : ""}點卡片看完整條件</span>
          <span className="chev transition-transform duration-300">▾</span>
        </div>
      </summary>
        <div className="space-y-3 border-t border-oat-300/60 px-4 pb-4 pt-3 text-sm sm:px-5">
          <CardPlaces slug={o.slug} brand={o.brand} sweet={o.category === "dessert" || o.category === "bakery"} meal={cat.group === "food"} />
          {noBirthday && deals?.length ? <DealSources deals={deals} /> : null}
          {noBirthday && (
            <div className="rounded-2xl bg-oat-200/70 p-3">
              <p className="mb-1 text-xs font-semibold text-mute">🎂 壽星優惠（這次沒有壽星，不適用）</p>
              <ul className="space-y-0.5 text-mute">
                {o.perks.map((p, i) => (
                  <li key={i}>
                    {periodLabel(p)}：{p.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {o.conditions.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-mute">領取條件</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {o.conditions.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          {!noBirthday && <ClaimWays o={o} />}
          {!noBirthday && reqOf(o)?.member && <MemberRow slug={o.slug} brand={o.brand} join={o.join} tier={reqOf(o)?.tier} />}
          {o.advance?.length ? (
            <div className="rounded-2xl bg-accent-50 p-3">
              <p className="mb-1 text-xs font-semibold text-accent">⏰ 要先做</p>
              <ul className="space-y-0.5">
                {o.advance.map((a) => (
                  <li key={a.what}>
                    {a.what}
                    <span className="text-mute">（{ADV(a)}）</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {o.details?.length ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {o.details.map((d) => (
                <div key={d.k + d.v} className="contents">
                  <dt className="text-xs text-mute">{d.k}</dt>
                  <dd>{d.v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {o.party?.roomSrc && (
            <p className="text-[11px] text-mute">
              包廂資訊出處：
              <a href={o.party.roomSrc} target="_blank" rel="noopener noreferrer" className="underline">
                {new URL(o.party.roomSrc).hostname.replace(/^www\./, "")}
              </a>
              （常依分店不同，訂位前請向分店確認）
            </p>
          )}
          {o.tips?.length ? (
            <div className="rounded-2xl border border-dashed border-oat-300 p-3">
              <p className="mb-1 text-xs font-semibold text-mute">📱 網友回報（未查證）</p>
              <ul className="space-y-0.5 text-sm">
                {o.tips.map((t) => (
                  <li key={t.at + t.text}>{t.text}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {o.doubtAt && <p className="text-xs text-warn">⚠️ 有網友回報可能已經沒有了，正在重新查證，去之前請先向店家確認。</p>}
          {o.validUntil && (
            <p className="text-xs text-mute">
              活動到 {o.validUntil}
              {ended(o) ? "，已經結束；新的一檔公布後會自動更新" : <EndsNote until={o.validUntil} />}
            </p>
          )}
          <Freshness o={o} />
          <p className="text-xs text-mute">
            來源：
            {o.sources.slice(0, 2).map((s, i) => (
              <span key={s.url}>
                {i > 0 && "、"}
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">
                  {s.type === "official" ? "官網" : s.site?.replace(/^www\./, "") ?? "媒體"}（{s.undated ? "日期不明" : s.date}）
                </a>
              </span>
            ))}
            {o.sources.length > 2 && ` 等 ${o.sources.length} 個`}
          </p>
          {!noBirthday && <ReportBox slug={o.slug} brand={o.brand} />}
          <div className="flex flex-wrap gap-2 pt-1 text-xs">
            {!noBirthday && <PickButton slug={o.slug} />}
            {!noBirthday && <ShareCard spec={offerCardSpec(o)} />}
            <Link href={`/brand/${o.slug}`} className="rounded-full bg-ink px-3 py-1.5 font-medium text-oat">品牌頁・分店</Link>
            <a href={mapsUrl(o)} target="_blank" rel="noopener noreferrer" className="rounded-full border border-oat-300 px-3 py-1.5">📍 Google 地圖</a>
            {o.website && (
              <a href={o.website} target="_blank" rel="noopener noreferrer" className="rounded-full border border-oat-300 px-3 py-1.5">官網 ↗</a>
            )}
          </div>
        </div>
    </details>
  );
}
