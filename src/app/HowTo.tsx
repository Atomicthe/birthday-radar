"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * 首頁導覽：聚光燈依序框住真正的介面（類別、優惠卡片、常用條件、地點、我的生日），
 * 要使用者「動手點」的步驟會有手指點擊動畫，點了才自動前進。
 * 第一次來時從下方浮出邀請；之後隨時點「❓ 使用方法」重看。
 */
const KEY = "br:tour-done";
const INVITED = "br:tour-invited";

type Step = {
  /** 依序找第一個看得到的元素（手機看底部分頁、電腦看上方選單） */
  target: string[];
  title: string;
  text: string;
  /** 要使用者點目標才前進（顯示手指動畫） */
  tap?: string;
  /** 只有點到目標裡的這種元素才算（其他地方的點擊在導覽中先擋下） */
  tapOn?: string;
};

const STEPS: Step[] = [
  {
    target: ['[data-tour="cats"]'],
    title: "先挑想吃的類別",
    text: "格子上的數字是目前條件下有幾家符合，0 家的會自動藏起來。手機點「全部類別」看全部。",
    tap: "點一個類別試試看",
    // 「全部類別」會打開面板，導覽中不算（面板會被導覽的暗幕蓋住）
    tapOn: "a",
  },
  {
    target: ['[data-tour="results"] > :first-child'],
    title: "看清楚門檻",
    text: "卡片上寫著生日當天或當月、低消、幾人同行、要不要先加入會員；「✓ 官方查證」代表已對照官網。",
    tap: "點這張卡片，展開完整條件",
  },
  {
    target: ['[data-tour="quick"]'],
    title: "常用條件一鍵篩",
    text: "壽星免費吃、只限生日當天、不用先加入會員、素食可。更多條件收在下面的「＋ 更多條件」。",
  },
  {
    target: ['[data-tour="where"]'],
    title: "想看附近的？設定地點",
    text: "打開定位或選縣市、行政區，優惠就會由近到遠排，還能選幾公里內。位置只在你的手機上計算，不會上傳；也可以略過。",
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

function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [vw, setVw] = useState(0);
  const [vh, setVh] = useState(0);
  const target = useRef<HTMLElement | null>(null);
  const step = STEPS[i];

  const next = useCallback(() => setI((n) => (n + 1 < STEPS.length ? n + 1 : n)), []);
  const finish = useCallback(() => {
    localStorage.setItem(KEY, "1");
    onClose();
  }, [onClose]);

  // 換步驟：找目標、捲到畫面中間，再把聚光燈移過去
  useLayoutEffect(() => {
    const el = findTarget(step.target);
    target.current = el;
    if (!el) {
      // 找不到（例如沒有結果）就跳過這一步
      const t = setTimeout(() => (i + 1 < STEPS.length ? next() : finish()), 0);
      return () => clearTimeout(t);
    }
    if (!isFixed(el)) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [i, step.target, next, finish]);

  // 每一格畫面都跟著目標的位置（捲動、展開卡片、旋轉螢幕都會變）
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = target.current;
      if (el && el.isConnected) {
        const b = boxOf(el);
        setBox((cur) => (cur && Math.abs(cur.top - b.top) < 0.5 && Math.abs(cur.left - b.left) < 0.5 && Math.abs(cur.width - b.width) < 0.5 && Math.abs(cur.height - b.height) < 0.5 ? cur : b));
      }
      setVw(window.innerWidth);
      setVh(window.innerHeight);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // 要動手的步驟：點了目標才前進
  useEffect(() => {
    const el = target.current;
    if (!step.tap || !el) return;
    const h = (e: Event) => {
      if (step.tapOn && !(e.target as Element).closest(step.tapOn)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      setTimeout(next, 350);
    };
    el.addEventListener("click", h, { capture: true });
    return () => el.removeEventListener("click", h, { capture: true });
  }, [i, step.tap, step.tapOn, next]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight" && !step.tap) next();
      if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [finish, next, step.tap]);

  if (!box) return null;

  // 說明卡放在目標下方，放不下就放上方；左右不超出畫面
  const cardW = Math.min(340, vw - 24);
  const below = box.top + box.height + 220 < vh;
  const cardTop = below ? Math.min(box.top + box.height + 14, vh - 230) : Math.max(12, box.top - 14);
  const cardLeft = Math.min(Math.max(12, box.left + box.width / 2 - cardW / 2), vw - cardW - 12);
  const last = i === STEPS.length - 1;
  // 擋住聚光燈以外的地方（目標本身可以點）；點暗處不結束導覽，避免手機上誤觸，離開請按「跳過導覽」
  const shade = "fixed z-[70] bg-transparent";
  const stay = () => {};

  return (
    <div role="dialog" aria-modal="true" aria-label="使用導覽" className="tour">
      <div className={shade} style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} onClick={stay} />
      <div className={shade} style={{ top: box.top + box.height, left: 0, right: 0, bottom: 0 }} onClick={stay} />
      <div className={shade} style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} onClick={stay} />
      <div className={shade} style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} onClick={stay} />

      {/* 聚光燈：周圍變暗，框線呼吸 */}
      <div
        aria-hidden
        className="tour-spot pointer-events-none fixed z-[71] rounded-[20px]"
        style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
      >
        <span className="tour-ring absolute inset-0 rounded-[20px]" />
      </div>

      {step.tap && (
        <span
          aria-hidden
          className="tour-hand pointer-events-none fixed z-[72] text-4xl"
          style={{ top: box.top + Math.min(box.height / 2, 70), left: box.left + Math.min(box.width / 2, 90) }}
        >
          👆
        </span>
      )}

      <div className={`fixed z-[73] ${below ? "" : "-translate-y-full"}`} style={{ top: cardTop, left: cardLeft, width: cardW }}>
      <div key={i} className="tour-card rounded-3xl border border-oat-300/70 bg-card p-4 shadow-2xl shadow-black/30">
        <div className="mb-2 flex items-center gap-1.5">
          {STEPS.map((_, n) => (
            <span key={n} className={`h-1 rounded-full transition-all duration-300 ${n === i ? "w-6 bg-accent" : n < i ? "w-2 bg-accent/50" : "w-2 bg-oat-300"}`} />
          ))}
          <span className="ml-auto text-[11px] tabular-nums text-mute">
            {i + 1} / {STEPS.length}
          </span>
        </div>
        <p className="font-bold">{step.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-mute">{step.text}</p>
        {step.tap && <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-2.5 py-1 text-xs font-semibold text-accent">👆 {step.tap}</p>}
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={finish} className="text-xs text-mute underline">
            跳過導覽
          </button>
          <span className="flex-1" />
          {i > 0 && (
            <button type="button" onClick={() => setI(i - 1)} className="rounded-full border border-oat-300 px-3 py-1.5 text-sm">
              上一步
            </button>
          )}
          <button type="button" onClick={last ? finish : next} className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-white">
            {last ? "開始找優惠" : "下一步"}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}

/** 首頁：「❓ 使用方法」按鈕＋第一次來的邀請＋導覽本體 */
export default function HowTo() {
  const [invite, setInvite] = useState(false);
  const [touring, setTouring] = useState(false);

  useEffect(() => {
    // 邀請只自動出現一次（沒理它也不會每次回首頁都跳出來）；之後點「❓ 使用方法」隨時可以看
    if (localStorage.getItem(KEY) === "1" || localStorage.getItem(INVITED) === "1") return;
    // 先讓人看一眼首頁，再從下方浮出邀請
    const t = setTimeout(() => {
      localStorage.setItem(INVITED, "1");
      setInvite(true);
    }, 1200);
    return () => clearTimeout(t);
  }, []);

  const start = () => {
    setInvite(false);
    // 從頁首開始，聚光燈才不會從很遠的地方飛過來
    window.scrollTo({ top: 0 });
    setTimeout(() => setTouring(true), 150);
  };
  const skip = () => {
    localStorage.setItem(KEY, "1");
    setInvite(false);
  };

  return (
    <>
      <button type="button" data-tour="help" onClick={start} className="inline-flex items-center gap-1 rounded-full border border-oat-300 bg-card px-3 py-1.5 text-xs text-mute transition hover:border-accent hover:text-ink">
        ❓ 使用方法
      </button>
      {invite && !touring && (
        <div className="tour-invite fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-50 mx-auto max-w-md rounded-3xl border border-oat-300/70 bg-card p-4 shadow-2xl shadow-black/25 md:bottom-6">
          <p className="font-bold">👋 第一次來嗎？</p>
          <p className="mt-1 text-sm text-mute">花 30 秒，帶你實際點一次：挑類別、看門檻、找附近。</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={start} className="flex-1 rounded-2xl bg-accent py-2.5 text-sm font-semibold text-white">
              開始導覽
            </button>
            <button type="button" onClick={skip} className="rounded-2xl border border-oat-300 px-4 py-2.5 text-sm text-mute">
              不用了
            </button>
          </div>
        </div>
      )}
      {touring && <Tour onClose={() => setTouring(false)} />}
    </>
  );
}
