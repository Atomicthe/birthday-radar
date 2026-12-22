// 只存在這台裝置的個人清單：我已經是哪些品牌的會員、這次生日哪些優惠已經領到了
import { useEffect, useState } from "react";

export const MEMBERS_KEY = "br:members";
export const CLAIMED_KEY = "br:claimed";

function read(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}
function write(key: string, v: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify([...new Set(v)].slice(-300)));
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
