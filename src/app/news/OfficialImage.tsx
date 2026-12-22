"use client";

import { useState } from "react";
import type { ArticleImage } from "@/lib/agents/writer";

/**
 * 品牌官網的圖：用網址直接引用（不下載、不轉存，不吃本站流量），註明出處並連回官網。
 * 對方換圖或擋引用時，整塊自動隱藏，不會出現破圖。
 */
export default function OfficialImage({ img }: { img: ArticleImage }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <figure className="space-y-1">
      {/* eslint-disable-next-line @next/next/no-img-element -- 外部官網圖片，用原網址引用，不經過 Vercel 圖片最佳化 */}
      <img src={img.url} alt={img.alt || "品牌官網圖片"} loading="lazy" referrerPolicy="no-referrer" onError={() => setOk(false)} className="max-h-[420px] w-full rounded-2xl bg-oat-200 object-contain" />
      <figcaption className="text-[11px] text-mute">
        圖片來源：
        <a href={img.page} target="_blank" rel="noopener noreferrer" className="underline">
          {img.site} 官網
        </a>
      </figcaption>
    </figure>
  );
}
