"use client";

import { useState, type ReactNode } from "react";
import type { ArticleImage } from "@/lib/agents/writer";
import { photoSite } from "@/lib/article-photo";

/**
 * 品牌官網的活動照片：用網址直接引用（不下載、不轉存，不吃本站流量），註明出處並連回活動頁。
 * 底下永遠墊著 emoji 版（children）：照片載入成功才蓋上去；沒有照片、破圖、被擋、太慢、沒網路，看到的就是 emoji。
 * 位置先留好，換成 emoji 時畫面不會跳。
 */
type State = "wait" | "ok" | "bad";
/** 太小的多半是對方擋引用時回的替代圖 */
const MIN_W = 200;

type Props = {
  img?: ArticleImage;
  /** 外框寬高比 */
  box: number;
  /** 一開始就看得到的（文章封面）：馬上載入 */
  eager?: boolean;
  /** 小縮圖：填滿裁切，不補背景 */
  crop?: boolean;
  /** 下面放圖說和官網連結；short：旁邊已經有說明（優惠卡），只寫出處 */
  caption?: boolean | "short";
  /** 載不到、換成 emoji 時通知：旁邊的「圖片來源」要跟著收掉 */
  onBad?: () => void;
  className?: string;
  children: ReactNode;
};

export default function Photo({ img, box, eager = false, crop = false, caption = false, onBad, className = "", children }: Props) {
  const [state, setState] = useState<State>(img ? "wait" : "bad");
  const bad = () => {
    setState("bad");
    onBad?.();
  };
  const check = (el: HTMLImageElement) => (el.naturalWidth >= MIN_W ? setState("ok") : bad());
  const ratio = img?.w && img.h ? img.w / img.h : 0;
  // 比例差不多就填滿；差很多（直式海報、長條橫幅）就完整顯示，兩邊用同一張模糊的補滿
  const fill = crop || (ratio > 0 && Math.abs(ratio / box - 1) < 0.12);
  const wait = Boolean(img) && state === "wait";
  const view = (
    <div className={`relative overflow-hidden ${wait ? "bg-oat-200" : ""} ${className}`} style={{ aspectRatio: box }} data-photo={img ? state : "none"}>
      <div className={`h-full ${wait ? "photo-late" : ""}`} aria-hidden={state === "ok" || undefined}>
        {children}
      </div>
      {img && state !== "bad" && (
        <div className={`absolute inset-0 bg-oat-200 transition-opacity duration-300 ${state === "ok" ? "opacity-100" : "opacity-0"}`}>
          {!fill && state === "ok" && (
            // eslint-disable-next-line @next/next/no-img-element -- 同一張圖當背景，瀏覽器不會再下載一次
            <img src={img.url} alt="" aria-hidden referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-70 blur-2xl" />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- 外部官網圖片，用原網址引用，不經過 Vercel 圖片最佳化 */}
          <img
            // 網頁程式還沒跑起來之前就載完（或壞掉）的，不會再有事件，要自己看一次
            ref={(el) => {
              if (el?.complete && state === "wait") check(el);
            }}
            onLoad={(e) => check(e.currentTarget)}
            onError={bad}
            src={img.url}
            alt={img.alt || "品牌官網活動圖"}
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : "auto"}
            decoding="async"
            referrerPolicy="no-referrer"
            className={`relative h-full w-full ${fill ? "object-cover" : "object-contain"}`}
          />
        </div>
      )}
    </div>
  );
  if (!caption || !img) return view;
  return (
    <figure className="space-y-1.5">
      {view}
      <figcaption className="px-1 text-[11px] leading-relaxed text-mute">
        {state === "bad" ? "🔗 活動頁：" : `📷 ${caption === "short" ? (img.dish ? "餐點示意圖｜" : "") : `${img.alt}${img.dish ? "（示意圖）" : ""}｜`}圖片來源：`}
        <a href={img.page} target="_blank" rel="noopener noreferrer" className="underline">
          {photoSite(img)}官網
        </a>
      </figcaption>
    </figure>
  );
}

/** 照片底下墊的 emoji 底圖（內文照片、首頁縮圖） */
export function EmojiTile({ emoji, tone, small = false }: { emoji: string; tone?: [string, string]; small?: boolean }) {
  return (
    <div className={`grid h-full w-full place-items-center ${tone ? "" : "bg-oat-200/70"} ${small ? "text-2xl" : "text-7xl"}`} style={tone && { background: `linear-gradient(135deg, ${tone[0]}, ${tone[1]})` }}>
      <span aria-hidden>{emoji}</span>
    </div>
  );
}
