"use client";

import dynamic from "next/dynamic";
import { useItems } from "@/lib/use-items";

const PriceAlert = dynamic(() => import("./deals/MyItems").then((m) => m.PriceAlert), { ssr: false });

/** 首頁的降價提醒：有追蹤商品的人才下載那一包程式和價格 */
export default function HomePriceAlert({ day }: { day: string }) {
  return useItems().some((x) => x.bell) ? <PriceAlert day={day} link /> : null;
}
