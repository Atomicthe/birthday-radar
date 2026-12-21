"use client";

import { useEffect, useMemo, useState } from "react";
import type { DrinkData } from "@/lib/data";
import { distance } from "@/lib/geo";
import { pickRegion, priceOf, REGION_LABEL, regionOfCity, type MenuRow, type Region } from "@/lib/menu";
import { periodLabel, STYLES, type Offer, type Period } from "@/lib/offers";
import { useWhere } from "@/lib/prefs";
import { fmtDist } from "@/lib/where";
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
};
const KIND: Record<Deal["kind"], { label: string; emoji: string }> = {
  bogo: { label: "買一送一", emoji: "2️⃣" },
  second: { label: "第二杯優惠", emoji: "🥤" },
  off: { label: "折扣・特價", emoji: "💸" },
  free: { label: "免費", emoji: "🆓" },
  points: { label: "集點・加購", emoji: "🎟️" },
  other: { label: "其他", emoji: "✨" },
};
const CHANNEL: Record<Deal["channel"], string> = { store: "限門市", delivery: "限外送平台", app: "限 App／會員", any: "" };
const BDAY_WHEN: { key: string; label: string; periods: Period[] }[] = [
  { key: "day", label: "只限生日當天", periods: ["day"] },
  { key: "window", label: "生日前後幾天", periods: ["window", "week"] },
  { key: "month", label: "整個生日月", periods: ["month"] },
];
const RADII = [1, 3, 5, 10, 0];
/** 本週優惠要不要會員／App：限 App 通路，或條件寫到會員、註冊、綁定 */
const MEMBER = /會員|註冊|加入|綁定|App|APP|app|集點卡|LINE/;
const needsMember = (d: Deal) => d.channel === "app" || MEMBER.test(d.conditions ?? "") || MEMBER.test(d.text);
/** 壽星優惠要「提前」做的事（訂位幾天前不算） */
const earlySteps = (o: Offer) => (o.advance ?? []).filter((a) => a.kind !== "daysBefore");
const ADV = (a: NonNullable<Offer["advance"]>[number]) => (a.kind === "beforeMonth" ? "生日月開始前" : a.kind === "prevMonthDay" ? `生日前一個月 ${a.day} 日前` : `${a.days} 天前`);
// 預算拉桿：$25～$100，拉到最右邊＝不限
const PRICE_MIN = 25;
const PRICE_MAX = 100;
const WEEK = "日一二三四五六";
const PAGE = 40;

const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-white" : "border-oat-300 bg-card hover:bg-oat-200"}`;
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
function taipeiToday() {
  const d = new Date(Date.now() + 8 * 3600_000);
  return { day: d.toISOString().slice(0, 10), dow: d.getUTCDay() };
}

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
let menusPromise: Promise<{ rows: MenuRow[]; meta: Record<string, { page?: string; at?: string }> }> | null = null;
function loadMenus() {
  menusPromise ??= fetch("/api/drink-menus")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("菜單載入失敗"))))
    .catch((e) => {
      menusPromise = null;
      throw e;
    });
  return menusPromise;
}

/** 每個品牌離你最近的分店（有定位用距離；只選縣市就看那個縣市有沒有） */
function useNearest() {
  const w = useWhere();
  const [rows, setRows] = useState<DrinkRow[] | null>(null);
  useEffect(() => {
    loadDrinkRows().then(setRows).catch(() => setRows([]));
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
  return { w, rows, nearest, hasWhere: Boolean(w.pos || w.area) };
}

function useMenus() {
  const [data, setData] = useState<{ byKey: Map<string, MenuRow[]>; meta: Record<string, { page?: string; at?: string }> } | null>(null);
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
function priceHighlights(p: { rows: MenuRow[] } | undefined, query: string, cap: number) {
  if (!p?.rows.length) return [];
  return query || cap ? p.rows.filter((r) => (!query || r[2].includes(query)) && (!cap || priceOf(r) <= cap)).slice(0, 3) : [...p.rows].sort((a, b) => priceOf(a) - priceOf(b)).slice(0, 3);
}
/** 展開後的完整價目（標明是哪一區的價錢） */
function PriceTable({ p, meta }: { p?: { rows: MenuRow[]; region: Region }; meta?: { page?: string; at?: string } }) {
  if (!p?.rows.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-mute">💲 價目（{p.rows.length} 項）</p>
      <ul className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-2xl bg-oat-200/50 p-2.5 text-[12px]">
        {p.rows.map((r) => (
          <li key={r[2]} className="contents">
            <span className="truncate">
              {r[2]}
              {r[6] ? " ♨️" : ""}
            </span>
            <span className="text-right tabular-nums">{fmtPrice(r)}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-mute">
        {REGION_LABEL[p.region]}價目・官網菜單{meta?.at ? ` ${md(meta.at)} 更新` : ""}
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
    </div>
  );
}

function DealLine({ d, day, dow }: { d: Deal; day: string; dow: number }) {
  const ok = (!d.from || d.from <= day) && (!d.until || d.until >= day) && (!d.days?.length || d.days.includes(dow));
  return (
    <li className={`min-w-0 break-words rounded-2xl px-3 py-2 [overflow-wrap:anywhere] ${ok ? "bg-accent-50" : "bg-oat-200/60 opacity-80"}`}>
      <p className="text-sm">
        {KIND[d.kind].emoji} <b>{d.text}</b>
      </p>
      <p className="text-[11px] text-mute">
        {d.from && d.from > day ? `${md(d.from)} 開始` : ok ? "今天能用" : "今天不適用"}
        {d.until ? `・到 ${md(d.until)}` : ""}
        {d.days?.length ? `・限星期${d.days.map((x) => WEEK[x]).join("、")}` : ""}
        {needsMember(d) ? "・📱 要會員／App" : ""}
        {CHANNEL[d.channel] && d.channel !== "app" ? `・${CHANNEL[d.channel]}` : ""}
        {d.conditions ? `・${d.conditions}` : ""}・
        <a href={d.src.url} target="_blank" rel="noopener noreferrer" className="underline">
          {d.src.site.replace(/^www\./, "")}
        </a>
      </p>
    </li>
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

/* ───────── 主畫面 ───────── */

export default function DrinkFinder({ data, offers }: { data: DrinkData; offers: Offer[] }) {
  const { w, rows, nearest, hasWhere } = useNearest();
  const menus = useMenus();
  const [{ day, dow }] = useState(taipeiToday);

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

  // 網址 ?deal=deals|birthday（舊的 ?mode= 也接受）
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const v = u.get("deal") ?? u.get("mode");
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (v === "deals" || v === "birthday") setDeal(v);
  }, []);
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
    for (const [key, list] of menus.byKey) out.set(key, pickRegion(list, regionOfCity(nearest.get(key)?.city ?? w.area?.city ?? "")));
    return out;
  }, [menus, nearest, w.area]);

  const flavorCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of data.brands) for (const s of b.styles ?? []) m.set(s, (m.get(s) ?? 0) + 1);
    return m;
  }, [data.brands]);
  const flavorList = (STYLES.drinks ?? []).filter((s) => flavorCount.get(s));
  const query = q.trim();

  const list = useMemo(() => {
    const want = BDAY_WHEN.find((x) => x.key === bdayWhen);
    const out: { b: Brand; deals: Deal[]; offer?: Offer; n?: ReturnType<typeof nearest.get> }[] = [];
    for (const b of data.brands) {
      const offer = b.slug ? offerBySlug.get(b.slug) : undefined;
      // 本週優惠：套用今天能用、優惠方式、通路
      const deals = (dealsByKey.get(b.key) ?? []).filter(
        (d) => (!noMember || !needsMember(d)) && (deal !== "deals" || ((!todayOnly || usable(d)) && (!kind || d.kind === kind) && (!channel || d.channel === channel || d.channel === "any"))),
      );
      if (deal === "deals" && !deals.length) continue;
      // 「不用提前加入會員」：要提前註冊的壽星優惠不算
      const bday = offer && (!noMember || !earlySteps(offer).length) ? offer : undefined;
      if (deal === "birthday" && (!bday || (want && !bday.perks.some((p) => want.periods.includes(p.period))))) continue;
      if (flavors.length && !flavors.some((f) => b.styles?.includes(f))) continue;
      const rowsP = priced.get(b.key)?.rows ?? [];
      if (cap && !rowsP.some((r) => priceOf(r) <= cap)) continue;
      if (query && !rowsP.some((r) => r[2].includes(query)) && !b.name.includes(query)) continue;
      const n = nearest.get(b.key);
      if (hasWhere && rows) {
        // 有地點：只列附近的；但篩「優惠」時，位置還沒收錄的品牌也列在最後（不漏掉優惠）
        if (n && w.pos && radius && n.m > radius * 1000) continue;
        if (!n && !deal) continue;
      }
      out.push({ b, deals: deals.sort((a, c) => Number(usable(c)) - Number(usable(a))), offer: bday, n });
    }
    const dist = (x: (typeof out)[number]) => (x.n ? (x.n.m >= 0 ? x.n.m : 0) : Infinity);
    return out.sort((a, c) => dist(a) - dist(c) || c.deals.length - a.deals.length || Number(Boolean(c.offer)) - Number(Boolean(a.offer)) || (c.b.count ?? 0) - (a.b.count ?? 0));
    // usable 只依賴 day、dow
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.brands, offerBySlug, dealsByKey, deal, todayOnly, kind, channel, bdayWhen, noMember, flavors, priced, cap, query, nearest, hasWhere, rows, w.pos, radius, day, dow]);

  const kinds = (Object.keys(KIND) as Deal["kind"][]).filter((k) => data.deals.some((d) => d.kind === k));
  const dealTotal = [...dealsByKey.values()].reduce((n, l) => n + l.length, 0);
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
        <p className="text-xs font-semibold text-mute">想喝哪一杯・預算（官網菜單大杯價）</p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋品項或品牌，例如 鮮奶茶、冬瓜、可不可" className="w-full min-w-0 rounded-2xl border border-oat-300 bg-card px-4 py-2.5 text-base sm:text-sm" />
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
            className="h-2 w-full cursor-pointer accent-[var(--c-accent)]"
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
        <Row label="距離">
          {RADII.map((r) => (
            <button key={r} type="button" className={chip(radius === r)} onClick={() => setRadius(r)}>
              {r ? `${r} 公里` : "不限"}
            </button>
          ))}
        </Row>
      )}

      <section id="results" className="space-y-3 pt-1">
        <h2 className="font-bold">
          {hasWhere ? "附近 " : ""}
          <span className="text-accent">{list.length}</span> 個手搖品牌{hasWhere && !rows ? "（載入分店中…）" : ""}
        </h2>
        {!data.brands.length && <p className="rounded-2xl bg-oat-200/60 p-4 text-sm text-mute">手搖品牌與優惠整理中：agent 每小時更新，第一批大約一天內出現。</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
          {list.slice(0, shown).map(({ b, deals, offer, n }) => {
            const perk = offer?.perks[0];
            return (
              <details key={b.key} className="expand reveal group w-full min-w-0 overflow-hidden rounded-3xl border border-oat-300/70 bg-card transition open:border-accent/40 open:shadow-md hover:border-accent/40">
                <summary className="min-w-0 space-y-2 p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-50 text-2xl">{FLAVOR_EMOJI[b.styles?.[0] ?? ""] ?? "🧋"}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {b.name}
                        {n && n.m >= 0 && <span className="ml-1.5 text-sm text-accent">{fmtDist(n.m)}</span>}
                      </p>
                      <p className="truncate text-[11px] text-mute">
                        {n ? n.name : hasWhere ? "位置未收錄" : b.count ? `約 ${b.count} 間分店` : ""}
                        {b.styles?.length ? `・${b.styles.join("、")}` : ""}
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
                  {priceHighlights(priced.get(b.key), query, cap).length > 0 && (
                    <p className="max-w-full truncate text-[12px]">
                      💲{" "}
                      {priceHighlights(priced.get(b.key), query, cap).map((r) => (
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
                      {offer.conditions.length > 0 && <p className="text-xs text-mute">條件：{offer.conditions.join("、")}</p>}
                      <p className="text-xs">
                        {earlySteps(offer).length
                          ? `⏰ 要先準備：${earlySteps(offer)
                              .map((a) => `${a.what}（${ADV(a)}）`)
                              .join("、")}`
                          : offer.conditions.some((c) => MEMBER.test(c))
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
                  <PriceTable p={priced.get(b.key)} meta={menus?.meta[b.key]} />
                  <NearBranches rows={rows} brandKey={b.key} name={b.name} />
                </div>
              </details>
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
            <button type="button" onClick={clear} className="rounded-full bg-accent px-4 py-2 font-medium text-white">
              清除條件
            </button>
          </div>
        )}
      </section>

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
