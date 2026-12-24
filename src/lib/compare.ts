/**
 * 超市比價：頁面和 agent 共用的純規則（不花 AI）。
 * - 規格：從品名抄出總共幾克、幾毫升、幾抽、幾片、幾入
 * - 同款：品牌、口味、規格都一樣才算；寧可少對，不能把不同的東西說成同一個
 * - 同類：鮮奶跟鮮奶、衛生紙跟衛生紙，換算成單位價格（每 100 毫升、每 100 抽…）再比
 */

/** 總共有多少：克、毫升、抽、片、入（顆、包、瓶都算入） */
export type Size = Partial<Record<Dim, number>>;
export type Dim = "g" | "ml" | "抽" | "片" | "入";

const UNIT: [RegExp, Dim, number][] = [
  [/^(?:kg|公斤|千克|kilogram)$/, "g", 1000],
  [/^(?:g|gm|公克|克)$/, "g", 1],
  [/^(?:l|公升|升|liter)$/, "ml", 1000],
  [/^(?:ml|毫升|cc|西西)$/, "ml", 1],
  [/^[抽張]$/, "抽", 1],
  [/^片$/, "片", 1],
];
const COUNT = "(?:入|包|瓶|盒|罐|袋|條|顆|粒|枚|捲|卷|杯|支|串|組|片|抽|bottle|pack|box|can|bag|pc)";
const MEASURE = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(kg|公斤|千克|gm|g|公克|克|l|公升|升|ml|毫升|cc|抽|張|片)(?!(?!x\s*\d)[a-z])((?:\s*[x*×]\s*\d+\s*${COUNT}*)*)(?:贈\s*(\d+)\s*片)?`, "g");
const PIECES = new RegExp(String.raw`(\d+)\s*(?:入|包|瓶|盒|罐|袋|條|顆|粒|枚|捲|卷|杯|支)(?![a-z])`);
export const clean = (s: string) => s.normalize("NFKC").toLowerCase().replace(/&plusmn;|±/g, "±").replace(/±\s*\d+\s*%?\s*(?:g|克)?/g, "").replace(/(\d),(?=\d{3})/g, "$1").replace(/&[a-z#0-9]+;/g, " ").replace(/每[盒箱組]\s*(\d+)\s*包\s*\/?\s*每包\s*(\d+(?:\.\d+)?)\s*(g|公克|克)/g, "$2$3x$1包");

/** 品名 → 規格。同一種單位寫了兩次（「243g(9入*27g)」）只算第一個；「40g+40g」相加 */
export function sizeOf(name: string): Size {
  const s = clean(name);
  const out: Size = {};
  let end = -1;
  for (const m of s.matchAll(MEASURE)) {
    // 「250~300g」這種範圍不能拿來換算
    if (/[~～-]\s*$/.test(s.slice(0, m.index)) && /\d\s*(?:g|ml|kg|公克|克)?\s*[~～]\s*$/.test(s.slice(0, m.index))) return {};
    const [, d, k] = UNIT.find(([r]) => r.test(m[2]))!;
    const times = [...m[3].matchAll(/\d+/g)].map((x) => Number(x[0]));
    const each = Number(m[1]) * k;
    const total = times.reduce((a, b) => a * b, each) + Number(m[4] ?? 0);
    const plus = out[d] !== undefined && /^\s*\+[^\d]*$/.test(s.slice(end, m.index));
    if (out[d] === undefined) out[d] = total;
    else if (plus) out[d]! += total;
    end = m.index + m[0].length;
    if (times.length && out.入 === undefined) out.入 = times.reduce((a, b) => a * b, 1);
  }
  const n = s.replace(MEASURE, " ").match(PIECES) ?? s.match(PIECES);
  if (out.入 === undefined && n) out.入 = Number(n[1]);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v > 0 && Number.isFinite(v))) as Size;
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * 0.02;
/** 線上購物另外標的規格（「200ml x 1 x 24」）跟品名對一次：兜不起來就不換算 */
export function mergeSize(name: string, variant: string): Size {
  const a = sizeOf(name);
  // 「250ml毫升 x 1 x 6Bottle瓶」「100PC抽 x 1 x 24PC包」「1PC粒 x 1 x 10PC粒」
  const v = clean(variant).match(/^([\d.]+)\s*([a-z]*)\s*([\u4e00-\u9fff]*)\s*x\s*(\d+)\s*x\s*(\d+)/);
  if (!v) return a;
  const u = UNIT.find(([r]) => r.test(v[2]) || r.test(v[3]));
  if (!u) {
    // 沒寫重量的：一組幾顆、幾入（品名有寫就用品名的）
    const n = /^[顆粒枚入包]$/.test(v[3]) ? Number(v[1]) * Number(v[4]) * Number(v[5]) : 0;
    return a.入 || !(n > 1) ? a : { ...a, 入: n };
  }
  const [, d, k] = u;
  const n = Number(v[4]) * Number(v[5]);
  const total = Number(v[1]) * k * n;
  if (!(total > 0)) return a;
  const mine = a[d];
  // 品名只寫單瓶、規格寫一組 24 瓶；或品名寫 200g×3、規格只寫 200g
  const big = mine === undefined || near(mine, total) || near(mine * n, total) ? total : near(mine, total * (a.入 ?? 1)) ? mine : 0;
  if (!big) return {};
  return { ...a, [d]: Math.round(big * 100) / 100, ...(n > 1 && { 入: n }) };
}

/* ───────── 同款 ───────── */

/** 拿掉不影響「是不是同一個東西」的字：包裝、形容詞、線上購物的備註 */
const NOTE = /※.*$|\[[^\]]*箱購[^\]]*\]|\([^)]*(?:箱購|無法保證|依實際|非基改|到貨)[^)]*\)|到貨效期.*$/g;
const FILL = /口味|風味|補充包|補充瓶|補充罐|瓶裝|袋裝|盒裝|罐裝|包裝|家庭號|量販包|隨手包|分享包|隨手|分享|手包|飲品|經典|嚴選|精選|特選|高品質|健康|超優|專用|日式|全新|升級版|加強型|環保|洗衣液|冷藏|冷凍|新鮮|獨家|限定|成分無調整|無調整|味|裝|型|款|香氛|pet|tp|can|\bnew\b/g;
const SAME_WORD: [RegExp, string][] = [[/鮮奶/g, "鮮乳"], [/起士|乳酪|芝士/g, "起司"], [/洗髮精/g, "洗髮乳"], [/沐浴精|沐浴露/g, "沐浴乳"], [/衞/g, "衛"], [/臺/g, "台"], [/無加糖|無添加糖|不加糖/g, "無加糖"], [/抽取式花紋/g, "抽取式"], [/妳|你/g, "你"]];
/** 差這些就是不同的東西：一邊有、另一邊沒有也不算同款 */
const DIFFER = /有機|豆漿|豆奶|豆乳|全脂|低脂|脫脂|減脂|無糖|低糖|減糖|微糖|半糖|無加糖|原味|無香|低香|微香|減鹽|薄鹽|低鈉|高鈣|高纖|高蛋白|益生菌|葡萄糖胺|葉黃素|膠原|玫瑰|薰衣草|茉莉|薄荷|檸檬|柑橘|柚|橙|草莓|藍莓|蔓越莓|蘋果|葡萄(?!糖|籽)|水蜜桃|芒果|鳳梨|香蕉|椰|香草|巧克力|抹茶|焦糖|黑糖|蜂蜜|花生|芝麻|杏仁|核桃|紅豆|綠豆|芋|地瓜|海苔|起司|奶油|蒜|洋蔥|蔥|泡菜|咖哩|番茄|麻辣|香辣|辣|椒麻|川香|胡椒|松露|燒烤|炭烤|鹽酥|海鮮|牛肉|豬肉|雞肉|鮭|鮪|鯖|蝦|蟹|素食|全素|男|女|兒童|寶寶|嬰|日用|夜用|護墊|量多|加長|茶樹|檜木|皂香|白麝香|櫻花|小蒼蘭|除臭|抗敏|亮白|咖啡|紅茶|綠茶|烏龍|奶茶|可可|黑麥|燕麥|薏仁|糙米|紫米|白米|壽司米|橄欖|葵花|芥花|玄米|藜麥|山藥|南瓜|紫薯|菇|白巧|黑白|濃縮|玻尿酸|鎖白|美味|透氣|散熱/g;
const strip = (n: string) => SAME_WORD.reduce((s, [r, to]) => s.replace(r, to), clean(n).replace(NOTE, ""));
/** 品名主體：去掉規格、包裝用語、標點 */
export const nameKey = (n: string) => strip(n).replace(MEASURE, " ").replace(new RegExp(PIECES.source, "g"), " ").replace(/\d+(?:\.\d+)?\s*(?:cm|公分|%|°c|℃)/g, " ").replace(FILL, "").replace(/[^\u4e00-\u9fffa-zㄅ-ㄩ]/g, "");
const words = (n: string) => new Set([...strip(n).matchAll(DIFFER)].map((m) => m[0]));
const latin = (n: string) => new Set(clean(n).replace(MEASURE, " ").match(/[a-z]{3,}/g) ?? []);
const cm = (n: string) => clean(n).match(/(\d+(?:\.\d+)?)\s*(?:cm|公分)/)?.[1];
/** 褲子、手套的尺寸（L 和 XL 不是同一個東西）；別的商品不看，免得「1L」也算 */
const fit = (n: string) => (/褲|手套|襪/.test(n) ? [...clean(n).matchAll(/(?<![a-z\d.])(x{0,3}l|m|s)(?![a-z])/g)].map((m) => m[1]).join("-") : "");

/** 兩邊各自多出來的字（不看順序：「鮮乳-成分無調整」＝「成分無調整鮮乳」） */
function extra(a: string, b: string): [string, string] {
  const m = new Map<string, number>();
  for (const c of b) m.set(c, (m.get(c) ?? 0) + 1);
  let left = "";
  for (const c of a) {
    const v = m.get(c) ?? 0;
    if (v) m.set(c, v - 1);
    else left += c;
  }
  let right = "";
  for (const c of b) {
    const v = m.get(c) ?? 0;
    if (v) {
      right += c;
      m.set(c, v - 1);
    }
  }
  return [left, right];
}
const han = (s: string) => s.replace(/[a-z]/g, "");

/** 沒寫也等於有：「高品質鮮乳」就是全脂、「高鈣起司」就是原味 */
const DEFAULT = /全脂|原味/g;
/** 比對用的特徵：每個品名只算一次 */
export type Feat = { key: string; /** 去掉「全脂」「原味」以後 */ bare: string; words: Set<string>; latin: Set<string>; cm?: string; fit: string };
export const featOf = (n: string): Feat => ({ key: han(nameKey(n)), bare: han(nameKey(strip(n).replace(DEFAULT, ""))), words: words(n), latin: latin(n), cm: cm(n), fit: fit(n) });

/** 品名是不是同一款（規格另外比）。回傳相像程度；0＝不是 */
export function sameFeat(a: Feat, b: Feat): number {
  const only = [...a.words].filter((w) => !b.words.has(w)).concat([...b.words].filter((w) => !a.words.has(w)));
  // 只差一個「全脂」「原味」，另一邊沒有寫別種脂肪、口味
  const plain = only.length === 1 && (only[0] === "全脂" || only[0] === "原味");
  if (only.length && !plain) return 0;
  const [x, y] = plain ? [a.bare, b.bare] : [a.key, b.key];
  if (x.length < 3 || y.length < 3) return 0;
  if ((a.cm && b.cm && a.cm !== b.cm) || a.fit !== b.fit) return 0;
  const [la, lb] = [a.latin.size, b.latin.size];
  if (la && lb && ![...a.latin].some((w) => b.latin.has(w))) return 0;
  const [ex, ey] = extra(x, y);
  // 兩邊都有對方沒有的字＝多半是不同口味、不同品牌（英文品牌也算：「Casa 奶茶」和「3點1刻 奶茶」）
  if ((ex || (la && !lb)) && (ey || (lb && !la))) return 0;
  const more = (ex || ey).length;
  return more <= Math.min(4, Math.min(x.length, y.length) * 0.45) ? 1 - more / (x.length + y.length) : 0;
}
export const sameName = (a: string, b: string) => sameFeat(featOf(a), featOf(b));
/* ───────── 同品牌 ───────── */

/** 開頭不是品牌的字：產地、形容詞、口味、東西本身 */
const NOT_BRAND = /^(?:義大|日本|韓國|韓式|日式|美國|澳洲|紐西|台灣|臺灣|法國|德國|瑞士|泰國|越南|印尼|加拿|挪威|智利|英國|西班|杜拜|冷凍|冷藏|抗菌|除菌|香水|香氛|植物|草本|天然|自然|有機|健康|經典|精選|特選|特級|嚴選|極致|超級|超值|迷你|綜合|黃金|黑金|皇家|職人|履歷|產銷|全素|素食|無糖|即溶|深層|浴廁|隨掛|廚房|衣物|科研|牙周|舒酸|胺基|萌髮|活力|檸檬|草莓|蘋果|玫瑰|橄欖|花生|抹茶|紅豆|綠豆|番茄|蛋黃|牛奶|奶油|焦糖|咖啡|淬釀|御膳|白巧|黑巧|毫升|巧克|醬拌|手工|原味|香濃|純粹|頂級|雙層|三層|四層|五層|抽取)/;
const NOT_LATIN = /^(?:new|fsc|bio|the|mini|pro|pet|premium|kg|ml|gx|xl)$/;
/** 品名開頭的品牌：英文字和後面兩個中文字各算一個（「DARLIE好來」＝darlie、好來） */
export function brandKeys(n: string): string[] {
  const s = clean(n).replace(/^[\s【[]+([^】\]]*)[】\]]\s*/, "$1").trim();
  const en = s.match(/^[a-z][a-z'’.&-]*[a-z]/)?.[0].replace(/[^a-z&]/g, "");
  const zh = s.replace(/^[^\u4e00-\u9fff]+/, "").match(/^[\u4e00-\u9fff]{2}/)?.[0];
  return [en && !NOT_LATIN.test(en) ? en : "", zh && !NOT_BRAND.test(zh) ? zh : ""].filter(Boolean);
}

const DIMS: Dim[] = ["g", "ml", "抽", "片", "入"];
/** 主要的規格（克 → 毫升 → 抽 → 片 → 入） */
export const mainDim = (s: Size): Dim | undefined => DIMS.find((d) => s[d]);
export const sameSize = (a: Size, b: Size) => {
  const d = mainDim(a);
  return d !== undefined && d === mainDim(b) && near(a[d]!, b[d]!);
};

/* ───────── 同類：換算單位價格 ───────── */

export type Kind = {
  key: string;
  label: string;
  emoji: string;
  /** 看哪幾類商品 */
  in: string[];
  re: RegExp;
  not?: RegExp;
  /** 用什麼換算。g 和 ml 一起比的（優酪乳、洗衣精）密度都接近 1 */
  by: Dim[];
  /** 每多少算一次價格 */
  per: number;
  /** 單位怎麼寫：每 100 毫升 */
  unit: string;
  /** 總量至少要這麼多（擋掉寫錯規格、試用包） */
  min: number;
  /** 不放在「依商品比價」的格子裡，只在點開商品、搜尋時用 */
  minor?: true;
};
const G100 = { by: ["g"] as Dim[], per: 100, unit: "100 克" };
const M100 = { by: ["ml"] as Dim[], per: 100, unit: "100 毫升" };
const GM100 = { by: ["g", "ml"] as Dim[], per: 100, unit: "100 克" };
/** 常買的東西。順序＝畫面順序 */
export const KINDS: Kind[] = [
  { key: "milk", label: "鮮奶", emoji: "🥛", in: ["chill"], re: /鮮乳|鮮奶|純牛乳/, not: /鮮奶油|豆奶|豆漿|豆乳|保久|調味|優格|布丁|茶|咖啡|可可|巧克力|草莓|麥芽|果汁|木瓜|香蕉|羊|泡芙|饅頭|吐司|霜/, ...M100, min: 180 },
  { key: "egg", label: "雞蛋", emoji: "🥚", in: ["chill", "fresh"], re: /殼蛋|雞蛋|鮮蛋|洗選蛋|白蛋|紅蛋/, not: /豆腐|麵|捲|液|皮蛋|鹹|茶葉|滷|糕|瑪|布丁|蛋白|蒸|餅|溫泉|心蛋|鵪|鴨|沙拉|豆奶|口味|風味/, by: ["入"], per: 1, unit: "顆", min: 4 },
  { key: "soy", label: "豆漿", emoji: "🫘", in: ["chill", "drink"], re: /豆漿|豆奶|豆乳/, not: /粉|優格|布丁|鍋|沖|燕麥|麥片|冰|霜|湯|\d入\)?$/, ...M100, min: 180 },
  { key: "yogurt", label: "優酪乳・優格", emoji: "🍶", in: ["chill"], re: /優酪|優格/, not: /醬|餅|冰|霜|麵包|粉|慕斯|乳酸/, ...GM100, min: 90 },
  { key: "cheese", label: "起司", emoji: "🧀", in: ["chill"], re: /起司|乳酪|起士/, not: /糕|餅|捲|泡芙|包|抹醬|鍋|魚|香腸|薯|點心|球|棒|熱狗|蛋|麵/, ...G100, min: 80 },
  { key: "tofu", label: "豆腐", emoji: "◻️", in: ["chill"], re: /豆腐/, not: /臭|乳|鍋|魚|芙蓉|雞蛋豆腐|蛋豆腐|凍|油|皮|干|麻婆|花|堡|排/, ...G100, min: 200 },
  { key: "chicken", label: "雞胸肉", emoji: "🍗", in: ["fresh", "frozen"], re: /雞(?:清)?胸/, not: /即食|舒肥|雞塊|丸|條|鬆|乾|薄片|串|犬|貓|凍乾|沙拉|香腸|排|口味|風味|酥|炸|麵|飯/, ...G100, min: 150 },
  { key: "dumpling", label: "水餃", emoji: "🥟", in: ["frozen", "chill"], re: /水餃/, not: /皮|醬|湯/, ...G100, min: 300 },
  { key: "ice", label: "冰淇淋", emoji: "🍨", in: ["frozen"], re: /冰淇淋|雪糕/, not: /餅乾|甜筒杯|粉/, ...GM100, min: 60 },
  { key: "rice", label: "白米", emoji: "🍚", in: ["pantry"], re: /(?:白|香|越光|壽司|胚芽|蓬萊|長[秈秋]|梗|稉|好|皇家|外銷[^)]{0,6}|池上[^)]{0,4}|履歷|等)米/, not: /漿|奶|粉|餅|飯|棒|酥|茶|麵|飲|燕麥|片|醋|酒|糕|果|糙|黑|紫|紅|糯|小米|玉米|藜|油|香米香/, by: ["g"], per: 1000, unit: "公斤", min: 900 },
  { key: "ramen", label: "泡麵", emoji: "🍜", in: ["pantry"], re: /(?:湯|拌|乾|炒|冬粉|肉骨茶|牛肉|豚骨|碗|杯|桶|袋|泡|手打|速食|排骨|雞|海鮮|泡菜|沙茶|肉燥)麵|速食麵|科學麵|味味[麵一A]|滿漢大餐|來一客|阿Q|辛拉麵|泡麵|拉麵.*(?:碗|杯|桶|袋|\d\s*入|x\s*\d)/i, not: /醬|關東|陽春|刀削|義大利麵(?!.*[包碗])|麵條|麵線|湯底|高湯|細麵|粗麵|白麵|鍋燒|油麵|烏龍麵|餅|脆/, ...G100, min: 60 },
  { key: "noodle", label: "麵條", emoji: "🍝", in: ["pantry"], re: /麵條|關東麵|關東細麵|陽春麵|細麵|白麵|家常麵|意麵|刀削麵|義大利(?:直)?麵|麵線/, not: /醬|湯|泡|杯|碗|肉燥|乾拌|拌麵|冷凍|風味|口味|即食|料理包|調理/, ...G100, min: 200 },
  { key: "oil", label: "食用油", emoji: "🫗", in: ["pantry"], re: /(?:葵花|芥花|大豆|沙拉|玄米|橄欖|葡萄籽|花生|調合|調和|苦茶|酪梨|健康|菜籽|椰子|葵)油/, not: /醬|膏|酥|餅|噴霧|麵|鮪|沙丁|辣|拌/, ...M100, min: 200 },
  { key: "sauce", label: "醬油", emoji: "🧂", in: ["pantry"], re: /醬油|蔭油/, not: /膏|露|餅|湯|麵|風味|口味|淋|醬油醬|拌|昆布/, ...M100, min: 150 },
  { key: "tuna", label: "鮪魚罐頭", emoji: "🥫", in: ["pantry"], re: /鮪魚/, not: /沙拉醬|鬆|抹醬|飯|貓|犬/, ...G100, min: 60 },
  { key: "oat", label: "燕麥片", emoji: "🥣", in: ["drink", "pantry"], re: /燕麥片|麥片|燕麥(?=[(（]|$)/, not: /飲|奶|餅|棒|濃湯|脆|粥|\d入/, ...G100, min: 300 },
  { key: "powder", label: "奶粉", emoji: "🍼", in: ["drink", "care"], re: /奶粉/, not: /羊|隨手|饅頭|幼兒|嬰|成長|葡萄糖胺/, ...G100, min: 500 },
  { key: "drip", label: "濾掛咖啡", emoji: "☕", in: ["drink"], re: /濾掛|濾泡式?咖啡|掛耳/, not: /濾紙|濾杯/, by: ["入"], per: 1, unit: "包", min: 5 },
  { key: "tea", label: "瓶裝茶", emoji: "🍵", in: ["drink"], re: /(?:綠|紅|麥|青|烏龍|清|煎|抹|花|奶|茉莉|分解|普洱|包種|四季春|油切)茶|鐵觀音|茉莉蜜|玉露/, not: /粉|茶包|沖|茶葉|茶磚|立體|三角|隨手|糖|膠囊/, ...M100, min: 250 },
  { key: "soda", label: "汽水可樂", emoji: "🥤", in: ["drink"], re: /可樂|汽水|雪碧|沙士|七喜|芬達/, not: /可樂果|糖|軟糖|餅/, ...M100, min: 200 },
  { key: "water", label: "瓶裝水", emoji: "💧", in: ["drink"], re: /礦泉水|純水|鹼性|離子水|天然水|飲用水|泉水|海洋深層水/, not: /氣泡|果汁|機|濾/, ...M100, min: 300 },
  { key: "chips", label: "洋芋片", emoji: "🥔", in: ["snack"], re: /洋芋片|薯片|品客|樂事/, not: /倍樂事|巧克力/, ...G100, min: 30 },
  { key: "tissue", label: "抽取式衛生紙", emoji: "🧻", in: ["home"], re: /衛生紙/, not: /濕|廚房|擦手|捲筒|平版|口袋|面紙/, by: ["抽"], per: 100, unit: "100 抽", min: 300 },
  { key: "laundry", label: "洗衣精", emoji: "🧺", in: ["home"], re: /洗衣(?:精|液|乳|露|凝露)/, not: /膠囊|洗衣球|皂|槽|粉|貼身|冷洗|手洗/, ...GM100, min: 500 },
  { key: "capsule", label: "洗衣膠囊", emoji: "🫧", in: ["home"], re: /洗衣(?:膠囊|球)|洗衣凝珠/, not: /清潔槽|袋/, by: ["入"], per: 1, unit: "顆", min: 8 },
  { key: "dish", label: "洗碗精", emoji: "🍽️", in: ["home"], re: /洗碗精|洗潔精|洗碗液|洗潔劑|食器/, not: /洗碗機|海綿|粉|布/, ...GM100, min: 250 },
  { key: "shampoo", label: "洗髮乳", emoji: "🧴", in: ["care"], re: /洗髮|髮浴/, not: /潤髮|護髮|旅行|組|染|乾洗髮|帽/, ...GM100, min: 180 },
  { key: "body", label: "沐浴乳", emoji: "🛁", in: ["care"], re: /沐浴(?:乳|露|精|膠)|沐浴油/, not: /球|旅行|組|皂|巾/, ...GM100, min: 200 },
  { key: "paste", label: "牙膏", emoji: "🪥", in: ["care"], re: /牙膏/, not: /牙刷|組|兒童/, ...G100, min: 60 },
  { key: "pad", label: "衛生棉", emoji: "🌸", in: ["care"], re: /衛生棉|御守棉|抑菌棉|超熟睡/, not: /棉條|護墊|褲|棉棒|月亮|杯/, by: ["片"], per: 1, unit: "片", min: 6 },
  { key: "flavor", label: "調味乳・保久乳", emoji: "🧃", in: ["chill", "drink"], re: /保久乳|調味[牛]?乳|(?:牛|果汁|蘋果|麥芽|巧克力|木瓜|草莓|香蕉|高鈣)[牛]?(?:乳|奶)(?!粉|糖|酪)/, not: /粉|餅|糖|酪|優|茶|咖啡|麵包|吐司|泡芙|霜|冰|片|沐浴/, ...M100, min: 180, minor: true },
  { key: "juice", label: "果汁", emoji: "🧃", in: ["drink"], re: /果汁|柳橙汁|葡萄汁|蘋果汁|原汁|檸檬汁|蔬果汁|番茄汁/, not: /粉|糖|牛[乳奶]|軟糖|凍|濃縮汁/, ...M100, min: 180, minor: true },
  { key: "instant", label: "即溶咖啡", emoji: "☕", in: ["drink"], re: /[二三]合一.*咖啡|咖啡.*[二三]合一|即溶.*咖啡|咖啡.*隨身包|(?:拿鐵|白咖啡).*\d+\s*g?\s*[x*]\s*\d+/i, not: /奶茶|膠囊|濾掛|瓶/, by: ["入"], per: 1, unit: "包", min: 5, minor: true },
  { key: "cookie", label: "餅乾", emoji: "🍪", in: ["snack"], re: /餅乾|蘇打餅|夾心|捲心酥|威化|曲奇|酥餅|薄餅|煎餅|可口美酥|蛋捲|葡萄餅|全麥餅|消化餅|脆餅/, not: /犬|貓|狗|禮盒/, ...G100, min: 40, minor: true },
  { key: "senbei", label: "仙貝・米果", emoji: "🍘", in: ["snack"], re: /仙貝|米果|雪餅/, not: /綜合果|堅果|禮盒|寶寶|嬰/, ...G100, min: 40, minor: true },
  { key: "choco", label: "巧克力", emoji: "🍫", in: ["snack"], re: /巧克力|可可脂|金莎|kitkat|m&m|乳加|繽紛樂/i, not: /餅|棒|捲|球(?!.*金莎)|派|酥|奶|威化|果凍|禮盒|糕|口味|風味|脆|乖乖/, ...G100, min: 30, minor: true },
  { key: "nuts", label: "堅果", emoji: "🥜", in: ["snack"], re: /堅果|腰果|杏仁果|核桃|開心果|夏威夷豆|花生(?!糖|醬|酥|捲)|瓜子/, not: /飲|棒|餅|糖|酥|塔|巧克力/, ...G100, min: 40, minor: true },
  { key: "sausage", label: "香腸・熱狗", emoji: "🌭", in: ["frozen", "chill", "fresh"], re: /香腸|熱狗|德國腸|培根/, not: /包|堡|餅|飯|麵/, ...G100, min: 100, minor: true },
  { key: "hotpot", label: "火鍋料", emoji: "🍲", in: ["frozen", "chill"], re: /貢丸|魚丸|花枝丸|魚餃|蛋餃|燕餃|蝦餃|火鍋料|黑輪|甜不辣|魚豆腐|蟹味棒/, not: /湯底|高湯/, ...G100, min: 80, minor: true },
  { key: "soften", label: "柔軟精", emoji: "🧺", in: ["home"], re: /柔軟精|護衣精|衣物柔軟/, not: /紙|片/, ...GM100, min: 400, minor: true },
  { key: "bead", label: "衣物芳香豆", emoji: "🌸", in: ["home"], re: /芳香豆|香香豆|護衣留香珠/, not: /洗衣球/, ...GM100, min: 100, minor: true },
  { key: "facial", label: "濕紙巾", emoji: "🧻", in: ["home", "care"], re: /濕紙巾|濕巾|柔濕巾|濕式衛生紙/, not: /拖|地板|馬桶|鏡片/, by: ["抽"], per: 10, unit: "10 抽", min: 20, minor: true },
  { key: "floor", label: "地板・浴廁清潔劑", emoji: "🧽", in: ["home"], re: /地板清潔劑|浴廁|浴室.*清潔|馬桶清潔|廚房.*清潔劑|漂白/, not: /布|刷|巾|球|錠/, ...GM100, min: 250, minor: true },
  { key: "handwash", label: "洗手乳", emoji: "🫧", in: ["care", "home"], re: /洗手(?:乳|慕斯|露|液)/, not: /組/, ...GM100, min: 150, minor: true },
  { key: "rinse", label: "潤髮・護髮", emoji: "🧴", in: ["care"], re: /潤髮|護髮|潤絲/, not: /油|噴霧|免沖|洗髮|雙效|染|精華/, ...GM100, min: 150, minor: true },
  { key: "mouth", label: "漱口水", emoji: "🪥", in: ["care"], re: /漱口水/, ...GM100, min: 200, minor: true },
  { key: "liner", label: "護墊", emoji: "🌸", in: ["care"], re: /護墊/, not: /褲/, by: ["片"], per: 1, unit: "片", min: 10, minor: true },
  { key: "diaper", label: "成人紙尿褲・看護墊", emoji: "🩲", in: ["care"], re: /(?:復健|紙尿|內|活力|照護|安心|成人).{0,6}褲|看護墊/, not: /衛生棉|安睡褲|女|三槍|宜而爽/, by: ["片"], per: 1, unit: "片", min: 5, minor: true },
  // ── 有兩家以上同時在特價才會出現在畫面上（冬至的湯圓、年節的蘿蔔糕），放最後：前面的種類先認
  { key: "tangyuan", label: "湯圓", emoji: "🍡", in: ["frozen", "chill"], re: /湯圓/, not: /酥|餅/, ...G100, min: 100 },
  { key: "radish", label: "蘿蔔糕・年糕", emoji: "🧧", in: ["frozen", "chill", "pantry"], re: /蘿蔔糕|菜頭粿|芋頭糕|芋粿|年糕(?!鍋)/, not: /餅|醬|風味|口味|辣炒|杯|魚板/, ...G100, min: 200 },
  { key: "bun", label: "包子・饅頭", emoji: "🥟", in: ["frozen", "chill", "ready"], re: /包子|饅頭|肉包|刈包|銀絲卷|千層[捲卷]|奶皇包|豆沙包/, not: /餡|粉|麵包/, ...G100, min: 150 },
  { key: "pancake", label: "蔥抓餅・蛋餅", emoji: "🫓", in: ["frozen", "chill"], re: /抓餅|蔥油餅|蛋餅|手工餅皮/, not: /醬|風味|口味/, ...G100, min: 200 },
  { key: "nugget", label: "雞塊・炸雞", emoji: "🍗", in: ["frozen", "chill"], re: /雞塊|炸雞|雞排|鹽酥雞|雞米花|唐揚/, not: /粉|風味|口味|便當|飯/, ...G100, min: 150 },
  { key: "pizza", label: "冷凍披薩", emoji: "🍕", in: ["frozen"], re: /披薩|比薩/, not: /乳酪絲|起司絲|醬|專用/, ...G100, min: 100 },
  { key: "broth", label: "火鍋湯底", emoji: "🍲", in: ["frozen", "chill", "pantry"], re: /鍋底|湯底|火鍋湯|鍋湯|高湯/, not: /麵|粥|餅|塊|粉|濃縮|鮮雞晶/, ...GM100, min: 200 },
  { key: "soup", label: "濃湯", emoji: "🥣", in: ["pantry", "drink"], re: /濃湯/, not: /燕麥|麵|餅|口味|風味/, ...G100, min: 30 },
  { key: "kimchi", label: "泡菜", emoji: "🌶️", in: ["chill", "pantry"], re: /泡菜/, not: /餅|麵|口味|風味|鍋|湯|水餃|飯|粉|海苔/, ...G100, min: 150 },
  { key: "pudding", label: "布丁・奶酪", emoji: "🍮", in: ["chill"], re: /布丁|奶酪|烤布蕾/, not: /粉|麵包|口味|風味/, ...G100, min: 80 },
  { key: "cake", label: "蛋糕", emoji: "🍰", in: ["ready", "snack", "frozen", "chill"], re: /蛋糕/, not: /粉|餅乾|口味|風味/, ...G100, min: 60 },
  { key: "candy", label: "糖果", emoji: "🍬", in: ["snack"], re: /軟糖|牛奶糖|喉糖|棒棒糖|口香糖|水果糖|硬糖|薄荷糖|牛軋糖|太妃糖/, not: /餅|巧克力|餅乾/, ...G100, min: 20 },
  { key: "seaweed", label: "海苔", emoji: "🍙", in: ["snack", "pantry"], re: /海苔(?!芝麻|酥|風味|口味|味|醬|香鬆|肉鬆|堅果)|味付.*海苔/, not: /洋芋|薯|餅|口味|風味|鬆|米果|脆片|夾心|小魚|杏仁|天婦羅|小卷/, ...G100, min: 8 },
  { key: "jam", label: "果醬・抹醬", emoji: "🍯", in: ["pantry", "chill", "drink"], re: /果醬|花生醬|抹醬|巧克力醬|榛果醬/, not: /餅|派|茶|吐司|風味|口味|麵/, ...G100, min: 100 },
  { key: "milktea", label: "沖泡奶茶", emoji: "🧋", in: ["drink"], re: /奶茶/, not: /ml|毫升|瓶|咖啡|蛋白|風味飲|燕麥/i, by: ["入"], per: 1, unit: "包", min: 5 },
  { key: "cocoa", label: "可可・麥芽飲", emoji: "🍫", in: ["drink"], re: /可可|美祿|阿華田|巧克力(?:麥芽|粉|飲)/, not: /ml|毫升|蛋白|咖啡|燕麥|豆奶|奶茶|堅果|脆|穀/i, ...G100, min: 150 },
  { key: "beans", label: "咖啡豆・咖啡粉", emoji: "☕", in: ["drink"], re: /咖啡豆|研磨咖啡|咖啡粉|極品咖啡(?=.*g)/, not: /濾掛|濾泡|合一|即溶|膠囊|拿鐵|巧克力/, ...G100, min: 80 },
  { key: "canned", label: "瓶裝咖啡", emoji: "☕", in: ["drink", "chill"], re: /咖啡|拿鐵/, not: /豆|粉|濾|膠囊|合一|奶茶|燕麥|隨身|即溶|風味|\d\s*g/i, ...M100, min: 180 },
  { key: "sport", label: "運動飲料", emoji: "🏃", in: ["drink"], re: /舒跑|寶礦力|運動飲料|動元素|健康補給飲料/, not: /粉|糖|果凍/, ...M100, min: 200 },
  { key: "sparkling", label: "氣泡水", emoji: "🫧", in: ["drink"], re: /氣泡(?:礦泉)?水/, not: /機|鋼瓶|糖漿/, ...M100, min: 200 },
  { key: "lacto", label: "乳酸飲料", emoji: "🥤", in: ["drink", "chill"], re: /乳酸(?:菌)?飲[料品]|養樂多/, not: /糖|冰|餅/, ...M100, min: 90 },
  { key: "corn", label: "玉米罐頭", emoji: "🌽", in: ["pantry"], re: /玉米(?:粒|醬)/, not: /湯|麵|餅|風味|口味/, ...G100, min: 150 },
  { key: "floss", label: "肉鬆", emoji: "🐷", in: ["pantry", "snack"], re: /[肉魚]鬆/, not: /餅|捲|麵包|口味|風味|酥/, ...G100, min: 60 },
  { key: "jerky", label: "肉乾・肉紙", emoji: "🥓", in: ["snack", "pantry"], re: /肉乾|肉紙|肉條/, not: /餅|薯|口味|風味|犬|貓/, ...G100, min: 20 },
  { key: "squid", label: "魷魚絲・魚片", emoji: "🦑", in: ["snack"], re: /魷魚|鱈魚(?:香絲|片|條)/, not: /餅|洋芋|口味|風味|麵|酥/, ...G100, min: 15 },
  { key: "essence", label: "雞精・滴雞精", emoji: "💪", in: ["care", "pantry", "drink"], re: /雞精/, not: /粥|湯|調味|麵|粉|鮮/, ...M100, min: 250 },
  { key: "satay", label: "沙茶醬", emoji: "🥄", in: ["pantry"], re: /沙茶醬/, not: /麵|餛飩|風味|口味/, ...G100, min: 80 },
  { key: "flour", label: "麵粉・太白粉", emoji: "🌾", in: ["pantry"], re: /麵粉|太白粉|地瓜粉|玉米粉/, not: /餅|麵包粉/, by: ["g"], per: 100, unit: "100 克", min: 200 },
  { key: "nutmilk", label: "沖泡穀飲", emoji: "🥜", in: ["drink"], re: /(?:堅果|穀|芝麻|燕麥|五珍|薏仁)[^(（]{0,8}飲|芝麻糊|杏仁粉/, not: /ml|毫升|瓶|咖啡|奶茶|濃湯/i, by: ["入"], per: 1, unit: "包", min: 5 },
  { key: "shrimp", label: "蝦・蝦仁", emoji: "🦐", in: ["fresh", "frozen"], re: /蝦仁|白蝦|草蝦|泰國蝦|海蝦/, not: /餃|餅|捲|丸|排|風味/, ...G100, min: 100 },
  { key: "fish", label: "鮮魚・魚片", emoji: "🐟", in: ["fresh", "frozen"], re: /鮭魚|鯖魚|鱈魚|虱目魚|鯛魚|鱸魚|吳郭魚|鬼頭刀/, not: /丸|餃|鬆|罐|餅|酥|卵|風味|飯|燒賣|香腸|肚粥|火鍋片|揚/, ...G100, min: 100 },
  { key: "hotmeat", label: "火鍋肉片", emoji: "🥩", in: ["fresh", "frozen"], re: /(?:牛|豬|羊|雞|梅花|五花|培根|里肌|霜降|雪花|板腱|牛小排).{0,12}(?:片|薄切)|火鍋肉/, not: /魚|餅|麵|香腸|水餃|乾|調理|便當|飯/, ...G100, min: 100 },
  { key: "facewash", label: "洗面乳", emoji: "🧼", in: ["care"], re: /洗面|洗顏|潔面|潔顏|洗臉/, not: /卸妝|組|巾|皂|刷|旅行|棉/, ...GM100, min: 60 },
  { key: "remover", label: "卸妝", emoji: "💆", in: ["care"], re: /卸妝/, not: /棉|巾|組/, ...GM100, min: 80 },
  { key: "fries", label: "薯條", emoji: "🍟", in: ["frozen"], re: /薯條|薯餅|薯塊/, not: /口味|風味/, ...G100, min: 200 },
];
/**
 * 活動也可以比：兩家以上同時在辦的（年菜預購、集點換購、買咖啡送咖啡）。沒有單價，並排看內容。
 * 商品的種類也會對到活動文字（愛買「桂冠湯圓任選 2 盒 92 元」→ 湯圓）。
 */
/** 店裡現煮、用杯裝的：跟架上的瓶裝、沖泡包不是同一種東西 */
const CUP = /[特大中]杯|寄杯|現煮|冰咖啡|職人系列.*咖啡|CITY (?:CAFE|PRIMA|TEA)/i;
const CUP_PART = /杯(?!麵|子)|歐蕾|拿鐵|美式|奶茶|咖啡|可可/;
type Topic = { key: string; label: string; emoji: string; re: RegExp; not?: RegExp };
export const TOPICS: Topic[] = [
  { key: "t-newyear", label: "年菜・年貨", emoji: "🧧", re: /年菜|年貨|春節|新年預購|羊年|圍爐/, not: /福袋|認購/ },
  { key: "t-xmas", label: "聖誕・跨年", emoji: "🎄", re: /聖誕|耶誕|跨年/ },
  { key: "t-coffee", label: "現煮咖啡・杯裝飲料", emoji: "☕", re: CUP },
  { key: "t-points", label: "集點・換購", emoji: "🎟️", re: /集點|換購|加價購/ },
  { key: "t-bag", label: "福袋", emoji: "🎁", re: /福袋/ },
  { key: "t-appliance", label: "家電", emoji: "📺", re: /家電|電器|冰箱|洗衣機|氣炸鍋/ },
];
/** 一則活動在講哪幾種東西。一句話列很多樣（「泡麵25元、雪糕18元」）就逐段看 */
export function topicsOf(text: string): string[] {
  const t = text.normalize("NFKC");
  const parts = t.split(/[、,，;；：:。\/／]|(?<=元)|(?<=送一)/).map((s) => s.trim()).filter((s) => s.length > 1);
  // 商品的規則是給品名用的，「巧克力口味」這種寫在一段裡一樣會被排除
  const cup = CUP.test(t);
  // 「芝麻、花生、鮮肉湯圓」的花生是口味
  const goods = cup ? parts.filter((s) => !CUP_PART.test(s)) : parts;
  const kinds = KINDS.filter((k) => !(k.key === "nuts" && /湯圓|餅|糖|醬/.test(t)) && goods.some((s) => k.re.test(s) && !k.not?.test(s)));
  return [...kinds.map((k) => k.key), ...TOPICS.filter((k) => k.re.test(t) && !k.not?.test(t)).map((k) => k.key)];
}
/** 也是餐廳會賣的：整個站一起搜的時候不跳出超市比價 */
const DINE = new Set(["cake", "nugget", "fries", "hotmeat", "bread"]);
const kindByKey = new Map(KINDS.map((k) => [k.key, k]));
export const kindOf = (key: string) => kindByKey.get(key);
/** 搜尋的字是不是在找某一種常買的東西（「鮮奶」「衛生紙」「洋芋片」） */
export function kindOfQuery(q: string, /** 整個站一起搜：要剛好是那個東西，「咖啡」不要跳出濾掛咖啡 */ strict = false): Kind | undefined {
  const t = q.normalize("NFKC").trim().toLowerCase();
  if (t.length < 2) return undefined;
  const named = (k: Kind) => k.label.split("・").some((l) => l === t || (t.length >= 2 && (l.endsWith(t) || t.endsWith(l))));
  const exact = KINDS.find((k) => k.label.split("・").includes(t) && !(strict && DINE.has(k.key)));
  if (exact || strict) return exact ?? KINDS.find((k) => k.label.endsWith(t) && /紙|精|乳|麵|米|油/.test(t) && t.length >= 3) ?? (t === "鮮乳" || t === "牛奶" ? KINDS[0] : undefined);
  return KINDS.find(named) ?? KINDS.find((k) => t.length <= 5 && k.re.test(t) && !k.not?.test(t));
}
/** 商品屬於哪一種常買的東西 */
export function kindFor(name: string, group: string): Kind | undefined {
  const n = name.normalize("NFKC").replace(/※.*$/, "");
  return KINDS.find((k) => k.in.includes(group) && k.re.test(n) && !k.not?.test(n));
}
/** 換算單位價格；規格看不懂、或量少得不合理就不算 */
export function unitPrice(k: Kind, price: number, size: Size): number | undefined {
  const d = k.by.find((x) => size[x]);
  if (!d || size[d]! < k.min || !(price > 0)) return undefined;
  return (price / size[d]!) * k.per;
}
export const unitText = (k: Pick<Kind, "unit">, v: number) => `每${/^\d/.test(k.unit) ? " " : ""}${k.unit} ${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1).replace(/\.0$/, "") : v.toFixed(2).replace(/0$/, "").replace(/\.0$/, "")} 元`;

/* ───────── 整理成可以比的資料 ───────── */

/** 畫面上的商品：規格不清楚的另外附在 z（「200毫升×6瓶」） */
export const sizeOfItem = (i: { n: string; z?: string; u?: string }): Size => (byWeight(i) ? { g: 100 } : i.z ? { ...sizeOf(i.n), ...sizeOf(i.z) } : sizeOf(i.n));
/** 秤重賣的（「44 元／100公克」）：價錢已經是每 100 克，品名的「約350g」不能再除一次 */
const byWeight = (i: { u?: string }) => i.u === "100公克";
/** 原始資料的規格（z 還是「250毫升x1x6瓶」這種寫法） */
const rawSize = (i: Item): Size => (byWeight(i) ? { g: 100 } : i.z ? mergeSize(i.n, i.z) : sizeOf(i.n));
/** 克、毫升都收的種類（優格、洗衣精）：照這個商品自己標的寫 */
export const itemUnitText = (k: Kind, i: { n: string; z?: string; u?: string; v?: number }) => unitText(k.by.length > 1 && !sizeOfItem(i).g ? { unit: "100 毫升" } : k, i.v!);
const PER: Record<Dim, [number, string]> = { g: [100, "100 克"], ml: [100, "100 毫升"], 抽: [100, "100 抽"], 片: [1, "片"], 入: [1, "個"] };
/** 不分種類的單位價格（比同款不同容量用） */
export function plainUnit(i: { n: string; z?: string; u?: string; p: number }): { v: number; unit: string; d: Dim } | undefined {
  const s = sizeOfItem(i);
  const d = mainDim(s);
  return d && { v: (i.p / s[d]!) * PER[d][0], unit: PER[d][1], d };
}

/** 沒寫重量容量的：幾錠、幾入、幾雙；「約430~500g」取中間值，寫「約」 */
const LOOSE: [RegExp, string][] = [[/(\d+)\s*(?:錠|膠囊)/, "錠"], [/(\d+)\s*(?:顆|粒)/, "顆"], [/(\d+)\s*個?入/, "個"], [/(\d+)\s*雙/, "雙"], [/(\d+)\s*(?:包|袋)/, "包"], [/(\d+)\s*(?:支|枝)/, "支"], [/(\d+)\s*片/, "片"]];
/** 每個商品都有的單位售價：每 100 克、每 100 抽、每顆……真的沒標規格的就寫一件多少 */
export function unitLine(i: { n: string; z?: string; u: string; p: number; x?: string; v?: number }): string {
  const k = i.x && i.v !== undefined ? kindOf(i.x) : undefined;
  if (k) return itemUnitText(k, { ...i, v: i.v });
  const u = plainUnit(i);
  if (u && u.d !== "入") return unitText(u, u.v);
  const s = clean(`${i.n} ${i.z ?? ""}`);
  const range = s.match(/(\d+(?:\.\d+)?)\s*(?:g|克|公克)?\s*[~～]\s*(\d+(?:\.\d+)?)\s*(kg|公斤|g|克|公克)/);
  if (range) {
    const g = ((Number(range[1]) + Number(range[2])) / 2) * (/kg|公斤/.test(range[3]) ? 1000 : 1);
    if (g > 0) return `約${unitText({ unit: "100 克" }, (i.p / g) * 100)}`;
  }
  for (const [r, unit] of LOOSE) {
    const n = Number(s.match(r)?.[1]);
    if (n > 0) return unitText({ unit }, i.p / n);
  }
  return unitText({ unit: i.u }, u ? u.v : i.p);
}

/** 畫面上附在價錢旁邊的：跟價錢本身一樣（「339 元／件」）就不再寫一次 */
export const unitNote = (i: Parameters<typeof unitLine>[0]) => {
  const t = unitLine(i);
  return t === unitText({ unit: i.u }, i.p) ? "" : t;
};

type Item = { n: string; p: number; c: string; u?: string; /** 另外標的規格 */ z?: string; x?: string; v?: number };
/** 每個商品標上：哪一種（x）、單位價格（v）。同一種裡離譜的（規格寫錯）不算 */
export function addUnits<T extends Item>(items: T[]): T[] {
  const by = new Map<string, { i: number; v: number }[]>();
  const out = items.map((it, i) => {
    const k = kindFor(it.n, it.c);
    if (!k) return it;
    const v = unitPrice(k, it.p, rawSize(it));
    if (v !== undefined) (by.get(k.key) ?? by.set(k.key, []).get(k.key)!).push({ i, v });
    return it;
  });
  for (const [key, l] of by) {
    const mid = [...l].sort((a, b) => a.v - b.v)[Math.floor(l.length / 2)].v;
    for (const { i, v } of l) if (v >= mid / 4 && v <= mid * 8) out[i] = { ...out[i], x: key, v: Math.round(v * 100) / 100 };
  }
  return out;
}
/** 只差容量的同款：太短的品名（「玄米油」）不算，免得什麼都像 */
const ALT = 0.93;
/**
 * 在另一家找：same＝同款同規格；alt＝同款、容量不同（要換算單價才能比）。
 * 用品名裡兩個字兩個字的索引先縮小範圍，幾千個商品也很快。
 */
export function finder<T extends Item>(others: T[]): (it: Item) => { same?: T; alt?: T; /** same 有多像 */ score?: number } {
  const all = others.map((o) => ({ o, f: featOf(o.n), s: rawSize(o) }));
  const grams = (k: string) => [...new Set(Array.from({ length: Math.max(0, k.length - 1) }, (_, i) => k.slice(i, i + 2)))];
  const idx = new Map<string, number[]>();
  all.forEach(({ f }, i) => grams(f.key).forEach((g) => (idx.get(g) ?? idx.set(g, []).get(g)!).push(i)));
  return (it) => {
    const s = rawSize(it);
    const d = mainDim(s);
    if (!d) return {};
    const f = featOf(it.n);
    const g = grams(f.key);
    const hits = new Map<number, number>();
    for (const x of g) for (const i of idx.get(x) ?? []) hits.set(i, (hits.get(i) ?? 0) + 1);
    let [same, alt]: (T | undefined)[] = [];
    let [a, b, gap] = [0, ALT - 0.001, Infinity];
    for (const [i, n] of hits) {
      const c = all[i];
      if (n < g.length * 0.3 || mainDim(c.s) !== d) continue;
      const v = sameFeat(f, c.f);
      if (!v) continue;
      const u = c.s[d]!;
      if (near(u, s[d]!) && !byWeight(it)) {
        if (v > a) [a, same] = [v, c.o];
      } else if (f.key.length >= 5 && v >= b) {
        // 一樣像就挑容量最接近的
        const w = Math.abs(Math.log(u / s[d]!));
        if (v > b || w < gap) [b, gap, alt] = [v, w, c.o];
      }
    }
    return same ? { same, score: a } : alt ? { alt } : {};
  };
}
