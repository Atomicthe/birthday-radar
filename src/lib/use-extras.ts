"use client";

import { useSyncExternalStore } from "react";
import { addWords, parseExtras, type Extra } from "./extras-list";
import { local } from "./local";

/** 買菜清單自己加的東西（只存在這台裝置） */
export const EXTRA_KEY = "br:extra";
const EMPTY: Extra[] = [];
let cache: { raw: string | null; list: Extra[] } = { raw: null, list: EMPTY };
function read() {
  const raw = local.getItem(EXTRA_KEY);
  if (raw !== cache.raw) cache = { raw, list: raw ? parseExtras(raw) : EMPTY };
  return cache.list;
}
function write(list: Extra[]) {
  local.setItem(EXTRA_KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EXTRA_KEY));
}
export function addExtras(text: string): string[] {
  const r = addWords(read(), text);
  if (r.added.length) write(r.list);
  return r.added;
}
export const tickExtra = (t: string, on: boolean) => write(read().map((x) => (x.t === t ? { t, ...(on && { got: 1 as const }) } : x)));
export const dropExtra = (t: string) => write(read().filter((x) => x.t !== t));
/** 買到的拿掉；回傳原本的，復原用 */
export function clearExtras(): () => void {
  const before = read();
  if (before.some((x) => x.got)) write(before.filter((x) => !x.got));
  return () => write(before);
}
export const useExtras = () =>
  useSyncExternalStore(
    (cb) => {
      const other = (e: StorageEvent) => (e.key === EXTRA_KEY || e.key === null) && cb();
      window.addEventListener(EXTRA_KEY, cb);
      window.addEventListener("storage", other);
      return () => {
        window.removeEventListener(EXTRA_KEY, cb);
        window.removeEventListener("storage", other);
      };
    },
    read,
    () => EMPTY,
  );
