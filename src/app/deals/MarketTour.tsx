"use client";

import { useCallback, useEffect, useRef } from "react";
import { hasItems, startPractice } from "@/lib/use-items";
import Tour, { TourInvite, useTour, type Step } from "../Tour";

/**
 * 超市頁的教學：帶使用者真的按一次「價差排行 → 比價 → 收藏 → 追蹤 → 我的清單 → 同類一起比」。
 * 練習時加的收藏和追蹤，結束（或中途離開）時自動還原，不會留在使用者的清單裡。
 */
/** 別的地方（空的「我的清單」）也能打開教學 */
export const TOUR_EVENT = "br:market-tour";
const KEYS = { done: "br:market-tour-done", invited: "br:market-tour-invited" };
/** 價格清單要下載，手機網路慢時多等一下 */
const LOAD_MS = 8000;

const STEPS: Step[] = [
  {
    target: ['[data-tour="mk-tabs"]'],
    title: "同一批特價，四種看法",
    text: "看單家：一家一家看這一檔。同類一起比：鮮奶跟鮮奶比。價差排行：省最多的在前面。我的清單：你收藏和追蹤的。",
    tap: "點「價差排行」",
    tapOn: '[data-view="rank"]',
    after: { target: ['[data-tour="mk-rank"]'], title: "✅ 省最多的排前面", text: "這裡把全聯和萬家福的同款放在一起，差越多排越前面。上面也可以換成「跟原價比」，或只看某一類商品。", secs: 7 },
  },
  {
    target: ['[data-tour="mk-rank"] ol > li [data-item="compare"]'],
    title: "真的有比較便宜嗎？按比價",
    text: "每一項商品右下角都有這三顆按鈕。「比價」會去找另一家賣多少。",
    tap: "按「⚖️ 比價」",
    wait: LOAD_MS,
    after: {
      target: ['[data-tour="mk-rank"] ol > li:has([data-item="compare"][aria-expanded="true"])', '[data-tour="mk-rank"] [data-compare]'],
      title: "✅ 用單位價格比，不怕包裝不同",
      text: "先列同款，再列同品牌和同類的，都換算成每 100 毫升、每包這種單價。再按一次「比價」就收起來。",
      secs: 9,
    },
  },
  {
    target: ['[data-tour="mk-rank"] ol > li [data-item="fav"][aria-pressed="false"]'],
    title: "想留著慢慢挑？按收藏",
    text: "收藏的商品會集中放在「我的清單」，不用再找一次。",
    tap: "按「❤️ 收藏」",
    after: { title: "✅ 收藏好了", text: "同一種東西多收藏幾款（例如三款衛生紙），等一下會自動幫你排出哪個單價最低。", secs: 6 },
  },
  {
    target: ['[data-tour="mk-rank"] ol > li [data-item="bell"][aria-pressed="false"]'],
    title: "想等更便宜？按追蹤",
    text: "會記住今天的價錢，之後降價，或另一家的同款更便宜，就提醒你。",
    tap: "按「🔔 追蹤」",
    after: { title: "✅ 開始追蹤了", text: "降價會寫在超市頁最上面，首頁也看得到。價格大約每 3 天更新一次，打開網站時才會檢查，不會傳通知到手機。", secs: 8 },
  },
  {
    target: ['[data-tour="mk-tabs"]'],
    title: "收藏和追蹤都在這裡",
    text: "分頁上的數字是你存了幾項。",
    tap: "點「我的清單」",
    tapOn: '[data-view="mine"]',
    after: { target: ['[data-tour="mk-mine"]'], title: "✅ 拿出來一起比", text: "「收藏比價」排單價高低；「買菜清單」照店家列好、算好總共多少錢，蔥、蛋這種沒特價的也能自己加，買到打勾、傳給家人；「追蹤中」看比當初便宜還是貴。", secs: 9 },
  },
  {
    target: ['[data-tour="mk-tabs"]'],
    title: "還沒決定買哪一款？",
    text: "先看同類裡誰最便宜，超商那一邊也有這個分頁。",
    tap: "點「同類一起比」",
    tapOn: '[data-view="same"]',
    after: { target: ['[data-tour="mk-same"]'], title: "✅ 選一種，直接看誰便宜", text: "點鮮奶、雞蛋這些格子，下面會列出單價排行，和其他家同類的活動。", secs: 8 },
  },
  {
    target: ['[data-tour="mk-search"]', "#find"],
    title: "已經知道要買什麼？直接搜尋",
    text: "打「衛生紙」「鮮奶」，各家的特價和單價比較會一起出來。",
  },
  {
    target: ['[data-tour="mk-help"]'],
    title: "忘記了就點這裡",
    text: "隨時可以重看。剛剛練習加的收藏和追蹤會自動拿掉，不會留在你的清單裡。",
  },
];

/** 「❓ 怎麼用」按鈕＋第一次來的邀請＋教學本體。onStart：先把畫面切回教學的起點 */
export default function MarketTour({ invite, onStart }: { /** 要不要主動邀請（只有超市頁會） */ invite: boolean; onStart: () => void }) {
  const t = useTour(KEYS, invite);
  const undo = useRef<(() => void) | null>(null);
  const start = () => {
    undo.current?.();
    undo.current = startPractice();
    onStart();
    t.start();
  };
  const end = useCallback(() => {
    undo.current?.();
    undo.current = null;
  }, []);
  // 教學到一半就關掉分頁、換到別頁：也要還原
  useEffect(() => {
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      end();
    };
  }, [end]);
  const go = useRef(start);
  useEffect(() => {
    go.current = start;
  });
  useEffect(() => {
    const on = () => go.current();
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);
  const close = t.close;
  const finish = useCallback(() => {
    end();
    close();
  }, [end, close]);
  return (
    <>
      <button type="button" data-tour="mk-help" onClick={start} className="shrink-0 rounded-full border border-oat-300 bg-card px-3 py-1.5 text-xs font-medium transition hover:border-accent">
        ❓ 怎麼用
      </button>
      {/* 已經有收藏或追蹤的人會用了，不用邀請 */}
      {t.invite && !hasItems() && <TourInvite title="🛒 第一次來逛超市優惠？" text="花 1 分鐘，帶你實際按一次：比價、收藏、追蹤降價。" onStart={start} onSkip={t.skip} />}
      {t.touring && <Tour steps={STEPS} last="開始逛優惠" onClose={finish} />}
    </>
  );
}
