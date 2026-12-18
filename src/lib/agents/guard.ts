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
const numbersIn = (s: string) => (normalize(s).match(/\d+(?:\.\d+)?/g) ?? []).map(canon);

export function guardOffer(e: Extracted, articleText: string): { offer?: Extracted; dropped: string[] } {
  const text = normalize(articleText);
  const nums = new Set(numbersIn(articleText));
  const has = (s: string) => numbersIn(s).every((n) => nums.has(n));
  const dropped: string[] = [];

  const names = [e.brand, ...e.brand.split(/[／/、]/), ...e.aliases].map((n) => normalize(n)).filter((n) => n.length >= 2);
  if (!names.some((n) => text.includes(n))) return { dropped: [`品牌「${e.brand}」原文找不到`] };
  if (e.ended) return { dropped: [`${e.brand}：文中說已結束`] };

  const perks = e.perks.filter((p) => p.text.trim() && (has(p.text) || (dropped.push(`優惠數字對不上：${p.text}`), false)));
  if (!perks.length) return { dropped: [...dropped, `${e.brand}：沒有可信的優惠內容`] };

  const conditions = e.conditions.filter((c) => c.trim() && (has(c) || (dropped.push(`條件數字對不上：${c}`), false)));
  const advance = e.advance.filter((a) => a.kind !== "none" && has(a.what) && (a.kind !== "prevMonthDay" || nums.has(String(a.day))) && (a.kind !== "daysBefore" || nums.has(String(a.days))));
  const num = (n: number, label: string) => (n > 0 && !nums.has(String(n)) ? (dropped.push(`${label} ${n} 對不上`), 0) : n);
  const str = (s: string, label: string) => (s && !has(s) ? (dropped.push(`${label} 對不上`), "") : s);
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(e.validUntil) && e.validUntil.split("-").slice(1).every((n) => nums.has(canon(n))) ? e.validUntil : "";

  return {
    offer: {
      ...e,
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
