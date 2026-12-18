import { OFFERS, type Advance, type Offer } from "./offers";

export type Birthday = { m: number; d: number }; // m: 1-12

export const STORAGE_KEY = "br:birthday";

export function loadBirthday(): Birthday | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw);
    if (Number.isInteger(b?.m) && Number.isInteger(b?.d) && b.m >= 1 && b.m <= 12 && b.d >= 1 && b.d <= 31) return b;
  } catch {
    // 資料壞掉就當作沒設定
  }
  return null;
}

export function saveBirthday(b: Birthday | null) {
  try {
    if (b) localStorage.setItem(STORAGE_KEY, JSON.stringify(b));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 無痕模式等情況存不了，不影響頁面
  }
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** 下一個生日（今天生日就是今天）。2/29 在平年用 2/28。 */
export function nextBirthday(b: Birthday, today = new Date()): Date {
  const t = startOfDay(today);
  const make = (y: number) => {
    const last = new Date(y, b.m, 0).getDate();
    return new Date(y, b.m - 1, Math.min(b.d, last));
  };
  const thisYear = make(t.getFullYear());
  return thisYear >= t ? thisYear : make(t.getFullYear() + 1);
}

export const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);

/** 依生日算出「最晚要在哪天前做好」 */
export function deadlineFor(a: Advance, birthday: Date): Date {
  const y = birthday.getFullYear();
  const m = birthday.getMonth(); // 0-based
  switch (a.kind) {
    case "beforeMonth":
      return new Date(y, m, 0); // 前一個月最後一天
    case "prevMonthDay":
      return new Date(y, m - 1, a.day - 1); // 發券日前一天要已是會員
    case "daysBefore":
      return new Date(y, m, birthday.getDate() - a.days);
  }
}

/** 一件要先做的事；同集團共用（例：王品 App）會合併成一筆 */
export type Todo = { what: string; kind: Advance["kind"]; date: Date; offers: Offer[] };

/** 這次生日要先準備的事項，依日期排序 */
export function todosFor(b: Birthday, today = new Date(), offers = OFFERS): Todo[] {
  const bd = nextBirthday(b, today);
  const map = new Map<string, Todo>();
  for (const offer of offers) {
    for (const advance of offer.advance ?? []) {
      // 預約類只對「生日當天」的優惠算日期，當月優惠什麼時候去都行
      if (advance.kind === "daysBefore" && !offer.perks.some((p) => p.period === "day")) continue;
      const date = deadlineFor(advance, bd);
      const key = `${advance.what}|${date.getTime()}`;
      const hit = map.get(key);
      if (hit) hit.offers.push(offer);
      else map.set(key, { what: advance.what, kind: advance.kind, date, offers: [offer] });
    }
  }
  return [...map.values()].sort((x, y) => x.date.getTime() - y.date.getTime());
}

export const fmt = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
export const fmtFull = (d: Date) => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
