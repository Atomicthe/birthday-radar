"use client";

import { useSyncExternalStore } from "react";
import { local } from "./local";
import { MAX_RECENT, parseRecent } from "./recent-list";

/** 最近找過的商品（只存在這台裝置）：買菜常常找同樣幾樣，不用每次重打 */
const KEY = "br:recent";
const EMPTY: string[] = [];
let cache: { raw: string | null; list: string[] } = { raw: null, list: EMPTY };
function read() {
  const raw = local.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, list: raw ? parseRecent(raw) : EMPTY };
  return cache.list;
}
export function addRecent(q: string) {
  const s = q.trim();
  if (s.length < 1 || s.length > 20 || read()[0] === s) return;
  local.setItem(KEY, JSON.stringify([s, ...read().filter((x) => x !== s)].slice(0, MAX_RECENT)));
}
export function clearRecent() {
  local.setItem(KEY, "[]");
  window.dispatchEvent(new Event(KEY));
}
/** 打開頁面時的那一份；邊用邊加的下次才出現，按鈕才不會在手指下面換位置 */
export const useRecent = () =>
  useSyncExternalStore(
    (cb) => {
      window.addEventListener(KEY, cb);
      return () => window.removeEventListener(KEY, cb);
    },
    read,
    () => EMPTY,
  );
