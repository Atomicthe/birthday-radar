"use client";

import { agoLabel, daysAgo, ended, srcCount, trustOf, type Offer } from "@/lib/offers";
import { noonOf, useToday } from "@/lib/use-day";
import EndsNote from "./EndsNote";

/**
 * 優惠卡片上跟「今天」有關的字：可信度、幾天前確認、結束了沒。
 * 頁面可能是昨天甚至更早產生的，這幾個字要照讀者現在的日期算，不能停在產生那天。
 */
type Dated = Pick<Offer, "lastSeen" | "sources" | "srcN" | "verifiedAt" | "validUntil" | "expired">;

export function VerifyBadge({ o }: { o: Dated }) {
  const now = noonOf(useToday());
  const t = trustOf(o, now);
  const tip = `最近一次有來源提到：${o.lastSeen}，共 ${srcCount(o)} 個來源`;
  const cls = "shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-medium";
  if (t === "official") return <span className={`${cls} bg-leaf/15 text-leaf`}>✓ 官方查證</span>;
  if (t === "multi") return <span className={`${cls} bg-sky/12 text-sky`} title={tip}>{srcCount(o)} 個來源</span>;
  if (t === "stale") return <span className={`${cls} bg-oat-200 text-mute`} title={tip}>{ended(o, now) ? "活動已結束" : "可能已過期"}</span>;
  return <span className={`${cls} bg-warn-bg text-warn`} title={tip}>待查證</span>;
}

/** 資料新不新：官網最後確認日，或最近一次有來源提到的日期 */
export function Freshness({ o }: { o: Dated }) {
  const now = noonOf(useToday());
  const d = o.verifiedAt ?? o.lastSeen;
  if (!d) return null;
  const n = daysAgo(d, now);
  return (
    <p className={`text-xs ${n > 180 ? "text-warn" : "text-mute"}`}>
      {o.verifiedAt ? "🔎 官網最後確認" : "🗞️ 最近一次有來源提到"}：{d}（{agoLabel(n)}）{n > 180 ? "・資料比較舊，出發前請先確認" : ""}
    </p>
  );
}

export function Until({ o }: { o: Dated }) {
  const now = noonOf(useToday());
  if (!o.validUntil) return null;
  return (
    <p className="text-xs text-mute">
      活動到 {o.validUntil}
      {ended(o, now) ? "，已經結束；新的一檔公布後會自動更新" : <EndsNote until={o.validUntil} />}
    </p>
  );
}
