import type { CardSpec } from "@/app/ShareCard";
import { packWords } from "./extras-list";
import { itemEmoji } from "./item-emoji";
import { priceText, shopName } from "./market";
import { itemKey, packCodes, packCost, type Priced } from "./my-items";
import { cutTo } from "./share";

// 超市的分享另外放：share.ts 每一頁都會載入，不要把整包比價規則也帶進去

const PRICE_TONE: CardSpec["tone"] = ["#2f6f73", "#d69a3a"];
/** 怎麼買：任 2 包 99 元；沒有組合價就寫單價 */
const buyText = (i: Priced) => i.t ?? priceText(i);
/** 買菜清單：依店家分好。打開連結可以整份加進自己的收藏（換手機也用這個） */
export function shoppingCardSpec(items: { i: Priced; n: number }[], /** 自己加的，沒有價錢 */ extra: string[] = []): CardSpec {
  const shops = [...new Set(items.map((x) => x.i.shop))];
  const sum = (l: typeof items) => l.reduce((t, x) => t + packCost(x.i).cost * x.n, 0);
  const row = ({ i, n }: (typeof items)[number], len: number) => `${cutTo(i.n, len)}　${buyText(i)}${n > 1 ? ` ×${n}` : ""}`;
  const total = items.length + extra.length;
  const cost = items.length ? `約 ${sum(items).toLocaleString()} 元` : "";
  const message = [`🧾 買菜清單｜${total} 項${cost && `，${extra.length ? "特價的" : ""}${cost}`}`];
  for (const s of shops) {
    const l = items.filter((x) => x.i.shop === s);
    message.push("", `🛒 ${shopName(s)}（${l.length} 項）`, ...l.slice(0, 20).map((x) => `▫️ ${row(x, 26)}`), ...(l.length > 20 ? [`▫️ 還有 ${l.length - 20} 項`] : []));
  }
  if (extra.length) message.push("", `✏️ 其他（${extra.length} 項）`, `▫️ ${extra.join("、")}`);
  const lines: CardSpec["lines"] = items.slice(0, extra.length ? 3 : 4).map((x) => ({ icon: itemEmoji(x.i), text: row(x, 22) }));
  if (extra.length) lines.push({ icon: "✏️", text: cutTo(extra.join("、"), 30) });
  const more = items.length - (extra.length ? 3 : 4);
  if (more > 0) lines.push({ icon: "➕", text: `還有 ${more} 項` });
  return { tone: PRICE_TONE, emoji: "🧾", kicker: cost || "要買的", title: `買菜清單 ${total} 項`, lines, message, cta: "打開就能整份加進你的收藏", path: `/market?${[items.length && `list=${packCodes(items.map((x) => ({ k: itemKey(x.i), n: x.n })))}`, extra.length && `more=${packWords(extra)}`].filter(Boolean).join("&")}` };
}
/** 比價結果：兩家各多少、差多少 */
export function compareCardSpec(x: { title: string; emoji: string; rows: { shop: string; text: string; best?: boolean }[]; note?: string; path: string }): CardSpec {
  return { tone: PRICE_TONE, emoji: x.emoji, kicker: "超市比價", title: x.title, lines: [...x.rows.map((r) => ({ icon: r.best ? "🏆" : "🛒", text: `${shopName(r.shop)}：${r.text}` })), ...(x.note ? [{ icon: "💡", text: x.note }] : [])], cta: "看完整比價", path: x.path };
}
