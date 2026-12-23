// 只存在這台裝置的個人清單：我已經是哪些品牌的會員、這次生日哪些優惠已經領到了
import { useEffect, useState } from "react";
import { local } from "./local";

export const MEMBERS_KEY = "br:members";
export const CLAIMED_KEY = "br:claimed";

function read(key: string): string[] {
  try {
    const v = JSON.parse(local.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}
function write(key: string, v: string[]) {
  try {
    local.setItem(key, JSON.stringify([...new Set(v)].slice(-300)));
  } catch {
    // 無痕模式存不了，不影響頁面
  }
  window.dispatchEvent(new Event(key));
}

/** 一份字串清單（各頁、各分頁同步）；回傳 [清單, 切換, 讀好了沒] */
function useList(key: string): [Set<string>, (id: string, on?: boolean) => void, boolean] {
  const [list, setList] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // localStorage 只能在瀏覽器端讀
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setList(new Set(read(key)));
    setReady(true);
    const sync = () => setList(new Set(read(key)));
    window.addEventListener(key, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(key, sync);
      window.removeEventListener("storage", sync);
    };
  }, [key]);
  const toggle = (id: string, on?: boolean) => {
    const cur = read(key);
    const has = cur.includes(id);
    const want = on ?? !has;
    if (want === has) return;
    write(key, want ? [...cur, id] : cur.filter((x) => x !== id));
  };
  return [list, toggle, ready];
}

/** 我已經是會員的品牌（slug） */
export const useMembers = () => useList(MEMBERS_KEY);
/** 已領到的優惠：「年份:slug」，明年生日自動重新開始 */
export const useClaimed = () => useList(CLAIMED_KEY);
export const claimId = (year: number, slug: string) => `${year}:${slug}`;

const PICKS = "br:picks";
const DATES = "br:plan-dates";
/**
 * 重複品牌合併後，舊代稱換成新的：把這台裝置存的清單（攻略、會員、已領取、改過的日子）一起改掉。
 * 打開有全部品牌的頁面時跑一次；沒有舊代稱就什麼都不做。
 */
export function migrateSaved(offers: { slug: string; oldSlugs?: string[] }[]) {
  const live = new Set(offers.map((o) => o.slug));
  const to = new Map(offers.flatMap((o) => (o.oldSlugs ?? []).filter((s) => !live.has(s)).map((s) => [s, o.slug] as const)));
  if (!to.size) return;
  // 已領取的格式是「年份:代稱」
  const fix = (id: string) => {
    const year = id.match(/^\d{4}:/)?.[0] ?? "";
    const slug = id.slice(year.length);
    return year + (to.get(slug) ?? slug);
  };
  for (const key of [PICKS, MEMBERS_KEY, CLAIMED_KEY]) {
    const cur = read(key);
    if (cur.some((x) => fix(x) !== x)) write(key, cur.map(fix));
  }
  try {
    const d = JSON.parse(local.getItem(DATES) ?? "{}") as Record<string, string>;
    if (!Object.keys(d).some((k) => fix(k) !== k)) return;
    local.setItem(DATES, JSON.stringify(Object.fromEntries(Object.entries(d).map(([k, v]) => [fix(k), v]))));
    window.dispatchEvent(new Event(DATES));
  } catch {
    // 存壞了就算了：日子會重新自動排
  }
}
