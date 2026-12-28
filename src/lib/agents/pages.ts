import "server-only";
import { allowedByRobots, articleDay, getText, htmlToText, isListing } from "./web";

/** 查證用的原文：同一頁只抓一次、同一個網站一秒最多一次、遵守 robots.txt；打不開回傳 null */
export type Page = { url: string; text: string; title: string; day: string; undated?: true; html: string };
export type PageGetter = (url: string, given?: string) => Promise<Page | null>;
const GAP = 1_200;

export function pageBook(today: string): PageGetter {
  const had = new Map<string, Promise<Page | null>>();
  const turn = new Map<string, Promise<unknown>>();
  const load = async (url: string, given?: string): Promise<Page | null> => {
    try {
      if (isListing(url) || !(await allowedByRobots(url))) return null;
      const p = await getText(url);
      if (p.status !== 200) return null;
      const { text, title } = htmlToText(p.text);
      if (text.length < 200) return null; // 要 JavaScript 才看得到，或已經撤下
      const d = articleDay(given, p.text, text, p.finalUrl, today);
      return { url, text, title, html: p.text, day: d.day, ...(d.undated && { undated: true as const }) };
    } catch {
      return null;
    }
  };
  return (url, given) => {
    const old = had.get(url);
    if (old) return old;
    const host = URL.canParse(url) ? new URL(url).host : url;
    // 同一個網站排隊；不同網站可以同時抓
    const p = (turn.get(host) ?? Promise.resolve()).then(() => load(url, given));
    turn.set(host, p.then(() => new Promise((r) => setTimeout(r, GAP))));
    had.set(url, p);
    return p;
  };
}
