"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { daysLeft, dealCat, dealList, DEAL_KIND, AUTO_RADIUS, EMPTY_DEAL, isLive, isShop, radiusFor, radiusOf, readDealUrl, readZone, usableOn, writeDealUrl, writeZone, type Deal, type DealBrand, type DealCat, type DealData, type DealF, type DealKind, type DealSort } from "@/lib/deals";
import { buildCtx, byCats, toggled } from "@/lib/filter";
import { distance } from "@/lib/geo";
import { loadStores } from "@/lib/stores";
import { isEverywhere, itemDeals, marketByKey, MARKETS, type ItemKind, type MarketBook } from "@/lib/market";
import { kindOfQuery, KINDS } from "@/lib/compare";
import { nameHit, similarNames } from "@/lib/near-names";
import { loadMarket, loadPrices } from "@/lib/market-client";
import { useMembers } from "@/lib/mine";
import { dealNeedsMember } from "@/lib/drink-rules";
import { CATEGORIES, CATEGORY_GROUPS, type Offer } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { addRecent } from "@/lib/recent";
import { dowOf, useDay } from "@/lib/use-day";
import { useItems } from "@/lib/use-items";
import { useUrl } from "@/lib/use-url";
import { fmtDist, type Row as BranchRow } from "@/lib/where";
import AskShop from "../AskShop";
import BirthdaySwitch from "../BirthdaySwitch";
import CatGroups from "../CatGroups";
import { dealCardSpec } from "@/lib/share";
import DealLine from "../DealLine";
import NearbyCakes from "../NearbyCakes";
import OtherSide from "../OtherSide";
import SearchBox from "../SearchBox";
import TypoHint from "../TypoHint";
import ShareCard from "../ShareCard";
import { CatChips, CatTiles, chip, ShareList, QuickFilters, Row, WhereBlock, type Quick } from "../FilterParts";
import DealWizard from "./DealWizard";
import type { Priced } from "@/lib/my-items";
import { topicList } from "@/lib/topics";
import ComparePanel, { CompareHint, ItemCompare, shortName } from "./Compare";
import Unplaced, { UnplacedHint } from "../Unplaced";
import { CompareSlot, ItemToast } from "./ItemButtons";
import GotList from "./GotList";
import MarketTour, { TOUR_EVENT } from "./MarketTour";
import MarketItems, { type ItemPick } from "./MarketItems";
import MyItems, { EndingAlert, PriceAlert, type MyTab } from "./MyItems";
import PriceRank from "./PriceRank";
import QuickWords from "./QuickWords";
import UnitCalc from "./UnitCalc";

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

/** 超市、超商的分店檔併進來：同一家 150 公尺內當成同一間（網站自己查到的優先，比較新） */
function withStores(rows: BranchRow[], more: BranchRow[]): BranchRow[] {
  const by = new Map<string, BranchRow[]>();
  for (const r of rows) (by.get(r[0]) ?? by.set(r[0], []).get(r[0])!).push(r);
  return [...rows, ...more.filter((s) => s[4] == null || !by.get(s[0])?.some((r) => r[4] != null && Math.abs(r[4] - s[4]!) < 0.002 && distance({ lat: r[4], lon: r[5]! }, { lat: s[4]!, lon: s[5]! }) < 150))];
}

type View = "shop" | "same" | "rank" | "mine";
const PAGE = 30;
/** 最常找的直接放外面，其他收在「更多條件」 */
const QUICK: DealKind[] = ["bogo", "second", "free"];

const SORT_LABEL: Record<DealSort, string> = { "": "推薦", soon: "快結束優先", new: "最新報導" };
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

/** 卡片上的一則：總計（本檔買一送一 154 項）可以按，按了列出那些品項；其他只是文字 */
function RowOf({ onPick, on, children }: { onPick?: () => void; on: boolean; children: React.ReactNode }) {
  if (!onPick) return <span className="flex gap-2">{children}</span>;
  return (
    <button type="button" aria-expanded={on} onClick={onPick} className={`-mx-2 flex w-[calc(100%+1rem)] gap-2 rounded-xl px-2 py-1 text-left transition ${on ? "bg-accent-50" : "hover:bg-oat-200/60"}`}>
      {children}
      <span className="sr-only">（{on ? "收起" : "逐項看"}）</span>
    </button>
  );
}

function Card({ b, deals: all, near, day, rows, q = "", start = false }: { /** 只看這一家：一開始就展開 */ start?: boolean; b: DealBrand; deals: Deal[]; near?: string; day: string; rows: BranchRow[] | null; /** 目前的搜尋字：超市卡片點開直接列符合的商品 */ q?: string }) {
  const cat = dealCat(b.cat);
  const w = useWhere();
  const dow = dowOf(day);
  const close = useMemo(
    () => (w.pos && rows ? rows.filter((r) => r[0] === b.key).map((r) => ({ r, m: distance(w.pos!, { lat: r[4]!, lon: r[5]! }) })).sort((x, y) => x.m - y.m).slice(0, 3).filter(({ m }, i) => !i || !isShop(b.cat) || m <= 10_000) : []),
    [rows, w.pos, b.key, b.cat],
  );
  const [open, setOpen] = useState(start);
  /** 搜尋商品找到的單項另外列在商品清單裡，下面的「完整條件」只列活動 */
  const found = all.filter((d) => d.item);
  const deals = found.length ? found : all;
  // 「本檔買一送一 154 項」這種總計，逐項清單已經有了，下面不再重複
  const events = all.filter((d) => !d.item && !(d.sum && b.items));
  /** 點卡片上的總計：打開卡片，只列那些品項；再點一次收起來 */
  const box = useRef<HTMLDetailsElement>(null);
  const [picked, setPicked] = useState<ItemPick | undefined>();
  const [isOpen, setIsOpen] = useState(start);
  const pickOf = (d: Deal): ItemPick => ({ k: d.kind as ItemKind, m: d.id.endsWith("-m") });
  const isPicked = (d: Deal) => isOpen && picked?.k === d.kind && picked.m === d.id.endsWith("-m");
  const showItems = (d: Deal) => {
    const el = box.current;
    if (!el) return;
    if (isPicked(d)) return void (el.open = false);
    setPicked(pickOf(d));
    setOpen(true);
    el.open = true;
    // 清單載好以後，第一項還在畫面外才往下捲，只捲到看得見
    let n = 0;
    const look = () => {
      const li = el.querySelector("[data-items] li");
      if (!li) return void (n++ < 40 && setTimeout(look, 100));
      const need = li.getBoundingClientRect().top - (window.innerHeight - 380);
      if (need > 0) window.scrollBy({ top: need, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    };
    setTimeout(look, 380); // 等展開動畫跑完，位置才準
  };
  const [cake, setCake] = useState(false);
  const [cakeAt, setCakeAt] = useState<BranchRow | null>(null);
  const map = (where = "") => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name.split("／")[0]} ${where}`.trim())}`;
  const live = deals.filter((d) => usableOn(d, day, dow));
  const last = deals.some((d) => daysLeft(d, day) === 0);
  const member = deals.filter(dealNeedsMember).length;
  const tag = "rounded-lg px-2 py-0.5 text-[11px] font-medium";
  /** 期限：寫在內容後面 */
  const when = (d: Deal) => (d.from && d.from > day ? `${md(d.from)} 開始` : !usableOn(d, day, dow) ? `限星期${d.days!.map((x) => "日一二三四五六"[x]).join("、")}` : d.guess ? "" : d.until ? `到 ${md(d.until)}` : "");
  // 樣式跟壽星優惠的卡片（OfferCard）一樣：標題列、優惠列、標籤、點開看完整條件
  const top = (
    <>
        <header className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-oat-200 text-xl">{cat.emoji}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-bold leading-snug sm:text-base">{b.name}</h3>
              <span className={`${tag} shrink-0 bg-sky/12 text-sky`}>{found.length ? `${found.length} 項商品` : b.items ? `特價 ${b.items.toLocaleString()} 項` : `${deals.length} 則優惠`}</span>
            </div>
            <p className="mt-0.5 truncate text-xs text-mute">
              {cat.label}
              {near ? `・${near}` : ""}
            </p>
          </div>
        </header>
        <ul className="space-y-1.5">
          {deals.slice(0, 3).map((d) => (
            <li key={d.id} className="text-sm leading-relaxed">
              <RowOf onPick={d.sum && b.items ? () => showItems(d) : undefined} on={isPicked(d)}>
              <span className={`mt-0.5 h-fit shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${usableOn(d, day, dow) ? "bg-accent-50 text-accent" : "bg-oat-200 text-mute"}`}>{DEAL_KIND[d.kind].emoji} {DEAL_KIND[d.kind].label}</span>
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                {d.text}
                {when(d) && <span className="whitespace-nowrap text-xs text-mute">・{when(d)}</span>}
                {d.sum && b.items && <span className="ml-1.5 whitespace-nowrap text-xs font-semibold text-accent">{isPicked(d) ? "收起 ▴" : "逐項看 ▾"}</span>}
              </span>
              </RowOf>
            </li>
          ))}
        </ul>
    </>
  );
  /** 優惠列裡有按鈕的卡片：按鈕不能包在 summary 裡（報讀器會讀不到），標題和優惠列就放在 details 外面 */
  const outside = isShop(b.cat) && close.length > 0;
  const split = outside || (Boolean(b.items) && deals.slice(0, 3).some((d) => d.sum));
  const shell = "reveal group w-full min-w-0 rounded-3xl border border-oat-300/70 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur transition hover:border-accent/40 hover:shadow-md";
  const fold = (
    <details ref={box} open={start || undefined} onToggle={(e) => {
      if (e.target !== e.currentTarget) return; // 裡面的小展開也會冒上來
      setIsOpen(e.currentTarget.open);
      if (e.currentTarget.open) setOpen(true);
      else setPicked(undefined);
    }} className={`expand ${split ? "group" : `${shell} open:border-accent/40 open:shadow-md`}`}>
      <summary className={`flex flex-col gap-3 ${split ? "px-4 pb-4 pt-3 sm:px-5 sm:pb-5" : "p-4 sm:p-5"}`}>
        {split ? <span className="sr-only">{b.name}：</span> : top}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`${tag} ${live.length ? "bg-leaf/12 text-leaf" : "bg-oat-200 text-mute"}`}>{live.length ? "今天能用" : "今天不適用"}</span>
          {last && <span className={`${tag} bg-warn-bg text-warn`}>⏰ 有今天最後一天的</span>}
          <span className={`${tag} ${member ? "bg-oat-200 text-mute" : "bg-sky/12 text-sky"}`}>{!member ? "免會員" : member === deals.length ? "要會員／App" : "部分要會員／App"}</span>
        </div>
        <div className="flex items-center justify-between text-xs font-medium text-mute">
          <span>{deals.length > 3 ? `還有 ${deals.length - 3} ${found.length ? "項" : "則"}・` : ""}{b.items ? "點卡片找商品、看價錢" : "點卡片看完整條件"}</span>
          <span className="chev transition-transform duration-300">▾</span>
        </div>
      </summary>
      <div className="space-y-3 border-t border-oat-300/60 px-4 pb-4 pt-3 text-sm sm:px-5">
        {close.length > 0 && !outside && (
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
        {b.items && open && <MarketItems key={`${q}${picked?.k}${picked?.m}`} bookKey={b.key} name={b.name} q={found.length ? q : ""} day={day} pick={picked} />}
        {CATEGORIES[b.cat as Offer["category"]]?.group === "food" && <NearbyCakes slug={b.key} brand={b.name} rows={rows} open={cake} onOpen={setCake} at={cakeAt} onAt={setCakeAt} />}
        {events.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold text-mute">完整條件與出處</p>
            <ul className="space-y-1.5">
              {events.map((d) => (
                <DealLine key={d.id} d={d} day={day} dow={dow} />
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs text-mute">參加門市與數量以店家公告為準，去之前請先確認。</p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <ShareCard spec={dealCardSpec(b, deals)} />
          {isShop(b.cat) && deals[0] && (
            <a href={deals[0].src.url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-oat-300 px-3 py-1.5">看原始網頁</a>
          )}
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
  if (!split) return fold;
  return (
    <div data-card className={`${shell} self-start ${isOpen ? "border-accent/40 shadow-md" : ""}`}>
      {/* 點標題那一塊也會展開，跟其他卡片一樣；鍵盤和報讀器用下面的 summary */}
      <div className="flex cursor-pointer flex-col gap-3 px-4 pt-4 sm:px-5 sm:pt-5" onClick={(e) => {
        if (box.current && !(e.target as HTMLElement).closest("button, a")) box.current.open = !box.current.open;
      }}>
        {top}
        {/* 超市、超商：離你最近的分店不用點開就看得到，按了開地圖 */}
        {outside && (
          <ol aria-label={`${shortName(b.name)}離你最近的分店`} className="divide-y divide-oat-300/50 rounded-2xl bg-oat-200/60 px-3 py-1">
            {close.map(({ r, m }) => (
              <li key={`${r[4]},${r[5]}`}>
                <a href={r[7] ? map(`${r[1]} ${r[7]}`) : `https://www.google.com/maps/search/?api=1&query=${r[4]},${r[5]}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
                  <span className="min-w-0 truncate">📍 {r[1] || r[7] || "分店"}{r[1] && r[7] && <span className="text-xs text-mute">・{r[7]}</span>}</span>
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-accent">{r[6] === 2 ? "約 " : ""}{fmtDist(m)}</span>
                </a>
              </li>
            ))}
          </ol>
        )}
      </div>
      {fold}
    </div>
  );
}

const GROUPS = [CATEGORY_GROUPS.food, CATEGORY_GROUPS.sweet, "超市・超商", "飯店"];
const groupOf = (c: DealCat) => (isShop(c) ? GROUPS[2] : CATEGORIES[c].group === "life" ? GROUPS[3] : CATEGORY_GROUPS[CATEGORIES[c].group]);

/** 手指碰到分頁就先下載價格，點下去時多半已經好了 */
const warm = () => void loadPrices().catch(() => {});

export default function DealFinder({ data, day: serverDay, birthday = 0, others, preset = "", solo = false }: { data: DealData; day: string; birthday?: number; /** 「有壽星」那邊的品牌，搜尋時指路用 */ others?: string[]; /** 一進來就選好類別 */ preset?: DealCat | ""; /** 超市分頁：只有超市、超商，不放首頁的切換和類別格子 */ solo?: boolean }) {
  const day = useDay(serverDay);
  const w = useWhere();
  const base = useMemo<DealF>(() => ({ ...EMPTY_DEAL, cats: preset ? [preset] : [] }), [preset]);
  const [f, setF] = useState<DealF>(base);
  const update = (next: (x: DealF) => DealF) => {
    setF(next);
    setShown(PAGE);
    setView("shop"); // 換了條件：看得到篩選結果的那一邊
  };
  const set = (p: Partial<DealF>) => update((x) => ({ ...x, ...p }));
  /** 超市特區：看單家（檔期活動、逐項特價）、同類的一起比、價差排行、我的清單 */
  const [view, setView] = useState<View>("shop");
  const [my, setMy] = useState<MyTab>("fav");
  /** 同類一起比選了哪一種（空的＝最熱門的那一種） */
  const [kindOn, setKindOn] = useState("");
  const saved = useItems().length;
  const [only, setOnly] = useState("");
  const [members] = useMembers();
  const [shown, setShown] = useState(PAGE);
  /** 條件面板（「全部類別」和「更多條件」打開的是同一個） */
  const [panel, setPanel] = useState(false);
  const [auto, setAuto] = useState(false); // 網址帶 ?pick=1：直接打開「幫我選」
  const [rows, setRows] = useState<BranchRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** 分店資料完整的超市、超商 */
  const [known, setKnown] = useState<Set<string>>();
  const need = Boolean(w.pos || w.area);

  useEffect(() => {
    if (!need) return;
    let on = true;
    Promise.all([loadRows(), loadStores(w).catch(() => null)]) // 超市超商的載不到：就照原本的分店資料
      .then(([r, s]) => {
        if (!on) return;
        setRows(s ? withStores(r, s.rows) : r);
        setKnown(s?.known);
        setFailed(false);
      })
      .catch(() => on && setFailed(true)); // 載不到 ≠ 附近沒有：照沒設地點列出全部
    return () => {
      on = false;
    };
  }, [need, w]);
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const p = readDealUrl(window.location.search, (c) => data.brands.some((b) => b.cat === c) && (!solo || isShop(c as DealCat)));
    if (solo && p.cats) p.cats = p.cats.slice(0, 1); // 超市分頁一次看一邊
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.keys(p).length) setF((x) => ({ ...x, ...p }));
    const z = readZone(window.location.search);
    if (z.view) setView(z.view);
    if (z.my) setMy(z.my);
    if (z.item) setKindOn(z.item);
    // 從捷徑、別人傳的連結打開某一份：直接捲到那裡（重新整理時瀏覽器會自己回到原位，不要搶）
    if (z.view && z.view !== "shop" && !u.get("list") && !u.get("more")) setTimeout(() => window.scrollY < 5 && document.getElementById("zone")?.scrollIntoView({ block: "start", behavior: "instant" }), 80);
    if (u.get("pick") === "1") {
      setAuto(true);
      u.delete("pick"); // 重新整理、分享網址時不再自動打開
      window.history.replaceState(null, "", `${window.location.pathname}${u.size ? `?${u}` : ""}`);
    }
  }, [data.brands, solo]);
  /** 只選了一類時是哪一類（超市特區只在單選超市或超商時出現） */
  const sole = f.cats.length === 1 ? f.cats[0] : undefined;
  const zone = Boolean(sole && isShop(sole)) && !f.q.trim();
  useUrl(useCallback((search: string) => writeZone(writeDealUrl(f, base, search), { view: zone ? view : "shop", my, item: kindOn }), [f, base, zone, view, my, kindOn]));

  // 搜尋商品：打了字才下載超市的特價清單（約 120 KB）
  const [books, setBooks] = useState<MarketBook[]>([]);
  const asking = Boolean(f.q.trim());
  useEffect(() => {
    if (asking) loadMarket().then(setBooks).catch(() => {}); // 載不到就只搜品牌和活動
  }, [asking]);
  const withItems = useMemo<DealData>(() => {
    const found = books.flatMap((b) => itemDeals(b, f.q, day));
    return found.length ? { ...data, deals: [...data.deals, ...found] } : data;
  }, [data, books, f.q, day]);

  // 距離、地區的算法跟壽星優惠共用
  const ctx = useMemo(() => buildCtx(data.brands.map((b) => ({ slug: b.key, category: isShop(b.cat) ? "shopping" : b.cat })) as unknown as Offer[], rows, w, false, known), [data.brands, rows, w, known]);
  const loading = need && !rows && !failed;

  /** 套用全部條件；near＝這一帶有店，far＝還不知道分店位置 */
  const run = useMemo(
    () => (x: DealF) => {
      const all = dealList(x.q === f.q ? withItems : data, x, day).filter(({ b }) => !x.mine || !members.size || members.has(b.slug ?? b.key));
      if (!ctx.hasPos && !ctx.hasArea) return { near: all, far: [] as typeof all };
      const here = (b: DealBrand) => {
        const radius = radiusFor(x, b.cat);
        if (ctx.hasPos && !radius) return true;
        return (isEverywhere(b.key) && !known?.has(b.key)) || (ctx.hasPos ? (ctx.dist.get(b.key) ?? Infinity) <= radius * 1000 : ctx.area.has(b.key));
      };
      return { near: all.filter((y) => here(y.b)), far: all.filter((y) => !here(y.b) && ctx.unknown?.has(y.b.key)) };
    },
    [data, withItems, f.q, day, ctx, members, known],
  );
  const { near, far } = useMemo(() => {
    const r = run(f);
    const x0 = r.near.some((x) => x.deals.some((d) => d.item));
    const far = (k: string) => ctx.dist.get(k) ?? 1e9;
    const date = (x: { deals: Deal[] }) => x.deals.map((d) => d.src.date).sort().at(-1) ?? "";
    // 推薦：看得到逐項價格的超市最前面，再來設了定位就由近到遠，沒設就快結束的在前面（dealList 排好了）
    const rich = (b: DealBrand) => (sole === "market" || x0 ? Number(Boolean(b.items)) : 0);
    const sorted = f.sort === "new" ? [...r.near].sort((a, b) => date(b).localeCompare(date(a))) : f.sort === "" && ctx.hasPos ? [...r.near].sort((a, b) => rich(b.b) - rich(a.b) || far(a.b.key) - far(b.b.key)) : f.sort === "" ? [...r.near].sort((a, b) => rich(b.b) - rich(a.b)) : r.near;
    return { near: sorted, far: [...r.far].sort((a, b) => rich(b.b) - rich(a.b)) };
  }, [run, f, ctx, sole]);

  const count = (x: DealF) => run(x).near.length;
  const cats = useMemo(() => {
    const m = new Map<DealCat, number>();
    for (const { b } of run({ ...f, cats: [] }).near) if (!isShop(b.cat)) m.set(b.cat, (m.get(b.cat) ?? 0) + 1);
    // 超市、超商的距離預設不一樣，照點進去之後會看到的家數算
    for (const c of ["market", "store"] as const) m.set(c, run({ ...f, cats: [c] }).near.length);
    return m;
  }, [run, f]);
  /** 類別：吃飯 → 甜點飲料 → 飯店・超商，順序跟有壽星那邊一樣 */
  const allCats = useMemo(() => {
    const have = new Set(data.brands.map((b) => b.cat));
    return ([...Object.keys(CATEGORIES), "market", "store"] as DealCat[]).filter((c) => have.has(c)).sort((a, b) => GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b)));
  }, [data.brands]);
  const kinds = useMemo(() => (Object.keys(DEAL_KIND) as DealKind[]).filter((k) => data.deals.some((d) => d.kind === k && isLive(d, day))), [data.deals, day]);
  const total = useMemo(() => new Set(data.deals.filter((d) => isLive(d, day)).map((d) => d.key)).size, [data.deals, day]);

  // 沒有結果：告訴使用者拿掉哪個條件就有
  const relaxOf = (f: DealF, lockCat = solo) =>
    (
      [
        f.q.trim() && { label: `清掉搜尋「${f.q.trim()}」`, p: { q: "" } },
        f.cats.length > 0 && !lockCat && { label: "不限類別", p: { cats: [] } },
        f.kinds.length > 0 && { label: "不限優惠種類", p: { kinds: [] } },
        f.today && { label: "不限今天", p: { today: false } },
        f.noMember && { label: "要會員的也看", p: { noMember: false } },
        f.mine && { label: "不只看我的會員", p: { mine: false } },
        ctx.hasPos && radiusOf(f) > 0 && { label: "不限距離", p: { radius: 0 } },
        { label: "清掉全部條件", p: { ...EMPTY_DEAL, cats: lockCat ? f.cats : [], radius: 0 } },
      ].filter(Boolean) as { label: string; p: Partial<DealF> }[]
    )
      .map((r) => ({ ...r, n: count({ ...f, ...r.p }) }))
      .filter((r) => r.n > 0)
      .slice(0, 3);
  const relax = near.length || loading ? [] : relaxOf(f);

  /** 搜尋的字在全部優惠裡都對不上（不是被其他條件擋掉）：可以請網站去找 */
  const unknown = Boolean(f.q.trim()) && !loading && !near.length && !far.length && !dealList(withItems, { ...EMPTY_DEAL, q: f.q }, day).length;

  /** 打錯字：找最像的品牌、常買的東西 */
  const typo = unknown ? similarNames([...data.brands.filter((b) => !solo || isShop(b.cat)).map((b) => ({ name: b.name.split("（")[0], aliases: marketByKey(b.key)?.aliases })), ...KINDS.map((k) => ({ name: k.label.split("・")[0], aliases: k.label.split("・") }))], f.q) : [];

  const label = (b: DealBrand) => {
    const m = ctx.dist.get(b.key);
    if (ctx.hasPos && m != null) return `最近 ${fmtDist(m)}`;
    const a = ctx.area.get(b.key);
    if (a?.confirmed) return `${w.area?.district ?? w.area?.city ?? ""} ${a.n} 間`;
    if (!need || loading) return undefined;
    if (known?.has(b.key)) return ctx.hasPos ? "附近 10 公里沒有分店" : undefined;
    return isEverywhere(b.key) ? "附近多半就有" : ctx.unknown?.has(b.key) ? "位置未收錄" : undefined;
  };
  const pickKind = (k: DealKind) => update((x) => ({ ...x, kinds: toggled(x.kinds, k) }));
  // 常用條件放外面，其他種類在「更多條件」；同一個條件不要兩邊都放
  const rest = kinds.filter((k) => !QUICK.includes(k));
  const quick: Quick[] = [
    { key: "today", label: "✅ 今天能用", on: f.today, toggle: () => set({ today: !f.today }) },
    ...kinds.filter((k) => QUICK.includes(k)).map((k) => ({ key: k, label: `${DEAL_KIND[k].emoji} ${DEAL_KIND[k].label}`, on: f.kinds.includes(k), toggle: () => pickKind(k) })),
    { key: "join", label: "不用先加入會員", on: f.noMember, toggle: () => set({ noMember: !f.noMember }) },
    ...(members.size > 0 ? [{ key: "mine", label: "🪪 我的會員能用", on: f.mine, toggle: () => set({ mine: !f.mine }) }] : []),
  ];
  const active = JSON.stringify(f) !== JSON.stringify(base);
  /** 搜尋的是常買的東西（鮮奶、衛生紙）：多給一條單價比較 */
  const topics = useMemo(() => {
    const shops = new Set(data.brands.filter((b) => isShop(b.cat)).map((b) => b.key));
    return topicList(data.compare ?? {}, data.deals.filter((d) => shops.has(d.key)), day, data.hot);
  }, [data, day]); // 兩家以上都有的才有得比
  const kindKeys = useMemo(() => new Set(topics.map((t) => t.key)), [topics]);
  /** 每一項商品的「比價」按下去放什麼；其他超市的活動裡有同一種東西的也附上 */
  const slot = useCallback((i: Priced) => <ItemCompare item={i} day={day} acts={topics.find((t) => t.key === i.x)?.deals} />, [topics, day]);
  const hit = !f.cats.length || f.cats.includes("market") ? kindOfQuery(f.q, sole !== "market") : undefined;
  const asked = hit && topics.find((t) => t.key === hit.key);
  /** 逐項價格只有超市有（全聯、萬家福） */
  const priced = sole === "market" && data.brands.some((b) => b.items);
  const tabs = ([["shop", "🏬", "看單家"], ["same", "⚖️", "同類一起比"], ["rank", "📉", "價差排行"], ["mine", "❤️", "我的清單"]] as [View, string, string][]).filter(([k]) => (k === "same" ? topics.length > 0 : k === "shop" || priced));
  const at: View = zone && tabs.some(([k]) => k === view) ? view : "shop";
  /** 不是看單家：下面不列品牌卡片 */
  const same = at !== "shop";
  const openMine = (tab: MyTab = "bell") => {
    set({ ...EMPTY_DEAL, cats: ["market"] });
    setMy(tab);
    setView("mine");
    setTimeout(() => document.getElementById("zone")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }), 60);
  };
  /** 教學：切回超市、清掉條件，從「看單家」開始；價差排行先放兩家同款，比價才有東西看 */
  const [demo, setDemo] = useState(0);
  const canTour = data.brands.some((b) => b.cat === "market" && b.items);
  const tour = () => {
    set({ ...EMPTY_DEAL, cats: ["market"] });
    setOnly("");
    setMy("fav");
    setView("shop");
    setDemo((n) => n + 1);
  };
  /** 只看哪一家；換了條件那家不在結果裡就回到全部 */
  /** 看得到的每一家：這一帶有店的，加上不知道分店位置的 */
  const every = [...near, ...far];
  const one = zone && !same ? every.find((x) => x.b.key === only) : undefined;
  const list = one ? [one] : near;
  /** 選了超市、超商：目前沒有本檔資料的也講清楚，不要讓人以為漏了 */
  const missing = zone && !f.kinds.length ? MARKETS.filter((m) => m.cat === sole && !data.brands.some((b) => b.key === m.key)) : [];

  const catItems = allCats.filter((c) => data.brands.some((b) => b.cat === c)).map((c) => ({ key: c as string, emoji: dealCat(c).emoji, label: dealCat(c).label, n: cats.get(c) ?? 0, total: data.brands.filter((b) => b.cat === c).length, group: groupOf(c), href: c === "market" ? "/market" : `/deals?cat=${c}`, pin: c === "market" }));
  const pickCat = (c: string) => update((x) => ({ ...x, cats: toggled(x.cats, c as DealCat) }));
  const morePicked = f.kinds.filter((k) => !QUICK.includes(k)).map((k) => ({ label: `${DEAL_KIND[k].emoji} ${DEAL_KIND[k].label}`, off: () => pickKind(k) }));
  /** 選了兩類以上：依類別分開列 */
  const groups =
    f.cats.length > 1
      ? byCats(near, f.cats, (x) => x.b.cat).map(({ cat, items }) => {
          const r = items.length || loading ? undefined : relaxOf({ ...f, cats: [cat] }, true)[0];
          return { key: cat, ...dealCat(cat), items, unplaced: far.filter((x) => x.b.cat === cat).length, ...(r && { relax: { label: r.label, n: r.n, go: () => set({ ...r.p, cats: f.cats }) } }) };
        })
      : [];
  /** 傳給朋友的網址：不帶自己的會員和距離 */
  const shareQuery = writeDealUrl({ ...f, mine: false, radius: base.radius }, base);
  /** 混選時距離條管的是餐廳，超市、超商照樣不限 */
  const mixed = f.radius === AUTO_RADIUS && f.cats.some(isShop) && !f.cats.every(isShop);

  const where = (
    <div data-tour="where" className="space-y-4">
      <WhereBlock radius={radiusOf(f)} onRadius={(radius) => set({ radius: radius === radiusOf({ ...f, radius: AUTO_RADIUS }) ? AUTO_RADIUS : radius })} note={loading ? undefined : `${near.length} 個品牌`} hint="設定地點（可略過），附近的優惠由近到遠排" />
      {mixed && ctx.hasPos && <p className="-mt-2 px-1 text-xs text-mute">超市、超商不限距離，其他類別照上面的距離；拉一下距離就會全部套用。</p>}
    </div>
  );

  return (
    <CompareSlot.Provider value={slot}>
    <div className="space-y-4">
      <ItemToast />
      {solo && <GotList day={day} compare={slot} />}
      {solo && <PriceAlert day={serverDay} onOpen={() => openMine()} />}
      {solo && <EndingAlert day={day} onOpen={() => openMine("buy")} />}
      {solo ? (
        <div role="group" aria-label="超市或超商" className="grid grid-cols-2 gap-1 rounded-2xl bg-oat-200/70 p-1 text-sm">
          {(["market", "store"] as const).map((c) => (
            <button key={c} type="button" aria-pressed={sole === c} onClick={() => (set({ cats: [c] }), setOnly(""))} className={`rounded-xl py-2.5 transition ${sole === c ? "bg-accent font-semibold text-on-accent" : "text-ink"}`}>
              {dealCat(c).emoji} {dealCat(c).label} {cats.get(c) ?? 0} 家
            </button>
          ))}
        </div>
      ) : <>
      <BirthdaySwitch birthday={false} cats={f.cats} counts={{ birthday, general: total }} />
      <CatTiles items={catItems} selected={f.cats} onToggle={pickCat} onClear={() => set({ cats: [] })} onAll={() => setPanel(true)} n={near.length} loading={loading} />
      {where}
      </>}

      {/* 首頁的「超市優惠」直接捲到這裡：搜尋框和清單同一個畫面看得到 */}
      <div id="find" className="scroll-mt-20 space-y-4 rounded-3xl border border-oat-300/70 bg-card p-4">
        <div data-tour="mk-search" className="space-y-4">
          <SearchBox value={f.q} onChange={(q) => set({ q })} onDone={() => addRecent(f.q)} label="搜尋品牌、類別或超市商品" placeholder={solo ? "找商品或店家，例如：衛生紙" : "找品牌或商品，例如：麥當勞、鮮奶"} />
          {solo && <QuickWords hot={data.hot} q={f.q} onPick={(q) => (set({ q }), addRecent(q))} />}
        </div>
        <QuickFilters items={quick} picked={morePicked} n={near.length} loading={loading} open={panel} onOpen={setPanel} title={solo ? "更多條件" : "挑類別和條件"} dirty={morePicked.length > 0 || (!solo && f.cats.length > 0)} onClear={() => set({ ...(!solo && { cats: [] }), kinds: f.kinds.filter((k) => QUICK.includes(k)) })}>
          {(rest.length > 0 || !solo) && (
            <>
              {!solo && <CatChips items={catItems} selected={f.cats} onToggle={pickCat} />}
              {rest.length > 0 && <Row label="優惠種類">{rest.map((k) => <button key={k} type="button" aria-pressed={f.kinds.includes(k)} className={chip(f.kinds.includes(k))} onClick={() => pickKind(k)}>{DEAL_KIND[k].emoji} {DEAL_KIND[k].label}</button>)}</Row>}
            </>
          )}
        </QuickFilters>
        {f.mine && <p className="text-xs text-mute">只列你在「我的生日 → 我的會員」標記過的 {members.size} 個品牌。</p>}
      </div>

      {zone && total > 0 && (
        <section id="zone" aria-label={sole === "store" ? "超商優惠特區" : "超市優惠特區"} className="scroll-mt-20 space-y-3 rounded-3xl border border-oat-300/70 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold">
              {sole === "store" ? "🏪 超商優惠特區" : "🛒 超市優惠特區"}<span className="ml-2 inline-block text-xs font-normal text-mute">這一檔在辦什麼</span>
            </h2>
            {canTour && <MarketTour invite={solo} onStart={tour} />}
          </div>
          {tabs.length > 1 && (
            <div role="group" aria-label="怎麼看" data-tour="mk-tabs" className={`grid gap-1 rounded-2xl bg-oat-200/70 p-1 ${tabs.length > 2 ? "grid-cols-4" : "grid-cols-2"}`}>
              {tabs.map(([k, e, l]) => (
                <button key={k} type="button" data-view={k} aria-pressed={at === k} onPointerEnter={k === "shop" ? undefined : warm} onClick={() => setView(k)} className={`relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-xs transition sm:flex-row sm:justify-center sm:gap-1.5 sm:py-2 sm:text-sm ${at === k ? "bg-accent-50 font-semibold text-accent ring-1 ring-accent/40" : "text-ink"}`}>
                  <span aria-hidden className="text-base leading-5">{e}</span>
                  {l}
                  {k === "mine" && saved > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-bold leading-4 text-on-accent sm:static">{saved}</span>}
                </button>
              ))}
            </div>
          )}
          {at === "rank" ? (
            <PriceRank key={demo} day={day} start={demo ? "other" : "was"} />
          ) : at === "mine" ? (
            <MyItems day={day} tab={my} onTab={setMy} onFind={() => setView("rank")} onTour={canTour ? () => window.dispatchEvent(new Event(TOUR_EVENT)) : undefined} kinds={kindKeys} onLook={(k) => (setKindOn(k), setView("same"))} />
          ) : same ? (
            <ComparePanel key={sole} day={day} topics={topics} pick={kindOn} onPick={setKindOn} />
          ) : (
            !loading && every.length > 1 && (
              <div role="group" aria-label="看哪一家" className="flex flex-wrap gap-1.5">
                <button type="button" aria-pressed={!one} onClick={() => setOnly("")} className={chip(!one)}>全部 {every.length} 家</button>
                {every.map(({ b }) => (
                  <button key={b.key} type="button" aria-pressed={one?.b.key === b.key} onClick={() => setOnly(one?.b.key === b.key ? "" : b.key)} className={chip(one?.b.key === b.key)}>
                    {shortName(b.name)}
                  </button>
                ))}
              </div>
            )
          )}
        </section>
      )}
      {solo && zone && sole === "market" && <UnitCalc />}
      {solo && !same && where}
      {hit && asked && <CompareHint key={asked.key} kind={hit} day={day} acts={asked.deals} />}

      {!same && <div id="results" className="flex scroll-mt-20 items-center justify-between">
        <p className="text-sm text-mute">
          {loading ? "載入分店位置中…" : <>共 <b className="text-ink">{list.length}</b> 個品牌{!one && <UnplacedHint n={far.length} />}</>}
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
          <button type="button" onClick={() => set(base)} className="text-xs text-mute underline">清除條件</button>
        )}
      </div>}
      {failed && <p role="status" className="rounded-2xl bg-warn-bg p-3 text-sm text-warn">分店位置暫時載入失敗，先列出全部品牌（沒有依距離篩選）。重新整理頁面可以再試一次。</p>}

      {others && <OtherSide q={f.q} others={others} birthday={false} only={!data.brands.some((b) => nameHit([b.name], f.q))} />}
      <h2 className="sr-only">優惠清單</h2>
      {!total ? (
        <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">一般優惠剛開始收集：每天讀好幾次新的報導，第一批大約一天內出現。</p>
      ) : same ? null : groups.length > 0 && near.length > 0 && !loading ? (
        <div data-tour="results">
          <CatGroups groups={groups} card={(x) => <Card key={x.b.key} {...x} near={label(x.b)} day={day} rows={rows} q={f.q.trim()} />} />
        </div>
      ) : (
        <div data-tour="results" className={`grid grid-cols-1 gap-3 [&>*]:min-w-0 ${one ? "" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
          {!loading && list.slice(0, shown).map((x) => <Card key={one ? `only-${x.b.key}` : x.b.key} {...x} near={far.includes(x) ? "位置未收錄" : label(x.b)} day={day} rows={rows} q={f.q.trim()} start={Boolean(one)} />)}
        </div>
      )}
      {!loading && !same && !groups.length && list.length > shown && (
        <button type="button" onClick={() => setShown(near.length)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {near.length} 個</button>
      )}
      {total > 0 && !near.length && !one && !same && !loading && (
        <div className="space-y-2 py-6 text-center text-sm text-mute">
          <p>{far.length ? "這一帶還沒有確定的店，下面這幾家還不知道分店位置 ↓" : `${need ? "這一帶" : ""}沒有同時符合這些條件的優惠。`}</p>
          <TypoHint names={typo} onPick={(q) => set({ q })} />
          {unknown && <AskShop q={f.q} />}
          {relax.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {relax.map((r) => (
                <button key={r.label} type="button" onClick={() => set(r.p)} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">
                  {r.label} <span>{r.n} 家</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {!loading && !same && !one && <Unplaced items={f.cats.length > 1 ? byCats(far, f.cats, (x) => x.b.cat).flatMap((g) => g.items) : far} card={(x) => <Card key={x.b.key} {...x} near="位置未收錄" day={day} rows={rows} q={f.q.trim()} />} />}
      {!loading && !same && !one && shareQuery && !f.mine && near.length > 0 && (
        <ShareList
          birthday={false}
          labels={[...f.cats.map((c) => dealCat(c).label), ...quick.filter((x) => x.on).map((x) => x.label), ...morePicked.map((x) => x.label), f.q.trim() && `「${f.q.trim()}」`]}
          {...(f.cats[0] && { emoji: dealCat(f.cats[0]).emoji })}
          {...(!ctx.hasPos && !ctx.hasArea && { total: near.length })}
          top={(groups.length ? groups.flatMap((g) => g.items.slice(0, Math.ceil(4 / groups.length))) : near).slice(0, 4).map((x) => ({ icon: dealCat(x.b.cat).emoji, name: x.b.name, text: x.deals[0]?.text ?? "" }))}
          path={`${solo ? "/market" : "/deals"}?${shareQuery}`}
        />
      )}
      {!loading && !same && !one && missing.length > 0 && (
        <p className="rounded-2xl border border-dashed border-oat-300 px-4 py-3 text-xs leading-relaxed text-mute">
          目前沒有本檔資料：
          {missing.map((m, i) => (
            <span key={m.key}>
              {i > 0 && "、"}
              {m.site ? (
                <a href={m.site} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{m.name}</a>
              ) : (
                m.name
              )}
            </span>
          ))}
          。官網沒有公開文字版的檔期，有新聞報導優惠時會自動列出來。
        </p>
      )}
      {total > 0 && !solo && <DealWizard f={f} setF={(x) => set(x)} run={(x) => run(x).near} day={day} cats={allCats} hasPos={ctx.hasPos} loading={loading} auto={auto} />}
    </div>
    </CompareSlot.Provider>
  );
}
