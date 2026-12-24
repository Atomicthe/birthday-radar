import { searchKey } from "./drink-rules";

/** 「幫我找這家」：每人每天幾家、全站一天幾家（保護 AI 額度） */
export const ASK_PER_PERSON = 3;
export const ASK_PER_DAY = 30;

export type AskStatus = "wait" | "found" | "none" | "bad";
/** 伺服器回給頁面的結果 */
export type AskReply = {
  status: AskStatus | "have" | "limit" | "full";
  name: string;
  /** 今天還可以找幾家 */
  left?: number;
  /** 找到了／本來就有：點這裡看 */
  href?: string;
  note?: string;
  site?: string;
};

export const askKey = (name: string) => searchKey(name).replace(/[^\p{L}\p{N}]/gu, "");

/** 只有類別或商品、沒有店名：不用請網站找 */
const NOT_NAME = /^(?:好吃的?|便宜的?|附近的?|台北|臺北|台中|臺中|高雄)?(?:餐廳|美食|小吃|早餐|午餐|晚餐|宵夜|火鍋|燒肉|燒烤|牛排|拉麵|壽司|吃到飽|飲料|手搖飲?|咖啡|甜點|蛋糕|麵包|飯店|超市|超商|酒吧|啤酒|紅酒|威士忌|高粱|梅酒|清酒|生日|壽星|優惠|買一送一|鮮奶|牛奶|雞蛋|衛生紙|洗衣精|洗髮精|零食|泡麵)(?:店|優惠)?$/;

/** 整理使用者打的店名；明顯不是店名的（網址、電話、亂打、太長）回 ""，不佔次數 */
export function cleanShop(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim();
  const key = askKey(s);
  const han = /\p{Script=Han}/u.test(s);
  if (s.length > 30 || (s.match(/\p{Script=Han}/gu)?.length ?? 0) > 16 || [...key].length < (han ? 2 : 3)) return "";
  if (/https?:|www\.|\.(?:com|tw|net)\b|[<>{}[\]\\@#$^=|]|\d{7,}/i.test(s)) return "";
  if (!/\p{L}/u.test(key) || new Set(key).size < 2) return ""; // 哈哈哈、12345
  if (NOT_NAME.test(key)) return "";
  return s;
}
