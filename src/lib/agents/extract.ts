import "server-only";
import { CATEGORIES, STYLES, TAGS, type Category, type Period, type Tag } from "../offers";
import type { GeminiSession } from "./gemini";
import type { Job } from "./quota";

/** 閱讀 agent：把一篇文章整理成結構化的壽星優惠 */

export type Extracted = {
  brand: string;
  aliases: string[];
  slug: string;
  group: string;
  category: Category;
  tags: Tag[];
  perks: { period: Period; text: string; before: number; after: number }[];
  diet: "veg" | "veg-option" | "normal" | "unknown";
  conditions: string[];
  advance: { what: string; kind: "beforeMonth" | "prevMonthDay" | "daysBefore" | "none"; day: number; days: number }[];
  minSpend: number;
  minPeople: number;
  maxPeople: number;
  serviceFee: number;
  room: "yes" | "some" | "no" | "unknown";
  roomMinSpend: string;
  roomPeople: string;
  validUntil: string;
  ended: boolean;
  details: { k: string; v: string }[];
  website: string;
  cities: string[];
};

const S = (description?: string) => ({ type: "STRING", ...(description && { description }) });
const I = (description: string) => ({ type: "INTEGER", description });

const SCHEMA = {
  type: "OBJECT",
  properties: {
    taiwan: { type: "BOOLEAN", description: "文章是不是在講台灣的店家" },
    offers: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          brand: S("品牌名稱，用台灣常見的正式寫法，不含分店名，例如「饗食天堂」「燒肉同話」"),
          aliases: { type: "ARRAY", items: S(), description: "文中出現的其他寫法（英文名、簡稱），沒有就空陣列" },
          slug: S("品牌英文或拼音網址代稱，小寫英文和連字號，例如 eatogether、tong-hua"),
          group: S("所屬集團，例如「王品集團」，不知道就空字串"),
          category: { type: "STRING", enum: Object.keys(CATEGORIES) },
          tags: { type: "ARRAY", items: { type: "STRING", enum: Object.keys(TAGS) } },
          perks: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                period: { type: "STRING", enum: ["day", "window", "week", "month", "unknown"] },
                text: S("優惠內容，用自己的話，40 字內"),
                before: { type: "INTEGER", description: "window 時：生日前幾天起可用；沒有填 0" },
                after: { type: "INTEGER", description: "window 時：生日後幾天內可用；沒有填 0" },
              },
              required: ["period", "text", "before", "after"],
            },
          },
          conditions: { type: "ARRAY", items: S("一個條件，30 字內") },
          advance: {
            type: "ARRAY",
            description: "壽星要「事先」做的事",
            items: {
              type: "OBJECT",
              properties: {
                what: S("要做的事，例如「下載 XX App 並註冊會員」「電話訂位」"),
                kind: { type: "STRING", enum: ["beforeMonth", "prevMonthDay", "daysBefore", "none"] },
                day: I("prevMonthDay 時：前一個月的幾號發券；其他填 0"),
                days: I("daysBefore 時：要提前幾天；其他填 0"),
              },
              required: ["what", "kind", "day", "days"],
            },
          },
          minSpend: I("壽星優惠的低消金額（元），沒寫填 0"),
          minPeople: I("至少幾人同行，沒寫填 0"),
          maxPeople: I("人數上限，沒寫填 0"),
          serviceFee: I("服務費百分比，沒寫填 0"),
          room: { type: "STRING", enum: ["yes", "some", "no", "unknown"] },
          roomMinSpend: S("包廂低消，原文沒寫就空字串"),
          roomPeople: S("包廂可坐人數，原文沒寫就空字串"),
          validUntil: S("活動截止日 YYYY-MM-DD，沒寫就空字串"),
          ended: { type: "BOOLEAN", description: "文中明確說已結束" },
          details: {
            type: "ARRAY",
            description: "其他對壽星有用的細節，每項一個短標籤加內容，例如 {k:'證件',v:'需出示身分證'}、{k:'併用',v:'不可與其他優惠併用'}、{k:'外帶',v:'外帶也適用'}、{k:'適用分店',v:'台北信義店除外'}、{k:'領取方式',v:'App 票匣'}、{k:'限制',v:'每桌限一位壽星'}",
            items: { type: "OBJECT", properties: { k: S("標籤，6 字內"), v: S("內容，30 字內") }, required: ["k", "v"] },
          },
          website: S("文中出現的這個品牌官方網址（http 開頭），沒有就空字串，不要猜"),
          diet: { type: "STRING", enum: ["veg", "veg-option", "normal", "unknown"], description: "純素／蔬食品牌=veg；原文寫有素食餐點可選=veg-option；一般餐廳=normal；不是吃的或看不出來=unknown" },
          cities: { type: "ARRAY", items: S(), description: "文中提到這個品牌有分店或適用的縣市，例如「臺北市」「臺中市」；沒寫就空陣列" },
        },
        required: ["brand", "aliases", "slug", "group", "category", "tags", "perks", "conditions", "advance", "minSpend", "minPeople", "maxPeople", "serviceFee", "room", "roomMinSpend", "roomPeople", "validUntil", "ended", "details", "website", "cities", "diet"],
      },
    },
  },
  required: ["taiwan", "offers"],
};

export const RULES = `你是台灣「壽星優惠」資料整理員，用繁體中文（台灣用語）。從文章整理出每個品牌給壽星（生日當天／當月）的優惠。
- 銀行信用卡、聯名卡、電信、支付的「持卡人／用戶生日優惠」不是品牌自己的壽星優惠，不要列。
規則：
- 只整理「壽星／生日」專屬優惠；一般促銷、節慶活動、抽獎不要。只要台灣的店。
- 盡量把細節整理完整：期間、門檻、低消、人數、證件、要不要先加入會員或訂位、領取方式、適用分店、能否併用、外帶、服務費、包廂，原文有寫就要記下來。
- 絕對不要編造：每個數字（折數、金額、人數、天數、日期）都必須原文有寫，沒寫的欄位填 0 或空字串。
- 文字用自己的話精簡改寫，不要整段照抄。
- period（優惠什麼時候可以用）：只有生日當天=day；生日前後幾天、生日起幾天內、生日前幾天內=window（填 before、after 天數，例如「前後 3 天」before=3 after=3、「生日起 7 天內」before=0 after=7）；生日當週=week；整個生日月=month；看不出來=unknown。
  同一品牌不同期間的優惠要分成不同的 perks。
- tags：壽星本人免費或幾人同行一人免費=free-meal；幾歲送幾個=age-count；送餐點／蛋糕／禮物=gift；打折或折價=discount；點數加倍=points。
- category：${Object.entries(CATEGORIES).map(([k, v]) => `${k} ${v.label}`).join("、")}。選最貼切的一個；不只餐廳，美妝、樂園、電影、住宿、購物的壽星優惠也要。
- advance：要先加入會員或下載 App 才能領 → beforeMonth；明寫「每月 N 日發下個月的壽星券」→ prevMonthDay 並填 day；要提前 N 天訂位 → daysBefore 並填 days。
- diet：品牌本身是素食／蔬食餐廳=veg；原文寫「有素食餐點／素食鍋底可選」=veg-option；一般餐廳=normal；不是吃的=unknown。沒寫素食就不要標 veg 或 veg-option。
- room：原文明寫有包廂=yes、部分分店有=some、沒有=no，沒提到=unknown。
- 同一集團的多個品牌要分開列，每個品牌一筆。
- 文章不是在講壽星優惠，offers 回空陣列。`;

export async function extractOffers(ai: GeminiSession, article: { title: string; text: string; date: string }, { only, job = "read", avoid }: { job?: Job; /** 換一個模型讀（二次細讀） */ avoid?: string[]; /** 只整理這些品牌（漏網複查） */ only?: string[] } = {}) {
  const prompt = `${RULES}\n\n文章標題：${article.title}\n文章日期：${article.date}${only?.length ? `\n\n這篇第一次整理時漏了幾個品牌。這次只整理下面這些品牌，其他都不要列；文章沒有寫到它給壽星的優惠就不要列：${only.join("、")}` : ""}\n\n文章內文：\n${article.text}`;
  return ai.json<{ taiwan: boolean; offers: Extracted[] }>(prompt, SCHEMA, { job, avoid });
}

/** 舊資料重新分類（類別變多了）：一次一批 */
/** 包廂、聚餐文章：列出文中有寫到包廂資訊的餐廳品牌（只抄原文有寫的） */
export type RoomFact = { brand: string; room: "yes" | "some" | "no"; roomPeople: string; roomMinSpend: string };
export async function extractRooms(ai: GeminiSession, a: { title: string; text: string }) {
  const S = (d: string) => ({ type: "STRING", description: d });
  const schema = {
    type: "OBJECT",
    properties: {
      items: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            brand: S("餐廳品牌名稱（連鎖品牌名，不要寫分店名）"),
            room: { type: "STRING", enum: ["yes", "some", "no"] },
            roomPeople: S("包廂可坐人數，原文沒寫就空字串"),
            roomMinSpend: S("包廂低消，原文沒寫就空字串"),
          },
          required: ["brand", "room", "roomPeople", "roomMinSpend"],
        },
      },
    },
    required: ["items"],
  };
  const prompt = `下面是一篇台灣的聚餐、包廂餐廳文章。列出文中「明確寫到包廂」的餐廳品牌：
- room：文中寫這個品牌（大多數分店）有包廂＝yes；只寫某間分店有包廂＝some；明寫沒有包廂＝no。沒寫到包廂的品牌不要列。
- 人數、低消原文有寫才填，沒寫就空字串。不要猜。
標題：${a.title}
${a.text.slice(0, 12000)}`;
  return ai.json<{ items: RoomFact[] }>(prompt, schema, { job: "read" });
}

/** 類型：每個品牌從所屬類別的固定選項挑 0～3 個（例如火鍋：個人鍋、共鍋、麻辣鍋） */
export async function classifyStyles(ai: GeminiSession, list: { slug: string; brand: string; category: Category; text: string }[]) {
  const schema = {
    type: "OBJECT",
    properties: { items: { type: "ARRAY", items: { type: "OBJECT", properties: { slug: { type: "STRING" }, styles: { type: "ARRAY", items: { type: "STRING" } } }, required: ["slug", "styles"] } } },
    required: ["items"],
  };
  const prompt = `幫台灣的餐飲品牌標「類型」。每個品牌只能從它那一行列出的選項挑 0～3 個，要你確定才挑（例如火鍋品牌是一人一鍋就是「個人鍋」，大鍋一起吃就是「共鍋」）。不確定就回空陣列，不要猜。手搖飲品牌例外：可以挑 0～5 個，依這個品牌在台灣菜單上主要賣的飲品類型（例如以鮮奶茶出名就選「鮮奶茶」），一樣要你確定才挑。
${list.map((o) => `${o.slug}｜${o.brand}｜選項：${(STYLES[o.category] ?? []).join("、")}｜${o.text}`).join("\n")}`;
  return ai.json<{ items: { slug: string; styles: string[] }[] }>(prompt, schema);
}

export async function classifyOffers(ai: GeminiSession, list: { slug: string; brand: string; group?: string; perks: string }[]) {
  const schema = {
    type: "OBJECT",
    properties: { items: { type: "ARRAY", items: { type: "OBJECT", properties: { slug: { type: "STRING" }, category: { type: "STRING", enum: Object.keys(CATEGORIES) } }, required: ["slug", "category"] } } },
    required: ["items"],
  };
  const prompt = `把下面台灣的品牌分到最貼切的類別。類別：${Object.entries(CATEGORIES).map(([k, v]) => `${k}=${v.label}`).join("、")}。
不確定就選 restaurant。只回傳清單裡的 slug。
${list.map((o) => `${o.slug}｜${o.brand}${o.group ? `（${o.group}）` : ""}｜${o.perks}`).join("\n")}`;
  return ai.json<{ items: { slug: string; category: Category }[] }>(prompt, schema);
}
