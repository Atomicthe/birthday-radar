"use client";

import { useEffect, useState } from "react";
import { byUrgency, dealCat, DEAL_KIND, type Deal, type DealBrand, type DealCat, type DealF, type DealKind } from "@/lib/deals";
import { toggled } from "@/lib/filter";
import { useWhere } from "@/lib/prefs";
import { WherePicker, Sheet } from "../WhereSheet";
import { WizCards, WizFab, WizHead, WizNext, type WizOpt } from "../WizardParts";

type Hit = { b: DealBrand; deals: Deal[] };
type Opt = WizOpt & { p: Partial<DealF> };
type Step = { id: string; q: string; sub?: string; /** 可以選好幾個 */ multi?: true; skip: (f: DealF) => boolean; options: { key: string; emoji: string; label: string; p: Partial<DealF> }[] };

const ANY = { key: "any", emoji: "🤷", label: "都可以", p: {} };

/** 不看地點也看得懂的題目；每題只列有結果的選項 */
const steps = (hasPos: boolean, cats: DealCat[]): Step[] => [
  {
    id: "far",
    q: "願意走多遠？",
    skip: () => !hasPos,
    options: [
      { key: "1", emoji: "🚶", label: "走路就到（1 公里）", p: { radius: 1 } },
      { key: "3", emoji: "🚲", label: "騎車一下（3 公里）", p: { radius: 3 } },
      { key: "10", emoji: "🛵", label: "遠一點可以（10 公里）", p: { radius: 10 } },
      { key: "any", emoji: "🚗", label: "不限距離", p: { radius: 0 } },
    ],
  },
  { id: "cat", q: "想找什麼？", sub: "可以選好幾類，結果會依類別分開列", multi: true, skip: (f) => f.cats.length > 0, options: cats.map((c) => ({ key: c, ...dealCat(c), p: { cats: [c] } })) },
  {
    id: "when",
    q: "什麼時候去？",
    skip: (f) => f.today,
    options: [
      { key: "today", emoji: "⚡", label: "今天就去", p: { today: true } },
      { key: "any", emoji: "🗓️", label: "改天，先看看", p: {} },
    ],
  },
  { id: "kind", q: "最想要哪種優惠？", skip: (f) => f.kinds.length > 0, options: [...(Object.keys(DEAL_KIND) as DealKind[]).filter((k) => k !== "other").map((k) => ({ key: k, ...DEAL_KIND[k], p: { kinds: [k] } })), ANY] },
  {
    id: "member",
    q: "可以用 App 或加入會員嗎？",
    sub: "有些優惠要先下載 App 或加入會員才能用",
    skip: (f) => f.noMember,
    options: [
      { key: "no", emoji: "🙅", label: "不想，直接去", p: { noMember: true } },
      { key: "ok", emoji: "👌", label: "可以", p: {} },
    ],
  },
];

/**
 * 沒有壽星的「幫我選」：做法跟有壽星的一樣，一題一題縮小範圍。
 * 頁面上已經選好的條件不再問；每個選項都顯示選了之後剩幾家；剩 6 家以下就直接看結果。
 */
export default function DealWizard({ f, setF, run, day, cats, hasPos, loading, auto }: { f: DealF; setF: (f: DealF) => void; run: (f: DealF) => Hit[]; day: string; cats: DealCat[]; hasPos: boolean; loading: boolean; /** 從首頁的「幫我選」過來：直接打開 */ auto: boolean }) {
  const w = useWhere();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DealF>(f);
  const [done, setDone] = useState<string[]>([]);
  const [history, setHistory] = useState<{ f: DealF; done: string[] }[]>([]);
  /** 多選題目前勾了哪些（按「選好了」才套用） */
  const [picks, setPicks] = useState<string[]>([]);

  const start = () => {
    setDraft(f);
    setDone([]);
    setHistory([]);
    setPicks([]);
    setOpen(true);
  };
  useEffect(() => {
    // 只在網址帶 ?pick=1 進來時自動打開一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (auto) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  const results = open ? run(draft) : [];
  const askWhere = open && !w.pos && !w.area && !done.includes("where") && results.length > 6;
  let step: Step | undefined;
  let options: Opt[] = [];
  if (open && !askWhere && results.length > 6) {
    for (const s of steps(hasPos, cats)) {
      if (done.includes(s.id) || s.skip(draft)) continue;
      const opts = s.options.map((o) => ({ ...o, n: run({ ...draft, ...o.p }).length })).filter((o) => o.n > 0);
      // 只剩一種可以選，或選哪個都一樣多，就不用問
      if (opts.filter((o) => o.key !== "any").length < (s.options.some((o) => o.key === "any") && s.id !== "cat" && s.id !== "kind" ? 1 : 2)) continue;
      if (opts.every((o) => o.n === results.length)) continue;
      step = s;
      options = opts;
      break;
    }
  }

  const pick = (o: Opt) => {
    if (!step) return;
    setHistory([...history, { f: draft, done }]);
    setDraft({ ...draft, ...o.p });
    setDone([...done, step.id]);
  };
  const wide = (f: DealF): DealF => (step?.multi && picks.length ? { ...f, cats: picks as DealCat[] } : f);
  const next = () => {
    if (!step) return;
    setHistory([...history, { f: draft, done }]);
    setDraft(wide(draft));
    setDone([...done, step.id]);
    setPicks([]);
  };
  const back = () => {
    const h = history.at(-1);
    if (!h) return;
    setDraft(h.f);
    setDone(h.done);
    setHistory(history.slice(0, -1));
    setPicks([]);
  };
  const finish = () => {
    setF(wide(draft)); // 多選題勾到一半就直接看結果：勾的也算
    setOpen(false);
    setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const now = step?.multi && picks.length ? run(wide(draft)).length : results.length;

  return (
    <>
      <WizFab onClick={start} />
      <Sheet open={open} onClose={() => setOpen(false)} title="✨ 幫我選">
        <WizHead n={now} onBack={history.length ? back : undefined} />
        {askWhere ? (
          <div className="space-y-2">
            <p className="text-lg font-bold">你在哪裡附近？</p>
            <p className="text-xs text-mute">會只列出附近有分店的品牌</p>
            <WherePicker onDone={() => setDone([...done, "where"])} skipLabel="不限地點" />
          </div>
        ) : loading ? (
          <p role="status" className="py-8 text-center text-sm text-mute">載入分店位置中…</p>
        ) : step ? (
          <div key={step.id} className="float-in space-y-3">
            <div>
              <p className="text-lg font-bold">{step.q}</p>
              {step.sub && <p className="text-xs text-mute">{step.sub}</p>}
            </div>
            <WizCards options={options} chosen={step.multi && picks} onPick={(o) => (step.multi ? setPicks(toggled(picks, o.key)) : pick(o))} onLeave={() => setOpen(false)} />
            {step.multi && <WizNext n={now} picked={picks.length} onNext={next} />}
            <button type="button" onClick={finish} className="w-full rounded-2xl border border-oat-300 py-2.5 text-sm text-mute">
              不用再問了，直接看 {now} 家
            </button>
          </div>
        ) : (
          <div className="space-y-3 text-center">
            <p className="text-4xl">{results.length ? "🎉" : "🔍"}</p>
            <p className="text-lg font-bold">{results.length ? `幫你找到 ${results.length} 家` : "沒有同時符合的"}</p>
            <ul className="space-y-1.5 text-left">
              {results.slice(0, 6).map(({ b, deals }) => {
                const best = [...deals].sort(byUrgency(day))[0];
                return (
                  <li key={b.key} className="flex items-center gap-2 rounded-2xl bg-card px-3 py-2 text-sm">
                    <span className="text-xl">{dealCat(b.cat).emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{b.name}</span>
                      <span className="block truncate text-[11px] text-mute">
                        {DEAL_KIND[best.kind].emoji} {best.text}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {!results.length && <p className="text-sm text-mute">條件太多了，按「上一題」放寬一點。</p>}
            <button type="button" onClick={finish} className="w-full rounded-2xl bg-accent py-3 font-semibold text-on-accent">
              看結果
            </button>
          </div>
        )}
      </Sheet>
    </>
  );
}
