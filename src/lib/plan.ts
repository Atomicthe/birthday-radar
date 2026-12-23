// 我的生日月攻略：使用者勾選的品牌（只存在這台裝置），依每則優惠能用的期間自動排日子
import { useEffect, useState } from "react";
import { local } from "./local";
import { nextBirthday, type Birthday } from "./birthday";
import { birthMonths, CATEGORIES, PERIOD_LABEL, type Offer, type Perk } from "./offers";

export const PICKS_KEY = "br:picks";
export const PLAN_DATES_KEY = "br:plan-dates";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = local.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    local.setItem(key, JSON.stringify(v));
  } catch {
    // 無痕模式存不了，不影響頁面
  }
  window.dispatchEvent(new Event(key));
}

export const loadPicks = () => read<string[]>(PICKS_KEY, []).filter((s) => typeof s === "string");
export const savePicks = (p: string[]) => write(PICKS_KEY, [...new Set(p)].slice(0, 60));
export const loadDates = () => read<Record<string, string>>(PLAN_DATES_KEY, {});
export const saveDates = (d: Record<string, string>) => write(PLAN_DATES_KEY, d);

/** 勾選清單（各頁同步） */
export function usePicks(): [string[], (slug: string) => void, boolean] {
  const [picks, setPicks] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // localStorage 只能在瀏覽器端讀
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPicks(loadPicks());
    setReady(true);
    const sync = () => setPicks(loadPicks());
    window.addEventListener(PICKS_KEY, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(PICKS_KEY, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const toggle = (slug: string) => {
    const cur = loadPicks();
    savePicks(cur.includes(slug) ? cur.filter((s) => s !== slug) : [...cur, slug]);
  };
  return [picks, toggle, ready];
}

const day0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const ymdKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fromKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** 一則優惠能用的日子（含頭尾）；note＝要特別說的 */
export function rangeOf(p: Perk, bd: Date): { start: Date; end: Date; note?: string } {
  switch (p.period) {
    case "day":
      return { start: bd, end: bd };
    case "window": {
      if (!p.before && !p.after) return { start: addDays(bd, -3), end: addDays(bd, 3), note: "「生日前後」沒寫幾天，先抓前後 3 天，請向店家確認" };
      return { start: addDays(bd, -(p.before ?? 0)), end: addDays(bd, p.after ?? 0) };
    }
    case "week": {
      const mon = addDays(bd, -((bd.getDay() + 6) % 7)); // 星期一開始
      return { start: mon, end: addDays(mon, 6), note: "「生日當週」各店算法可能不同（週一或週日起），請向店家確認" };
    }
    case "month":
      return { start: new Date(bd.getFullYear(), bd.getMonth(), 1), end: new Date(bd.getFullYear(), bd.getMonth() + 1, 0) };
    default:
      return { start: new Date(bd.getFullYear(), bd.getMonth(), 1), end: new Date(bd.getFullYear(), bd.getMonth() + 1, 0), note: "期間沒寫清楚，先當成生日當月，請向店家確認" };
  }
}

export type PlanItem = {
  o: Offer;
  date: Date;
  start: Date;
  end: Date;
  /** 選的是哪一則優惠（有好幾則時，選能用最久的那則來排） */
  perk: Perk;
  notes: string[];
  missed: boolean;
  manual: boolean;
};

const MAX_PER_DAY = 2; // 一天最多排兩家（午餐、晚餐）

/**
 * 排日子：可選日子最少的先排；每個優惠挑「已排最少」的那天，同樣少就挑離生日近的。
 * 使用者手動改過的日子照用（還在可用期間內才算）。
 */
export function planMonth(b: Birthday, picked: Offer[], manual: Record<string, string> = {}, today = new Date()): { bd: Date; items: PlanItem[] } {
  const t = day0(today);
  // 生日月還沒過完（例如生日 12/10、今天 12/22）：排這個月剩下的日子，不要跳到明年
  const last = new Date(t.getFullYear(), b.m, 0).getDate();
  const thisYear = new Date(t.getFullYear(), b.m - 1, Math.min(b.d, last));
  const bd = t <= new Date(t.getFullYear(), b.m, 0) && t >= new Date(t.getFullYear(), b.m - 1, 1) ? thisYear : nextBirthday(b, t);
  const load = new Map<string, number>();
  const bump = (d: Date) => load.set(ymdKey(d), (load.get(ymdKey(d)) ?? 0) + 1);
  const prepared = picked.map((o) => {
    // 活動在生日月中間就結束：只能排到結束那天；整段都在結束之後：照排，但要提醒再確認
    const until = o.validUntil ? fromKey(o.validUntil) : null;
    const ranges = (o.perks.length ? o.perks : [{ period: "unknown" as const, text: "" }]).map((p) => {
      const r = rangeOf(p, bd);
      return { p, ...r, ...(until && until < r.end && until >= (r.start < t ? t : r.start) && { end: until }) };
    });
    ranges.sort((x, y) => y.end.getTime() - y.start.getTime() - (x.end.getTime() - x.start.getTime()));
    const best = ranges[0];
    const start = best.start < t ? t : best.start;
    const notes = best.note ? [best.note] : [];
    const only = birthMonths(o);
    if (only.length && !only.includes(b.m)) notes.push(`這個活動只給 ${only.join("、")} 月生日的人，你可能不能用`);
    if (o.expired || (until && until < t)) notes.push("這個活動可能已經結束，出發前請先確認");
    else if (until && until < best.start) notes.push(`目前查到的活動只到 ${o.validUntil!.replace(/-/g, "/")}，你生日時可能換成新的一檔，去之前再確認一次`);
    // 有「只限生日當天」的另一則優惠：提醒生日當天去更划算
    const dayBonus = best.p.period !== "day" && ranges.some((r) => r.p.period === "day");
    return { o, perk: best.p, start, end: best.end, notes, missed: best.end < t, dayBonus };
  });
  const out: PlanItem[] = [];
  // 先放手動改過的
  const rest: typeof prepared = [];
  for (const x of prepared) {
    const k = manual[x.o.slug];
    const d = k ? fromKey(k) : null;
    if (d && !x.missed && d >= x.start && d <= x.end) {
      bump(d);
      out.push({ ...x, date: d, manual: true, notes: x.dayBonus && d.getTime() !== bd.getTime() ? [...x.notes, `${PERIOD_LABEL.day}去還有另一個優惠`] : x.notes });
    } else rest.push(x);
  }
  rest.sort((a, b) => a.end.getTime() - a.start.getTime() - (b.end.getTime() - b.start.getTime()));
  for (const x of rest) {
    if (x.missed) {
      out.push({ ...x, date: x.end, manual: false });
      continue;
    }
    let pick = x.start;
    let score = Infinity;
    for (let d = x.start; d <= x.end; d = addDays(d, 1)) {
      const n = load.get(ymdKey(d)) ?? 0;
      // 已排滿的日子分數很高（每天都滿時，平均分散，不要全擠在同一天）；同樣空的挑離生日近的；吃的偏好週末（少一點點分數）
      // 生日當天另有優惠的品牌：盡量排在生日當天
      const s = (n >= MAX_PER_DAY ? 100 : 0) + n * 10 - (x.dayBonus && d.getTime() === bd.getTime() ? 15 : 0) + Math.abs(d.getTime() - bd.getTime()) / 86400000 / 100 - (CATEGORIES[x.o.category]?.group !== "life" && (d.getDay() === 0 || d.getDay() === 6) ? 0.05 : 0);
      if (s < score) {
        score = s;
        pick = d;
      }
    }
    bump(pick);
    out.push({ ...x, date: pick, manual: false, notes: x.dayBonus && pick.getTime() !== bd.getTime() ? [...x.notes, `${PERIOD_LABEL.day}去還有另一個優惠`] : x.notes });
  }
  out.sort((a, b) => a.date.getTime() - b.date.getTime() || a.o.brand.localeCompare(b.o.brand));
  return { bd, items: out };
}
