import { isJoinStep, type Advance, type Offer } from "./offers";
import { local } from "./local";

export type Birthday = { m: number; d: number }; // m: 1-12

export const STORAGE_KEY = "br:birthday";

export function loadBirthday(): Birthday | null {
  try {
    const raw = local.getItem(STORAGE_KEY);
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
    if (b) local.setItem(STORAGE_KEY, JSON.stringify(b));
    else local.removeItem(STORAGE_KEY);
  } catch {
    // 無痕模式等情況存不了，不影響頁面
  }
  window.dispatchEvent(new Event(STORAGE_KEY)); // 同一頁的攻略、提醒跟著更新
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

const MONTH_AHEAD = /生日的?前[一1]個月/;
/** 只知道生日月份時（月份日曆、○月壽星頁）：前一個月的幾號前要做好；寫明「生日前一個月」的抓最早的 1 號 */
export const monthDeadline = (a: Exclude<Advance, { kind: "daysBefore" }>, lastDay: number) => (a.kind === "prevMonthDay" ? Math.max(1, a.day - 1) : MONTH_AHEAD.test(a.what) ? 1 : lastDay);

/** 依生日算出「最晚要在哪天前做好」 */
export function deadlineFor(a: Advance, birthday: Date): Date {
  const y = birthday.getFullYear();
  const m = birthday.getMonth(); // 0-based
  switch (a.kind) {
    case "beforeMonth": {
      // 寫明「生日前一個月加入」的：照生日往回算一個月，不能等到月底才加入
      if (MONTH_AHEAD.test(a.what)) return new Date(y, m - 1, Math.min(birthday.getDate(), new Date(y, m, 0).getDate()));
      return new Date(y, m, 0); // 前一個月最後一天
    }
    case "prevMonthDay":
      return new Date(y, m - 1, a.day - 1); // 發券日前一天要已是會員
    case "daysBefore":
      return new Date(y, m, birthday.getDate() - a.days);
  }
}

/** 一件要先做的事；同集團共用（例：王品 App）會合併成一筆 */
export type Todo = { what: string; kind: Advance["kind"]; date: Date; offers: Offer[] };

/** 「要先做的事」只用得到這些欄位（做什麼、送什麼、條件、去哪加入） */
export const forTodos = ({ slug, brand, category, perks, conditions, advance, join, website }: Offer): Offer => ({ slug, brand, category, perks, conditions, advance, ...(join && { join }), ...(website && { website }), tags: [], sources: [], lastSeen: "", verifiedAt: null });

/** 這次生日要先準備的事項，依日期排序 */
export function todosFor(b: Birthday, offers: Offer[], today = new Date()): Todo[] {
  const bd = nextBirthday(b, today);
  const map = new Map<string, Todo>();
  for (const offer of offers) {
    for (const advance of offer.advance ?? []) {
      // 預約類只對「生日當天」的優惠算日期，當月優惠什麼時候去都行
      if (!isJoinStep(advance) && !offer.perks.some((p) => p.period === "day")) continue;
      const date = deadlineFor(advance, bd);
      // 訂位的寫法每家都不一樣，同一天要訂的併成一件（各家細節在卡片裡）
      const what = !isJoinStep(advance) && /訂|預約/.test(advance.what) ? "先訂位，並說明要用壽星優惠" : advance.what;
      const key = `${what}|${date.getTime()}`;
      const hit = map.get(key);
      if (!hit) map.set(key, { what, kind: advance.kind, date, offers: [offer] });
      else if (!hit.offers.includes(offer)) hit.offers.push(offer);
    }
  }
  return [...map.values()].sort((x, y) => x.date.getTime() - y.date.getTime() || y.offers.length - x.offers.length);
}

/** 清單上的分類：依「要做什麼動作」分 */
export type TodoKind = "app" | "join" | "book" | "cost";
export const TODO_KIND: Record<TodoKind, { emoji: string; label: string; hint: string }> = {
  app: { emoji: "📱", label: "下載 App 註冊", hint: "裝好、註冊完，生日券會發到 App" },
  join: { emoji: "🪪", label: "加入會員", hint: "官網、LINE 或到店裡辦，多半免費" },
  book: { emoji: "📞", label: "先訂位", hint: "訂位時說一聲：要用壽星優惠" },
  cost: { emoji: "💳", label: "要花錢或達到門檻", hint: "先算算划不划算再決定" },
};
export type TodoItem = {
  key: string;
  kind: TodoKind;
  /** 短標題（訂位類沒有標題，直接列品牌） */
  title: string;
  note?: string;
  date: Date;
  offers: Offer[];
  /** 會員、App 類：做完可以打勾（＝我已經是會員） */
  join: boolean;
};
const joinTodo = (t: Pick<Todo, "what" | "kind">) => isJoinStep({ what: t.what, kind: t.kind } as Advance);
const COST = /加價|付費|年費|儲值|累積|消費滿|門檻|黑卡|金卡|白金|VIP|等級|\d\s*元/i;
const GENERIC_JOIN = /^(加入|註冊)(品牌)?會員$/;

/** 「下載「王品瘋美食」App 並註冊會員」→「王品瘋美食 App」；看不懂的寫法照原文 */
export function shortTodo(what: string): string {
  const w = what.replace(/（[^）]*）/g, "").trim();
  const app = w.match(/^(?:下載|加入|註冊)\s*「?([^「」，、；]+?)」?\s*App(?=$|[\s並會，])/i)?.[1].trim();
  if (app && app.length >= 2) return `${app} App`;
  const club = w.match(/^(?:加入|註冊)\s*「?([^「」，、；並下載]{2,16})」?$/)?.[1].trim();
  return club && /(會員|帳號|好友)$/.test(club) ? club : w;
}

/** 已經是會員的不用再提醒：拿掉那些品牌，整件都做完的就不列 */
export const pendingTodos = (todos: Todo[], members: Set<string>): Todo[] =>
  todos.map((t) => (joinTodo(t) ? { ...t, offers: t.offers.filter((o) => !members.has(o.slug)) } : t)).filter((t) => t.offers.length);
/** 已經完成的（都是會員、App 類） */
export const doneTodos = (todos: Todo[], members: Set<string>): Todo[] =>
  todos.filter(joinTodo).map((t) => ({ ...t, offers: t.offers.filter((o) => members.has(o.slug)) })).filter((t) => t.offers.length);

/** 清單用的項目：「加入品牌會員」是每家各自的會員，要分開列才能分別打勾 */
export function todoItems(todos: Todo[]): TodoItem[] {
  return todos.flatMap((t): TodoItem[] => {
    const join = joinTodo(t);
    const base = { date: t.date, join };
    const key = `${t.what}|${t.date.getTime()}`;
    if (!join) return [{ ...base, key, kind: "book", title: /^先訂位/.test(t.what) ? "" : t.what, offers: t.offers }];
    const cost = COST.test(t.what);
    if (GENERIC_JOIN.test(t.what)) return t.offers.map((o) => ({ ...base, key: `${key}|${o.slug}`, kind: "join", title: o.brand, offers: [o] }));
    return [{ ...base, key, kind: cost ? "cost" : /App/i.test(t.what) ? "app" : "join", title: shortTodo(t.what), note: t.what.match(/（([^）]+)）/)?.[1], offers: t.offers }];
  });
}

export const fmt = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
export const fmtFull = (d: Date) => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
