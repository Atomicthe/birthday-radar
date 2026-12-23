import "server-only";
import type { Offer } from "../offers";
import { pruneReports, reportsAfter } from "../store";
import type { GeminiSession } from "./gemini";
import type { OfficialState } from "./official";

/**
 * 網友回報 agent（每輪一次，不花 Flash 額度）
 * - 👎「好像沒有了」：馬上排進官網重新查證；同一天兩個人（或累積三票）說沒有、而且比說「還有」的多 → 頁面標「有網友回報可能已經沒有了」
 *   重新查證（官網還寫著、或有新文章）就會清掉
 * - 📱「App 裡另有優惠」：Decision 2 先擋掉廣告、亂打、個資；過關的放進後台等站長確認，確認了才公開，並標「網友回報、未查證」
 * 站長的決定存在另一筆資料（tip-decisions，只有後台會寫），agent 只讀，不會互相蓋掉。
 */

export type Vote = { who: string; at: string };
export type PendingTip = { id: number; at: string; slug: string; brand: string; text: string; score: number };
export type ReportsState = { lastId: number; votes: Record<string, { ok: Vote[]; gone: Vote[] }>; pending: PendingTip[]; dropped: number; prunedOn?: string };
export type TipDecision = { id: number; slug: string; text: string; ok: boolean; at: string };
export const emptyReports = (): ReportsState => ({ lastId: 0, votes: {}, pending: [], dropped: 0 });

const KEEP_DAYS = 60;

export async function processReports(ai: GeminiSession, st: ReportsState, offers: Offer[], official: OfficialState, decisions: TipDecision[], today: string) {
  const notes: string[] = [];
  const touched = new Set<string>();
  const rows = await reportsAfter(st.lastId);
  // 合併過的品牌：舊網址送來的回報也算在新的品牌
  const bySlug = new Map(offers.flatMap((o) => [o.slug, ...(o.oldSlugs ?? [])].map((s) => [s, o] as const)));
  let gone = 0;
  let tips = 0;
  for (const r of rows) {
    st.lastId = Math.max(st.lastId, r.id);
    const o = bySlug.get(r.slug);
    if (!o) continue;
    const day = r.at.slice(0, 10);
    if (r.kind === "ok" || r.kind === "gone") {
      const v = (st.votes[o.slug] ??= { ok: [], gone: [] });
      const list = v[r.kind];
      if (!list.some((x) => x.who === r.who)) list.push({ who: r.who, at: day });
      if (r.kind === "gone") {
        gone++;
        // 排進官網重新查證（下一輪優先讀）
        if (o.website && official[o.slug]) delete official[o.slug].crawlAt;
      }
      continue;
    }
    // App 裡另有優惠：先擋明顯不行的
    const score = await ai.yes(
      `品牌：${o.brand}\n網友留言：${r.text}`,
      "這段留言是在具體說明這個品牌（App、會員或門市）的壽星／生日優惠內容嗎？如果是廣告、亂打、罵人、跟壽星優惠無關，或含有電話、地址、姓名等個人資料，就不算。",
    );
    if (score === null) {
      st.lastId = Math.min(st.lastId, r.id - 1); // 判斷服務暫時不能用：下一輪從這筆重來
      break;
    }
    if (score >= 0.5) {
      st.pending.push({ id: r.id, at: day, slug: r.slug, brand: o.brand, text: r.text, score: Math.round(score * 100) / 100 });
      tips++;
    } else st.dropped++;
  }

  // 太舊的票不算
  const cutoff = new Date(Date.parse(today) - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const [slug, v] of Object.entries(st.votes)) {
    v.ok = v.ok.filter((x) => x.at >= cutoff);
    v.gone = v.gone.filter((x) => x.at >= cutoff);
    if (!v.ok.length && !v.gone.length) {
      delete st.votes[slug];
      continue;
    }
    const o = bySlug.get(slug);
    if (!o) continue;
    // 只算「最後一次查證之後」的票
    const since = o.verifiedAt && o.verifiedAt > (o.lastSeen ?? "") ? o.verifiedAt : o.lastSeen;
    const late = v.gone.filter((x) => x.at >= since);
    const g = late.length;
    // 代號每天換（不追蹤個人），隔天再按一次會看起來像另一個人：同一天有兩個以上，或總共三票才算數
    const sameDay = Math.max(0, ...Object.values(Object.groupBy(late, (x) => x.at)).map((l) => l!.length));
    const k = v.ok.filter((x) => x.at >= since).length;
    if ((sameDay >= 2 || g >= 3) && g > k && !o.doubtAt) {
      o.doubtAt = today;
      touched.add(slug);
      notes.push(`${o.brand}：${g} 位網友回報可能已經沒有了，標示並重新查證`);
    }
  }

  // 站長的決定：通過的放進品牌頁（每個品牌最多 3 則，新的在前）；決定過的從等待清單拿掉
  const decided = new Set(decisions.map((d) => d.id));
  st.pending = st.pending.filter((p) => !decided.has(p.id)).slice(-200);
  const approved = new Map<string, { at: string; text: string }[]>();
  for (const d of decisions) if (d.ok) (approved.get(d.slug) ?? approved.set(d.slug, []).get(d.slug)!).push({ at: d.at, text: d.text });
  for (const o of offers) {
    const want = [o.slug, ...(o.oldSlugs ?? [])].flatMap((s) => approved.get(s) ?? []).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
    if (JSON.stringify(want) === JSON.stringify(o.tips ?? [])) continue;
    if (want.length) o.tips = want;
    else delete o.tips;
    touched.add(o.slug);
  }

  if (st.prunedOn !== today) {
    await pruneReports(180).catch(() => {});
    st.prunedOn = today;
  }
  if (rows.length) notes.push(`網友回報：${rows.length} 則（👎 ${gone}、App 補充待確認 ${tips}）`);
  return { touched: [...touched], notes };
}
