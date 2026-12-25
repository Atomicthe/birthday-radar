"use client";

import { useSyncExternalStore } from "react";
import { taipeiToday } from "./article-dates";

const never = () => () => {};
/** 台灣的今天。頁面可能是昨天產生的：先用頁面產生那天的日期對上畫面，再換成讀者現在的日期 */
export const useDay = (server: string) => useSyncExternalStore(never, taipeiToday, () => server);
/**
 * 不用一層一層傳日期的寫法：最外層的 <html data-day> 記著頁面產生那天。
 * 剛打開時先用那一天把畫面對上，接著馬上換成讀者現在的日期。
 */
const pageDay = () => (typeof document === "undefined" ? undefined : document.documentElement.dataset.day) || taipeiToday();
export const useToday = () => useSyncExternalStore(never, taipeiToday, pageDay);
/** 台灣那一天的中午：拿來算「幾天前」「過期了沒」 */
export const noonOf = (day: string) => new Date(`${day}T12:00:00+08:00`);
export const dowOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
