import { birthMonths, giftKinds, isJoinStep, type Advance, type Offer, type Tag } from "./offers";

/**
 * 讀資料時用規則把 AI 整理的欄位校正一次（不花 AI、不改資料庫，規則改了馬上全站生效）：
 * - 標籤：「壽星免費吃」只給真的有人免費的；「幾歲送幾個」「折扣」「送贈品」漏標的補上
 * - 期間：把「生日前 7 天完成註冊」誤當成「生日前 7 天能用」的退回未載明
 * - 人數：「8～10 位可升等包廂」不是優惠的人數限制
 * - 同一個 App 的不同寫法統一，提醒才不會同一件事列好幾次
 * - 只限某幾月生日的活動，那幾個月過了就算過期（等新文章再提到）
 */

// 「四人同行一人免費」「壽星免費」「免費入園」「四人同行壽星招待」；「免費兌換蛋糕」「免費送」是贈品
const FREE_MEAL = /(?:[人位]|壽星(?:本人)?)免費(?!兌換|送|贈|招待|製作|升級|領|停車|續)|免費(?:入園|入館|入場|用餐|吃到飽|暢遊)|壽星招待(?=$|[，；。])/;
const AGE_COUNT = /幾歲.{0,8}[送贈]|[送贈].{0,6}(?:跟|與|同).{0,3}(?:歲數|年齡)/;
const CUT = /\d(?:\.\d)?\s*折(?!券|價券)|[一二三四五六七八九]折(?!券)|半價|優惠價|折抵|可現折/;
// AI 會把「四人同行一人免費」「滿額送」也標成折扣：文字裡完全沒有折價、券、買幾送幾就拿掉
const CUTISH = /折|半價|抵|券|特價|優惠價|減|買.{1,5}送|第.{1,3}[杯份件客]|[加只].{0,2}\d+\s*元|元起/;
const GIVE = /送|贈|招待|免費兌換|免費領/;

export function fixTags(o: Offer): Tag[] {
  const text = o.perks.map((p) => p.text).join("；");
  const t = new Set<Tag>(o.tags);
  if (FREE_MEAL.test(text)) t.add("free-meal");
  else t.delete("free-meal");
  if (AGE_COUNT.test(text)) t.add("age-count");
  if (CUT.test(text)) t.add("discount");
  else if (t.size > 1 && !CUTISH.test(text)) t.delete("discount");
  if (/(?:點數|points).{0,8}倍/i.test(text)) t.add("points");
  if (GIVE.test(text) && giftKinds(o).some((k) => k !== "voucher")) t.add("gift");
  return [...t];
}

/** 限定月份的活動過了沒：從最近一次有來源提到往後算，最後一個月份結束就過了 */
export function monthsOver(months: number[], lastSeen: string, today: string): boolean {
  if (!months.length || !/^\d{4}-\d{2}/.test(lastSeen)) return false;
  const seen = Number(lastSeen.slice(0, 4)) * 12 + Number(lastSeen.slice(5, 7)) - 1;
  const now = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  // 文章常在當月或前幾個月發；上個月才結束的活動也可能還被提到
  const next = months.map((m) => {
    let x = Math.floor(seen / 12) * 12 + m - 1;
    if (x < seen - 1) x += 12;
    return x;
  });
  return Math.max(...next) < now;
}

// 同集團共用一個 App／會員：各篇文章寫法不同（「APP領券」「領取優惠券」其實是同一件事）
const APPS: { group: RegExp; re: RegExp; what: string }[] = [
  { group: /^王品/, re: /瘋美食/, what: "下載「王品瘋美食」App 並註冊會員" },
  { group: /^饗賓/, re: /iEAT|饗愛吃/i, what: "註冊「iEAT饗愛吃」App 會員" },
  { group: /^豆府/, re: /豆府鐵粉/, what: "加入「豆府鐵粉」App 會員" },
];
/** 沒講是哪個會員的寫法：加入會員、會員領券、APP領券、領取優惠券 */
const GENERIC = /^(?:請|需|須|先|要)*(?:(?:下載|註冊|加入|成為|綁定|登入)?(?:官方|品牌)?(?:APP|LINE)?(?:會員)?(?:並)?(?:註冊|加入|成為)?(?:會員)?(?:，?(?:系統)?(?:自動)?(?:領取?|派發|下載|兌換)(?:生日|壽星|優惠)?(?:券|禮|優惠券|生日禮|壽星券)?)?)$/i;
export function fixAdvance(list: Advance[], group = ""): Advance[] {
  const plain = (w: string) => w.replace(/\s+/g, "");
  const own = APPS.findIndex((x) => x.group.test(group));
  const appOf = (a: Advance) => {
    const i = APPS.findIndex(({ re }) => re.test(a.what));
    return i < 0 && a.kind === "beforeMonth" && own >= 0 && GENERIC.test(plain(a.what)) ? own : i;
  };
  // 已經有「每月 20 日發券」這種更早的期限，就不再列「生日月前加入」
  const early = new Set(list.filter((a) => a.kind === "prevMonthDay").map(appOf));
  const seen = new Set<string>();
  return list.flatMap((a) => {
    const i = appOf(a);
    // 各品牌自己的會員：寫法統一，提醒清單才併得起來
    const what = i >= 0 ? APPS[i].what : GENERIC.test(plain(a.what)) ? "加入品牌會員" : a.what;
    if (i >= 0 && a.kind === "beforeMonth" && early.has(i)) return [];
    const x = a.kind === "beforeMonth" ? { ...a, what } : a;
    const key = `${x.kind}|${x.what}`;
    return seen.has(key) ? [] : (seen.add(key), [x]);
  });
}

export function normalizeOffer(raw: Offer, today: string): Offer {
  const o: Offer = { ...raw };
  // 背景 agent 自己用的欄位，畫面用不到，不送到瀏覽器
  for (const k of ["base", "next", "untilV", "rewrite"] as const) delete o[k];
  const steps = [...(o.advance ?? []).filter((a) => a.kind === "daysBefore" && isJoinStep(a)).map((a) => a.what), ...o.conditions].join("；");
  o.sources = o.sources.map((s) => (s.type === "media" && s.title.includes("〈") ? { ...s, title: siteName(s.title.slice(0, s.title.indexOf("〈"))) + s.title.slice(s.title.indexOf("〈")) } : s));
  o.perks = o.perks.map((p) => {
    if (p.period !== "window" || !p.before || p.after || /生日前|前後/.test(p.text)) return p;
    return new RegExp(`生日前\\s*${p.before}\\s*[天日].{0,4}(?:註冊|加入|下載|訂位|預約)`).test(steps) ? { period: "unknown", text: p.text } : p;
  });
  o.tags = fixTags(o);
  if (o.advance) o.advance = fixAdvance(o.advance, o.group);
  if (o.party?.minPeople && o.party.maxPeople) {
    const { minPeople: a, maxPeople: b } = o.party;
    if (o.conditions.some((c) => new RegExp(`${a}\\s*[至到~～-]\\s*${b}\\s*[位人].{0,8}包廂`).test(c))) {
      o.party = { ...o.party };
      delete o.party.minPeople;
      delete o.party.maxPeople;
    }
  }
  if ((o.validUntil && o.validUntil < today) || monthsOver(birthMonths(o), o.lastSeen, today)) o.expired = true;
  return o;
}

/**
 * 同一個集團各篇文章寫法不同（饗賓餐旅／饗賓餐飲集團、三商行／三商餐飲），用最多品牌的寫法統一，
 * 「同集團其他品牌」和搜尋集團名才找得齊。
 */
const groupCore = (g: string) => g.replace(/\s+/g, "").replace(/股份有限公司|有限公司|餐飲|餐旅|國際|集團|連鎖|大?飯店|大?酒店|行$/g, "") || g;
export function unifyGroups(offers: Offer[]): Offer[] {
  const list = offers.map((o) => (o.group?.includes("幹杯") ? { ...o, group: o.group.replace("幹杯", "乾杯") } : o)); // 簡轉繁轉錯的
  const count = new Map<string, Map<string, number>>();
  for (const { group } of list) {
    if (!group) continue;
    const m = count.get(groupCore(group)) ?? new Map<string, number>();
    count.set(groupCore(group), m.set(group, (m.get(group) ?? 0) + 1));
  }
  // 一樣多時用比較完整的寫法；再一樣就固定順序，每次結果才相同
  const best = new Map([...count].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1))[0][0]]));
  return list.map((o) => (o.group && best.get(groupCore(o.group)) !== o.group ? { ...o, group: best.get(groupCore(o.group)) } : o));
}

/** 品牌頁下方的推薦：先列同集團，同集團沒有別家才列同類別（兩種不混在一起，標題才不會寫錯） */
export function relatedTo(o: Offer, offers: Offer[]): { by: "group" | "category"; list: Offer[] } {
  const others = offers.filter((x) => x.slug !== o.slug && !x.expired);
  const same = o.group ? others.filter((x) => x.group === o.group) : [];
  return same.length ? { by: "group", list: same } : { by: "category", list: others.filter((x) => x.category === o.category) };
}

/** 媒體名稱：網頁標題常是「LIFE 生活網 — 每日新聞、生活、健…」「>經濟日報：不僅新聞速度…」「首頁 - 輕旅行」，只留名字 */
export const siteName = (t: string) =>
  t.replace(/^[>»\s]+/, "").split(/\s*[|｜]\s*|\s+[-–—]\s+|[:：]\s*/).map((x) => x.trim()).find((x) => x && !/^(?:首頁|home)$/i.test(x)) ?? t;
