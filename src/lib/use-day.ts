"use client";

import { useSyncExternalStore } from "react";
import { taipeiToday } from "./article-dates";

const never = () => () => {};
/** 台灣的今天。頁面可能是昨天產生的：先用頁面產生那天的日期對上畫面，再換成讀者現在的日期 */
export const useDay = (server: string) => useSyncExternalStore(never, taipeiToday, () => server);
export const dowOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
