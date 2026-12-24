import "server-only";
import type { Extracted } from "./extract";

/**
 * 查核 agent（純規則，不花 AI 額度）：AI 整理出來的東西必須在原文找得到。
 * - 品牌名（或別名）一定要出現在原文
 * - 每個數字一定要出現在原文（中文數字會先換成阿拉伯數字再比對，例：五折→5折）
 * 不符合的欄位直接丟掉；優惠內容全被丟光的品牌整筆不收。
 */

const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

export function normalize(s: string) {
  return s
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) // 全形→半形
    .replace(/(\d),(?=\d{3})/g, "$1") // 1,000 → 1000
    .replace(/([一二兩三四五六七八九])?十([一二三四五六七八九])?/g, (_, a, b) => String((a ? CN[a] : 1) * 10 + (b ? CN[b] : 0)))
    .replace(/[零一二兩三四五六七八九]/g, (c) => String(CN[c]))
    .replace(/\s+/g, "")
    .toLowerCase();
}

const canon = (n: string) => String(Number(n)); // 01 → 1
// 兩個數字中間有空白或換行就是兩個數字（「滿 1,500 元⏎30 天」不能黏成 150030，「週四 15:00」不能變成 415:00）
const apart = (s: string) => s.replace(/([\d零一二兩三四五六七八九十\uff10-\uff19])\s+(?=[\d零一二兩三四五六七八九十\uff10-\uff19])/g, "$1|");
export const numbersIn = (s: string) => (normalize(apart(s)).match(/\d+(?:\.\d+)?/g) ?? []).map(canon);

/**
 * 截止日要「月和日寫在一起」才算原文有寫：12/31、12月31日、12.31、12/1～31、12月底、年底。
 * （只看數字有沒有出現不夠：別家的 12 折和 31 號會湊成一個假的 12/31。）
 */
export function dateInText(ymd: string, articleText: string): boolean {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d || m > 12 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return false;
  const t = normalize(apart(articleText)); // 「買一送一 12/16」不能黏成 112/16
  const M = `(?:^|[^\\d])0?${m}`;
  const last = d === new Date(Date.UTC(y, m, 0)).getUTCDate();
  return (
    new RegExp(`${M}[/月.-]0?${d}(?!\\d)`).test(t) ||
    new RegExp(`${M}[/月.-]\\d{1,2}[日號]?(?:\\([^)]{1,4}\\))?[~～至到–—-]0?${d}(?![\\d/月.])`).test(t) ||
    (last && (new RegExp(`${M}月底`).test(t) || (m === 12 && /年底/.test(t))))
  );
}

/** 優惠裡的數字，在原文提到這個品牌的附近（後面 500 字內）找不找得到；找不到可能是別家的，要請審核員看仔細 */
export function numbersNear(names: string[], perk: string, articleText: string): boolean {
  const want = numbersIn(perk);
  if (!want.length) return true;
  const t = normalize(articleText);
  const near = new Set<string>();
  for (const n of new Set(names.map((x) => normalize(x)).filter((x) => x.length >= 2)))
    for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + n.length)) for (const x of numbersIn(t.slice(Math.max(0, i - 60), i + n.length + 500))) near.add(x);
  return want.every((n) => near.has(n));
}

/**
 * 一個字的品牌（王品的「聚」）：直接找一定會碰到「聚餐、聚會」。要單獨寫（「聚」、聚：）或後面接餐廳種類（聚日式鍋物）才算有寫到。
 */
export function soloNames(brand: string, raw: string): string[] {
  const b = brand.trim();
  if (!/^\p{Script=Han}$/u.test(b)) return [];
  const re = new RegExp(`[「『《【]${b}[」』》】]|(?<!\\p{L})${b}\\s*(?:[：:]|日式|韓式|泰式|火?鍋|燒肉|餐廳)`, "gu");
  return [...new Set([...raw.matchAll(re)].map((m) => normalize(m[0])))];
}

export const CARD = /持卡|信用卡|聯名卡|簽帳卡|刷卡(?:享|即)|卡友|銀行/;

export function guardOffer(e: Extracted, articleText: string, rawHtml = ""): { offer?: Extracted; dropped: string[] } {
  const text = normalize(articleText);
  const nums = new Set(numbersIn(articleText));
  const has = (s: string) => numbersIn(s).every((n) => nums.has(n));
  const dropped: string[] = [];

  if (!/[\p{L}\p{N}]/u.test(e.brand)) return { dropped: [`沒有品牌名（${e.aliases[0] ?? "空白"}）`] };
  const names = [...[e.brand, ...e.brand.split(/[／/、]/), ...e.aliases].map((n) => normalize(n)).filter((n) => n.length >= 2), ...soloNames(e.brand, articleText)];
  if (!names.some((n) => text.includes(n))) return { dropped: [`品牌「${e.brand}」原文找不到`] };
  if (e.ended) return { dropped: [`${e.brand}：文中說已結束`] };
  // 信用卡、聯名卡、銀行的持卡人優惠不是品牌自己的壽星優惠，不收
  if (CARD.test([...e.perks.map((p) => p.text), ...e.conditions].join(" "))) return { dropped: [`${e.brand}：是信用卡／銀行優惠，不收`] };

  // 素食：原文要真的有寫「素」
  if ((e.diet === "veg" || e.diet === "veg-option") && !/素|蔬食|vegan|vegetarian/i.test(articleText)) {
    dropped.push(`${e.brand}：素食標示原文找不到`);
    e = { ...e, diet: "unknown" };
  }
  const perks = e.perks
    .filter((p) => p.text.trim() && (has(p.text) || (dropped.push(`優惠數字對不上：${p.text}`), false)))
    .map((p) => {
      // 期間天數也要原文找得到；對不上就退回「生日前後」不寫天數
      if (p.period !== "window") return { ...p, before: 0, after: 0 };
      const ok = (n: number) => !n || nums.has(String(n));
      return ok(p.before) && ok(p.after) ? p : (dropped.push(`期間天數對不上：${p.text}`), { ...p, before: 0, after: 0 });
    });
  if (!perks.length) return { dropped: [...dropped, `${e.brand}：沒有可信的優惠內容`] };

  const conditions = e.conditions.filter((c) => c.trim() && (has(c) || (dropped.push(`條件數字對不上：${c}`), false)));
  const advance = e.advance.filter((a) => a.kind !== "none" && has(a.what) && (a.kind !== "prevMonthDay" || nums.has(String(a.day))) && (a.kind !== "daysBefore" || nums.has(String(a.days))));
  const num = (n: number, label: string) => (n > 0 && !nums.has(String(n)) ? (dropped.push(`${label} ${n} 對不上`), 0) : n);
  const str = (s: string, label: string) => (s && !has(s) ? (dropped.push(`${label} 對不上`), "") : s);
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(e.validUntil) && dateInText(e.validUntil, articleText) ? e.validUntil : "";

  const details = (e.details ?? []).filter((d) => d.k.trim() && d.v.trim() && has(d.v) && d.v.length <= 60).slice(0, 12);
  // 官網：必須真的出現在原始 HTML 裡，而且不是媒體網站本身
  const website = /^https?:\/\/[^\s"'<>]+$/.test(e.website ?? "") && rawHtml.includes(e.website.replace(/\/$/, "")) ? e.website : "";
  // 縣市：原文要找得到（台／臺 視為相同）
  const tText = text.replace(/台/g, "臺");
  const cities = (e.cities ?? []).map((c) => c.replace(/台/g, "臺").trim()).filter((c) => c.length >= 2 && tText.includes(normalize(c).slice(0, 2)));

  return {
    offer: {
      ...e,
      details,
      website,
      cities,
      perks,
      conditions,
      advance,
      minSpend: num(e.minSpend, "低消"),
      minPeople: num(e.minPeople, "人數"),
      maxPeople: num(e.maxPeople, "人數上限"),
      serviceFee: num(e.serviceFee, "服務費"),
      roomMinSpend: str(e.roomMinSpend, "包廂低消"),
      roomPeople: str(e.roomPeople, "包廂人數"),
      validUntil,
    },
    dropped,
  };
}
