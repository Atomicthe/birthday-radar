"use client";

import { SHORTCUT, ShortcutFace } from "./Shortcut";
import Tour, { TourInvite, useTour, type Step } from "./Tour";

/**
 * 首頁導覽的步驟：類別、優惠卡片、常用條件、地點、我的生日。
 * 第一次來時從下方浮出邀請；之後隨時點「❓ 使用方法」重看。怎麼跑寫在 Tour.tsx。
 */
const KEYS = { done: "br:tour-done", invited: "br:tour-invited" };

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
    target: ['[data-tour="tab-market"]', '[data-tour="nav-market"]'],
    title: "還有超市、手搖、聚餐",
    text: "超市可以比價、收藏、追蹤降價，進去有自己的教學；手搖有各家價目表；聚餐可以選人數、低消。",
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

/** 首頁：「❓ 使用方法」按鈕＋第一次來的邀請＋導覽本體 */
export default function HowTo({ general = false }: { general?: boolean }) {
  const t = useTour(KEYS);
  return (
    <>
      <button type="button" data-tour="help" onClick={t.start} className={SHORTCUT}>
        <ShortcutFace emoji="❓" label="使用方法" sub="1 分鐘教學" />
      </button>
      {t.invite && <TourInvite title="👋 第一次來嗎？" text={`花 1 分鐘，帶你實際點一次：挑類別、看${general ? "期限" : "門檻"}、找附近。`} onStart={t.start} onSkip={t.skip} />}
      {t.touring && <Tour steps={general ? GENERAL_STEPS : STEPS} last="開始找優惠" onClose={t.close} />}
    </>
  );
}
