"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { showConditions } from "@/lib/conditions";
import type { DrinkData, MenuMeta } from "@/lib/data";
import { distance } from "@/lib/geo";
import { catOf, MENU_CATS, pickRegion, priceOf, REGION_LABEL, regionOfCity, type MenuRow, type Region } from "@/lib/menu";
import { dealNeedsMember, menuHits, regionalKeys, searchKey } from "@/lib/drink-rules";
import { isJoinStep, needsJoin, periodLabel, STYLES, type Offer, type Period } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { nameHit, similarNames } from "@/lib/near-names";
import { DRINK_BASE, readDrink, writeDrink } from "@/lib/drink-url";
import { useUrl } from "@/lib/use-url";
import { dowOf, useDay } from "@/lib/use-day";
import { fmtDist } from "@/lib/where";
import DealLine from "../DealLine";
import RadiusBar, { rangeFill } from "../RadiusBar";
import { ShareList } from "../FilterParts";
import SearchBox from "../SearchBox";
import TypoHint from "../TypoHint";
import WhereBar from "../WhereSheet";

/**
 * 手搖雷達：一份品牌清單，「優惠」是篩選條件（全部／本週優惠／壽星優惠）。
 * 每個品牌一張卡：最近分店、本週優惠、壽星優惠、菜單價錢（依最近分店所在地區）都在同一張。
 */

type Deal = DrinkData["deals"][number];
type DrinkRow = [string, string, string, string, number, number];
type Brand = DrinkData["brands"][number];
type DealFilter = "" | "deals" | "birthday";

const FLAVOR_EMOJI: Record<string, string> = {
  純茶: "🍵",
  奶茶: "🧋",
  鮮奶茶: "🥛",
  水果茶: "🍑",
  "果汁・冰沙": "🍹",
  咖啡: "☕",
  "黑糖・珍珠": "⚫",
  "多多・檸檬": "🍋",
  "芋頭・穀物": "🍠",
  "氣泡・特調": "🫧",
  "點心・輕食": "🍰",
};
const KIND: Record<Deal["kind"], { label: string; emoji: string }> = {
  bogo: { label: "買一送一", emoji: "2️⃣" },
  second: { label: "第二杯優惠", emoji: "🥤" },
  off: { label: "折扣・特價", emoji: "💸" },
  free: { label: "免費", emoji: "🆓" },
  points: { label: "集點・加購", emoji: "🎟️" },
  other: { label: "其他", emoji: "✨" },
};
const BDAY_WHEN: { key: string; label: string; periods: Period[] }[] = [
  { key: "day", label: "只限生日當天", periods: ["day"] },
  { key: "window", label: "生日前後幾天", periods: ["window", "week"] },
];
const CHANNEL_NAME: Record<Deal["channel"], string> = { store: "門市", delivery: "外送", app: "App", any: "" };
const STOPS = [1, 2, 3, 4, 5, 6, 8, 10, 0];
/** 壽星優惠要「提前」做的事（訂位幾天前不算） */
const earlySteps = (o: Offer) => (o.advance ?? []).filter(isJoinStep);
const ADV = (a: NonNullable<Offer["advance"]>[number]) => (a.kind === "beforeMonth" ? "生日月開始前" : a.kind === "prevMonthDay" ? `生日前一個月 ${a.day} 日前` : `${a.days} 天前`);
// 預算拉桿：$25～$100，拉到最右邊＝不限
const PRICE_MIN = 25;
const PRICE_MAX = 100;
const WEEK = "日一二三四五六";
const PAGE = 40;

const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card hover:bg-oat-200"}`;
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

/* ───────── 資料：分店、菜單（打開頁面時各載入一次） ───────── */

let rowsPromise: Promise<DrinkRow[]> | null = null;
function loadDrinkRows() {
  rowsPromise ??= fetch("/api/drink-branches")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("分店資料載入失敗"))))
    .then((j) => j.rows as DrinkRow[])
    .catch((e) => {
      rowsPromise = null;
      throw e;
    });
  return rowsPromise;
}
let menusPromise: Promise<{ rows: MenuRow[]; meta: Record<string, MenuMeta> }> | null = null;
function loadMenus() {
  menusPromise ??= fetch("/api/drink-menus")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("菜單載入失敗"))))
    .catch((e) => {
      menusPromise = null;
      throw e;
    });
  return menusPromise;
}

/** 最近的分店超過這個距離：多半是附近的分店還沒收錄，不拿來顯示距離、也不拿來判斷價格分區 */
const FAR = 50_000;
const priceCity = (n: { m: number; city: string } | undefined, area?: string) => (n && n.m <= FAR ? n.city : (area ?? n?.city ?? ""));

/** 每個品牌離你最近的分店（有定位用距離；只選縣市就看那個縣市有沒有） */
function useNearest() {
  const w = useWhere();
  const [rows, setRows] = useState<DrinkRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadDrinkRows().then(setRows).catch(() => setFailed(true)); // 載不到 ≠ 沒有分店
  }, []);
  const nearest = useMemo(() => {
    const out = new Map<string, { name: string; m: number; lat: number; lon: number; city: string }>();
    if (!rows) return out;
    for (const r of rows) {
      if (w.pos) {
        const m = distance(w.pos, { lat: r[4], lon: r[5] });
        if (m < (out.get(r[0])?.m ?? Infinity)) out.set(r[0], { name: r[1], m, lat: r[4], lon: r[5], city: r[2] });
      } else if (w.area && r[2] === w.area.city && (!w.area.district || r[3] === w.area.district) && !out.has(r[0])) out.set(r[0], { name: r[1], m: -1, lat: r[4], lon: r[5], city: r[2] });
    }
    return out;
  }, [rows, w.pos, w.area]);
  return { w, rows, failed, nearest, hasWhere: Boolean(w.pos || w.area) };
}

function useMenus() {
  const [data, setData] = useState<{ byKey: Map<string, MenuRow[]>; meta: Record<string, MenuMeta> } | null>(null);
  useEffect(() => {
    loadMenus()
      .then((j) => {
        const byKey = new Map<string, MenuRow[]>();
        for (const r of j.rows) (byKey.get(r[0]) ?? byKey.set(r[0], []).get(r[0])!).push(r);
        setData({ byKey, meta: j.meta });
      })
      .catch(() => setData({ byKey: new Map(), meta: {} }));
  }, []);
  return data;
}

/* ───────── 小元件 ───────── */

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <p className="text-xs font-semibold text-mute">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

const fmtPrice = (r: MenuRow) => (r[3] && r[4] ? `中 $${r[3]}・大 $${r[4]}` : `$${priceOf(r)}`);
/** 卡片收合時顯示的價錢：符合搜尋／預算的品項先列，沒篩選就列最便宜的 3 項 */
function priceHighlights(p: { rows: MenuRow[] } | undefined, query: string, cap: number, brandHit: boolean) {
  if (!p?.rows.length) return [];
  const list = (query && !brandHit) || cap ? menuHits(p.rows, query, cap, brandHit) : [...p.rows].sort((a, b) => priceOf(a) - priceOf(b));
  // 冷的熱的、不同分區各列一次的，卡片上只寫一次
  return [...new Map(list.map((r) => [r[2], list.find((x) => x[2] === r[2])!])).values()].slice(0, 3);
}
/** AI 的分類為準；AI 放「其他」的再用品名規則補一次（咖啡豆名、茶名、點心常被丟進其他） */
const catOfRow = (r: MenuRow) => (r[7] && r[7] !== "其他" ? r[7] : catOf(r[2]));
/** 依菜單上的分區標題分組；沒有標題就用統一分類 */
function groupRows(rows: MenuRow[]): [string, MenuRow[]][] {
  const bySec = rows.some((r) => r[8]);
  const m = new Map<string, MenuRow[]>();
  const order = bySec ? [] : [...MENU_CATS];
  for (const k of order) m.set(k, []);
  for (const r of rows) {
    const k = bySec ? r[8] || "其他" : catOfRow(r);
    (m.get(k) ?? m.set(k, []).get(k)!).push(r);
  }
  return [...m].filter(([, l]) => l.length);
}
/** 價目表本體：分組、中杯／大杯兩欄 */
function PriceList({ rows }: { rows: MenuRow[] }) {
  const twoSizes = rows.some((r) => r[3] && r[4]);
  return (
    <div className="space-y-2">
      {groupRows(rows).map(([g, list]) => (
        <div key={g} className="rounded-2xl bg-oat-200/50 p-2.5">
          <p className="mb-1 text-[11px] font-bold text-accent">
            {FLAVOR_EMOJI[g] ?? "▪️"} {g}
          </p>
          <ul className={`grid gap-x-3 gap-y-0.5 text-[12px] ${twoSizes ? "grid-cols-[minmax(0,1fr)_auto_auto]" : "grid-cols-[minmax(0,1fr)_auto]"}`}>
            {list.map((r) => (
              <li key={r[2]} className="contents">
                <span className="truncate">
                  {r[2]}
                  {r[6] ? " ♨️" : ""}
                </span>
                {twoSizes ? (
                  <>
                    <span className="text-right tabular-nums text-mute">{r[3] ? `中 $${r[3]}` : r[5] ? `$${r[5]}` : ""}</span>
                    <span className="text-right tabular-nums">{r[4] ? `大 $${r[4]}` : ""}</span>
                  </>
                ) : (
                  <span className="text-right tabular-nums">{fmtPrice(r)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
/** 甜度、冰塊、加料、點餐規定 */
function RulesBox({ rules }: { rules?: MenuMeta["rules"] }) {
  if (!rules) return null;
  return (
    <div className="space-y-1 rounded-2xl border border-oat-300/70 p-2.5 text-[12px]">
      {rules.sugar && (
        <p>
          🍬 <b>甜度</b>：{rules.sugar}
        </p>
      )}
      {rules.ice && (
        <p>
          🧊 <b>冰塊</b>：{rules.ice}
        </p>
      )}
      {rules.toppings?.length ? (
        <p>
          ➕ <b>加料</b>：{rules.toppings.map((t) => `${t.name} ${t.price ? `+$${t.price}` : "免費"}`).join("、")}
        </p>
      ) : null}
      {rules.notes?.map((n) => (
        <p key={n} className="text-mute">
          ⚠️ {n}
        </p>
      ))}
    </div>
  );
}
function MenuFoot({ region, meta }: { region: Region; meta?: MenuMeta }) {
  return (
    <p className="text-[11px] text-mute">
      {REGION_LABEL[region]}價目・官網菜單{meta?.at ? ` ${md(meta.at)} 更新` : ""}
      {meta?.page && (
        <>
          ・
          <a href={meta.page} target="_blank" rel="noopener noreferrer" className="underline">
            看官網
          </a>
        </>
      )}
      ・實際價錢以門市為準
    </p>
  );
}
/** 卡片展開後的價目（標明是哪一區的價錢）；完整的到「價目表」看 */
function PriceTable({ p, meta, onOpen }: { p?: { rows: MenuRow[]; region: Region }; meta?: MenuMeta; onOpen: () => void }) {
  if (!p?.rows.length) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-mute">💲 價目（{p.rows.length} 項）</p>
        <button type="button" onClick={onOpen} className="rounded-full bg-accent-50 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
          📋 完整價目表・糖冰
        </button>
      </div>
      <PriceList rows={p.rows.slice(0, 12)} />
      {p.rows.length > 12 && <p className="text-[11px] text-mute">還有 {p.rows.length - 12} 項，按「完整價目表」看全部</p>}
      <MenuFoot region={p.region} meta={meta} />
    </div>
  );
}

/** 展開後：離你最近的 3 間分店（沒定位就列這個縣市的），每間都能開地圖 */
function NearBranches({ rows, brandKey, name }: { rows: DrinkRow[] | null; brandKey: string; name: string }) {
  const w = useWhere();
  const list = useMemo(() => {
    const mine = (rows ?? []).filter((r) => r[0] === brandKey);
    if (w.pos) return mine.map((r) => ({ r, m: distance(w.pos!, { lat: r[4], lon: r[5] }) })).sort((a, b) => a.m - b.m).slice(0, 3);
    return mine.filter((r) => !w.area || (r[2] === w.area.city && (!w.area.district || r[3] === w.area.district))).slice(0, 3).map((r) => ({ r, m: -1 }));
  }, [rows, brandKey, w.pos, w.area]);
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-mute">📍 {w.pos ? "最近的分店" : "分店"}</p>
      {list.length ? (
        <ul className="space-y-1 text-sm">
          {list.map(({ r, m }) => (
            <li key={`${r[1]}${r[4]}`} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                {r[1]} <span className="text-[11px] text-mute">{r[2].slice(0, 3)}{r[3]}</span>
              </span>
              {m >= 0 && <span className="shrink-0 text-xs font-semibold tabular-nums text-accent">{fmtDist(m)}</span>}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${r[1]} ${r[4]},${r[5]}`)}`} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-full bg-oat-200 px-2 py-0.5 text-[11px] text-mute hover:text-accent">
                🗺️ 地圖・營業時間
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full bg-oat-200 px-2 py-0.5 text-[11px] text-mute hover:text-accent">
          🗺️ 在 Google 地圖找分店
        </a>
      )}
    </div>
  );
}

/* ───────── 價目表：選一家店看完整菜單（分類、分區、糖冰）；或輸入品項跨店比價 ───────── */

type Near = { name: string; m: number; city: string } | undefined;
function MenuView({
  brands,
  menus,
  nearest,
  areaCity,
  sel,
  setSel,
  showBrand,
}: {
  brands: Brand[];
  menus: { byKey: Map<string, MenuRow[]>; meta: Record<string, MenuMeta> } | null;
  nearest: Map<string, NonNullable<Near>>;
  areaCity?: string;
  sel: string;
  setSel: (k: string) => void;
  showBrand: (name: string) => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [region, setRegion] = useState<Region | "">("");
  const nameOf = useMemo(() => new Map(brands.map((b) => [b.key, b.name])), [brands]);
  const query = q.trim();

  // 有價目表的品牌：附近的先、再依分店數
  const list = useMemo(() => {
    if (!menus) return [];
    const count = new Map(brands.map((b) => [b.key, b.count ?? 0]));
    return [...menus.byKey.keys()]
      .map((k) => ({ k, name: nameOf.get(k) ?? k, n: nearest.get(k), items: menus.byKey.get(k)!.length }))
      .filter((x) => !query || nameHit([x.name], query) || menuHits(menus.byKey.get(x.k)!, query, 0).length)
      .sort((a, b) => (a.n && a.n.m >= 0 ? a.n.m : Infinity) - (b.n && b.n.m >= 0 ? b.n.m : Infinity) || (count.get(b.k) ?? 0) - (count.get(a.k) ?? 0));
  }, [menus, brands, nameOf, nearest, query]);

  // 跨店比價：輸入品項（例：鮮奶茶），列出各店最便宜的（依你所在地區的價目）
  const compare = useMemo(() => {
    if (!menus || !query || query.length < 2) return [];
    const out: { k: string; r: MenuRow }[] = [];
    for (const [k, rows] of menus.byKey) {
      const p = pickRegion(rows, regionOfCity(priceCity(nearest.get(k), areaCity)));
      for (const r of menuHits(p.rows, query, 0)) out.push({ k, r });
    }
    return out.sort((a, b) => priceOf(a.r) - priceOf(b.r)).slice(0, 30);
  }, [menus, query, nearest, areaCity]);

  if (!menus) return <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">價目表載入中…</p>;
  if (!menus.byKey.size) return <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">價目表整理中：agent 每天讀各品牌官網菜單，陸續會出現。</p>;

  const rows = sel ? (menus.byKey.get(sel) ?? []) : [];
  const regions = [...new Set(rows.map((r) => r[1]))];
  const auto = pickRegion(rows, regionOfCity(priceCity(nearest.get(sel), areaCity)));
  const cur = region && regions.includes(region) ? { rows: rows.filter((r) => r[1] === region), region } : auto;
  const cats = MENU_CATS.filter((c) => cur.rows.some((r) => catOfRow(r) === c));
  const shownRows = cur.rows.filter((r) => (!cat || catOfRow(r) === cat) && (!query || !sel || searchKey(r[2]).includes(searchKey(query)) || nameHit([nameOf.get(sel) ?? ""], query)));
  const meta = menus.meta[sel];

  return (
    <div className="space-y-3">
      <SearchBox big value={q} onChange={setQ} label="找店家或品項" placeholder="找店家或品項，例如：可不可、冬瓜" />

      {!sel && compare.length > 0 && (
        <section className="space-y-1.5">
          <p className="text-xs font-semibold text-mute">💲 「{query}」各家價錢（便宜的先）</p>
          <ul className="space-y-1 rounded-2xl bg-oat-200/50 p-2.5 text-[13px]">
            {compare.map(({ k, r }) => (
              <li key={k + r[2]}>
                <button type="button" onClick={() => setSel(k)} className="flex w-full items-center gap-2 text-left">
                  <span className="min-w-0 flex-1 truncate">
                    <b>{nameOf.get(k) ?? k}</b> {r[2]}
                  </span>
                  <span className="shrink-0 tabular-nums text-accent">{fmtPrice(r)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-1.5">
        <p className="text-xs font-semibold text-mute">選一家店（{list.length} 家有價目表{nearest.size ? "，近的在前" : ""}）</p>
        <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
          {list.map((x) => (
            <button
              key={x.k}
              type="button"
              onClick={() => {
                setSel(sel === x.k ? "" : x.k);
                setCat("");
                setRegion("");
              }}
              className={chip(sel === x.k)}
            >
              {x.name}
              {x.n && x.n.m >= 0 && x.n.m <= FAR ? <span className="ml-1 text-[11px] opacity-70">{fmtDist(x.n.m)}</span> : null}
            </button>
          ))}
        </div>
      </section>

      {sel && (
        <section className="space-y-3 rounded-3xl border border-accent/40 bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-lg font-bold">{nameOf.get(sel) ?? sel}</h3>
              <p className="text-[11px] text-mute">
                {cur.rows.length} 項・{REGION_LABEL[cur.region]}價目
              </p>
            </div>
            <button type="button" onClick={() => showBrand(nameOf.get(sel) ?? sel)} className="shrink-0 rounded-full bg-oat-200 px-3 py-1 text-[12px]">
              優惠・分店 →
            </button>
          </div>
          {regions.length > 1 && (
            <Row label="地區價格（北中南價錢不一定一樣）">
              {regions.map((r) => (
                <button key={r} type="button" className={chip(cur.region === r)} onClick={() => setRegion(r)}>
                  {REGION_LABEL[r]}
                </button>
              ))}
            </Row>
          )}
          <RulesBox rules={meta?.rules} />
          {cats.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(!cat)} onClick={() => setCat("")}>
                全部
              </button>
              {cats.map((c) => (
                <button key={c} type="button" className={chip(cat === c)} onClick={() => setCat(cat === c ? "" : c)}>
                  {FLAVOR_EMOJI[c] ?? "▪️"} {c}
                </button>
              ))}
            </div>
          )}
          {shownRows.length ? <PriceList rows={shownRows} /> : <p className="text-sm text-mute">沒有符合的品項。</p>}
          <MenuFoot region={cur.region} meta={meta} />
        </section>
      )}
    </div>
  );
}

/* ───────── 主畫面 ───────── */

export default function DrinkFinder({ data, offers, day: serverDay }: { data: DrinkData; offers: Offer[]; day: string }) {
  const { w, rows, failed, nearest, hasWhere } = useNearest();
  const menus = useMenus();
  const day = useDay(serverDay);
  const dow = dowOf(day);

  const [deal, setDeal] = useState<DealFilter>("");
  const [todayOnly, setTodayOnly] = useState(true);
  const [kind, setKind] = useState<Deal["kind"] | "">("");
  const [channel, setChannel] = useState<Deal["channel"] | "">("");
  const [bdayWhen, setBdayWhen] = useState("");
  const [noMember, setNoMember] = useState(false);
  const [flavors, setFlavors] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [cap, setCap] = useState(0);
  const [radius, setRadius] = useState(3);
  const [shown, setShown] = useState(PAGE);
  const [view, setView] = useState<"list" | "menu">("list");
  const [sel, setSel] = useState("");

  // 網址 ?deal=deals|birthday（舊的 ?mode= 也接受）
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const v = u.get("deal") ?? u.get("mode");
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (v === "deals" || v === "birthday") setDeal(v);
    if (u.get("view") === "menu") setView("menu");
    if (u.get("b")) setSel(u.get("b")!);
    const f = readDrink(window.location.search, { kinds: Object.keys(KIND), channels: ["store", "delivery", "app"], whens: BDAY_WHEN.map((x) => x.key), flavors: STYLES.drinks ?? [], caps: [PRICE_MIN, PRICE_MAX], stops: STOPS });
    if (f.kind) setKind(f.kind as Deal["kind"]);
    if (f.channel) setChannel(f.channel as Deal["channel"]);
    if (f.when) setBdayWhen(f.when);
    if (f.noMember) setNoMember(true);
    if (f.today === false) setTodayOnly(false);
    if (f.flavors) setFlavors(f.flavors);
    if (f.q) setQ(f.q);
    if (f.cap) setCap(f.cap);
    if (f.radius !== undefined) setRadius(f.radius);
  }, []);
  useUrl(useCallback((search: string) => writeDrink({ kind, channel, when: bdayWhen, noMember, flavors, q, cap, radius, today: todayOnly }, search), [kind, channel, bdayWhen, noMember, flavors, q, cap, radius, todayOnly]));
  const syncUrl = (nextView: "list" | "menu", b: string) => {
    const u = new URL(window.location.href);
    if (nextView === "menu") u.searchParams.set("view", "menu");
    else u.searchParams.delete("view");
    if (nextView === "menu" && b) u.searchParams.set("b", b);
    else u.searchParams.delete("b");
    window.history.replaceState(null, "", u);
  };
  const openMenu = (k: string) => {
    setView("menu");
    setSel(k);
    syncUrl("menu", k);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const pickView = (v: "list" | "menu") => {
    setView(v);
    syncUrl(v, sel);
  };
  const pickDeal = (v: DealFilter) => {
    setDeal(v);
    setShown(PAGE);
    const u = new URL(window.location.href);
    if (v) u.searchParams.set("deal", v);
    else u.searchParams.delete("deal");
    u.searchParams.delete("mode");
    window.history.replaceState(null, "", u);
  };

  const offerBySlug = useMemo(() => new Map(offers.map((o) => [o.slug, o])), [offers]);
  const usable = (d: Deal) => (!d.from || d.from <= day) && (!d.until || d.until >= day) && (!d.days?.length || d.days.includes(dow));
  const dealsByKey = useMemo(() => {
    const m = new Map<string, Deal[]>();
    for (const d of data.deals) if (!d.until || d.until >= day) (m.get(d.key) ?? m.set(d.key, []).get(d.key)!).push(d);
    return m;
  }, [data.deals, day]);
  const priced = useMemo(() => {
    const out = new Map<string, { rows: MenuRow[]; region: Region }>();
    if (!menus) return out;
    for (const [key, list] of menus.byKey) out.set(key, pickRegion(list, regionOfCity(priceCity(nearest.get(key), w.area?.city))));
    return out;
  }, [menus, nearest, w.area]);

  const flavorCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of data.brands) for (const s of b.styles ?? []) m.set(s, (m.get(s) ?? 0) + 1);
    return m;
  }, [data.brands]);
  const flavorList = (STYLES.drinks ?? []).filter((s) => flavorCount.get(s));
  const query = q.trim();

  const regional = useMemo(() => regionalKeys(rows ?? [], new Map(data.brands.map((b) => [b.key, b.count ?? 0]))), [rows, data.brands]);
  const list = useMemo(() => {
    const want = BDAY_WHEN.find((x) => x.key === bdayWhen);
    const out: { b: Brand; deals: Deal[]; offer?: Offer; n?: ReturnType<typeof nearest.get> }[] = [];
    for (const b of data.brands) {
      const offer = b.slug ? offerBySlug.get(b.slug) : undefined;
      // 本週優惠：套用今天能用、優惠方式、通路
      const deals = (dealsByKey.get(b.key) ?? []).filter(
        (d) => (!noMember || !dealNeedsMember(d)) && (deal !== "deals" || ((!todayOnly || usable(d)) && (!kind || d.kind === kind) && (!channel || d.channel === channel || d.channel === "any"))),
      );
      if (deal === "deals" && !deals.length) continue;
      // 「不用提前加入會員」：要提前註冊的壽星優惠不算
      const bday = offer && (!noMember || !needsJoin(offer)) ? offer : undefined;
      if (deal === "birthday" && (!bday || (want && !bday.perks.some((p) => want.periods.includes(p.period))))) continue;
      if (flavors.length && !flavors.some((f) => b.styles?.includes(f))) continue;
      const rowsP = priced.get(b.key)?.rows ?? [];
      const brandHit = Boolean(query) && nameHit([b.name], query);
      if ((cap || (query && !brandHit)) && !menuHits(rowsP, query, cap, brandHit).length) continue;
      let n = nearest.get(b.key);
      if (hasWhere && rows) {
        // 附近有店但超過距離：不列。這一帶一間都查不到的：多半是還沒收錄，列在最後；
        // 確定只在別的縣市有店的品牌不列（選縣市和用定位的判斷一樣）
        const here = n && (!w.pos || n.m <= FAR) ? n : undefined;
        if (here ? w.pos && radius && here.m > radius * 1000 : regional.has(b.key) && (!w.pos || radius)) continue;
        if (!here && radius) n = undefined;
      }
      out.push({ b, deals: deals.sort((a, c) => Number(usable(c)) - Number(usable(a))), offer: bday, n });
    }
    const dist = (x: (typeof out)[number]) => (x.n ? (x.n.m >= 0 ? x.n.m : 0) : Infinity);
    return out.sort((a, c) => dist(a) - dist(c) || c.deals.length - a.deals.length || Number(Boolean(c.offer)) - Number(Boolean(a.offer)) || (c.b.count ?? 0) - (a.b.count ?? 0));
    // usable 只依賴 day、dow
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.brands, offerBySlug, dealsByKey, deal, todayOnly, kind, channel, bdayWhen, noMember, flavors, priced, cap, query, nearest, regional, hasWhere, rows, w.pos, radius, day, dow]);

  const kinds = (Object.keys(KIND) as Deal["kind"][]).filter((k) => data.deals.some((d) => d.kind === k));
  const dealTotal = [...dealsByKey.values()].reduce((n, l) => n + l.length, 0);
  /** 挑了哪些條件（給分享用；沒挑就不用分享） */
  const picked = [deal === "deals" && "🔥 本週優惠", deal === "birthday" && "🎂 壽星優惠", deal === "deals" && kind && KIND[kind].label, deal === "deals" && channel && CHANNEL_NAME[channel], deal === "birthday" && BDAY_WHEN.find((x) => x.key === bdayWhen)?.label, noMember && "不用先加入會員", ...flavors, cap > 0 && `大杯 ${cap} 元以下`, query && `「${query}」`].filter((x): x is string => Boolean(x));
  /** 回到剛打開的樣子（距離、今天能用照預設） */
  const reset = () => {
    clear();
    pickDeal("");
    setRadius(DRINK_BASE.radius);
    setTodayOnly(true);
  };
  const clear = () => {
    setKind("");
    setChannel("");
    setBdayWhen("");
    setNoMember(false);
    setFlavors([]);
    setQ("");
    setCap(0);
    setRadius(0);
    setTodayOnly(false);
  };

  return (
    <div className="min-w-0 space-y-4 overflow-x-clip">
      <WhereBar hint="設定地點，只看附近喝得到的" />

      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-oat-200/70 p-1 text-sm font-semibold">
        {(
          [
            ["list", "🔎 找店家・優惠"],
            ["menu", "📋 價目表・糖冰"],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" onClick={() => pickView(v)} className={`rounded-xl py-2 transition ${view === v ? "bg-card text-accent shadow-sm" : "text-mute"}`}>
            {label}
          </button>
        ))}
      </div>

      {view === "menu" && (
        <MenuView
          brands={data.brands}
          menus={menus}
          nearest={nearest}
          areaCity={w.area?.city}
          sel={sel}
          setSel={(k) => {
            setSel(k);
            syncUrl("menu", k);
          }}
          showBrand={(name) => {
            setQ(name);
            pickView("list");
          }}
        />
      )}

      {view === "list" && (
      <>
      {/* 搜尋放最上面：大多數人已經知道想喝哪一家 */}
      <SearchBox big value={q} onChange={setQ} label="搜尋品項或品牌" placeholder="找品項或品牌，例如：鮮奶茶、可不可" />
      <Row label="優惠">
        <button type="button" className={chip(deal === "")} onClick={() => pickDeal("")}>全部</button>
        <button type="button" className={chip(deal === "deals")} onClick={() => pickDeal("deals")}>
          🔥 本週優惠{dealTotal ? ` ${dealTotal}` : ""}
        </button>
        <button type="button" className={chip(deal === "birthday")} onClick={() => pickDeal("birthday")}>
          🎂 壽星優惠{offers.length ? ` ${offers.length}` : ""}
        </button>
      </Row>

      <button type="button" className={chip(noMember)} onClick={() => setNoMember(!noMember)}>
        🙆 不用先加入會員、不用 App
      </button>

      {deal === "deals" && (
        <div className="space-y-3 rounded-3xl border border-oat-300/70 bg-card/60 p-3">
          <Row label="什麼時候・在哪裡用">
            <button type="button" className={chip(todayOnly)} onClick={() => setTodayOnly(!todayOnly)}>
              ✅ 今天（星期{WEEK[dow]}）能用
            </button>
            {(["store", "delivery", "app"] as const).map((c) => (
              <button key={c} type="button" className={chip(channel === c)} onClick={() => setChannel(channel === c ? "" : c)}>
                {c === "store" ? "🏪 門市" : c === "delivery" ? "🛵 外送" : "📱 App"}
              </button>
            ))}
          </Row>
          {kinds.length > 1 && (
            <Row label="優惠方式">
              {kinds.map((k) => (
                <button key={k} type="button" className={chip(kind === k)} onClick={() => setKind(kind === k ? "" : k)}>
                  {KIND[k].emoji} {KIND[k].label}
                </button>
              ))}
            </Row>
          )}
        </div>
      )}
      {deal === "birthday" && (
        <div className="rounded-3xl border border-oat-300/70 bg-card/60 p-3">
          <Row label="什麼時候能用">
            {BDAY_WHEN.map((x) => (
              <button key={x.key} type="button" className={chip(bdayWhen === x.key)} onClick={() => setBdayWhen(bdayWhen === x.key ? "" : x.key)}>
                {x.label}
              </button>
            ))}
          </Row>
        </div>
      )}

      {flavorList.length > 0 && (
        <Row label="口味（可以複選）">
          {flavorList.map((f) => (
            <button key={f} type="button" onClick={() => setFlavors(flavors.includes(f) ? flavors.filter((x) => x !== f) : [...flavors, f])} className={chip(flavors.includes(f))}>
              {FLAVOR_EMOJI[f] ?? "🥤"} {f}
            </button>
          ))}
        </Row>
      )}

      <section className="space-y-1.5">
        <p className="text-xs font-semibold text-mute">一杯多少錢以內（官網菜單大杯價）</p>
        <div className="rounded-2xl border border-oat-300 bg-card px-4 py-3">
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span className="text-mute">大杯預算</span>
            <b className={cap ? "text-accent" : "text-mute"}>{cap ? `$${cap} 以下` : "不限"}</b>
          </div>
          <input
            type="range"
            min={PRICE_MIN}
            max={PRICE_MAX}
            step={5}
            value={cap || PRICE_MAX}
            onChange={(e) => {
              const v = Number(e.target.value);
              setCap(v >= PRICE_MAX ? 0 : v);
            }}
            aria-label="大杯預算上限"
            className="rng"
            style={rangeFill(((cap || PRICE_MAX) - PRICE_MIN) / (PRICE_MAX - PRICE_MIN))}
          />
          <div className="flex justify-between text-[11px] text-mute">
            <span>${PRICE_MIN}</span>
            <span>$50</span>
            <span>$75</span>
            <span>不限</span>
          </div>
        </div>
        {(cap > 0 || query) && <p className="text-[11px] text-mute">價錢和品項只比對官網有公布價目的品牌{menus ? "" : "（菜單載入中…）"}。</p>}
      </section>

      {w.pos && (
        <RadiusBar value={radius} onChange={setRadius} stops={STOPS} ticks={[1, 3, 5, 10, 0]} note={rows ? `${list.filter((x) => x.n).length} 個品牌` : undefined} />
      )}

      <section id="results" className="space-y-3 pt-1">
        <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-bold">
          {hasWhere ? "附近 " : ""}
          <span className="text-accent">{hasWhere && rows ? list.filter((x) => x.n).length : list.length}</span> 個手搖品牌
          {hasWhere && rows && list.some((x) => !x.n) ? <span className="text-xs font-normal text-mute">（另有 {list.filter((x) => !x.n).length} 個分店未收錄）</span> : null}{hasWhere && !rows ? <span className="text-xs font-normal text-mute">{failed ? "（分店資料載入失敗，先列出全部，重新整理再試）" : "（載入分店中…）"}</span> : ""}
        </h2>
        {picked.length > 0 && <button type="button" onClick={reset} className="shrink-0 text-xs text-mute underline">清除條件</button>}
        </div>
        {!data.brands.length && <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">手搖品牌與優惠整理中：每天更新好幾次，第一批大約一天內出現。</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
          {list.slice(0, shown).map(({ b, deals, offer, n }, i, arr) => {
            const perk = offer?.perks[0];
            const firstUnknown = hasWhere && !!rows && !n && (i === 0 || Boolean(arr[i - 1].n));
            return (
              <Fragment key={b.key}>
              {firstUnknown && (
                <p className="col-span-full pt-2 text-xs font-semibold text-mute">📍 以下品牌附近的分店還沒收錄（附近可能也有，點開可在地圖找）</p>
              )}
              <details className="expand reveal group w-full min-w-0 overflow-hidden rounded-3xl border border-oat-300/70 bg-card transition open:border-accent/40 open:shadow-md hover:border-accent/40">
                <summary className="min-w-0 space-y-2 p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-2xl">{FLAVOR_EMOJI[b.styles?.[0] ?? ""] ?? "🧋"}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {b.name}
                        {n && n.m >= 0 && <span className="ml-1.5 text-sm text-accent">{fmtDist(n.m)}</span>}
                      </p>
                      <p className="truncate text-[11px] text-mute">
                        {[n ? n.name : hasWhere ? "位置未收錄" : b.count ? `約 ${b.count} 間分店` : "", b.styles?.join("、")].filter(Boolean).join("・")}
                      </p>
                    </div>
                    <span className="chev mt-1 text-mute transition">▾</span>
                  </div>
                  {deals[0] && deal !== "birthday" && (
                    <p className="max-w-full truncate rounded-2xl bg-accent-50 px-3 py-1.5 text-sm">
                      {KIND[deals[0].kind].emoji} {deals[0].text}
                      {deals.length > 1 && <span className="text-xs text-mute">（共 {deals.length} 則）</span>}
                    </p>
                  )}
                  {offer && perk && deal !== "deals" && (
                    <p className="max-w-full truncate rounded-2xl bg-leaf/10 px-3 py-1.5 text-sm">
                      🎂 {periodLabel(perk)}・{perk.text}
                      {earlySteps(offer).length ? <span className="text-xs text-warn">・⏰ 要先準備</span> : null}
                    </p>
                  )}
                  {priceHighlights(priced.get(b.key), query, cap, nameHit([b.name], query)).length > 0 && (
                    <p className="max-w-full truncate text-[12px]">
                      💲{" "}
                      {priceHighlights(priced.get(b.key), query, cap, nameHit([b.name], query)).map((r) => (
                        <span key={r[2]} className="mr-2">
                          {r[2]} <b className="text-accent">{fmtPrice(r)}</b>
                        </span>
                      ))}
                    </p>
                  )}
                </summary>

                <div className="min-w-0 space-y-3 break-words border-t border-oat-300/60 px-4 pb-4 pt-3 [overflow-wrap:anywhere]">
                  {deals.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-mute">🔥 本週優惠</p>
                      <ul className="space-y-1.5">
                        {deals.map((d) => (
                          <DealLine key={d.id} d={d} day={day} dow={dow} />
                        ))}
                      </ul>
                    </div>
                  )}
                  {offer && (
                    <div className="space-y-1.5 rounded-2xl bg-leaf/10 p-3 text-sm">
                      <p className="text-xs font-semibold text-leaf">🎂 壽星優惠</p>
                      <ul className="space-y-1">
                        {offer.perks.map((p) => (
                          <li key={p.text}>
                            <b>{periodLabel(p)}</b>・{p.text}
                          </li>
                        ))}
                      </ul>
                      {showConditions(offer.conditions).length > 0 && <p className="text-xs text-mute">條件：{showConditions(offer.conditions).join("、")}</p>}
                      <p className="text-xs">
                        {earlySteps(offer).length
                          ? `⏰ 要先準備：${earlySteps(offer)
                              .map((a) => `${a.what}（${ADV(a)}）`)
                              .join("、")}`
                          : needsJoin(offer)
                            ? "📱 要是會員（不用提前）"
                            : "🙆 沒寫要先加入會員"}
                        {(offer.advance ?? []).some((a) => a.kind === "daysBefore") ? `・訂位：${(offer.advance ?? []).filter((a) => a.kind === "daysBefore").map(ADV).join("、")}` : ""}
                      </p>
                      <p className="text-[11px] text-mute">
                        來源：
                        {offer.sources.slice(0, 2).map((src, i) => (
                          <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer" className="underline">
                            {i ? "、" : ""}
                            {(src.site ?? new URL(src.url).hostname).replace(/^www\./, "")}
                          </a>
                        ))}
                        {offer.verifiedAt ? `・官網查證 ${offer.verifiedAt}` : ""}
                      </p>
                    </div>
                  )}
                  <PriceTable p={priced.get(b.key)} meta={menus?.meta[b.key]} onOpen={() => openMenu(b.key)} />
                  <NearBranches rows={rows} brandKey={b.key} name={b.name} />
                </div>
              </details>
              </Fragment>
            );
          })}
        </div>
        {list.length > shown && (
          <button type="button" onClick={() => setShown(shown + PAGE)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">
            再看 {Math.min(PAGE, list.length - shown)} 個
          </button>
        )}
        {data.brands.length > 0 && !list.length && (
          <div className="space-y-2 py-6 text-center text-sm text-mute">
            <p>沒有符合的手搖品牌。</p>
            <TypoHint names={query && !data.brands.some((b) => nameHit([b.name], query)) ? similarNames(data.brands, query) : []} onPick={setQ} />
            <button type="button" onClick={clear} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">
              清除條件
            </button>
          </div>
        )}
        {list.length > 0 && picked.length > 0 && (
          <ShareList
            birthday={deal === "birthday"}
            labels={["🧋 手搖", ...picked]}
            emoji="🧋"
            {...(!hasWhere && { total: list.length })}
            top={list.slice(0, 4).map((x) => ({ icon: "🧋", name: x.b.name, text: x.deals[0]?.text ?? x.offer?.perks[0]?.text ?? (x.b.styles?.join("、") || "手搖飲") }))}
            path={`/drinks?${writeDrink({ kind, channel, when: bdayWhen, noMember, flavors, q, cap, radius: DRINK_BASE.radius, today: todayOnly }, deal ? `deal=${deal}` : "")}`}
          />
        )}
      </section>
      </>
      )}

      <a
        href={w.pos ? `https://www.google.com/maps/search/${encodeURIComponent("手搖飲")}/@${w.pos.lat},${w.pos.lon},16z` : `https://www.google.com/maps/search/${encodeURIComponent("手搖飲")}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-3xl border border-dashed border-oat-300 p-4 text-sm transition hover:border-accent"
      >
        <span className="text-2xl">🗺️</span>
        <span className="flex-1">
          <b>附近其他飲料店</b>
          <span className="block text-xs text-mute">個人小店不一定有收錄，在 Google 地圖看{w.pos ? "你附近" : ""}所有手搖飲</span>
        </span>
        <span className="text-mute">↗</span>
      </a>
      <p className="text-[11px] text-mute">優惠整理自媒體報導與品牌官網，常提早結束或部分門市不參加；口味依品牌主要賣的飲品整理；分店位置：品牌官網與 © OpenStreetMap 貢獻者。出發前請以店家公告為準。</p>
    </div>
  );
}
