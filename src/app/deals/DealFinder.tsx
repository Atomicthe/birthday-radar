"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { daysLeft, dealCat, dealList, DEAL_KIND, EMPTY_DEAL, isLive, usableOn, type Deal, type DealBrand, type DealCat, type DealData, type DealF, type DealKind, type DealSort } from "@/lib/deals";
import { buildCtx } from "@/lib/filter";
import { distance } from "@/lib/geo";
import { useMembers } from "@/lib/mine";
import { dealNeedsMember } from "@/lib/drink-rules";
import { CATEGORIES, CATEGORY_GROUPS, type Offer } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { dowOf, useDay } from "@/lib/use-day";
import { fmtDist, type Row as BranchRow } from "@/lib/where";
import BirthdaySwitch from "../BirthdaySwitch";
import { dealCardSpec } from "@/lib/share";
import DealLine from "../DealLine";
import ShareCard from "../ShareCard";
import { CatTiles, chip, MoreBox, Row, WhereBlock } from "../FilterParts";
import DealWizard from "./DealWizard";

/** 「沒有壽星」：每個品牌一張卡，列出目前不用生日也能用的優惠 */

type Raw = [string, string, string, string, number, number];
let rowsPromise: Promise<BranchRow[]> | null = null;
const loadRows = () =>
  (rowsPromise ??= fetch("/api/deal-branches")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("分店資料載入失敗"))))
    .then((j: { rows: Raw[] }) => j.rows.map((r): BranchRow => [...r, 0, ""]))
    .catch((e) => {
      rowsPromise = null;
      throw e;
    }));

const PAGE = 30;
/** 最常找的直接放外面，其他收在「更多條件」 */
const QUICK: DealKind[] = ["bogo", "second", "free"];

const SORT_LABEL: Record<DealSort, string> = { "": "推薦", soon: "快結束優先", new: "最新報導" };
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

function Card({ b, deals, near, day, rows }: { b: DealBrand; deals: Deal[]; near?: string; day: string; rows: BranchRow[] | null }) {
  const cat = dealCat(b.cat);
  const w = useWhere();
  const dow = dowOf(day);
  const close = useMemo(
    () => (w.pos && rows ? rows.filter((r) => r[0] === b.key).map((r) => ({ r, m: distance(w.pos!, { lat: r[4]!, lon: r[5]! }) })).sort((x, y) => x.m - y.m).slice(0, 3) : []),
    [rows, w.pos, b.key],
  );
  const map = (where = "") => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name.split("／")[0]} ${where}`.trim())}`;
  const live = deals.filter((d) => usableOn(d, day, dow));
  const last = deals.some((d) => daysLeft(d, day) === 0);
  const member = deals.filter(dealNeedsMember).length;
  const tag = "rounded-lg px-2 py-0.5 text-[11px] font-medium";
  /** 期限：寫在內容後面 */
  const when = (d: Deal) => (d.from && d.from > day ? `${md(d.from)} 開始` : !usableOn(d, day, dow) ? `限星期${d.days!.map((x) => "日一二三四五六"[x]).join("、")}` : d.guess ? "" : d.until ? `到 ${md(d.until)}` : "");
  // 樣式跟壽星優惠的卡片（OfferCard）一樣：標題列、優惠列、標籤、點開看完整條件
  return (
    <details className="expand reveal group w-full min-w-0 rounded-3xl border border-oat-300/70 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur transition hover:border-accent/40 hover:shadow-md open:border-accent/40 open:shadow-md">
      <summary className="flex flex-col gap-3 p-4 sm:p-5">
        <header className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-oat-200 text-xl">{cat.emoji}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-bold leading-snug sm:text-base">{b.name}</h3>
              <span className={`${tag} shrink-0 bg-sky/12 text-sky`}>{deals.length} 則優惠</span>
            </div>
            <p className="mt-0.5 truncate text-xs text-mute">
              {cat.label}
              {near ? `・${near}` : ""}
            </p>
          </div>
        </header>
        <ul className="space-y-1.5">
          {deals.slice(0, 3).map((d) => (
            <li key={d.id} className="flex gap-2 text-sm leading-relaxed">
              <span className={`mt-0.5 h-fit shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${usableOn(d, day, dow) ? "bg-accent-50 text-accent" : "bg-oat-200 text-mute"}`}>{DEAL_KIND[d.kind].label}</span>
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                {d.text}
                {when(d) && <span className="whitespace-nowrap text-xs text-mute">・{when(d)}</span>}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`${tag} ${live.length ? "bg-leaf/12 text-leaf" : "bg-oat-200 text-mute"}`}>{live.length ? "今天能用" : "今天不適用"}</span>
          {last && <span className={`${tag} bg-warn-bg text-warn`}>⏰ 有今天最後一天的</span>}
          <span className={`${tag} ${member ? "bg-oat-200 text-mute" : "bg-sky/12 text-sky"}`}>{!member ? "免會員" : member === deals.length ? "要會員／App" : "部分要會員／App"}</span>
        </div>
        <div className="flex items-center justify-between text-xs font-medium text-mute">
          <span>{deals.length > 3 ? `還有 ${deals.length - 3} 則・` : ""}點卡片看完整條件</span>
          <span className="chev transition-transform duration-300">▾</span>
        </div>
      </summary>
      <div className="space-y-3 border-t border-oat-300/60 px-4 pb-4 pt-3 text-sm sm:px-5">
        {close.length > 0 && (
          <div className="rounded-2xl bg-oat-200/70 p-3">
            <p className="mb-1.5 text-xs font-semibold text-mute">📍 離你最近的分店</p>
            <ol className="space-y-1.5">
              {close.map(({ r, m }) => (
                <li key={`${r[1]}${r[4]}`} className="flex items-baseline justify-between gap-2 text-sm">
                  <a href={map(`${r[1]} ${r[4]},${r[5]}`)} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate underline decoration-oat-300 underline-offset-2">
                    {r[1]}
                    <span className="text-xs text-mute">・{r[3]}</span>
                  </a>
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-accent">{fmtDist(m)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div>
          <p className="mb-1 text-xs font-semibold text-mute">完整條件與出處</p>
          <ul className="space-y-1.5">
            {deals.map((d) => (
              <DealLine key={d.id} d={d} day={day} dow={dow} />
            ))}
          </ul>
        </div>
        <p className="text-xs text-mute">參加門市與數量以店家公告為準，去之前請先確認。</p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <ShareCard spec={dealCardSpec(b, deals)} />
          {b.slug && (
            <Link href={`/brand/${b.slug}`} prefetch={false} className="rounded-full bg-ink px-3 py-1.5 font-medium text-oat">
              品牌頁・壽星優惠
            </Link>
          )}
          <a href={map()} target="_blank" rel="noopener noreferrer" className="rounded-full border border-oat-300 px-3 py-1.5">📍 Google 地圖</a>
        </div>
      </div>
    </details>
  );
}

const GROUPS = [CATEGORY_GROUPS.food, CATEGORY_GROUPS.sweet, "飯店・超商"];
const groupOf = (c: DealCat) => (c === "store" || CATEGORIES[c].group === "life" ? GROUPS[2] : CATEGORY_GROUPS[CATEGORIES[c].group]);

export default function DealFinder({ data, day: serverDay, birthday }: { data: DealData; day: string; birthday: number }) {
  const day = useDay(serverDay);
  const w = useWhere();
  const [f, setF] = useState<DealF>(EMPTY_DEAL);
  const set = (p: Partial<DealF>) => {
    setF((x) => ({ ...x, ...p }));
    setShown(PAGE);
  };
  const [members] = useMembers();
  const [shown, setShown] = useState(PAGE);
  const [auto, setAuto] = useState(false); // 網址帶 ?pick=1：直接打開「幫我選」
  const [rows, setRows] = useState<BranchRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const need = Boolean(w.pos || w.area);

  useEffect(() => {
    if (!need) return;
    loadRows()
      .then((r) => {
        setRows(r);
        setFailed(false);
      })
      .catch(() => setFailed(true)); // 載不到 ≠ 附近沒有：照沒設地點列出全部
  }, [need]);
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const p: Partial<DealF> = {};
    const cat = u.get("cat");
    // 從首頁帶過來的類別，這裡沒有優惠就不套用
    if (cat && data.brands.some((b) => b.cat === cat)) p.cat = cat as DealCat;
    const kind = u.get("kind");
    if (kind && kind in DEAL_KIND) p.kind = kind as DealKind;
    if (u.get("q")) p.q = u.get("q")!;
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.keys(p).length) setF((x) => ({ ...x, ...p }));
    if (u.get("pick") === "1") {
      setAuto(true);
      u.delete("pick"); // 重新整理、分享網址時不再自動打開
      window.history.replaceState(null, "", `${window.location.pathname}${u.size ? `?${u}` : ""}`);
    }
  }, [data.brands]);

  // 距離、地區的算法跟壽星優惠共用
  const ctx = useMemo(() => buildCtx(data.brands.map((b) => ({ slug: b.key, category: b.cat === "store" ? "shopping" : b.cat })) as unknown as Offer[], rows, w), [data.brands, rows, w]);
  const loading = need && !rows && !failed;

  /** 套用全部條件；near＝這一帶有店，far＝還不知道分店位置 */
  const run = useMemo(
    () => (x: DealF) => {
      const all = dealList(data, x, day).filter(({ b }) => !x.mine || !members.size || members.has(b.slug ?? b.key));
      if (!ctx.hasPos && !ctx.hasArea) return { near: all, far: [] as typeof all };
      if (ctx.hasPos && !x.radius) return { near: all, far: [] as typeof all };
      const here = (b: DealBrand) => b.cat === "store" || (ctx.hasPos ? (ctx.dist.get(b.key) ?? Infinity) <= x.radius * 1000 : ctx.area.has(b.key));
      return { near: all.filter((y) => here(y.b)), far: all.filter((y) => !here(y.b) && ctx.unknown?.has(y.b.key)) };
    },
    [data, day, ctx, members],
  );
  const { near, far } = useMemo(() => {
    const r = run(f);
    const far = (k: string) => ctx.dist.get(k) ?? 1e9;
    const date = (x: { deals: Deal[] }) => x.deals.map((d) => d.src.date).sort().at(-1) ?? "";
    // 推薦：設了定位就由近到遠，沒設就快結束的在前面（dealList 排好了）
    const sorted = f.sort === "new" ? [...r.near].sort((a, b) => date(b).localeCompare(date(a))) : f.sort === "" && ctx.hasPos ? [...r.near].sort((a, b) => far(a.b.key) - far(b.b.key)) : r.near;
    return { near: sorted, far: r.far };
  }, [run, f, ctx]);

  const count = (x: DealF) => run(x).near.length;
  const cats = useMemo(() => {
    const m = new Map<DealCat, number>();
    for (const { b } of run({ ...f, cat: "" }).near) m.set(b.cat, (m.get(b.cat) ?? 0) + 1);
    return m;
  }, [run, f]);
  /** 類別：吃飯 → 甜點飲料 → 飯店・超商，順序跟有壽星那邊一樣 */
  const allCats = useMemo(() => {
    const have = new Set(data.brands.map((b) => b.cat));
    return ([...Object.keys(CATEGORIES), "store"] as DealCat[]).filter((c) => have.has(c)).sort((a, b) => GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b)));
  }, [data.brands]);
  const kinds = useMemo(() => (Object.keys(DEAL_KIND) as DealKind[]).filter((k) => data.deals.some((d) => d.kind === k && isLive(d, day))), [data.deals, day]);
  const total = useMemo(() => new Set(data.deals.filter((d) => isLive(d, day)).map((d) => d.key)).size, [data.deals, day]);

  // 沒有結果：告訴使用者拿掉哪個條件就有
  const relax = near.length || loading ? [] : (
    [
      f.q.trim() && { label: `清掉搜尋「${f.q.trim()}」`, p: { q: "" } },
      f.cat && { label: "不限類別", p: { cat: "" } },
      f.kind && { label: "不限優惠種類", p: { kind: "" } },
      f.today && { label: "不限今天", p: { today: false } },
      f.noMember && { label: "要會員的也看", p: { noMember: false } },
      f.mine && { label: "不只看我的會員", p: { mine: false } },
      ctx.hasPos && f.radius && { label: "不限距離", p: { radius: 0 } },
      { label: "清掉全部條件", p: { ...EMPTY_DEAL, radius: 0 } },
    ].filter(Boolean) as { label: string; p: Partial<DealF> }[]
  )
    .map((r) => ({ ...r, n: count({ ...f, ...r.p }) }))
    .filter((r) => r.n > 0)
    .slice(0, 3);

  const label = (b: DealBrand) => {
    const m = ctx.dist.get(b.key);
    if (ctx.hasPos && m != null) return `最近 ${fmtDist(m)}`;
    const a = ctx.area.get(b.key);
    if (a?.confirmed) return `${w.area?.district ?? w.area?.city ?? ""} ${a.n} 間`;
    return b.cat === "store" && need ? "附近多半就有" : undefined;
  };
  const kindChip = (k: DealKind) => (
    <button key={k} type="button" className={chip(f.kind === k)} onClick={() => set({ kind: f.kind === k ? "" : k })}>
      {DEAL_KIND[k].emoji} {DEAL_KIND[k].label}
    </button>
  );
  const active = JSON.stringify(f) !== JSON.stringify(EMPTY_DEAL);

  return (
    <div className="space-y-4">
      <BirthdaySwitch birthday={false} cat={f.cat} counts={{ birthday, general: total }} />
      <CatTiles
        items={allCats.filter((c) => cats.get(c) || f.cat === c).map((c) => ({ key: c, ...dealCat(c), n: cats.get(c) ?? 0, total: data.brands.filter((b) => b.cat === c).length, group: groupOf(c), href: `/deals?cat=${c}` }))}
        selected={f.cat}
        onPick={(c) => set({ cat: c as DealCat | "" })}
      />
      <div data-tour="where" className="space-y-4">
        <WhereBlock radius={f.radius} onRadius={(radius) => set({ radius })} hint="設定地點（可略過），附近的優惠由近到遠排" />
      </div>

      <div className="space-y-4 rounded-3xl border border-oat-300/70 bg-card p-4">
        <input value={f.q} onChange={(e) => set({ q: e.target.value })} aria-label="搜尋品牌或優惠" placeholder="搜尋品牌或類別，例如：麥當勞、火鍋、牛排" className="w-full rounded-xl border border-oat-300 bg-card px-3 py-2 text-sm outline-none focus:border-accent" />
        <div data-tour="quick" className="flex flex-wrap gap-2">
          <button type="button" className={chip(f.today)} onClick={() => set({ today: !f.today })}>✅ 今天能用</button>
          {kinds.filter((k) => QUICK.includes(k)).map(kindChip)}
          <button type="button" className={chip(f.noMember)} onClick={() => set({ noMember: !f.noMember })}>不用先加入會員</button>
          {members.size > 0 && <button type="button" className={chip(f.mine)} onClick={() => set({ mine: !f.mine })}>🪪 我的會員能用</button>}
        </div>
        <MoreBox label="折扣、集點、其他" open={Boolean(f.kind && !QUICK.includes(f.kind))}>
          <Row label="優惠種類">{kinds.map(kindChip)}</Row>
        </MoreBox>
        {f.mine && <p className="text-xs text-mute">只列你在「我的生日 → 我的會員」標記過的 {members.size} 個品牌。</p>}
      </div>

      <div id="results" className="flex scroll-mt-20 items-center justify-between">
        <p className="text-sm text-mute">
          {loading ? "載入分店位置中…" : <>共 <b className="text-ink">{near.length}</b> 個品牌</>}
        </p>
        <label className="ml-auto mr-3 flex items-center gap-1 text-xs text-mute">
          排序
          <select value={f.sort} onChange={(e) => set({ sort: e.target.value as DealSort })} className="rounded-lg border border-oat-300 bg-card px-1.5 py-1 text-xs text-ink">
            {(Object.keys(SORT_LABEL) as DealSort[]).map((k) => (
              <option key={k} value={k}>{k === "" && ctx.hasPos ? "由近到遠" : SORT_LABEL[k]}</option>
            ))}
          </select>
        </label>
        {active && (
          <button type="button" onClick={() => set(EMPTY_DEAL)} className="text-xs text-mute underline">清除條件</button>
        )}
      </div>
      {failed && <p role="status" className="rounded-2xl bg-warn-bg p-3 text-sm text-warn">分店位置暫時載入失敗，先列出全部品牌（沒有依距離篩選）。重新整理頁面可以再試一次。</p>}

      <h2 className="sr-only">優惠清單</h2>
      {!total ? (
        <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">一般優惠剛開始收集：每小時讀新的報導，第一批大約一天內出現。</p>
      ) : (
        <div data-tour="results" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
          {!loading && near.slice(0, shown).map((x) => <Card key={x.b.key} {...x} near={label(x.b)} day={day} rows={rows} />)}
        </div>
      )}
      {!loading && near.length > shown && (
        <button type="button" onClick={() => setShown(near.length)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {near.length} 個</button>
      )}
      {total > 0 && !near.length && !loading && (
        <div className="space-y-2 py-6 text-center text-sm text-mute">
          <p>{far.length ? "這一帶還沒有確定的店，下面這幾家還不知道分店位置 ↓" : `${need ? "這一帶" : ""}沒有同時符合這些條件的優惠。`}</p>
          {relax.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {relax.map((r) => (
                <button key={r.label} type="button" onClick={() => set(r.p)} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">
                  {r.label} <span className="opacity-80">{r.n} 家</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {!loading && far.length > 0 && (
        <details key={near.length ? "some" : "none"} open={!near.length || undefined} className="rounded-3xl border border-dashed border-oat-300 p-4">
          <summary className="cursor-pointer text-sm font-semibold">📍 條件符合、但分店位置還沒收錄的（{far.length}）</summary>
          <p className="mt-1 text-xs text-mute">你附近可能也有店，網站還不知道位置。點卡片裡的「Google 地圖」就能查。</p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
            {far.slice(0, 30).map((x) => (
              <Card key={x.b.key} {...x} near="位置未收錄" day={day} rows={rows} />
            ))}
          </div>
        </details>
      )}
      {total > 0 && <DealWizard f={f} setF={(x) => set(x)} run={(x) => run(x).near} day={day} cats={allCats} hasPos={ctx.hasPos} loading={loading} auto={auto} />}
    </div>
  );
}
