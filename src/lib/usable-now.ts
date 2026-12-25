import type { Birthday } from "./birthday";
import { birthMonths, isFood, needsJoin, scoreOf, type Offer, type Perk } from "./offers";
import { rangeOf } from "./plan";

/** 今天就能用的壽星優惠：perk＝能用的那一則（有好幾則時選最快到期的），end＝最後一天 */
export type NowItem = { o: Offer; perk: Perk; end: Date };

const day0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** 那一年的生日；2/29 在平年用 2/28 */
const birthdayIn = (b: Birthday, y: number) => new Date(y, b.m - 1, Math.min(b.d, new Date(y, b.m, 0).getDate()));

/** 生日月還沒過完：回傳月底那天和生日過了沒 */
export function birthMonthNow(b: Birthday, today = new Date()): { end: Date; passed: boolean } | null {
  const t = day0(today);
  return t.getMonth() === b.m - 1 ? { end: new Date(t.getFullYear(), b.m, 0), passed: birthdayIn(b, t.getFullYear()) < t } : null;
}

/**
 * direct＝不用先當會員（或你已經是）；join＝要先加入會員。
 * 期間沒寫清楚的不列（不確定今天能不能用）；生日前後幾天的優惠會跨年，所以前後兩年的生日都看。
 */
export function usableNow(b: Birthday, offers: Offer[], members: Set<string>, today = new Date()): { direct: NowItem[]; join: NowItem[] } {
  const t = day0(today);
  const ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  const bds = [-1, 0, 1].map((n) => birthdayIn(b, t.getFullYear() + n));
  const out: { direct: (NowItem & { s: number })[]; join: (NowItem & { s: number })[] } = { direct: [], join: [] };
  for (const o of offers) {
    if (o.expired || (o.validUntil && o.validUntil < ymd)) continue;
    const only = birthMonths(o);
    if (only.length && !only.includes(b.m)) continue;
    const hits = o.perks
      .filter((p) => p.period !== "unknown")
      .flatMap((perk) => bds.map((bd) => rangeOf(perk, bd)).filter((r) => r.start <= t && t <= r.end).map((r) => ({ perk, end: r.end })))
      .sort((x, y) => x.end.getTime() - y.end.getTime());
    if (!hits.length) continue;
    const until = o.validUntil ? new Date(`${o.validUntil}T00:00:00`) : null;
    const end = until && until < hits[0].end ? until : hits[0].end;
    out[needsJoin(o) && !members.has(o.slug) ? "join" : "direct"].push({ o, perk: hits[0].perk, end, s: scoreOf(o, today) });
  }
  // 兩天內到期的最前面；其他的吃的先（飯店、樂園要另外安排時間），再看可信度
  const soon = (x: NowItem) => (x.end.getTime() - t.getTime() <= 2 * 86400_000 ? x.end.getTime() : Infinity);
  const rank = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  const tidy = (l: (NowItem & { s: number })[]) => l.sort((x, y) => rank(soon(x), soon(y)) || Number(isFood(y.o)) - Number(isFood(x.o)) || y.s - x.s || x.end.getTime() - y.end.getTime()).map(({ o, perk, end }) => ({ o, perk, end }));
  return { direct: tidy(out.direct), join: tidy(out.join) };
}
