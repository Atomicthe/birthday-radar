"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_GROUPS, GIFTS, STYLES, giftKinds, isFood, type Category, type GiftKind, type Offer } from "@/lib/offers";
import { filterOffers, type Ctx, type F } from "@/lib/filter";
import { useWhere } from "@/lib/prefs";
import { WherePicker, Sheet } from "./WhereSheet";

type Opt = { key: string; emoji: string; label: string; apply?: (f: F) => F; href?: string; note?: string };
type Step = { id: string; q: string; sub?: string; skip: (f: F) => boolean; options: (f: F) => Opt[] };

/** 魔法棒＋星星：「幫我選」的固定圖示（不用表情符號，各平台長得一樣） */
function WandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20 14.5 9.5" />
      <path d="m13 8 3 3" />
      <path d="M18 2.5v3M16.5 4h3" />
      <path d="M20 9.5v2M19 10.5h2" />
      <path d="M9.5 3v2M8.5 4h2" />
    </svg>
  );
}

const GROUP_EMOJI = { food: "🍽️", sweet: "🍰", life: "🎡" } as const;

/**
 * 「幫我選」：一題一題用圖卡縮小範圍。
 * 會先套用頁面上已經選好的條件（例如已經選了火鍋，就直接問個人鍋還是共鍋），已經決定的題目跳過；
 * 每個選項都顯示選了之後剩幾家，0 家的選項不顯示；剩 6 家以下就直接看結果。
 */
export default function Wizard({ offers, f, setF, ctx, party, roomData = false }: { offers: Offer[]; f: F; setF: (f: F) => void; ctx: Ctx; party: boolean; roomData?: boolean }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<F>(f);
  const [done, setDone] = useState<string[]>([]);
  const [history, setHistory] = useState<{ f: F; done: string[] }[]>([]);
  const w = useWhere();
  const groupPick = done.find((d) => d.startsWith("group:"))?.slice(6) ?? "";

  const steps: Step[] = useMemo(
    () => [
      {
        id: "where",
        q: "你在哪裡附近？",
        sub: "會只列出附近有分店的品牌",
        skip: () => Boolean(w.pos || w.area),
        options: () => [],
      },
      {
        id: "who",
        q: "這次是？",
        skip: () => party,
        options: () => [
          { key: "self", emoji: "🎂", label: "壽星去吃", apply: (x) => x },
          { key: "party", emoji: "🍻", label: "揪朋友、同事聚餐", href: "/party" },
          { key: "cake", emoji: "🍰", label: "找生日蛋糕", href: "/cake" },
        ],
      },
      {
        id: "birthday",
        q: "這次聚餐有壽星嗎？",
        skip: () => !party,
        options: () => [
          { key: "y", emoji: "🎂", label: "有壽星", apply: (x) => ({ ...x, hasBirthday: true }) },
          { key: "n", emoji: "🍻", label: "沒有，單純聚餐", apply: (x) => ({ ...x, hasBirthday: false }) },
        ],
      },
      {
        id: "people",
        q: "大概幾個人？",
        skip: () => !party,
        options: () => [
          { key: "4", emoji: "👥", label: "2～4 人", apply: (x) => ({ ...x, people: 4 }) },
          { key: "8", emoji: "👨‍👩‍👧‍👦", label: "5～8 人", apply: (x) => ({ ...x, people: 8 }) },
          { key: "15", emoji: "🧑‍🤝‍🧑", label: "9～15 人", apply: (x) => ({ ...x, people: 15 }) },
          { key: "20", emoji: "🏢", label: "16 人以上", apply: (x) => ({ ...x, people: 20 }) },
        ],
      },
      {
        id: "room",
        q: "需要包廂嗎？",
        sub: "選「要」會先列確認有包廂的，再列可以打電話問的",
        skip: () => !party || !roomData,
        options: () => [
          { key: "need", emoji: "🚪", label: "要包廂", apply: (x) => ({ ...x, room: "need" }) },
          { key: "any", emoji: "🪑", label: "不需要", apply: (x) => ({ ...x, room: "any" }) },
        ],
      },
      {
        id: "group",
        q: "想要哪一類？",
        skip: (x) => Boolean(x.cat),
        options: () =>
          (Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[])
            .filter((g) => !party || g !== "life")
            .map((g) => ({ key: g, emoji: GROUP_EMOJI[g], label: CATEGORY_GROUPS[g], apply: (x: F) => x, note: g })),
      },
      {
        id: "cat",
        q: "吃什麼？",
        skip: (x) => Boolean(x.cat),
        options: () =>
          (Object.keys(CATEGORIES) as Category[])
            .filter((c) => !groupPick || CATEGORIES[c].group === groupPick)
            .map((c) => ({ key: c, emoji: CATEGORIES[c].emoji, label: CATEGORIES[c].label, apply: (x: F) => ({ ...x, cat: c, style: "" }) })),
      },
      {
        id: "style",
        q: "哪一種？",
        skip: (x) => !x.cat || Boolean(x.style) || !STYLES[x.cat as Category],
        options: (x) => [
          ...(STYLES[x.cat as Category] ?? []).map((s) => ({ key: s, emoji: "✨", label: s, apply: (y: F) => ({ ...y, style: s }) })),
          { key: "any", emoji: "🤷", label: "都可以", apply: (y: F) => y },
        ],
      },
      {
        id: "when",
        q: "哪天去？",
        sub: "只列出那天能用的優惠",
        skip: (x) => Boolean(x.when) || (party && !x.hasBirthday),
        options: () => [
          { key: "day", emoji: "🎯", label: "生日當天", apply: (x) => ({ ...x, when: "day" }) },
          { key: "near", emoji: "📆", label: "生日前後幾天", apply: (x) => ({ ...x, when: "near" }) },
          { key: "month", emoji: "🗓️", label: "生日月其他天", apply: (x) => ({ ...x, when: "month" }) },
          { key: "any", emoji: "🤷", label: "都可以", apply: (x) => x },
        ],
      },
      {
        id: "perk",
        q: "最想要哪種優惠？",
        skip: (x) => Boolean(x.tag) || (party && !x.hasBirthday),
        options: () => [
          { key: "free", emoji: "🆓", label: "壽星免費吃", apply: (x) => ({ ...x, tag: "free-meal" }) },
          { key: "gift", emoji: "🎁", label: "送東西", apply: (x) => ({ ...x, tag: "gift" }) },
          { key: "discount", emoji: "💸", label: "打折", apply: (x) => ({ ...x, tag: "discount" }) },
          { key: "any", emoji: "🤷", label: "都可以", apply: (x) => x },
        ],
      },
      {
        id: "gift",
        q: "想收到什麼？",
        skip: (x) => x.tag !== "gift" || Boolean(x.gift),
        options: () => [
          ...(Object.keys(GIFTS) as GiftKind[]).map((g) => ({ key: g, emoji: GIFTS[g].emoji, label: GIFTS[g].label, apply: (x: F) => ({ ...x, gift: g }) })),
          { key: "any", emoji: "🤷", label: "都可以", apply: (x: F) => x },
        ],
      },
      {
        id: "diet",
        q: "葷素？",
        skip: (x) => Boolean(x.diet) || (Boolean(x.cat) && !isFood({ category: x.cat as Category })),
        options: () => [
          { key: "meat", emoji: "🍖", label: "葷食", apply: (x) => ({ ...x, diet: "meat" }) },
          { key: "veg", emoji: "🥬", label: "要有素食", apply: (x) => ({ ...x, diet: "veg" }) },
          { key: "any", emoji: "🤷", label: "都可以", apply: (x) => x },
        ],
      },
      {
        id: "advance",
        q: "可以先加入會員嗎？",
        sub: "有些優惠要生日月前就是會員",
        skip: (x) => x.noAdvance || (party && !x.hasBirthday),
        options: () => [
          { key: "no", emoji: "🙅", label: "不想先加會員", apply: (x) => ({ ...x, noAdvance: true }) },
          { key: "ok", emoji: "👌", label: "可以", apply: (x) => x },
        ],
      },
    ],
    [party, roomData, w.pos, w.area, groupPick],
  );

  const results = filterOffers(offers, draft, ctx);
  // 下一題：跳過已經決定的、以及只剩一個有結果選項（不含「都可以」）的題目
  let step: Step | undefined;
  let options: (Opt & { n: number })[] = [];
  if (results.length > 6) {
    for (const s of steps) {
      if (done.includes(s.id) || s.skip(draft)) continue;
      if (s.id === "where") {
        step = s;
        break;
      }
      const opts = s
        .options(draft)
        .map((o) => ({ ...o, n: o.href ? -1 : o.note ? results.filter((r) => CATEGORIES[r.category]?.group === o.note).length : filterOffers(offers, o.apply ? o.apply(draft) : draft, ctx).length }))
        .filter((o) => o.n !== 0);
      const meaningful = opts.filter((o) => o.key !== "any" && o.n !== -1);
      if (meaningful.length < 2 && !opts.some((o) => o.n === -1)) continue;
      step = s;
      options = opts;
      break;
    }
  }

  const start = () => {
    setDraft(f);
    setDone([]);
    setHistory([]);
    setOpen(true);
  };
  const pick = (o: Opt) => {
    if (!step) return;
    setHistory([...history, { f: draft, done }]);
    setDraft(o.apply ? o.apply(draft) : draft);
    setDone([...done, step.id, `${step.id}:${o.key}`]);
  };
  const back = () => {
    const h = history.at(-1);
    if (!h) return;
    setDraft(h.f);
    setDone(h.done);
    setHistory(history.slice(0, -1));
  };
  const finish = () => {
    setF(draft);
    setOpen(false);
    setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <>
      <button
        type="button"
        onClick={start}
        className="wiz-fab fixed bottom-[calc(env(safe-area-inset-bottom)+92px)] right-4 z-40 flex items-center gap-2 rounded-full bg-gradient-to-br from-accent to-[color-mix(in_srgb,var(--c-accent)_70%,#000)] py-2 pl-2 pr-4 text-sm font-semibold text-white shadow-lg shadow-accent/30 ring-1 ring-white/20 transition hover:scale-105 active:scale-95 md:bottom-8"
        aria-label="幫我選"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20">
          <WandIcon />
        </span>
        幫我選
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="✨ 幫我選">
        <div className="mb-3 flex items-center justify-between text-xs text-mute">
          <span>
            符合 <b className="text-base text-accent">{results.length}</b> 家
          </span>
          {history.length > 0 && (
            <button type="button" onClick={back} className="underline">
              ← 上一題
            </button>
          )}
        </div>
        {step?.id === "where" ? (
          <div className="space-y-2">
            <p className="text-lg font-bold">{step.q}</p>
            {step.sub && <p className="text-xs text-mute">{step.sub}</p>}
            <WherePicker onDone={() => setDone([...done, "where"])} skipLabel="不限地點" />
          </div>
        ) : step ? (
          <div key={step.id} className="float-in space-y-3">
            <div>
              <p className="text-lg font-bold">{step.q}</p>
              {step.sub && <p className="text-xs text-mute">{step.sub}</p>}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {options.map((o) =>
                o.href ? (
                  <Link key={o.key} href={o.href} onClick={() => setOpen(false)} className="wiz-card flex flex-col items-start gap-1 rounded-3xl border border-oat-300 bg-card p-4 text-left">
                    <span className="text-3xl">{o.emoji}</span>
                    <span className="font-semibold">{o.label}</span>
                    <span className="text-[11px] text-mute">換一頁 →</span>
                  </Link>
                ) : (
                  <button key={o.key} type="button" onClick={() => pick(o)} className="wiz-card flex flex-col items-start gap-1 rounded-3xl border border-oat-300 bg-card p-4 text-left">
                    <span className="text-3xl">{o.emoji}</span>
                    <span className="font-semibold">{o.label}</span>
                    <span className="text-[11px] text-mute">{o.n} 家</span>
                  </button>
                ),
              )}
            </div>
            <button type="button" onClick={finish} className="w-full rounded-2xl border border-oat-300 py-2.5 text-sm text-mute">
              不用再問了，直接看 {results.length} 家
            </button>
          </div>
        ) : (
          <div className="space-y-3 text-center">
            <p className="text-4xl">🎉</p>
            <p className="text-lg font-bold">幫你找到 {results.length} 家</p>
            <div className="space-y-1.5 text-left">
              {results.slice(0, 6).map((o) => (
                <div key={o.slug} className="flex items-center gap-2 rounded-2xl bg-card px-3 py-2 text-sm">
                  <span className="text-xl">{CATEGORIES[o.category]?.emoji}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{o.brand}</span>
                  <span className="shrink-0 text-[11px] text-mute">{giftKinds(o).slice(0, 2).map((g) => GIFTS[g].emoji).join("")}</span>
                </div>
              ))}
            </div>
            {!results.length && <p className="text-sm text-mute">條件太多了，按「上一題」放寬一點。</p>}
            <button type="button" onClick={finish} className="w-full rounded-2xl bg-accent py-3 font-semibold text-white">
              看結果
            </button>
          </div>
        )}
      </Sheet>
    </>
  );
}
