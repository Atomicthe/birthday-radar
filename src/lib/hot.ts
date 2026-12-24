import { kindOfQuery } from "./compare";

/**
 * 「可能暢銷」的依據，全部是公開資料，不是我們自己的銷售數字：
 * 1. 熱門搜尋：萬家福線上購物首頁列的字，讀價格時順便抄，會跟著換季更新
 * 2. 熱銷榜：全聯、萬家福的銷售排行（媒體刊出的名次），對到品名就標 👑
 * 3. 其他的照日常常買的順序（EVERYDAY，人工排的）
 */

/** 還沒讀到熱門搜尋時用的（2026-12-24 抄自萬家福線上購物首頁） */
export const HOT_WORDS = ["火鍋", "禮盒", "餅乾", "泡麵", "巧克力", "飲料", "衛生紙", "米", "年菜", "洋芋片"];
/** 範圍比較大的字，一個字對到好幾種 */
const WIDE: [RegExp, string[]][] = [
  [/火鍋/, ["hotmeat", "hotpot", "broth"]],
  [/^飲料$/, ["tea", "soda"]],
  [/^[白好]?米$/, ["rice"]],
  [/年菜|年貨|圍爐/, ["t-newyear"]],
  [/聖誕|跨年/, ["t-xmas"]],
  [/^咖啡$/, ["drip", "canned"]],
  [/^零食$/, ["cookie", "chips"]],
  [/^冰品?$/, ["ice"]],
];
/** 有熱銷榜的種類：會被排名，本來就是賣得多的。鮮奶沒有榜，但幾乎每次買菜都會買，人工放進來 */
const RANKED = ["milk", "ramen", "cookie", "senbei", "choco", "dumpling", "chips"];
export const hotKinds = (words: string[] = HOT_WORDS): string[] => [...new Set([...words.flatMap((w) => WIDE.find(([r]) => r.test(w))?.[1] ?? kindOfQuery(w)?.key ?? []), ...RANKED])];

/** 日常常買的順序 */
const EVERYDAY = "tissue ramen milk t-newyear cookie dumpling rice chips choco tea soda egg senbei hotmeat hotpot tangyuan broth ice t-xmas t-coffee yogurt soy bun water laundry oil shrimp fish chicken tofu shampoo body canned drip cheese capsule dish paste radish pancake nugget candy juice flavor noodle sauce oat tuna pad t-points".split(" ");

/** 排序用：熱門的（0）→ 日常常買的（1）→ 其他（2），同一級照 EVERYDAY */
export function hotRank(hot: string[]): (key: string) => [number, number] {
  const set = new Set(hot);
  return (key) => {
    const at = EVERYDAY.indexOf(key);
    return [set.has(key) ? 0 : at >= 0 ? 1 : 2, at < 0 ? 999 : at];
  };
}

/** 熱銷榜出處 */
export const HOT_SOURCES = [
  { t: "全聯泡麵", url: "https://supertaste.tvbs.com.tw/hot/357887" },
  { t: "全聯糖果餅乾", url: "https://supertaste.tvbs.com.tw/hot/358378" },
  { t: "全聯水餃", url: "https://supertaste.tvbs.com.tw/pack/358471" },
  { t: "萬家福泡麵", url: "https://www.bnext.com.tw/article/93392/wanjiafu-instant-noodle-ranking-2026-uni-president" },
];
type Rank = [number, RegExp, RegExp?];
/** 榜名、名次。只標跟榜上同一款的（口味不同不算）；同一個商品上兩個榜，用前面那個 */
const LISTS: [string, Rank[]][] = [
  ["全聯泡麵", [[1, /來一客.*鮮蝦魚板/], [2, /統一.{0,4}肉燥/, /米粉|冬粉|辣|乾拌/], [3, /味味A.*排骨雞/i, /乾麵|醬/], [4, /維力.*炸醬麵/, /辣|蔥/], [5, /滿漢大餐.*蔥燒牛肉/], [6, /農心.*辛拉麵|^辛拉麵/, /起司|奶油|醬|辣白|黑|炒|海鮮|金/], [7, /統一.{0,4}蔥燒牛肉/, /滿漢/], [8, /味味麵.*肉燥/]]],
  ["全聯餅乾", [[1, /旺旺.*仙貝/, /海苔|黑/], [2, /科學麵.*(?:mini|迷你|家庭號)/i], [3, /樂事.*組合包/], [4, /品客.*原味/]]],
  ["全聯糖果", [[1, /77.{0,3}乳加/, /濃巧酥|巧菲斯|雙享/], [2, /airwaves/i], [3, /士力架/, /冰|燕麥|杏仁/], [4, /明治.*(?:cacao|可可).{0,3}86/i], [5, /健達.*繽紛樂/, /黑|白|white/i]]],
  ["全聯水餃", [[1, /及第.*豬肉.*水餃|及第.*水餃.*豬肉/, /手工|捏花|韭菜|玉米|高麗菜/], [2, /及第.*韭菜/, /手工|捏花/], [3, /奇美.*熟水餃/, /蔬食|素|鮮肉|韭菜|玉米/], [4, /義美.*水餃.*高麗菜|義美.*高麗菜.*水餃/, /手工|家常/], [5, /文富.*餛飩/], [6, /及第.*瓜仔雞/], [7, /灣仔碼頭.*高麗菜/, /煎餃|鮮筍|蝦/], [8, /及第.*高麗菜.*捏花|及第.*捏花.*高麗菜/], [9, /義美.*手工.*高麗菜|義美.*高麗菜.*手工/], [10, /禎祥.*鍋貼/]]],
  ["萬家福國產泡麵", [[4, /科學麵.*原味/], [6, /台酒.*花雕雞/], [9, /滿漢大餐.*麻辣鍋牛/], [10, /統一.*鮮蝦麵/]]],
  ["萬家福進口泡麵", [[2, /農心.*海鮮烏龍/], [3, /不倒翁.*起司拉麵/], [4, /安城湯?麵/], [5, /營多.*極品炒麵/], [6, /小雞麵.*雞汁/], [7, /小雞麵.*香辣/], [8, /三養.*火辣雞肉.*(?:奶油|白醬)/, /粉紅/], [9, /三養.*火辣雞肉.*炒麵/, /醬|奶油|起司|湯/]]],
];
/** 品名有沒有上熱銷榜 */
export function hotItem(name: string): { list: string; no: number } | undefined {
  for (const [list, ranks] of LISTS) {
    const r = ranks.find(([, re, not]) => re.test(name) && !not?.test(name));
    if (r) return { list, no: r[0] };
  }
  return undefined;
}
