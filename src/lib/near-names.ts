import { searchKey } from "./drink-rules";

/** 比名字用：é＝e，日文漢字＝中文字（焼肉＝燒肉） */
const FOLD: Record<string, string> = { 焼: "燒", 栄: "榮", 絵: "繪", 楽: "樂", 辺: "邊", 鶏: "雞", 麺: "麵", 岀: "出" };
const fold = (s: string) => searchKey(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/[焼栄絵楽辺鶏麺岀]/g, (c) => FOLD[c]);

/** 大家習慣的叫法 → 網站上的名字（只有整個字一模一樣才換，不會亂猜） */
const NICK: [real: string, ...nick: string[]][] = [
  ["7-ELEVEN", "小七", "小7", "711", "7-11", "seven", "統一超商", "統一便利商店", "七十一"],
  ["全家", "全家便利商店", "family mart", "全家超商"],
  ["萊爾富", "hi-life", "萊爾富超商", "萊爾富便利商店"],
  ["OK超商", "ok", "okmart", "ok便利商店"],
  ["okmart", "ok", "ok超商"],
  ["50嵐", "五十嵐", "五十藍", "50藍"],
  ["85度C", "85c", "85度", "八十五度c", "85℃", "85°c"],
  ["85℃", "85c", "85度", "八十五度c", "85度c", "85°c"],
  ["麥當勞", "麥噹噹", "老麥", "麥當當", "mcdonalds", "mcdonald", "m當勞", "麥當勞叔叔"],
  ["肯德基", "kfc", "肯爺爺", "肯德雞"],
  ["漢堡王", "bk", "burger king", "burgerking"],
  ["摩斯漢堡", "mos", "魔術漢堡"],
  ["必勝客", "pizzahut"],
  ["達美樂", "dominos", "domino"],
  ["星巴克", "starbucks", "星爸爸", "星巴客", "星八克"],
  ["路易莎", "louisa", "路易沙"],
  ["迷客夏", "迷克夏", "milksha", "迷客廈"],
  ["CoCo都可", "可可都可", "coco"],
  ["大苑子", "大院子", "大苑仔"],
  ["可不可", "kebuke"],
  ["功夫茶", "kungfutea", "工夫茶"],
  ["COMEBUY", "come buy", "甘杯", "combuy"],
  ["Mr. Wish", "鮮果茶玩家"],
  ["再睡5分鐘", "再睡五分鐘"],
  ["Mister Donut", "統一多拿滋", "多拿滋", "甜甜圈先生", "misterdonut"],
  ["misterdonut", "統一多拿滋", "多拿滋", "甜甜圈先生", "mister donut"],
  ["COLD STONE", "coldstone", "酷聖石", "酷勝石"],
  ["coldstone", "cold stone", "酷聖石"],
  ["Dairy Queen", "dq", "冰雪皇后"],
  ["好市多", "costco", "好事多", "好市夛"],
  ["大全聯", "大潤發", "rt-mart"],
  ["全聯", "全聯福利中心", "pxmart", "全聯社", "px mart"],
  ["美廉社", "simple mart", "美聯社"],
  ["LOPIA", "lupia", "樂比亞", "羅皮亞", "lopia超市"],
  ["楓康", "興農超市", "楓康超市", "風康"],
  ["唐吉訶德", "唐吉軻德", "唐吉柯德", "donki", "驚安殿堂", "驚安的殿堂", "唐吉"],
  ["萬家福", "家樂福", "carrefour"],
  ["壽司郎", "sushiro"],
  ["爭鮮", "sushi express", "爭先"],
  ["饗食天堂", "響食天堂", "享食天堂", "eatogether"],
  ["饗饗", "響響", "享享", "inparadise"],
  ["旭集", "旭集和食集錦"],
  ["築間", "竹間", "築肩"],
  ["肉多多", "肉多多火鍋"],
  ["石二鍋", "12hotpot"],
  ["藝奇", "藝奇新日本料理", "ikki"],
  ["王品", "wowprime", "王品台塑牛排"],
  ["爭鮮gogo", "爭鮮go"],
  ["IKEA", "宜家"],
  ["湯姆熊", "tomsworld"],
  ["錢櫃", "partyworld", "錢貴"],
  ["好樂迪", "holiday", "好樂迪ktv"],
];
const byNick = new Map<string, string[]>();
for (const [real, ...nick] of NICK) for (const n of nick) byNick.set(fold(n), [...(byNick.get(fold(n)) ?? []), fold(real)]);

/** 找的不是店名，是「想做什麼」：換成網站上的類別、類型 */
const WORDS: [real: string, ...said: string[]][] = [
  ["KTV", "唱歌", "k歌", "卡拉ok", "唱k", "包廂唱歌"],
  ["電影", "電影院", "看電影", "影城", "戲院"],
  ["手搖飲", "珍奶", "珍珠奶茶", "飲料", "飲料店", "手搖", "手搖杯", "茶飲", "喝的"],
  ["燒肉", "燒烤", "烤肉", "烤肉店", "燒肉店"],
  ["住宿", "旅館", "民宿", "飯店", "酒店", "度假村", "渡假村", "訂房", "旅遊"],
  ["咖啡", "咖啡店", "咖啡館", "cafe", "coffee"],
  ["早午餐", "早餐", "早餐店", "brunch"],
  ["泰式", "泰國菜", "泰式料理", "泰國料理"],
  ["越南", "越南菜", "越南料理", "河粉"],
  ["日式", "日料", "日本料理", "日式料理", "日本菜"],
  ["韓式", "韓國料理", "韓式料理", "韓國菜", "韓料"],
  ["義大利麵", "義式料理", "義大利菜", "西餐", "pasta"],
  ["披薩", "pizza", "比薩"],
  ["個人鍋", "小火鍋", "一個人火鍋", "單人鍋"],
  ["川湘菜", "川菜", "湘菜", "四川菜"],
  ["港式飲茶", "港式", "飲茶", "港點", "點心"],
  ["海鮮", "螃蟹", "蟹", "生蠔", "龍蝦"],
  ["冰品", "剉冰", "刨冰", "吃冰", "冰店"],
  ["溫泉", "泡湯", "湯屋"],
  ["海洋", "水族館", "海生館"],
  ["樂園", "遊樂園", "遊樂場", "主題樂園", "親子", "帶小孩"],
  ["運動", "健身房", "保齡球", "健身"],
  ["密室", "密室逃脫", "桌遊", "逃脫"],
  ["美妝保養", "化妝品", "保養品", "香水", "彩妝", "美妝", "保養"],
  ["購物百貨", "衣服", "服飾", "鞋子", "百貨公司", "商場", "買衣服", "逛街"],
  ["麵包", "麵包店", "烘焙"],
  ["吃到飽", "buffet", "自助餐", "放題", "吃到飽餐廳"],
  ["居酒屋", "喝酒", "酒吧", "bar", "餐酒館"],
];
const byWord = new Map<string, string[]>();
for (const [real, ...said] of WORDS) for (const w of said) byWord.set(fold(w), [...(byWord.get(fold(w)) ?? []), fold(real)]);
const VEG = new Set(["素食", "蔬食", "吃素", "全素", "純素", "蛋奶素", "素", "素食餐廳", "vegan"].map(fold));
export const wantsVeg = (q: string) => VEG.has(fold(q));
/** 類別、類型、優惠內容對不對得上：打的字，或意思一樣的類別（唱歌＝KTV、珍奶＝手搖飲） */
export function wordHit(texts: string[], q: string): boolean {
  const kw = fold(q);
  if (!kw) return true;
  const more = byWord.get(kw) ?? [];
  return texts.some((x) => {
    const t = fold(x);
    return t.includes(kw) || more.some((k) => t.includes(k));
  });
}

/** 名字對不對得上：打的字在名字裡，或打的是那家的俗稱 */
export function nameHit(names: string[], q: string): boolean {
  const kw = fold(q);
  if (!kw) return true;
  const all = [kw, ...(byNick.get(kw) ?? [])];
  return names.some((n) => {
    const t = fold(n);
    return all.some((k) => t.includes(k));
  });
}

/**
 * 打錯字（響食天堂、築肩、可不克）：找字最像的名字，最多 3 個。
 * 要有一半以上的字一樣、至少 2 個字，順序也要對。純函式，壽星、一般優惠、超市、手搖共用。
 */
export function similarNames(names: { name: string; aliases?: string[] }[], q: string): string[] {
  const kw = [...searchKey(q)];
  const han = /\p{Script=Han}/u.test(q);
  if (kw.length < (han ? 2 : 4)) return [];
  const common = (name: string) => {
    // 最長共同子序列
    const b = [...searchKey(name)];
    let row = new Array<number>(b.length + 1).fill(0);
    for (const x of kw) {
      const next = [0];
      for (let j = 0; j < b.length; j++) next.push(x === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
      row = next;
    }
    return row[b.length];
  };
  const need = Math.max(2, Math.ceil(kw.length * (han ? 0.6 : 0.8)));
  const seen = new Set<string>();
  return names
    .map((o) => ({ b: o.name, n: Math.max(...[o.name, ...(o.aliases ?? [])].map(common)) }))
    .filter((x) => x.n >= need)
    .sort((a, b) => b.n - a.n || a.b.length - b.b.length)
    .filter((x) => !seen.has(x.b) && seen.add(x.b))
    .slice(0, 3)
    .map((x) => x.b);
}
