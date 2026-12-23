import "server-only";
import { UNTIL_V, type Offer } from "../offers";
import type { GeminiSession } from "./gemini";
import { dateInText } from "./guard";
import { untilQuestion } from "./review";
import type { QueueItem, SeenEntry } from "./run";
import { SOURCES } from "./sources";
import { allowedByRobots, getText, htmlToText, isListing } from "./web";

/**
 * 舊資料補查（複審規則改版後，把以前判錯的找回來）：
 * ① 期限：每個有期限的品牌對照原文問一次「真的是這個優惠的期限嗎」。
 *    以前會把「辦卡優惠到 2/28」當成壽星優惠到 2/28，時間一到優惠就被藏起來。
 * ② 文章：以前「壽星優惠＋一般促銷」寫在同一篇的品牌會被整家丟掉，有丟過東西的文章重讀一次。
 */
export async function recheckUntil(ai: Pick<GeminiSession, "decide">, offers: Offer[], timeLeft: () => number, max = 15): Promise<{ checked: number; removed: Offer[] }> {
  const out = { checked: 0, removed: [] as Offer[] };
  const pages = new Map<string, string>(); // 同一篇文章寫好幾家：只抓一次
  const textOf = async (url: string) => {
    const had = pages.get(url);
    if (had !== undefined) return had;
    let text = "";
    try {
      if (!isListing(url) && (await allowedByRobots(url))) {
        const p = await getText(url);
        if (p.status === 200) text = htmlToText(p.text).text;
        await new Promise((r) => setTimeout(r, 1_000));
      }
    } catch {}
    pages.set(url, text);
    return text;
  };
  for (const o of offers) {
    if ((o.untilV ?? 0) >= UNTIL_V) continue;
    if (!o.validUntil || o.verifiedAt) {
      o.untilV = UNTIL_V; // 沒期限；或期限是官網寫的，不用拿媒體文章來對
      continue;
    }
    if (out.checked >= max || timeLeft() < 90_000) break;
    out.checked++;
    let best = -1;
    for (const s of o.sources.filter((x) => x.type !== "official").slice(0, 3)) {
      const text = await textOf(s.url);
      if (!text || !dateInText(o.validUntil, text)) continue;
      const a = await ai.decide(text.slice(0, 60_000), { u: { type: "noul", instructions: untilQuestion(o.brand, o.perks, o.validUntil) } });
      if (typeof a?.u?.noul !== "number") return out; // 判斷服務暫時不能用：這家不算查過，下一輪再來
      best = Math.max(best, a.u.noul);
      if (best >= 0.35) break;
    }
    // 原文找不到這個日期（-1）就不動：可能是別篇寫的，寧可留著
    if (best >= 0 && best < 0.35) {
      delete o.validUntil;
      out.removed.push(o);
    }
    o.untilV = UNTIL_V;
  }
  return out;
}

/** 網址 → 媒體名稱（來源清單裡有的用清單的名字） */
const nameOf = (url: string) => {
  const host = new URL(url).hostname;
  return SOURCES.find((s) => new URL(s.url).hostname === host)?.name ?? host.replace(/^www\./, "");
};

/** 以前「AI 找到的比收錄的多」、或被判斷不是壽星文章的：從已讀清單拿出來重讀（只做一次）。舊文章不會蓋掉新的內容，合併規則會看日期 */
export function requeueDropped(seen: Record<string, SeenEntry>, queue: QueueItem[], today: string): number {
  const inQueue = new Set(queue.map((q) => q.url));
  let n = 0;
  for (const [url, s] of Object.entries(seen)) {
    const m = s.result.match(/^收錄 (\d+)／AI 找到 (\d+)/);
    const lost = (m && Number(m[1]) < Number(m[2])) || s.result.includes("判斷不是壽星優惠文章");
    if (!lost || inQueue.has(url) || isListing(url)) continue;
    delete seen[url];
    queue.push({ url, title: "", source: nameOf(url), addedAt: today, via: "複審改版重讀" });
    n++;
  }
  return n;
}
