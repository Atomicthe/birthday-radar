"use client";

import { useSyncExternalStore } from "react";
import { taipeiToday } from "./article-dates";
import { local } from "./local";
import { MAX_ITEMS, parseSaved, toggleSaved, type Priced, type Saved, type Want } from "./my-items";

const KEY = "br:items";
const EMPTY: Saved[] = [];
let cache: { raw: string | null; list: Saved[] } = { raw: null, list: EMPTY };
function read(): Saved[] {
  const raw = local.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, list: raw ? parseSaved(raw) : EMPTY };
  return cache.list;
}
function subscribe(cb: () => void) {
  window.addEventListener(KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(KEY, cb);
    window.removeEventListener("storage", cb);
  };
}
export function writeItems(list: Saved[]) {
  local.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(KEY));
}
/** 改其中幾筆；沒變就不寫，才不會一直重畫 */
export function updateItems(f: (x: Saved) => Saved) {
  const cur = read();
  const next = cur.map(f);
  if (next.some((x, i) => x !== cur[i])) writeItems(next);
}
/** 有沒有在追蹤東西（打開頁面那一刻看一次） */
export const hasBell = () => read().some((x) => x.bell);
/** 追蹤、收藏的商品；各頁、各分頁同步 */
export const useItems = () => useSyncExternalStore(subscribe, read, () => EMPTY);

/* 按下去以後，畫面下方的一句話；取消的可以復原 */
export type Toast = { text: string; undo?: () => void };
export const TOAST = "br:toast";
const say = (t: Toast) => window.dispatchEvent(new CustomEvent<Toast>(TOAST, { detail: t }));

export function toggleItem(i: Priced, what: Want) {
  const before = read();
  const r = toggleSaved(before, i, what, taipeiToday());
  if (!r) return say({ text: `最多放 ${MAX_ITEMS} 項，先拿掉幾項再加` });
  writeItems(r.list);
  if (r.on) say({ text: what === "bell" ? "🔔 開始追蹤，降價會寫在超市頁最上面" : "❤️ 已收藏，到「我的清單」一起比價" });
  else say({ text: what === "bell" ? "已取消追蹤" : "已取消收藏", undo: () => writeItems(before) });
}
/** 已經沒有特價、只剩名字的那筆：直接拿掉 */
export function dropItem(k: string, what: Want) {
  const before = read();
  writeItems(before.flatMap((x) => (x.k !== k ? [x] : x[what === "bell" ? "fav" : "bell"] ? [{ ...x, [what]: undefined }] : [])));
  say({ text: what === "bell" ? "已取消追蹤" : "已取消收藏", undo: () => writeItems(before) });
}
