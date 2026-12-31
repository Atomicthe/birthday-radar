import { showConditions } from "./conditions";
import { daysBetween, fmt, shortTodo, type Todo } from "./birthday";
import { DEAL_KIND, dealCat, isShop, type Deal, type DealBrand } from "./deals";
import { CATEGORIES, perkLine, reqOf, type Offer } from "./offers";
import type { PlanItem } from "./plan";
import type { CardSpec } from "@/app/ShareCard";

/** 優惠字卡：送什麼、什麼時候、要先做什麼 */
export function offerCardSpec(o: Offer): CardSpec {
  const cat = CATEGORIES[o.category] ?? CATEGORIES.restaurant;
  const lines: CardSpec["lines"] = o.perks.slice(0, 3).map((p) => ({ icon: "🎁", text: perkLine(p) }));
  const r = reqOf(o);
  if (r && !r.spend && !r.member && !r.booking) lines.push({ icon: "🙌", text: "零門檻：免消費、免會員、免預約" });
  for (const c of showConditions(o.conditions).slice(0, 2)) lines.push({ icon: "📌", text: c });
  if (o.advance?.length) lines.push({ icon: "⏰", text: `要先做：${o.advance[0].what}` });
  return { tone: ["#c4603a", "#e0a03a"], emoji: cat.emoji, kicker: "壽星優惠", title: o.brand, lines, path: `/brand/${o.slug}` };
}

/** 文章字卡：每段挑一個重點 */
export function articleCardSpec(
  a: { slug: string; title: string; desc: string; cover: { emoji: string; kicker: string }; sections: { h: string; p: string[]; items: string[] }[]; layout?: { t: string; items?: string[] }[] },
  tone: [string, string],
): CardSpec {
  const lines: CardSpec["lines"] = [];
  // 編輯排好的「30 秒看重點」最適合放字卡
  const tldr = a.layout?.find((b) => b.t === "tldr")?.items;
  if (tldr?.length) {
    for (const x of tldr.slice(0, 4)) {
      const { icon, text } = splitEmoji(x);
      lines.push({ icon: icon ?? "👉", text });
    }
    return { tone, emoji: a.cover.emoji, kicker: a.cover.kicker, title: a.title, lines, path: `/news/${a.slug}` };
  }
  for (const s of a.sections) {
    const t = s.items[0] ?? s.p[0];
    if (!t) continue;
    const { icon, text } = splitEmoji(t);
    lines.push({ icon: icon ?? splitEmoji(s.h).icon ?? "✨", text });
    if (lines.length >= 4) break;
  }
  if (!lines.length) lines.push({ icon: "💡", text: a.desc });
  return { tone, emoji: a.cover.emoji, kicker: a.cover.kicker, title: a.title, lines, path: `/news/${a.slug}` };
}

/** 開頭的 emoji 拆出來（字卡上當作項目符號） */
export function splitEmoji(s: string): { icon?: string; text: string } {
  const m = s.match(/^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\d#*](?=\uFE0F?\u20E3))(?:\uFE0F|\u20E3|\u200D(?:\p{Extended_Pictographic})|\p{Emoji_Modifier})*)\s*/u);
  return m ? { icon: m[1], text: s.slice(m[0].length) } : { text: s.trim() };
}

/** 傳到 LINE 的文字：標題、每行一個重點、最後放連結（字卡和文字講的是同一件事） */
export function messageOf(spec: CardSpec, link: string): string {
  const body = spec.message ?? [`${spec.emoji} ${spec.title}｜${spec.kicker}`, "", ...spec.lines.map((l) => `${l.icon} ${l.text}`)];
  return [...body, "", `👉 ${spec.cta ? spec.cta : spec.message ? "查你的生日優惠" : spec.path.startsWith("/news/") ? "看全文" : "看完整條件和出處"}`, link].join("\n");
}

const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
/** 一般優惠（不用生日） */
export function dealCardSpec(b: DealBrand, deals: Deal[]): CardSpec {
  const lines: CardSpec["lines"] = deals.slice(0, 4).map((d) => ({ icon: DEAL_KIND[d.kind].emoji, text: `${d.text}${d.until && !d.guess ? `（到 ${md(d.until)}）` : ""}` }));
  if (deals.length > 4) lines.push({ icon: "➕", text: `還有 ${deals.length - 4} 則優惠` });
  return { tone: ["#2f6f73", "#d69a3a"], emoji: dealCat(b.cat).emoji, kicker: isShop(b.cat) ? `${dealCat(b.cat).label}優惠` : "餐廳優惠", title: b.name, lines, path: isShop(b.cat) ? "/market" : b.slug ? `/brand/${b.slug}` : "/deals" };
}

/** 節慶專區：每家挑一則最划算的 */
export function festivalCardSpec(f: { id: string; name: string; emoji: string; tone: [string, string] }, total: number, top: { name: string; deals: { text: string; kind: Deal["kind"] }[] }[], on?: string): CardSpec {
  const lines: CardSpec["lines"] = top.slice(0, 4).map((b) => ({ icon: DEAL_KIND[b.deals[0].kind].emoji, text: cutTo(`${b.name}：${b.deals[0].text}`, 40) }));
  if (total > lines.length) lines.push({ icon: "➕", text: `還有 ${total - lines.length} 則，照日期整理好了` });
  return { tone: f.tone, emoji: f.emoji, kicker: on ? `${on} 能用的優惠` : `${total} 則優惠`, title: `${f.name}優惠專區`, lines, path: `/festival/${f.id}`, cta: `看全部${f.name}優惠` };
}

/** 篩選後的清單：前幾家＋還有幾家，連結打開就是同一組條件 */
export function listCardSpec(x: { labels: string[]; emoji?: string; birthday: boolean; /** 有設地點時不寫家數：朋友那邊的距離不一樣 */ total?: number; top: { icon: string; name: string; text: string }[]; path: string }): CardSpec {
  const what = x.birthday ? "壽星優惠" : "優惠";
  const lines: CardSpec["lines"] = x.top.slice(0, 4).map((t) => ({ icon: t.icon, text: cutTo(`${t.name}：${t.text}`, 40) }));
  if (x.total && x.total > lines.length) lines.push({ icon: "➕", text: `還有 ${x.total - lines.length} 家` });
  const names = x.labels.slice(0, 3).join("＋") + (x.labels.length > 3 ? "…" : "");
  return { tone: x.birthday ? ["#c4603a", "#e0a03a"] : ["#2f6f73", "#d69a3a"], emoji: x.emoji ?? (x.birthday ? "🎂" : "🍽️"), kicker: x.total ? `${x.total} 家${what}` : what, title: names || `${what}清單`, lines, path: x.path };
}

const WD = "日一二三四五六";
export const cutTo = (t: string, n: number) => ([...t].length > n ? `${[...t].slice(0, n - 1).join("")}…` : t);
/** 訊息最多列幾家：再多 LINE 的連結會太長，改寫「還有幾家」 */
const MAX_BRANDS = 30;

/** 生日月攻略：依日期排好的行程＋出發前要先做的事 */
export function planCardSpec(bd: Date, items: PlanItem[], todos: Todo[], claimed: (slug: string) => boolean = () => false, late: Todo[] = []): CardSpec {
  const days = new Map<number, PlanItem[]>();
  for (const i of items) days.set(i.date.getTime(), [...(days.get(i.date.getTime()) ?? []), i]);
  const month = bd.getMonth() + 1;
  const label = (t: number) => `${fmt(new Date(t))}（${WD[new Date(t).getDay()]}）`;
  // 家數多就只列店名，訊息才不會長到沒人看
  const brief = items.length > 12;
  const message = [`🎂 我的 ${month} 月壽星攻略`, `🍽️ 挑了 ${items.length} 家，要不要一起吃？`];
  let n = 0;
  for (const [t, list] of days) {
    if (n >= MAX_BRANDS) break;
    message.push("", `📅 ${label(t)}${daysBetween(bd, new Date(t)) === 0 ? "🎉 生日當天" : ""}`);
    for (const i of list) {
      n += 1;
      const cat = CATEGORIES[i.o.category] ?? CATEGORIES.restaurant;
      message.push(`${cat.emoji} ${i.o.brand}${claimed(i.o.slug) ? "（已領 ✅）" : ""}`);
      if (!brief && i.perk.text) message.push(`　🎁 ${cutTo(i.perk.text, 40)}`);
    }
  }
  if (items.length > n) message.push("", `➕ 還有 ${items.length - n} 家`);
  if (todos.length) {
    message.push("", "⏰ 出發前先做好");
    for (const t of todos.slice(0, 6)) message.push(`▫️ ${fmt(t.date)} 前：${shortTodo(t.what).replace(/^先訂位.*/, "訂位")}（${cutTo(t.offers.map((o) => o.brand).join("、"), 24)}）`);
    if (todos.length > 6) message.push(`▫️ 還有 ${todos.length - 6} 件`);
  }
  // 已經過了準備期限的：先說清楚，免得約好了才發現領不到
  const missed = [...new Set(late.flatMap((t) => t.offers.map((o) => o.brand)))].filter((b) => items.some((i) => i.o.brand === b));
  if (missed.length) message.push("", `⚠️ ${cutTo(missed.join("、"), 40)}要提前準備，期限過了，去之前先問店家`);
  message.push("", "🪪 記得帶證件，優惠以店家公告為準");
  // 字卡：一天一行，放得下幾天就列幾天
  const lines: CardSpec["lines"] = [];
  let rows = 0;
  const all = [...days];
  for (const [t, list] of all) {
    const text = `${label(t)}${list.map((i) => i.o.brand).join("、")}`;
    const need = Math.min(3, Math.ceil([...text].length / 16));
    if (lines.length >= 5 || rows + need > 7) break;
    rows += need;
    lines.push({ icon: daysBetween(bd, new Date(t)) === 0 ? "🎂" : "📅", text });
  }
  if (all.length > lines.length) lines.push({ icon: "➕", text: `還有 ${all.length - lines.length} 天的行程` });
  return { tone: ["#c4603a", "#e0a03a"], emoji: "🎂", kicker: "生日月攻略", title: `我的 ${month} 月壽星行程`, lines, path: "/", message };
}
