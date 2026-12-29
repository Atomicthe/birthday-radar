import "server-only";

/**
 * 偵察 agent 的來源清單：只用網站自己公開的 RSS／新聞 sitemap（每天讀一次），並遵守 robots.txt。
 * 不爬 Google 搜尋結果、不爬禁止爬取的網站（例如 Dcard），也不存文章全文。
 * 2026-12-19 實測可用；BEAUTY美人圈（403 擋機器人）不列入。
 */
export type FeedSource = {
  id: string;
  name: string;
  url: string;
  /** sitemap 索引：先讀索引，再讀最新的 N 個子 sitemap */
  index?: number;
};

export const SOURCES: FeedSource[] = [
  { id: "nownews", name: "NOWnews", url: "https://www.nownews.com/newsSitemap-daily.xml" },
  { id: "woman-tvbs", name: "女人我最大", url: "https://woman.tvbs.com.tw/sitemap/sitemap_rss.xml" },
  { id: "supertaste", name: "食尚玩家", url: "https://supertaste.tvbs.com.tw/sitemaps/sitemap_rss.xml" },
  { id: "setn", name: "三立新聞", url: "https://www.setn.com/sitemapGoogleNews.xml" },
  { id: "yahoo", name: "Yahoo 新聞", url: "https://tw.news.yahoo.com/rss" },
  { id: "walkerland", name: "窩客島", url: "https://www.walkerland.com.tw/newsSitemap.xml" },
  { id: "yam", name: "蕃薯藤", url: "https://n.yam.com/NewsSitemap.xml", index: 2 },
  { id: "storm", name: "風傳媒", url: "https://www.storm.mg/sitemaps/1/sitemap.xml", index: 2 },
  { id: "moonvoke", name: "Moonvoke", url: "https://moonvoke.com/rss.xml" },
  // 2026-12-21 加入（實測 200 可讀；robots.txt 每次執行時仍會檢查）
  // 2026-12-23：兩個 news-sitemap 從 7/21 起停更，改用官方 RSS（消費線約涵蓋兩週）
  { id: "ettoday", name: "ETtoday 消費", url: "https://www.ettoday.net/rssfeed/consuming.xml" },
  { id: "ettoday-travel", name: "ETtoday 旅遊雲", url: "https://www.ettoday.net/rssfeed/travel.xml" },
  { id: "ettoday-life", name: "ETtoday 生活", url: "https://feeds.feedburner.com/ettoday/lifestyle" },
  { id: "cna", name: "中央社", url: "https://www.cna.com.tw/googlenewssitemap_fromremote_cfp.xml" },
  // 2026-12-29：生活 RSS 只有最近 3 小時，兩輪之間會漏；改讀 robots.txt 上寫的網站地圖（最近 1,000 篇、約 30 小時）
  { id: "ltn-life", name: "自由時報", url: "https://news.ltn.com.tw/sitemap.xml" },
  // 2026-12-23：原本的生活 RSS 變成空的，改用 robots.txt 公開的新聞 sitemap
  { id: "udn-life", name: "聯合新聞網", url: "https://udn.com/sitemap/gnews/2", index: 2 },
  { id: "mirrormedia", name: "鏡週刊", url: "https://www.mirrormedia.mg/rss/rss.xml" },
  { id: "yahoo-life", name: "Yahoo 生活", url: "https://tw.news.yahoo.com/rss/lifestyle" },
  { id: "yahoo-money", name: "Yahoo 消費", url: "https://tw.news.yahoo.com/rss/consumption" },
  { id: "ctee-life", name: "工商時報生活", url: "https://www.ctee.com.tw/rss_web/livenews/life" },
  { id: "elle", name: "ELLE 台灣", url: "https://www.elle.com/tw/sitemap_google_news.xml" },
  { id: "cosmo", name: "Cosmopolitan 台灣", url: "https://www.cosmopolitan.com/tw/sitemap_google_news.xml" },
  { id: "bazaar", name: "Harper's BAZAAR 台灣", url: "https://www.harpersbazaar.com/tw/sitemap_google_news.xml" },
  { id: "foodnext", name: "食力", url: "https://www.foodnext.net/rss" },
];

/** 標題要有這些字才讀內文（省 Gemini 額度） */
export const TITLE_KEYWORDS = /壽星|生日優惠|生日月|生日禮|生日當天|生日當月|生日當週|慶生|生日券|生日免費|會員生日|生日餐|生日送|生日獨享|生日折扣|生日蛋糕/;
/** 包廂、聚餐類文章（只用來補已收錄品牌的包廂資訊） */
export const ROOM_KEYWORDS = /包廂|聚餐餐廳|尾牙|春酒|宴客|家庭聚會|聚餐推薦/;

/** Google 新聞只當「雷達」：統計哪些網站常寫壽星優惠，提示可以加進來源（連結本身無法直接讀） */
export const SIGNAL_QUERIES = [
  // 通用
  "壽星優惠", "生日優惠", "壽星 免費", "生日 免費", "當月壽星", "生日當天 優惠", "生日當月 優惠", "生日 買一送一",
  "會員 生日禮", "生日禮 會員", "生日券", "慶生 優惠", "慶生 餐廳", "壽星 半價", "壽星 折扣", "生日 懶人包",
  // 餐飲類別
  "壽星 火鍋", "壽星 燒肉", "壽星 吃到飽", "壽星 buffet", "壽星 牛排", "壽星 壽司", "壽星 拉麵", "壽星 義大利麵",
  "壽星 韓式", "壽星 泰式", "壽星 鐵板燒", "壽星 速食", "壽星 早午餐", "壽星 咖啡", "壽星 甜點", "生日 手搖飲",
  "生日 飲料 免費", "生日 蛋糕 優惠", "壽星 麵包", "壽星 冰淇淋", "壽星 酒吧", "壽星 素食",
  // 生活玩樂
  "壽星 住宿", "壽星 飯店", "壽星 樂園", "壽星 電影", "壽星 KTV", "壽星 門票", "壽星 美髮", "壽星 百貨",
  // 聚餐
  "聚餐 壽星 優惠", "生日 聚餐 餐廳", "家庭 慶生 餐廳", "公司 慶生 餐廳",
];

/** 標題有「生日禮」但不是店家優惠：縣市、鄉鎮公所發的生日禮金 */
const NOT_OFFER = /生日禮金|每人領\s?\d|政府發錢|(?:鄉|鎮|市|區)公所|[縣市鄉鎮]長(?!榮)|議員/;
/** 標題像不像壽星優惠文章 */
export const isBirthdayTitle = (t: string) => TITLE_KEYWORDS.test(t) && !NOT_OFFER.test(t);

/** 不收的網域（香港、中國等非台灣媒體） */
export const FOREIGN = /\.hk$|\.hk\/|hk01|ulifestyle|am730|stheadline|hket|mingpao|on\.cc|\.cn$|\.cn\/|\.sg$|\.my$/;

export const UA = "Mozilla/5.0 (compatible; BirthdayRadarBot/0.1; +https://github.com/Atomicthe/birthday-radar)";
export const BOT_TOKEN = "birthdayradarbot";
