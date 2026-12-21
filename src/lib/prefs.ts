"use client";

// 使用者的「地點」：定位（br:pos）或手選的縣市、行政區（br:area），只存在這台裝置。
// 所有頁面共用；改了會發出事件讓其他元件同步。
import { useSyncExternalStore } from "react";
import { clearPos, loadPos, type Pos } from "./where";

export type Area = { city: string; district?: string };
const AREA_KEY = "br:area";
const ONBOARD_KEY = "br:onboarded";

export function loadArea(): Area | null {
  try {
    return JSON.parse(localStorage.getItem(AREA_KEY) ?? "null") as Area | null;
  } catch {
    return null;
  }
}

export function saveArea(a: Area | null) {
  try {
    if (a) localStorage.setItem(AREA_KEY, JSON.stringify(a));
    else localStorage.removeItem(AREA_KEY);
  } catch {}
  window.dispatchEvent(new Event("br:pos"));
}

/** 清掉所有地點（定位＋手選） */
export function clearWhere() {
  saveArea(null);
  clearPos();
}

export const onboarded = () => {
  try {
    return localStorage.getItem(ONBOARD_KEY) === "1";
  } catch {
    return true;
  }
};
export const markOnboarded = () => {
  try {
    localStorage.setItem(ONBOARD_KEY, "1");
  } catch {}
};

export type Where = { pos: Pos | null; area: Area | null; ready: boolean };
const SERVER: Where = { pos: null, area: null, ready: false };
let cache: { raw: string; value: Where } | null = null;

function snapshot(): Where {
  const pos = loadPos();
  const area = loadArea();
  const raw = JSON.stringify([pos, area]);
  if (cache?.raw !== raw) cache = { raw, value: { pos, area, ready: true } };
  return cache.value;
}

function subscribe(cb: () => void) {
  window.addEventListener("br:pos", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener("br:pos", cb);
    window.removeEventListener("storage", cb);
  };
}

/** 目前的地點（定位優先，其次手選的地區） */
export function useWhere(): Where {
  return useSyncExternalStore(subscribe, snapshot, () => SERVER);
}

export function whereLabel(w: Where) {
  if (w.pos) return "目前位置";
  if (w.area) return `${w.area.city}${w.area.district ?? ""}`;
  return "";
}
