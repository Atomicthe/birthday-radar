"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { local } from "@/lib/local";
import { SHORTCUT, ShortcutFace } from "./Shortcut";

/**
 * 首頁導覽：聚光燈依序框住真正的介面（類別、優惠卡片、常用條件、地點、我的生日），
 * 要使用者「動手點」的步驟會有手指點擊動畫；點完先停下來說明剛剛發生什麼，過幾秒才前進，
 * 使用者自己捲動或點畫面（代表還在看）就不自動前進，等他按「下一步」。
 * 第一次來時從下方浮出邀請；之後隨時點「❓ 使用方法」重看。
 */
const KEY = "br:tour-done";
const INVITED = "br:tour-invited";
/** 邀請在畫面上滿幾秒才算看過 */
const SEEN = 6;

type Step = {
  /** 依序找第一個看得到的元素（手機看底部分頁、電腦看上方選單） */
  target: string[];
  title: string;
  text: string;
  /** 要使用者點目標才前進（顯示手指動畫） */
  tap?: string;
  /** 只有點到目標裡的這種元素才算（其他地方的點擊在導覽中先擋下） */
  tapOn?: string;
  /** 點完之後：框住哪裡（沒寫就留在原地）、說明什麼、停幾秒再到下一步 */
  after?: { target?: string[]; title: string; text: string; secs: number };
};

const STEPS: Step[] = [
  {
    target: ['[data-tour="cats"]'],
    title: "先挑想吃的類別",
    text: "可以一次選好幾類。格子上的數字是目前條件下有幾家符合，0 家的會變灰；手機點「全部類別」看全部。",
    tap: "點一個類別試試看",
    // 「全部類別」會打開面板，導覽中不算（面板會被導覽的暗幕蓋住）
    tapOn: "a",
    after: { target: ["[data-cat-bar]"], title: "✅ 選好了，還可以再加", text: "再點別的類別就會一起列出來（例如火鍋＋日式，會分開排）。按「看幾家 ↓」直接跳到清單；再點一次格子就取消。", secs: 6 },
  },
  {
    target: ['[data-tour="results"] details'],
    title: "看清楚門檻",
    text: "卡片上寫著生日當天或當月、低消、幾人同行、要不要先加入會員；「✓ 官方查證」代表已對照官網。",
    tap: "點這張卡片，展開完整條件",
    after: { title: "✅ 完整條件都在這裡", text: "怎麼領、要準備什麼、資料出處，都在展開的內容裡，可以往下捲慢慢看。再點一次卡片就收起來。", secs: 8 },
  },
  {
    target: ['[data-tour="quick"]'],
    title: "常用條件一鍵篩",
    text: "壽星免費吃、只限生日當天、不用先加入會員、素食可。其他條件在「＋ 更多條件」裡，都可以複選。",
  },
  {
    target: ['[data-tour="where"]'],
    title: "想看附近的？設定地點",
    text: "打開定位或選縣市、行政區，優惠就會由近到遠排，還能拉動選幾公里內。位置只在你的手機上計算，不會上傳；也可以略過。",
  },
  {
    target: ['[data-tour="tab-me"]', '[data-tour="nav-me"]'],
    title: "填生日，提前準備",
    text: "在「我的生日」填上生日，會列出哪些會員要提前加入、錯過就領不到，還能一鍵加到行事曆。",
  },
  {
    target: ['[data-tour="tab-drinks"]', '[data-tour="nav-drinks"]'],
    title: "還有手搖、聚餐、文章",
    text: "手搖有各家價目表和甜度冰塊規定；聚餐可以選人數、低消；文章整理每週、每月的壽星必吃。",
  },
  {
    target: ['[data-tour="help"]'],
    title: "隨時可以再看一次",
    text: "忘記怎麼用，點這裡就會重新導覽。祝你生日快樂！🎉",
  },
];

/** 「沒有壽星」那邊：同一套導覽，只換跟生日有關的說明 */
const GENERAL_TEXT: Record<number, Pick<Step, "title" | "text">> = {
  1: { title: "看清楚期限", text: "卡片上寫著今天能不能用、到哪天、要不要會員；點開有完整條件和出處。" },
  2: { title: "常用條件一鍵篩", text: "今天能用、買一送一、第二件優惠、不用先加入會員。其他條件在「＋ 更多條件」裡，都可以複選。" },
  6: { title: "隨時可以再看一次", text: "忘記怎麼用，點這裡就會重新導覽。祝你吃得開心！🎉" },
};
const GENERAL_STEPS = STEPS.map((s, i) => ({ ...s, ...GENERAL_TEXT[i] }));

const PAD = 8;
type Box = { top: number; left: number; width: number; height: number };

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const findTarget = (sels: string[]) => {
  for (const s of sels) {
    const el = [...document.querySelectorAll(s)].find(visible);
    if (el) return el as HTMLElement;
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

function Tour({ steps, onClose }: { steps: Step[]; onClose: () => void }) {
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
  const target = useRef<HTMLElement | null>(null);
  const tracking = useRef(false);
  const busy = useRef(false);
  const step = steps[i];
  const after = done ? step.after : undefined;
  const sel = after?.target ?? step.target;

  const finish = useCallback(() => {
    local.setItem(KEY, "1");
    onClose();
  }, [onClose]);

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
    const el = findTarget(sel);
    target.current = el;
    let raf = 0;
    let t: ReturnType<typeof setTimeout> | undefined;
    if (!el) {
      // 找不到（例如沒有結果）就跳過這一步
      t = setTimeout(() => {
        busy.current = false;
        go(i + 1);
      }, 0);
      return () => clearTimeout(t);
    }
    const r = reduced();
    // 點完之後要看的地方就在畫面裡：不捲，畫面才不會跳
    const at = el.getBoundingClientRect();
    if ((sel === step.target || at.top < 60 || at.bottom > window.innerHeight - 60) && !isFixed(el)) el.scrollIntoView({ behavior: r ? "auto" : "smooth", block: "center" });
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
      setBelow(b.top + b.height + 240 < window.innerHeight);
      t = setTimeout(() => {
        setGlide(false);
        tracking.current = true;
        setPhase("show");
        busy.current = false;
      }, r ? 0 : GLIDE_MS);
    };
    raf = requestAnimationFrame(wait);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [i, sel, step.target, go]);

  // show：聚光燈跟著目標（卡片展開、旋轉螢幕），不帶動畫，直接貼著
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = target.current;
      if (tracking.current && el && el.isConnected) {
        const b = boxOf(el);
        setBox((cur) => (cur && same(cur, b) ? cur : b));
      }
      setView((v) => (v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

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
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight" && (!step.tap || done)) go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [finish, go, i, step.tap, done]);

  if (!box) return null;

  const { w: vw, h: vh } = view;
  const cardW = Math.min(340, vw - 24);
  const cardTop = below ? Math.min(box.top + box.height + 14, vh - 240) : Math.max(12, box.top - 14);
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
          style={{ top: box.top + Math.min(box.height / 2, 70), left: box.left + Math.min(box.width / 2, 90) }}
        >
          👆
        </span>
      )}

      {showCard && (
        <div className={`fixed z-[73] ${below ? "" : "-translate-y-full"}`} style={{ top: cardTop, left: cardLeft, width: cardW }}>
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
              <button type="button" onClick={() => go(i + 1)} className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-on-accent">
                {last ? "開始找優惠" : "下一步"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 首頁：「❓ 使用方法」按鈕＋第一次來的邀請＋導覽本體 */
export default function HowTo({ general = false }: { general?: boolean }) {
  const [invite, setInvite] = useState(false);
  const [touring, setTouring] = useState(false);

  useEffect(() => {
    // 第一次來的人一定要看到邀請：分頁在背景、或「幫我選」正開著時先等；
    // 看到不滿 SEEN 秒就離開（換到另一邊、點進別頁）不算看過，下次回首頁再出現。
    // 看過了沒理它，就不會每次回首頁都跳出來；之後點「使用方法」隨時可以看。
    if (local.getItem(KEY) === "1" || local.getItem(INVITED) === "1") return;
    let seen = 0;
    const tick = () => {
      if (!document.hidden) {
        if (seen > 0 || !document.querySelector('[role="dialog"]')) {
          seen += 1;
          if (seen === 1) setInvite(true);
        }
        if (seen > SEEN) {
          local.setItem(INVITED, "1");
          return;
        }
      }
      t = setTimeout(tick, 1000);
    };
    // 先讓人看一眼首頁，再從下方浮出邀請
    let t = setTimeout(tick, 1200);
    return () => clearTimeout(t);
  }, []);

  const start = () => {
    local.setItem(INVITED, "1");
    setInvite(false);
    // 從頁首開始，聚光燈才不會從很遠的地方飛過來
    window.scrollTo({ top: 0 });
    setTimeout(() => setTouring(true), 150);
  };
  const skip = () => {
    local.setItem(KEY, "1");
    setInvite(false);
  };

  return (
    <>
      <button type="button" data-tour="help" onClick={start} className={SHORTCUT}>
        <ShortcutFace emoji="❓" label="使用方法" sub="1 分鐘教學" />
      </button>
      {invite && !touring && (
        <div className="tour-invite fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-50 mx-auto max-w-md rounded-3xl border border-oat-300/70 bg-card p-4 shadow-2xl shadow-black/25 md:bottom-6">
          <p className="font-bold">👋 第一次來嗎？</p>
          <p className="mt-1 text-sm text-mute">花 1 分鐘，帶你實際點一次：挑類別、看{general ? "期限" : "門檻"}、找附近。</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={start} className="flex-1 rounded-2xl bg-accent py-2.5 text-sm font-semibold text-on-accent">
              開始導覽
            </button>
            <button type="button" onClick={skip} className="rounded-2xl border border-oat-300 px-4 py-2.5 text-sm text-mute">
              不用了
            </button>
          </div>
        </div>
      )}
      {touring && <Tour steps={general ? GENERAL_STEPS : STEPS} onClose={() => setTouring(false)} />}
    </>
  );
}
