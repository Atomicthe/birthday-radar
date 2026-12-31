import "server-only";
import type { Deal } from "../deals";
import { sameDealText } from "../drink-rules";
import { numbersIn } from "./guard";

/**
 * 一般優惠的常識檢查（純規則，不花 AI）。2026-12-29 健檢抓到三種錯：
 * ① 只有一天的「買一送一分享日」（12/22）沒讀到日期，掛了「報導日＋10 天」，一週後還說「今天能用」
 * ② 懶人包的總結句「咖啡買一送一、第2杯半價及限時折扣」被套到四個品牌：客人不知道哪一杯、怎麼用
 * ③ 最後一天才報導的優惠，換一篇沒寫日期的文章又被收進來，變成再掛 10 天
 */

/** 總結句：最後用「及限時折扣」「等多項優惠」帶過，前面也沒有價錢、折數或品名可以照著買 */
const TAIL = /(?:及|和|與|、|並|等)[^、，；]{0,8}?(?:限時|多項|多款|多重|眾多|各式|各種|滿額折抵|等)+(?:折扣|優惠|好康|活動)(?:活動)?$/;
const EXACT = /\d+\s*元|[\d一二兩三四五六七八九]{1,3}\s*折|買\s*\d+\s*送\s*\d+|滿\s*\d+/;
export const isVague = (text: string) => TAIL.test(text.trim()) && !EXACT.test(text);

/** 只有一天的活動（每週固定的那一天不算） */
const ONE_DAY = /(?:只有|限定?|僅限?|快閃)\s*(?:1|一)\s*[天日]|(?:1|一)\s*[天日]\s*(?:限定|快閃|有效)|今[天日]限定|(?:買一送一|好友)分享日/;
const WEEKLY = /每(?:週|周|個?星期|月)|(?:週|周|星期)[一二三四五六日]/;
export const isOneDay = (d: Pick<Deal, "text" | "conditions" | "days">, quote = "") => {
  const s = `${d.text}；${d.conditions ?? ""}；${quote}`;
  return !d.days?.length && ONE_DAY.test(s) && !WEEKLY.test(s);
};

export type Ended = { key: string; text: string; kind: Deal["kind"]; until: string };
const DAY = 86400_000;
/** 查過官方或報導、確定結束的（資料庫開始記「結束清單」之前就已經被移除，要先補上） */
const KNOWN: Ended[] = [
  // 星巴克官網 n=5541：12/2～12/28；NOWnews 6904073：12/28 最後一天
  { key: "星巴克", text: "草莓巴西莓檸檬／椰奶風味星沁爽特大杯單一優惠價99元", kind: "off", until: "2026-12-28" },
];
const nums = (s: string) => numbersIn(s).sort().join();
/** 這則沒寫期限的，其實就是已經結束的那一檔（報導日還在那一檔裡面；之後才報導的可能是新的一檔） */
export const endedAs = (d: Deal, list: Ended[]) =>
  d.guess ? [...KNOWN, ...list].find((e) => e.key === d.key && e.kind === d.kind && d.src.date <= e.until && nums(e.text) === nums(d.text) && sameDealText(e.text, d.text)) : undefined;

/** 期限剛好是報導日＋10 天：多半是程式自己補的（早期沒有標記）。只有一天的活動不可能有這種期限 */
const tenDays = (d: Deal) => Date.parse(d.until ?? "") - Date.parse(d.src.date) === 10 * DAY;

/** 不該給客人看的：總結句、過了的一日活動、其實已經結束的。網站讀資料時也過一次，不用等下一輪 agent */
export const isWrong = (d: Deal, ended: Ended[] | undefined, today: string) => !d.sum && Boolean(isVague(d.text) || isMixedUp(d) || ((d.guess || tenDays(d)) && isOneDay(d) && d.src.date < today) || endedAs(d, ended ?? []));

/** 超商的優惠裡出現別家超商的名字：AI 把兩家的活動黏在一起了（2026-12-31：「全家100萬現金改成7-11福袋抽300萬投資金」） */
const RIVAL: [RegExp, RegExp][] = [
  [/^7-?eleven$/i, /全家便利|萊爾富|ok\s?mart|ok超商/i],
  [/^全家/, /7-?11|7-?eleven|小七|統一超|萊爾富|ok\s?mart|ok超商/i],
  [/^萊爾富/, /7-?11|7-?eleven|小七|統一超|全家便利|ok\s?mart|ok超商/i],
  [/^ok/i, /7-?11|7-?eleven|小七|統一超|全家便利|萊爾富/i],
];
export const isMixedUp = (d: Pick<Deal, "brand" | "text">) => RIVAL.some(([own, other]) => own.test(d.brand.trim()) && other.test(d.text));

type State = { deals: Deal[]; ended?: Ended[] };
/** 每輪整理時做：記下剛結束的，拿掉總結句、過了的一日活動、其實已經結束的。回傳拿掉幾則 */
export function sweepDeals(state: State, today: string): number {
  const before = state.deals.length;
  const over = state.deals.filter((d) => !d.guess && !d.sum && d.until && d.until < today).map((d): Ended => ({ key: d.key, text: d.text, kind: d.kind, until: d.until! }));
  const seen = new Set<string>();
  const ended = [...over, ...(state.ended ?? [])].filter((e) => Date.parse(today) - Date.parse(e.until) <= 30 * DAY && !seen.has(`${e.key}|${e.text}|${e.until}`) && seen.add(`${e.key}|${e.text}|${e.until}`));
  if (ended.length) state.ended = ended.slice(0, 800);
  else delete state.ended;
  state.deals = state.deals.filter((d) => !isWrong(d, state.ended, today));
  return before - state.deals.length;
}
