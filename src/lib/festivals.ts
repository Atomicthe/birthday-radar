import { dealCat, isLive, isShop, usableOn, type Deal, type DealBrand } from "./deals";

/**
 * 節慶專區（/festival）：什麼時候開、收哪些優惠，全部用規則算，不花 AI。
 * - 放假日用人事行政總處的辦公日曆表（data.gov.tw，agent 每月檢查有沒有新年度的）。
 * - 除夕、端午、中秋也看官方日曆：瀏覽器內建的農曆把 2027 年初一算成 2/7（官方是 2/6），不能用。
 * - 新增節慶：在 DEFS 加一筆就會自己開、自己關。
 */

/** 年 → 有名字的放假日（含補假）；週末一律放假（2025 年下半起補假不補班） */
export type Holidays = Record<string, Record<string, string>>;

const DAY = 86400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const dow = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
export const isOff = (h: Holidays, day: string) => Boolean(h[day.slice(0, 4)]?.[day]) || dow(day) % 6 === 0;
/** 這一天所在的連假（3 天以上才算）；不是放假日就沒有 */
export function breakAround(h: Holidays, day: string): { from: string; to: string; days: number } | undefined {
  if (!h[day.slice(0, 4)] || !isOff(h, day)) return undefined;
  let from = day, to = day;
  while (isOff(h, addDays(from, -1))) from = addDays(from, -1);
  while (isOff(h, addDays(to, 1))) to = addDays(to, 1);
  const days = between(from, to) + 1;
  return days >= 3 ? { from, to, days } : undefined;
}

const fixed = (md: string) => (y: number) => `${y}-${md}`;
/** 第 n 個星期幾（母親節＝5 月第 2 個星期日） */
const nth = (month: number, week: number, n: number) => (y: number) => {
  const first = `${y}-${String(month).padStart(2, "0")}-01`;
  return addDays(first, ((week - dow(first) + 7) % 7) + (n - 1) * 7);
};
/** 官方日曆上叫這個名字的第一天；那一年的日曆還沒公布就沒有 */
const named = (re: RegExp, plus = 0) => (y: number, h: Holidays) => {
  const d = Object.keys(h[y] ?? {}).sort().find((x) => re.test(h[y][x]));
  return d && addDays(d, plus);
};
/** 節氣（2000～2099 的通用算式）：冬至 */
const solstice = (y: number) => `${y}-12-${Math.floor(21.94 + 0.2422 * (y - 2000)) - Math.floor((y - 2000) / 4)}`;
/** 七夕不放假，官方日曆沒有：先放查得到的年份 */
const QIXI: Record<number, string> = { 2026: "2026-08-19", 2027: "2027-08-08", 2028: "2028-08-26" };

type Def = {
  id: string;
  name: string;
  emoji: string;
  /** 專區裝飾用的圖案 */
  deco: string[];
  /** 橫幅漸層：上面放白字，兩個顏色都要夠深（對比 4.5 以上） */
  tone: [string, string];
  day: (y: number, h: Holidays) => string | undefined;
  /** 節慶本身有幾天（不含連假），預設 1 */
  span?: number;
  /** 提前幾天開專區 */
  lead: number;
  re: RegExp;
  not?: RegExp;
  blurb: string;
};
export const DEFS: Def[] = [
  { id: "new-year", name: "跨年・元旦", emoji: "🎆", deco: ["🎆", "🥂", "✨", "🎇", "☕", "🎉"], tone: ["#3b2a6b", "#a33a5e"], day: fixed("12-31"), span: 2, lead: 10, re: /跨年|元旦|新年|煙火|倒數|迎新|福袋/, not: /年菜|圍爐|尾牙|春節|除夕|過年|聖誕節?限定/, blurb: "跨年夜吃什麼、元旦連假哪裡有優惠" },
  { id: "spring", name: "春節", emoji: "🧧", deco: ["🧧", "🍊", "🏮", "🧨", "🍲", "🎊"], tone: ["#a01d1d", "#a8501a"], day: named(/除夕/), span: 6, lead: 32, re: /春節|過年|年菜|圍爐|除夕|初[一二三四五六](?!月)|新春|農曆年|年貨|尾牙|春酒|開工|紅包|福袋|開運/, blurb: "年菜預購、除夕圍爐、初一到開工吃什麼" },
  { id: "lantern", name: "元宵節", emoji: "🏮", deco: ["🏮", "🥣", "🌕", "✨"], tone: ["#96321c", "#96580f"], day: named(/^春節/, 14), lead: 10, re: /元宵|湯圓|燈會/, blurb: "湯圓和元宵限定優惠" },
  { id: "valentine", name: "西洋情人節", emoji: "💝", deco: ["💝", "🍫", "🌹", "🍷"], tone: ["#a01f4d", "#8a3a78"], day: fixed("02-14"), lead: 14, re: /情人節|情侶/, not: /白色情人節|七夕/, blurb: "雙人套餐、巧克力和情人節限定" },
  { id: "peace", name: "228 連假", emoji: "🌿", deco: ["🌿", "🍱", "🚗", "☕"], tone: ["#23624f", "#3b6a3a"], day: fixed("02-28"), lead: 7, re: /228\s*(?:連假|和平)|二二八|和平紀念日/, blurb: "連假聚餐和外出吃什麼" },
  { id: "white-day", name: "白色情人節", emoji: "🤍", deco: ["🤍", "🍬", "🍰", "🌷"], tone: ["#4a5a86", "#7a4a80"], day: fixed("03-14"), lead: 10, re: /白色情人節/, blurb: "回禮甜點和雙人優惠" },
  { id: "children", name: "兒童節・清明連假", emoji: "🎈", deco: ["🎈", "🍦", "🍔", "🌱"], tone: ["#1f6480", "#2f6d4c"], day: fixed("04-04"), span: 2, lead: 12, re: /兒童節|清明|春假/, blurb: "孩子免費、親子套餐和連假優惠" },
  { id: "labor", name: "勞動節", emoji: "💪", deco: ["💪", "🍖", "🍺", "☀️"], tone: ["#7c3f12", "#8a4a10"], day: fixed("05-01"), lead: 7, re: /勞動節|五一(?:連假|勞動)|勞工朋友/, blurb: "勞動節限定和連假優惠" },
  { id: "mother", name: "母親節", emoji: "💐", deco: ["💐", "🎂", "🌸", "🍵"], tone: ["#9c2f5c", "#a04a3a"], day: nth(5, 0, 2), lead: 30, re: /母親節|媽媽|康乃馨|媽咪/, blurb: "母親節套餐、蛋糕預購和媽媽免費" },
  { id: "dragon", name: "端午節", emoji: "🐉", deco: ["🐉", "🎋", "🍙", "🥚"], tone: ["#1f5c3a", "#5c5a14"], day: named(/端午/), lead: 24, re: /端午|粽/, blurb: "粽子預購和端午優惠" },
  { id: "father", name: "父親節", emoji: "👔", deco: ["👔", "🥩", "🍻", "🎁"], tone: ["#24466e", "#3a5a5e"], day: fixed("08-08"), lead: 21, re: /父親節|爸爸|八八節|88節|老爸/, blurb: "爸爸免費、父親節套餐" },
  { id: "qixi", name: "七夕", emoji: "🌌", deco: ["🌌", "💞", "🍡", "🍷"], tone: ["#37306e", "#7a3468"], day: (y) => QIXI[y], lead: 10, re: /七夕|情人節/, blurb: "七夕雙人優惠" },
  { id: "mid-autumn", name: "中秋節", emoji: "🥮", deco: ["🥮", "🌕", "🍖", "🍐"], tone: ["#6b4a10", "#8a3f1c"], day: named(/中秋/), lead: 30, re: /中秋|月餅|烤肉[組箱盒]|文旦/, blurb: "月餅禮盒、烤肉組和中秋聚餐" },
  { id: "teacher", name: "教師節", emoji: "📚", deco: ["📚", "🍎", "☕", "✏️"], tone: ["#2c5a5e", "#4a5a2a"], day: fixed("09-28"), lead: 7, re: /教師節|敬師|謝師/, blurb: "老師專屬優惠" },
  { id: "national", name: "國慶連假", emoji: "🎇", deco: ["🎇", "🍱", "🚗", "🎉"], tone: ["#8c2330", "#7a3a5c"], day: fixed("10-10"), lead: 7, re: /國慶|雙十(?!二)/, blurb: "國慶限定和連假優惠" },
  { id: "halloween", name: "萬聖節", emoji: "🎃", deco: ["🎃", "👻", "🍬", "🦇"], tone: ["#5a2f7a", "#8a4210"], day: fixed("10-31"), lead: 14, re: /萬聖/, blurb: "變裝優惠和萬聖限定" },
  { id: "solstice", name: "冬至", emoji: "🥣", deco: ["🥣", "🍲", "❄️", "🧣"], tone: ["#2c4f72", "#5a3f72"], day: solstice, lead: 10, re: /冬至|湯圓/, blurb: "湯圓和冬至鍋物" },
  { id: "christmas", name: "聖誕節", emoji: "🎄", deco: ["🎄", "🎁", "🍗", "❄️", "🍪", "⭐"], tone: ["#1d5a3c", "#93292f"], day: fixed("12-24"), span: 2, lead: 24, re: /聖誕|耶誕|平安夜|交換禮物/, blurb: "聖誕大餐、交換禮物和限定甜點" },
];

/** 送到畫面用的節慶資料（不含規則，可以傳給瀏覽器） */
export type Festival = { id: string; name: string; emoji: string; deco: string[]; tone: [string, string]; blurb: string; /** 節慶當天 */ day: string; /** 專區涵蓋的日子（含連假） */ from: string; to: string; /** 專區開張 */ open: string; off?: { from: string; to: string; days: number } };

/** 每個節慶的下一次（正在過的也算），依日期排 */
export function festivals(h: Holidays, today: string): Festival[] {
  const y = Number(today.slice(0, 4));
  return DEFS.flatMap((f) => {
    for (const year of [y - 1, y, y + 1]) {
      const day = f.day(year, h);
      if (!day) continue;
      const last = addDays(day, (f.span ?? 1) - 1);
      const off = breakAround(h, last) ?? breakAround(h, day);
      const from = off && off.from < day ? off.from : day;
      const to = off && off.to > last ? off.to : last;
      if (to < today) continue;
      return [{ id: f.id, name: f.name, emoji: f.emoji, deco: f.deco, tone: f.tone, blurb: f.blurb, day, from, to, open: addDays(from, -f.lead), ...(off && { off }) }];
    }
    return [];
  }).sort((a, b) => a.day.localeCompare(b.day));
}
export const isOpen = (f: Pick<Festival, "open" | "to">, day: string) => f.open <= day && day <= f.to;
/** 現在開著的專區在找什麼字：agent 讀文章時先讀這些（沒有開著的就沒有） */
export function openWords(h: Holidays, today: string): RegExp | undefined {
  const ids = new Set(festivals(h, today).filter((f) => isOpen(f, today)).map((f) => f.id));
  const list = DEFS.filter((d) => ids.has(d.id)).map((d) => d.re.source);
  return list.length ? new RegExp(list.join("|")) : undefined;
}

/** 「12/31 不適用」這種句子：判斷是不是節慶優惠時要先拿掉，不然「跨年夜不適用」會被當成跨年優惠 */
const NEG = /不適用|不可用|不能用|無法使用|除外|不含|恕不|不提供|不開放/;
const clauses = (s: string) => s.split(/[；;。\n]/);
const plain = (d: Pick<Deal, "text" | "conditions">) => clauses(`${d.text}；${d.conditions ?? ""}`).filter((s) => !NEG.test(s)).join("；");

const WORDS: [RegExp, (day: string, h: Holidays) => boolean][] = [
  [/跨年/, (d) => d.slice(5) === "12-31"],
  [/元旦/, (d) => d.slice(5) === "01-01"],
  [/除夕/, (d, h) => /除夕/.test(h[d.slice(0, 4)]?.[d] ?? "")],
  [/春節|農曆(?:新)?年|過年/, (d, h) => /除夕|春節/.test(h[d.slice(0, 4)]?.[d] ?? "") || breakHas(h, d, /春節/)],
  [/國定假日|例假日|特殊(?:節|假)日|連續假期|連假|節慶/, (d, h) => Boolean(h[d.slice(0, 4)]?.[d]) || (breakAround(h, d)?.days ?? 0) >= 3],
  [/(?<!例|定|殊|節)假日|週末|六日/, (d, h) => isOff(h, d)],
];
const breakHas = (h: Holidays, day: string, re: RegExp) => {
  const b = breakAround(h, day);
  if (!b) return false;
  for (let d = b.from; d <= b.to; d = addDays(d, 1)) if (re.test(h[d.slice(0, 4)]?.[d] ?? "")) return true;
  return false;
};
/** 條件裡寫明那天不能用（「12/24、12/25、12/31 不適用」「國定假日除外」），或只限平日而那天放假 */
export function blockedOn(d: Pick<Deal, "text" | "conditions">, day: string, h: Holidays): boolean {
  const m = Number(day.slice(5, 7)), n = Number(day.slice(8, 10));
  const date = new RegExp(`(?<!\\d)0?${m}\\s*[/月]\\s*0?${n}(?!\\d)`);
  const all = clauses(`${d.text}；${d.conditions ?? ""}`);
  if (all.some((s) => NEG.test(s) && (date.test(s) || WORDS.some(([re, hit]) => re.test(s) && hit(day, h))))) return true;
  const text = plain(d);
  return isOff(h, day) && /平日|週一至週?[四五]|週一到週?[四五]|星期一至星期?[四五]/.test(text) && !/假日|週末|週六|週日/.test(text);
}
/** 那天真的能用 */
export const usableThat = (d: Deal, day: string, h: Holidays) => usableOn(d, day) && !blockedOn(d, day, h);

/** 連假前兩天內開始、最多 8 天的短檔期（元旦 1/1～1/3 買一送一）。沒有連假的節日不算，那只是普通週末 */
const isShort = (d: Deal, f: Pick<Festival, "from">) => Boolean(!d.guess && !d.days?.length && d.from && d.until && d.from >= addDays(f.from, -2) && d.until >= f.from && between(d.from, d.until) <= 7);

const NUM: Record<string, number> = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
/** 要提前幾天訂（「需提前 3 天預約」）；沒寫就是 0 */
export function bookAhead(d: Pick<Deal, "text" | "conditions">): number {
  const m = /(?:提前|提早|事先|最晚|前)\s*(\d{1,2}|[一二兩三四五六七])\s*(?:天|日)(?:前)?.{0,6}?(?:預約|預訂|訂位|訂購|官網)/.exec(`${d.text}；${d.conditions ?? ""}`);
  return m ? (NUM[m[1]] ?? Number(m[1])) : 0;
}
/** 要先訂位／預約才有 */
export const needsBooking = (d: Pick<Deal, "text" | "conditions">) => bookAhead(d) > 0 || /(?:須|需|要|請|採).{0,6}(?:預約|預訂|訂位)|限預約|預約制/.test(`${d.text}；${d.conditions ?? ""}`);

/** 不是吃的（郵輪、家電），不放進專區 */
const NOT_FOOD = /航程|郵輪|機票|住宿|家電|冰箱|電視|洗衣機|保險/;
/**
 * 屬於這個節慶的優惠：
 * - 寫明是這個節慶的（跨年、年菜、母親節套餐…），或
 * - 這幾天才有的短檔期（元旦連假 1/1～1/3 買一送一）。
 * 整個月都能用的一般優惠不算，那些在「餐廳優惠」頁就找得到。
 */
export function festivalDeals(f: Festival, deals: Deal[], day: string, h: Holidays): Deal[] {
  const def = DEFS.find((x) => x.id === f.id);
  if (!def) return [];
  const days: string[] = [];
  for (let d = f.from; d <= f.to; d = addDays(d, 1)) days.push(d);
  return deals.filter((d) => {
    if (d.sum || d.item || !isLive(d, day) || (d.from && d.from > f.to) || NOT_FOOD.test(d.text)) return false;
    const text = plain(d);
    const inside = Boolean(d.until && d.until >= f.from && (!d.from || d.from <= f.to));
    const word = (def.re.test(text) && !def.not?.test(text)) || (Boolean(f.off) && !d.guess && inside && /連假/.test(text));
    if (!word && !(f.off && isShort(d, f))) return false;
    // 節慶那幾天全都不能用的不列；預購類（年菜早鳥）在節慶前就結束，照樣列
    const during = days.filter((x) => x >= day && usableOn(d, x));
    return !during.length || during.some((x) => !blockedOn(d, x, h));
  });
}

export type Group = "gift" | "store" | "drink" | "eat" | "market";
export const GROUPS: Record<Group, { label: string; emoji: string }> = {
  eat: { label: "餐廳", emoji: "🍽️" },
  drink: { label: "飲料", emoji: "☕" },
  store: { label: "超商", emoji: "🏪" },
  market: { label: "超市", emoji: "🛒" },
  gift: { label: "福袋・預購", emoji: "🎁" },
};
const GIFT = /福袋|年菜|禮盒|早鳥|預購|春聯|月餅|認購/;
export function groupOf(d: Deal, b?: Pick<DealBrand, "cat">): Group {
  if (GIFT.test(d.text)) return "gift";
  if (b && isShop(b.cat)) return b.cat === "store" ? "store" : "market";
  return b?.cat === "drinks" || b?.cat === "cafe" ? "drink" : "eat";
}
/** 至少要有這麼多則，專區才會開（太少就只列在節慶日曆） */
export const MIN_DEALS = 5;

/** 「12/31 跨年夜」「2/6 初一」：日子的名字，沒有就空白 */
export function dayName(day: string, h: Holidays): string {
  if (day.slice(5) === "12-31") return "跨年夜";
  if (day.slice(5) === "01-01") return "元旦";
  if (day.slice(5) === "12-24") return "平安夜";
  if (day.slice(5) === "12-25") return "聖誕節";
  const list = h[day.slice(0, 4)] ?? {};
  const first = Object.keys(list).sort().find((d) => /^春節/.test(list[d]));
  const n = first ? between(first, day) : -1;
  if (n >= 0 && n < 6 && isOff(h, day)) return `初${"一二三四五六"[n]}`;
  const note = list[day] ?? "";
  if (/除夕/.test(note)) return "除夕";
  return /補假/.test(note) ? "補假" : /孔子/.test(note) ? "教師節" : /光復/.test(note) ? "光復節" : /和平/.test(note) ? "228" : /行憲/.test(note) ? "行憲紀念日" : note.slice(0, 5);
}

/** 專區裡的一則優惠：哪幾天能用、要不要先訂都先算好，畫面直接用 */
export type ZoneDeal = Deal & { g: Group; /** 這幾天能用（YYYY-MM-DD）；空的＝節慶前就要買的預購 */ on: string[]; /** 寫明是這個節慶的 */ named: boolean; book?: true; /** 要提前幾天訂 */ ahead?: number };
export type Zone = { f: Festival; /** 專區涵蓋的每一天 */ days: { day: string; name: string; off: boolean }[]; deals: ZoneDeal[]; brands: Record<string, { name: string; slug?: string; /** 類別的圖示：沒有照片時用 */ emoji?: string }> };

export function zoneOf(f: Festival, data: { deals: Deal[]; brands: DealBrand[] }, today: string, h: Holidays): Zone {
  const def = DEFS.find((x) => x.id === f.id)!;
  const by = new Map(data.brands.map((b) => [b.key, b]));
  const days: Zone["days"] = [];
  for (let d = f.from; d <= f.to; d = addDays(d, 1)) days.push({ day: d, name: dayName(d, h), off: isOff(h, d) });
  const deals = festivalDeals(f, data.deals, today, h).map((d): ZoneDeal => {
    const ahead = bookAhead(d);
    return { ...d, g: groupOf(d, by.get(d.key)), on: days.filter((x) => usableThat(d, x.day, h)).map((x) => x.day), named: def.re.test(plain(d)), ...(needsBooking(d) && { book: true as const }), ...(ahead && { ahead }) };
  });
  const brands = Object.fromEntries([...new Set(deals.map((d) => d.key))].map((k) => [k, { name: by.get(k)?.name ?? k, ...(by.get(k)?.slug && { slug: by.get(k)!.slug }), ...(by.has(k) && { emoji: dealCat(by.get(k)!.cat).emoji }) }]));
  return { f, days, deals, brands };
}
/** 首頁橫幅、sitemap 用的摘要：現在開著、或這兩天會開的專區（頁面一天更新一次，先把明天的放好，日期到了自己出現） */
export type ZoneCard = { f: Festival; n: number; /** 每一天能用幾則 */ byDay: Record<string, number> };
export function zoneCards(data: { deals: Deal[]; brands: DealBrand[] }, today: string, h: Holidays): ZoneCard[] {
  return festivals(h, today)
    .filter((f) => f.open <= addDays(today, 2))
    .map((f) => {
      const z = zoneOf(f, data, today, h);
      return { f, n: z.deals.length, byDay: Object.fromEntries(z.days.map((x) => [x.day, z.deals.filter((d) => d.on.includes(x.day)).length])) };
    })
    .filter((c) => c.n >= MIN_DEALS);
}

/** 還有幾天、第幾天：專區標題和首頁橫幅共用 */
export function phaseOf(f: Pick<Festival, "day" | "from" | "to" | "name">, day: string): string {
  if (day > f.to) return "已經結束";
  if (day === f.day) return f.day.slice(5) === "12-31" ? "今晚跨年" : "就是今天";
  if (day < f.from) return `還有 ${between(day, f.day)} 天`;
  if (day < f.day) return `${between(day, f.day) === 1 ? "明天" : `再 ${between(day, f.day)} 天`}就是${f.name.replace(/連假$/, "")}`;
  return day === f.to ? "最後一天" : `進行中・到 ${Number(f.to.slice(5, 7))}/${Number(f.to.slice(8, 10))}`;
}

/** 使用者選的那天（或整個節慶）要列哪些，依類別、品牌排好 */
export type BrandRow = { key: string; name: string; slug?: string; deals: ZoneDeal[] };
/** 要提前訂、但已經來不及的 */
export const tooLate = (d: Pick<ZoneDeal, "ahead" | "on">, on: string | undefined, today: string) => Boolean(d.ahead && (on ?? d.on.at(-1)) && addDays(on ?? d.on.at(-1)!, -d.ahead) < today);
export const onlyThatDay = (d: Pick<ZoneDeal, "from" | "until" | "guess">) => Boolean(d.from && d.from === d.until && !d.guess);
const worth = (d: ZoneDeal, on: string | undefined, today: string) => (tooLate(d, on, today) ? -20 : 0) + (d.named ? 4 : 0) + (onlyThatDay(d) ? 2 : 0) + (d.kind === "bogo" || d.kind === "free" ? 2 : d.kind === "second" ? 1 : 0) - (d.guess ? 2 : 0);
export function rowsOf(z: Pick<Zone, "deals" | "brands">, today: string, on?: string, g?: Group): { g: Group; rows: BrandRow[] }[] {
  const pick = z.deals.filter((d) => (on ? d.on.includes(on) : isLive(d, today)) && (!g || d.g === g));
  return (Object.keys(GROUPS) as Group[]).flatMap((group) => {
    const rows = new Map<string, BrandRow>();
    for (const d of pick) if (d.g === group) (rows.get(d.key) ?? rows.set(d.key, { key: d.key, ...(z.brands[d.key] ?? { name: d.brand }), deals: [] }).get(d.key)!).deals.push(d);
    if (!rows.size) return [];
    const list = [...rows.values()];
    for (const r of list) r.deals.sort((a, b) => worth(b, on, today) - worth(a, on, today) || (a.until ?? "9").localeCompare(b.until ?? "9"));
    return [{ g: group, rows: list.sort((a, b) => worth(b.deals[0], on, today) - worth(a.deals[0], on, today) || b.deals.length - a.deals.length) }];
  });
}
