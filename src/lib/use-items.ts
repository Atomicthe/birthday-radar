"use client";

import { useSyncExternalStore } from "react";
import { taipeiToday } from "./article-dates";
import { local } from "./local";
import { itemKey, MAX_ITEMS, MAX_QTY, parseSaved, restore, toggleSaved, type Priced, type Saved, type Want } from "./my-items";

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
export const savedKeys = () => read().map((x) => x.k);
/** 有沒有收藏或追蹤過任何東西 */
export const hasItems = () => read().length > 0;
/**
 * 開始教學：記下這段時間在這個分頁按過的收藏、追蹤。回傳的函式把那幾項恢復原狀（只有第一次有效）。
 * 只看使用者按的那幾項，另一個分頁同時加的不會被拿掉。
 */
export function startPractice(): () => void {
  const before = read();
  const keys = new Set<string>();
  const mark = (l: Saved[]) => new Map(l.map((x) => [x.k, `${x.fav ?? 0}${x.bell ?? 0}`]));
  let prev = mark(before);
  const on = () => {
    const now = mark(read());
    for (const k of new Set([...prev.keys(), ...now.keys()])) if (prev.get(k) !== now.get(k)) keys.add(k);
    prev = now;
  };
  window.addEventListener(KEY, on);
  return () => {
    window.removeEventListener(KEY, on);
    if (!keys.size) return;
    const list = restore(read(), before, keys);
    keys.clear();
    writeItems(list);
  };
}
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
/** 把收到的清單整份加進收藏（已經有的不動） */
export function addFavs(items: { i: Priced; n: number }[]) {
  const before = read();
  let list = before;
  let n = 0;
  for (const { i, n: qty } of items) {
    const k = itemKey(i);
    if (list.find((x) => x.k === k)?.fav) continue;
    const r = toggleSaved(list, i, "fav", taipeiToday());
    if (!r) break;
    list = qty > 1 ? r.list.map((x) => (x.k === k ? { ...x, qty } : x)) : r.list;
    n += 1;
  }
  if (n) writeItems(list);
  say(n ? { text: `❤️ 加了 ${n} 項到你的收藏`, undo: () => writeItems(before) } : { text: before.length >= MAX_ITEMS ? `最多放 ${MAX_ITEMS} 項，先拿掉幾項再加` : "這幾項你都收藏過了" });
}
/* 買菜清單 */
const edit = (k: string, f: (x: Saved) => Saved) => updateItems((x) => (x.k === k ? f(x) : x));
export const setQty = (k: string, qty: number) => edit(k, (x) => ({ ...x, qty: Math.min(MAX_QTY, Math.max(1, qty)) }));
export const setGot = (k: string, on: boolean) => edit(k, (x) => ({ ...x, got: on ? taipeiToday() : undefined }));
/** 買到的從收藏拿掉（有在追蹤的還留著追蹤）；more＝自己加的那幾項，一起復原 */
export function clearGot(more?: { n: number; undo: () => void }) {
  const before = read();
  const gone = before.filter((x) => x.fav && x.got).length;
  writeItems(before.flatMap((x) => (!x.fav || !x.got ? [x] : x.bell ? [{ ...x, fav: undefined, got: undefined, qty: undefined }] : [])));
  say({
    text: `🧹 拿掉買到的 ${gone + (more?.n ?? 0)} 項`,
    undo: () => {
      writeItems(before);
      more?.undo();
    },
  });
}
/** 「快結束」按了知道了：同一個日期不再提醒 */
export const seenEnd = (ends: Map<string, string>) => updateItems((x) => (ends.has(x.k) ? { ...x, se: ends.get(x.k) } : x));
/** 已經沒有特價、只剩名字的那筆：直接拿掉 */
export function dropItem(k: string, what: Want) {
  const before = read();
  writeItems(before.flatMap((x) => (x.k !== k ? [x] : x[what === "bell" ? "fav" : "bell"] ? [{ ...x, [what]: undefined }] : [])));
  say({ text: what === "bell" ? "已取消追蹤" : "已取消收藏", undo: () => writeItems(before) });
}
