"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { local } from "@/lib/local";
import { useClose } from "@/lib/use-close";

/**
 * 導覽引擎（首頁、超市頁共用）：聚光燈依序框住真正的介面，要使用者「動手點」的步驟會有手指點擊動畫；
 * 點完先停下來說明剛剛發生什麼，過幾秒才前進，使用者自己捲動或點畫面（代表還在看）就不自動前進，等他按「下一步」。
 * 每一頁的步驟寫在各自的檔案（HowTo.tsx、deals/MarketTour.tsx）。
 */
export type Step = {
  /** 依序找第一個看得到的元素（手機看底部分頁、電腦看上方選單） */
  target: string[];
  title: string;
  text: string;
  /** 要使用者點目標才前進（顯示手指動畫） */
  tap?: string;
  /** 只有點到目標裡的這種元素才算（其他地方的點擊在導覽中先擋下） */
  tapOn?: string;
  /** 目標要等資料載入才會出現：最多等幾毫秒，還是沒有就跳過這一步 */
  wait?: number;
  /** 點完之後：框住哪裡（沒寫就留在原地）、說明什麼、停幾秒再到下一步 */
  after?: { target?: string[]; title: string; text: string; secs: number };
};

const PAD = 8;
type Box = { top: number; left: number; width: number; height: number };

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const findTarget = (sels: string[]) => {
  for (const s of sels) {
    try {
      const el = [...document.querySelectorAll(s)].find(visible);
      if (el) return el as HTMLElement;
    } catch {} // 舊瀏覽器看不懂的寫法（:has）就用下一個
  }
  return null;
};
const boxOf = (el: HTMLElement): Box => {
  const r = el.getBoundingClientRect();
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
};
/** 固定在畫面上的元素（底部分頁、上方選單）不用捲動 */
const isFixed = (el: HTMLElement) => {
  for (let x: HTMLElement | null = el; x; x = x.parentElement) {
    const p = getComputedStyle(x).position;
    if (p === "fixed" || p === "sticky") return true;
  }
  return false;
};

const same = (a: Box, b: Box) => Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * 換步驟分三段，一段做完才做下一段，畫面不會同時又捲又飛又跳：
 * leave（說明卡淡出）→ move（捲到目標、等捲動停下，聚光燈再平滑滑過去）→ show（說明卡、手指淡入）。
 */
type Phase = "leave" | "move" | "show";
const LEAVE_MS = 220;
const GLIDE_MS = 560;

export default function Tour({ steps, last: lastLabel, onClose }: { steps: Step[]; /** 最後一步的按鈕 */ last: string; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>("move");
  /** 這一步的目標已經點過了，正在看結果 */
  const [done, setDone] = useState(false);
  /** 使用者正在自己看（捲動、點畫面）：不自動前進 */
  const [held, setHeld] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [glide, setGlide] = useState(false);
  const [below, setBelow] = useState(true);
  const [view, setView] = useState({ w: 0, h: 0 });
  /** 手指要指的地方：只有目標裡的某個按鈕能點時，指著那個按鈕 */
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  /** 說明卡實際多高：放上面還是下面、會不會超出畫面都看它 */
  const [cardH, setCardH] = useState(240);
  const cardHRef = useRef(240);
  /** 等資料載入超過半秒：告訴使用者在等什麼，不要只剩一片暗 */
  const [slow, setSlow] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement | null>(null);
  const tracking = useRef(false);
  const busy = useRef(false);
  const step = steps[i];
  const after = done ? step.after : undefined;
  const sel = after?.target ?? step.target;

  const finish = onClose;

  // 前往第 n 步：連點不會亂跳（動畫還沒做完就不接受）
  const go = useCallback(
    (n: number) => {
      if (busy.current || n < 0) return;
      if (n >= steps.length) return finish();
      busy.current = true;
      tracking.current = false;
      setPhase("leave");
      setTimeout(() => {
        setI(n);
        setDone(false);
        setHeld(false);
        setPhase("move");
      }, reduced() ? 0 : LEAVE_MS);
    },
    [finish, steps.length],
  );

  // move：捲到目標 → 等捲動停下 → 聚光燈滑過去 → 顯示說明
  useEffect(() => {
    let raf = 0;
    let t: ReturnType<typeof setTimeout> | undefined;
    const begin = performance.now();
    const seek = () => {
      const el = findTarget(sel);
      const spent = performance.now() - begin;
      if (el) {
        setSlow(false);
        return arrive(el);
      }
      if (spent > 500) setSlow(true);
      // 找不到（例如沒有結果）就跳過這一步；要等資料的先等一下
      t = setTimeout(() => {
        if (spent < (step.wait ?? 0)) return seek();
        setSlow(false);
        busy.current = false;
        // 直接換到下一步，不走淡出：不然被跳過的那一步會閃一下
        if (i + 1 >= steps.length) return finish();
        setI(i + 1);
        setDone(false);
        setHeld(false);
      }, spent < (step.wait ?? 0) ? 80 : 0);
    };
    const arrive = (el: HTMLElement) => {
      target.current = el;
      const r = reduced();
      // 點完之後要看的地方就在畫面裡：不捲，畫面才不會跳
      const at = el.getBoundingClientRect();
      if ((sel === step.target || at.top < 60 || at.bottom > window.innerHeight - 60) && !isFixed(el)) {
        // 比大半個畫面還高的（一整段清單）從上緣開始看，置中會看不到開頭
        if (at.height > window.innerHeight * 0.55) window.scrollBy({ top: at.top - 84, behavior: r ? "auto" : "smooth" });
        else el.scrollIntoView({ behavior: r ? "auto" : "smooth", block: "center" });
      }
      const started = performance.now();
      let last: Box | null = null;
      let still = 0;
      const wait = () => {
        const b = boxOf(el);
        still = last && same(last, b) ? still + 1 : 0;
        last = b;
        if (still < 6 && performance.now() - started < 1400) {
          raf = requestAnimationFrame(wait);
          return;
        }
        setGlide(!r);
        setBox(b);
        // 下面放得下就放下面；上下都放不下（目標很高）就貼著畫面底部
        const need = cardHRef.current + 26;
        setBelow(b.top + b.height + need < window.innerHeight || b.top < need);
        t = setTimeout(() => {
          setGlide(false);
          tracking.current = true;
          setPhase("show");
          busy.current = false;
        }, r ? 0 : GLIDE_MS);
      };
      raf = requestAnimationFrame(wait);
    };
    seek();
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [i, sel, step.target, step.wait, steps.length, finish]);

  // show：聚光燈跟著目標（卡片展開、旋轉螢幕），不帶動畫，直接貼著
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = target.current;
      if (tracking.current && el && el.isConnected) {
        const b = boxOf(el);
        setBox((cur) => (cur && same(cur, b) ? cur : b));
        const k = step.tapOn ? el.querySelector(step.tapOn)?.getBoundingClientRect() : undefined;
        const p = k ? { x: k.left + k.width / 2, y: k.top + k.height / 2 } : null;
        setTip((cur) => (cur && p && Math.abs(cur.x - p.x) < 0.5 && Math.abs(cur.y - p.y) < 0.5 ? cur : p));
      }
      const ch = card.current?.offsetHeight;
      if (ch && ch !== cardHRef.current) {
        cardHRef.current = ch;
        setCardH(ch);
      }
      setView((v) => (v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step.tapOn]);

  // 要動手的步驟：點了目標，留在這一步看結果
  useEffect(() => {
    const el = target.current;
    if (!step.tap || done || !el || phase !== "show") return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const h = (e: Event) => {
      if (step.tapOn && !(e.target as Element).closest(step.tapOn)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!step.after?.target) return setDone(true);
      if (busy.current) return;
      // 結果在別的地方：說明卡先淡出，等畫面捲到結果再框起來
      busy.current = true;
      tracking.current = false;
      setPhase("leave");
      t = setTimeout(() => {
        setDone(true);
        setPhase("move");
      }, reduced() ? 0 : LEAVE_MS);
    };
    el.addEventListener("click", h, { capture: true });
    return () => {
      el.removeEventListener("click", h, { capture: true });
      if (!busy.current) clearTimeout(t);
    };
  }, [i, done, phase, step, go]);

  // 看結果：停幾秒才到下一步；使用者自己捲動或點畫面就停住，等他按「下一步」
  const waiting = Boolean(after) && phase === "show" && !held;
  useEffect(() => {
    if (!waiting || !after) return;
    const t = setTimeout(() => go(i + 1), after.secs * 1000);
    const hold = (e: Event) => !(e.target as Element | null)?.closest?.(".tour-card") && setHeld(true);
    const opt = { passive: true, capture: true } as const;
    // 點下去的那一下不算（同一次點擊的事件這時已經跑完）
    const evs = ["wheel", "touchmove", "pointerdown"] as const;
    evs.forEach((n) => window.addEventListener(n, hold, opt));
    return () => {
      clearTimeout(t);
      evs.forEach((n) => window.removeEventListener(n, hold, opt));
    };
  }, [waiting, after, go, i]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" && (!step.tap || done)) go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [go, i, step.tap, done]);
  useClose(true, finish);

  // 只用鍵盤的人：焦點跟著走。要動手的步驟停在那顆按鈕，其他停在「下一步」，直接按 Enter 就好
  useEffect(() => {
    if (phase !== "show") return;
    const el = step.tap && !done ? (step.tapOn ? target.current?.querySelector<HTMLElement>(step.tapOn) : target.current) : card.current?.querySelector<HTMLElement>("[data-next]");
    el?.focus({ preventScroll: true });
  }, [phase, i, done, step.tap, step.tapOn]);

  if (!box) return null;

  const { w: vw, h: vh } = view;
  const cardW = Math.min(340, vw - 24);
  const cardTop = below ? Math.max(12, Math.min(box.top + box.height + 14, vh - cardH - 12)) : Math.max(cardH + 12, box.top - 14);
  const cardLeft = Math.min(Math.max(12, box.left + box.width / 2 - cardW / 2), vw - cardW - 12);
  const last = i === steps.length - 1;
  const showCard = phase !== "move";
  // 擋住聚光燈以外的地方（目標本身可以點）；點暗處不結束導覽，避免手機上誤觸，離開請按「跳過導覽」
  const shade = "fixed z-[70] bg-transparent";
  const stay = () => {};

  return (
    <div role="dialog" aria-modal="true" aria-label="使用導覽" className="tour">
      <div className={shade} style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} onClick={stay} />
      <div className={shade} style={{ top: box.top + box.height, left: 0, right: 0, bottom: 0 }} onClick={stay} />
      <div className={shade} style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} onClick={stay} />
      <div className={shade} style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} onClick={stay} />

      {!step.tap && <div className={shade} style={{ top: box.top, left: box.left, width: box.width, height: box.height }} onClick={stay} />}

      {/* 聚光燈：周圍變暗，框線呼吸；換步驟時才滑動 */}
      <div
        aria-hidden
        className={`tour-spot pointer-events-none fixed z-[71] rounded-[20px] ${glide ? "tour-glide" : ""}`}
        style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
      >
        <span className="tour-ring absolute inset-0 rounded-[20px]" />
      </div>

      {step.tap && !done && phase === "show" && (
        <span
          aria-hidden
          className="tour-hand pointer-events-none fixed z-[72] text-4xl"
          style={tip ? { top: tip.y, left: tip.x } : { top: box.top + Math.min(box.height / 2, 70), left: box.left + Math.min(box.width / 2, 90) }}
        >
          👆
        </span>
      )}

      {slow && <p role="status" className="fixed inset-x-0 top-1/2 z-[73] mx-auto w-fit rounded-full bg-card px-4 py-2 text-sm shadow-lg">載入價格中…</p>}

      {showCard && (
        <div ref={card} className={`fixed z-[73] ${below ? "" : "-translate-y-full"}`} style={{ top: cardTop, left: cardLeft, width: cardW }}>
          <div key={i} className={`tour-card rounded-3xl border border-oat-300/70 bg-card p-4 shadow-2xl shadow-black/30 ${phase === "leave" ? "tour-card-out" : ""}`}>
            <div className="mb-2 flex items-center gap-1.5">
              {steps.map((_, n) => (
                <span key={n} className={`h-1 rounded-full transition-all duration-500 ${n === i ? "w-6 bg-accent" : n < i ? "w-2 bg-accent/50" : "w-2 bg-oat-300"}`} />
              ))}
              <span className="ml-auto text-[11px] tabular-nums text-mute">
                {i + 1} / {steps.length}
              </span>
            </div>
            <div aria-live="polite">
              <p className="font-bold">{(after ?? step).title}</p>
              <p className="mt-1 text-sm leading-relaxed text-mute">{(after ?? step).text}</p>
            </div>
            {after && (
              <div className="mt-2.5 space-y-1.5">
                <p className="text-xs text-mute">{held ? "看完再按「下一步」" : "慢慢看，等一下會自動到下一步"}</p>
                {!held && (
                  <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-oat-200">
                    <span className="tour-wait block h-full rounded-full bg-accent" style={{ animationDuration: `${after.secs}s`, animationPlayState: waiting ? "running" : "paused" }} />
                  </span>
                )}
              </div>
            )}
            {step.tap && !done && <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-2.5 py-1 text-xs font-semibold text-accent">👆 {step.tap}</p>}
            <div className="mt-3 flex items-center gap-2">
              <button type="button" onClick={finish} className="text-xs text-mute underline">
                跳過導覽
              </button>
              <span className="flex-1" />
              {i > 0 && (
                <button type="button" onClick={() => go(i - 1)} className="rounded-full border border-oat-300 px-3 py-1.5 text-sm">
                  上一步
                </button>
              )}
              <button type="button" data-next onClick={() => go(i + 1)} className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-on-accent">
                {last ? lastLabel : "下一步"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 邀請在畫面上滿幾秒才算看過 */
const SEEN = 6;
export type TourKeys = { /** 看過或按了不用 */ done: string; /** 邀請出現過 */ invited: string };

/**
 * 第一次來的人一定要看到邀請：分頁在背景、或「幫我選」正開著時先等；
 * 看到不滿 SEEN 秒就離開（換到另一邊、點進別頁）不算看過，下次再出現。
 * 看過了沒理它，就不會每次都跳出來；之後點教學按鈕隨時可以看。
 */
export function useTour({ done, invited }: TourKeys, on = true) {
  const [invite, setInvite] = useState(false);
  const [touring, setTouring] = useState(false);
  useEffect(() => {
    if (!on || local.getItem(done) === "1" || local.getItem(invited) === "1") return;
    let seen = 0;
    const tick = () => {
      if (!document.hidden) {
        if (seen > 0 || !document.querySelector('[role="dialog"]')) {
          seen += 1;
          if (seen === 1) setInvite(true);
        }
        if (seen > SEEN) {
          local.setItem(invited, "1");
          return;
        }
      }
      t = setTimeout(tick, 1000);
    };
    // 先讓人看一眼頁面，再從下方浮出邀請
    let t = setTimeout(tick, 1200);
    return () => clearTimeout(t);
  }, [done, invited, on]);

  const start = () => {
    local.setItem(invited, "1");
    setInvite(false);
    // 從頁首開始，聚光燈才不會從很遠的地方飛過來
    window.scrollTo({ top: 0 });
    setTimeout(() => setTouring(true), 150);
  };
  const skip = () => {
    local.setItem(done, "1");
    setInvite(false);
  };
  const close = useCallback(() => {
    local.setItem(done, "1");
    setTouring(false);
  }, [done]);
  return { invite: invite && !touring, touring, start, skip, close };
}

/** 從下方浮出來的邀請 */
export function TourInvite({ title, text, onStart, onSkip }: { title: string; text: string; onStart: () => void; onSkip: () => void }) {
  return (
    <div className="tour-invite fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-50 mx-auto max-w-md rounded-3xl border border-oat-300/70 bg-card p-4 shadow-2xl shadow-black/25 md:bottom-6">
      <p className="font-bold">{title}</p>
      <p className="mt-1 text-sm text-mute">{text}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onStart} className="flex-1 rounded-2xl bg-accent py-2.5 text-sm font-semibold text-on-accent">
          開始導覽
        </button>
        <button type="button" onClick={onSkip} className="rounded-2xl border border-oat-300 px-4 py-2.5 text-sm text-mute">
          不用了
        </button>
      </div>
    </div>
  );
}
