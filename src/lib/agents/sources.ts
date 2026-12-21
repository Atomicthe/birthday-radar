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
];

/** 標題要有這些字才讀內文（省 Gemini 額度） */
export const TITLE_KEYWORDS = /壽星|生日優惠|生日月|生日禮|生日當天|生日當月|生日當週|慶生優惠|慶生餐廳|生日券|生日免費|會員生日|生日餐/;
/** 包廂、聚餐類文章（只用來補已收錄品牌的包廂資訊） */
export const ROOM_KEYWORDS = /包廂|聚餐餐廳|尾牙|春酒|宴客|家庭聚會|聚餐推薦/;

/** Google 新聞只當「雷達」：統計哪些網站常寫壽星優惠，提示可以加進來源（連結本身無法直接讀） */
export const SIGNAL_QUERIES = ["壽星優惠", "生日優惠", "壽星 免費", "生日 吃到飽"];

/** 不收的網域（香港、中國等非台灣媒體） */
export const FOREIGN = /\.hk$|\.hk\/|hk01|ulifestyle|am730|stheadline|hket|mingpao|on\.cc|\.cn$|\.cn\/|\.sg$|\.my$/;

export const UA = "Mozilla/5.0 (compatible; BirthdayRadarBot/0.1; +https://github.com/Atomicthe/birthday-radar)";
export const BOT_TOKEN = "birthdayradarbot";
