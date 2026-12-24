// 菜單價錢：前後端共用的地區定義（價目表常分北、中、南）
export type Region = "north" | "central" | "south" | "east" | "all" | "unknown";
export const REGION_LABEL: Record<Region, string> = { north: "北部", central: "中部", south: "南部", east: "東部", all: "全台", unknown: "未標示地區" };

/** 縣市 → 地區 */
export function regionOfCity(city: string): Region {
  if (/臺北|台北|新北|基隆|桃園|新竹|宜蘭/.test(city)) return "north";
  if (/苗栗|臺中|台中|彰化|南投|雲林/.test(city)) return "central";
  if (/嘉義|臺南|台南|高雄|屏東/.test(city)) return "south";
  if (/花蓮|臺東|台東/.test(city)) return "east";
  return "unknown";
}

/** /api/drink-menus 的一列：[品牌 key, 地區, 品名, 中杯, 大杯, 單一杯型, 熱飲(1/0), 分類, 菜單上的分區標題] */
export type MenuRow = [string, Region, string, number, number, number, 0 | 1, string?, string?];

/** 價目表的統一分類（跨品牌一樣，方便篩選）；跟手搖頁「口味」同一套，再加「其他」 */
export const MENU_CATS = ["純茶", "奶茶", "鮮奶茶", "水果茶", "果汁・冰沙", "咖啡", "黑糖・珍珠", "多多・檸檬", "芋頭・穀物", "氣泡・特調", "點心・輕食", "其他"] as const;

/** 沒有 AI 分類時，用品名猜分類（舊資料用；AI 重讀後以 AI 為準） */
export function catOf(name: string): string {
  const n = name;
  // 點心先判斷（「雞蛋糕」「抹茶蛋糕」不是飲料）
  const drink = /茶|咖啡|拿鐵|鮮奶|牛奶|奶$|汁|飲|冰沙|奶昔|可可|歐蕾|多多|氣泡|蘇打|美式|特調/.test(n);
  // 品名最後是食物（「抹茶蛋糕」「鮮奶麵包」）就是點心，不管前面有沒有茶、奶
  if (/(蛋糕|麵包|吐司|餅乾|鬆餅|可頌|蛋塔|布丁|甜甜圈|司康|貝果|馬芬|瑪德蓮|費南雪|三明治|捲|派|塔)(\s*\(.*\))?$/.test(n)) return "點心・輕食";
  if (!drink && /蛋糕|麵包|吐司|三明治|餅乾|鬆餅|可頌|蛋塔|塔$|派$|布丁|甜甜圈|司康|貝果|馬芬|瑪德蓮|費南雪|捲$|雞蛋糕|熱狗|堡$|麵$|飯$|沙拉|輕食|豬|牛肉|牛五花|鴨胸|雞肉|雞腿|培根|火腿|酸菜|蛋餅/.test(n)) return "點心・輕食";
  // 單品咖啡豆名（耶加雪菲、曼特寧…）
  if (/耶加雪菲|曼特寧|曼巴|肯亞|哥倫比亞|瓜地馬拉|衣索比亞|藝伎|巴拿馬|G1|深焙|淺焙|中焙|手沖|冷萃|單品|莊園/i.test(n)) return "咖啡";
  if (/咖啡|美式|卡布|濃縮|摩卡|coffee|espresso/i.test(n) || (/拿鐵|latte/i.test(n) && !/茶|奶綠|可可|抹茶/.test(n))) return "咖啡";
  if (/黑糖|珍珠|波霸|粉圓|珍奶/.test(n)) return "黑糖・珍珠";
  if (/多多|養樂多|檸檬|金桔|梅子|檸/.test(n)) return "多多・檸檬";
  if (/芋|地瓜|紫米|燕麥|薏仁|紅豆|綠豆|穀|芝麻|花生|杏仁/.test(n)) return "芋頭・穀物";
  if (/氣泡|蘇打|可爾必思|特調|啤|雪碧/.test(n)) return "氣泡・特調";
  if (/冰沙|果汁|汁$|奶昔|思慕昔|smoothie/i.test(n)) return "果汁・冰沙";
  if (/鮮奶|歐蕾|牛奶|拿鐵|厚奶|奶蓋|撞奶/.test(n)) return "鮮奶茶";
  if (/奶茶|奶綠|奶青|奶烏/.test(n)) return "奶茶";
  if (/果|莓|芒|柳橙|柳丁|葡萄|百香|鳳梨|西瓜|蘋果|桃|荔枝|柚|甘蔗|楊枝/.test(n)) return "水果茶";
  if (/茶|烏龍|青|綠|紅|普洱|觀音|翡翠|四季春|金萱|冬瓜|茉莉|蕎麥|桂花|玄米|焙茶|高山|阿里山|大禹嶺|梨山|東方美人/.test(n)) return "純茶";
  return "其他";
}

/** 各品牌的點餐規定（從菜單讀到的） */
export type MenuRules = { sugar?: string; ice?: string; toppings?: { name: string; price: number }[]; notes?: string[] };

/** 沒有這一區的價目時，先看價錢最接近的鄰區（很多品牌只分「北部」和「中南部」） */
const NEAR: Partial<Record<Region, Region[]>> = { central: ["south"], south: ["central"], east: ["north"] };

/** 依地區挑價目：同地區 → 全台 → 未標示 → 鄰區 → 其他地區（要標出是哪一區） */
export function pickRegion(rows: MenuRow[], region: Region): { rows: MenuRow[]; region: Region } {
  // 不知道你在哪：先看全台價，再看北部（有分區的品牌多半以北部為主）
  for (const r of (region === "unknown" ? ["all", "north", "unknown"] : [region, "all", "unknown", ...(NEAR[region] ?? [])]) as Region[]) {
    const hit = rows.filter((x) => x[1] === r);
    if (hit.length) return { rows: hit, region: r };
  }
  const first = rows[0]?.[1] ?? "unknown";
  return { rows: rows.filter((x) => x[1] === first), region: first };
}
export const priceOf = (r: MenuRow) => r[4] || r[5] || r[3]; // 大杯優先（手搖最常點大杯）
