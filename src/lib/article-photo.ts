import type { Article, ArticleImage, Block } from "./agents/writer";

/**
 * 文章照片的規則（純函式，畫面和 agent 共用）：
 * - 哪張照片放在哪裡：照片記著它在講文章裡的哪一項（about）。那一項有優惠卡就放進那張卡，沒有就放到那一項所在的段落
 * - 照片和某一項優惠有沒有關係：看兩邊有沒有共同的商品名、活動名、價錢
 */

// 每家都會寫的字，對上了也不能證明是同一個活動
const COMMON = new Set(
  ("優惠 惠活 活動 動期 期間 間限 限定 指定 定飲 飲品 品項 門市 市限 買一 一送 送一 會員 員限 新品 品上 上市 開賣 套餐 組合 特價 限時 即日 日起 全品 折扣 折價 半價 免費 贈送 兌換 加購 加價 登場 推出 回歸 好友 分享 詳情 更多 了解 查看 注意 事項 品牌 台灣 臺灣 官網 店家 餐廳 消費 滿額 現折 每人 限量 數量 售完 為止 單品 商品 產品 系列 全新 熱賣 推薦 大杯 中杯 小杯 特大 第二 二杯 件半 任選 週年 慶祝 聖誕 耶誕 跨年 新年 快樂 幸福 美好 年月 月日 我們 你的 生日 壽星 當月 當日 當天 本人 餐點 美味 好禮 禮遇 專屬 " +
    // 品項的通稱：每張咖啡海報都有「美式、拿鐵」
    "咖啡 美式 拿鐵 精品 品美 品咖 式咖 式拿 啡美 啡拿 那堤 奶茶 紅茶 綠茶 烏龍 鮮奶 比薩 披薩 蛋糕 火鍋 燒肉 牛排 漢堡 炸雞 薯條 可樂 冰沙 甜點 主餐 吃到 到飽 自助 平日 假日 午餐 晚餐").split(" "),
);
const COMMON_EN = new Set("app line new city cafe coffee the and for you vip off sale plus open point openpoint uniopen member tea more shop store taiwan starbucks eleven".split(" "));

// 整句先拿掉再切：不然「飲品買一送一」會切出「品買」這種跨詞的假線索（店名也拿掉：店內情境照不是活動照）
const PHRASE = /不可思議咖啡館?|咖啡館|買[一二三四五兩]送[一二三四五兩]|第[一二三兩]杯|星禮程|好友分享|飲品|品項|指定|任選|活動|優惠|限定|限時|會員|生日|壽星|套餐|折扣|半價|免費/g;

/** 看得出是哪個活動的詞：中文每兩個字一組、英文字、價錢（日期和點數不算） */
export function clues(s: string): Set<string> {
  const out = new Set<string>();
  const t = s.normalize("NFKC").toLowerCase().replace(/\d{1,4}\s*[/年月-]\s*\d{1,2}(?:\s*[/月-]\s*\d{1,2})?\s*日?/g, " ").replace(PHRASE, " ");
  for (const run of t.match(/\p{Script=Han}+/gu) ?? []) for (let i = 0; i + 1 < run.length; i++) if (!COMMON.has(run.slice(i, i + 2))) out.add(run.slice(i, i + 2));
  for (const w of t.match(/[a-z][a-z'’]{2,}/g) ?? []) if (!COMMON_EN.has(w)) out.add(w);
  for (const n of t.match(/\d[\d,]*/g) ?? []) {
    const x = Number(n.replace(/,/g, ""));
    if (x > 31 && x < 20000 && !(x >= 2024 && x <= 2035)) out.add(String(x));
  }
  return out;
}
/** 兩段文字有幾個共同的線索（skip：品牌名這種本來就會一樣的字不算） */
export function shared(a: string, b: string, skip = ""): number {
  const y = clues(b);
  const no = clues(skip);
  return [...clues(a)].filter((x) => y.has(x) && !no.has(x)).length;
}

const flat = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const textOf = (b: Block) => ("items" in b ? b.items.join(" ") : "deals" in b ? b.deals.map((d) => `${d.name} ${d.offer}`).join(" ") : b.text);
const MAX_PER_SECTION = 4;

/** 每張照片要放在哪一段（回傳段落編號 → 照片）；找不到對應的段落就不放，不硬塞 */
export function photosBySection(sections: string[], photos: ArticleImage[]): Map<number, ArticleImage[]> {
  const out = new Map<number, ArticleImage[]>();
  for (const p of photos) {
    const about = flat(p.about ?? "");
    let at = about ? sections.findIndex((s) => flat(s).includes(about)) : -1;
    if (at < 0) {
      const best = sections.map((s, i) => ({ i, n: shared(p.about || p.alt, s) })).sort((a, b) => b.n - a.n)[0];
      if (best && best.n >= 2) at = best.i;
    }
    const list = out.get(at) ?? [];
    if (at >= 0 && list.length < MAX_PER_SECTION) out.set(at, [...list, p]);
  }
  return out;
}
/** 版面依小標分段的文字（第一個小標之前的不算） */
export function layoutSections(layout: Block[]): string[] {
  const out: string[] = [];
  for (const b of layout) {
    if (b.t === "h") out.push(b.text);
    else if (out.length) out[out.length - 1] += ` ${textOf(b)}`;
  }
  return out;
}
export type Deal = Extract<Block, { t: "deals" }>["deals"][number];
/** 每張優惠卡配哪張照片：名稱一樣的優先，再來是共同線索最多的；一張卡最多一張，其他的留給段落 */
export function photosByDeal(deals: Deal[], photos: ArticleImage[]): Map<Deal, ArticleImage> {
  const out = new Map<Deal, ArticleImage>();
  const rest: ArticleImage[] = [];
  for (const p of photos) {
    const same = p.about && deals.find((d) => !out.has(d) && flat(d.name) === flat(p.about!));
    if (same) out.set(same, p);
    else rest.push(p);
  }
  for (const p of rest) {
    const best = deals.map((d) => ({ d, n: out.has(d) ? 0 : shared(p.about || p.alt, `${d.name} ${d.offer}`) })).sort((a, b) => b.n - a.n)[0];
    if (best && best.n >= 2) out.set(best.d, p);
  }
  return out;
}
/** 內文裡的照片（封面那張不重複放）：cards＝放進優惠卡的，sections＝放在段落裡的 */
export function bodyPhotos(a: Pick<Article, "image" | "photos" | "layout" | "sections">): { cards: Map<Deal, ArticleImage>; sections: Map<number, ArticleImage[]> } {
  const all = (a.photos ?? []).filter((p) => p.url !== a.image?.url);
  if (!a.layout?.length) return { cards: new Map(), sections: photosBySection(a.sections.map((s) => [s.h, ...s.p, ...s.items].join(" ")), all) };
  const cards = photosByDeal(a.layout.flatMap((b) => (b.t === "deals" ? b.deals : [])), all);
  const used = new Set(cards.values());
  return { cards, sections: photosBySection(layoutSections(a.layout), all.filter((p) => !used.has(p))) };
}

/** 顯示用的網站名稱 */
export const photoSite = (img: ArticleImage) => img.by ?? img.site.replace(/^www\./, "");
