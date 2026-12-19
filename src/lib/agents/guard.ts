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

const CARD = /持卡|信用卡|聯名卡|簽帳卡|刷卡(?:享|即)|卡友|銀行/;

export function guardOffer(e: Extracted, articleText: string, rawHtml = ""): { offer?: Extracted; dropped: string[] } {
  const text = normalize(articleText);
  const nums = new Set(numbersIn(articleText));
  const has = (s: string) => numbersIn(s).every((n) => nums.has(n));
  const dropped: string[] = [];

  const names = [e.brand, ...e.brand.split(/[／/、]/), ...e.aliases].map((n) => normalize(n)).filter((n) => n.length >= 2);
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
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(e.validUntil) && e.validUntil.split("-").slice(1).every((n) => nums.has(canon(n))) ? e.validUntil : "";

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
