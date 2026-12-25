import { normalize } from "./agents/guard";

/** 品牌名稱的整理：同一家被不同媒體寫成好幾種，要算同一個品牌（手搖、餐廳、超商共用） */

/** 同一個品牌的不同寫法（85℃／85°C／85度C、7-11／7-ELEVEN、全家便利商店…）→ 同一個 key */
export const KEY_ALIAS: Record<string, string> = {
  "85": "85度c",
  "85c": "85度c",
  "85度": "85度c",
  "711": "7eleven",
  "統一超商": "7eleven", // 查地圖用的寫法
  "統1超商": "7eleven", // 比對時「一」會先換成 1
  "seveneleven": "7eleven",
  "familymart": "全家",
  "pxmart": "全聯",
  "hilife": "萊爾富",
  "ok超商": "okmart",
  "ok": "okmart",
  "starbucks": "星巴克",
  "louisacoffee": "路易莎咖啡",
  "路易莎": "路易莎咖啡",
  "cama": "camacafé",
  "camacafe": "camacafé",
  "coco": "coco都可",
  "都可": "coco都可",
  "迷克夏": "迷客夏",
  "大茗": "大茗本位製茶堂",
  "手作功夫茶": "功夫茶",
  "kungfutea": "功夫茶",
  "ug": "ug樂己",
  "ugtea": "ug樂己",
  "可不可": "可不可熟成紅茶",
  "可不可熟成茶行": "可不可熟成紅茶",
  "dairyqueen": "dq",
  "dq冰雪皇后": "dq",
  "椒頌": "椒頌麻辣火鍋",
};
/** 7-ELEVEN 店裡的咖啡、茶專區：優惠算在 7-ELEVEN（不拿去查地圖，才不會把它當分店） */
const IN_SEVEN = /^(?:cafereserve|不可思議(?:咖啡|茶))/;
/** 顯示用的名稱（合併後用這個） */
export const DISPLAY: Record<string, string> = { "85度c": "85度C", "7eleven": "7-ELEVEN", "coco都可": "CoCo都可", okmart: "OK mart", "camacafé": "cama café", "ug樂己": "UG 樂己", "可不可熟成紅茶": "可不可熟成紅茶", dq: "DQ 冰雪皇后", "椒頌麻辣火鍋": "椒頌麻辣火鍋", ucc: "UCC", "teatop第1味": "TEA TOP 第一味" };

export const brandKey = (s: string) => {
  const k = normalize(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const bare = k.replace(/(便利商店|福利中心|手搖飲|飲料店|茶飲專賣店)$/u, "");
  const base = bare.length >= 2 ? bare : k;
  return IN_SEVEN.test(base) ? "7eleven" : (KEY_ALIAS[base] ?? base);
};
/** 名稱統一：「!+? CAFE RESERVE」→ 7-ELEVEN、「Dairy Queen」→ DQ 冰雪皇后；其他照原樣 */
export const brandName = (s: string) => DISPLAY[brandKey(s)] ?? s;
