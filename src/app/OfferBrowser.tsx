"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_GROUPS, GIFTS, STYLES, TAGS, giftKinds, type Category, type GiftKind, type Offer, type Tag } from "@/lib/offers";
import { EMPTY, filterOffers, hasRoomData, roomUnknown, SORT_LABEL, type F, type Sort, type When } from "@/lib/filter";
import { useMembers } from "@/lib/mine";
import { useCtx } from "@/lib/use-ctx";
import { fmtDist } from "@/lib/where";
import OfferCard from "./OfferCard";
import WhereBar, { Sheet } from "./WhereSheet";
import Wizard from "./Wizard";

type Props = {
  offers: Offer[];
  party?: boolean;
  initial?: Partial<F>;
  /** 固定類別（類別頁），不顯示類別選項 */
  lockCat?: boolean;
  /** 首頁：類別用大圖示格子、其他條件收在「更多條件」裡 */
  home?: boolean;
};

const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent text-white" : "border-oat-300 bg-card text-ink hover:bg-oat-200"}`;
const RADII = [1, 3, 5, 10, 20, 50, 0];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-mute">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** 首頁把較少用的條件收起來；其他頁照常全部展開 */
function MoreBox({ home, open, children }: { home: boolean; open: boolean; children: React.ReactNode }) {
  if (!home) return <>{children}</>;
  return (
    <details open={open || undefined} className="group space-y-4">
      <summary className="cursor-pointer list-none text-sm font-medium text-accent">
        <span className="group-open:hidden">＋ 更多條件（優惠種類、送什麼、期間、葷素）</span>
        <span className="hidden group-open:inline">－ 收起條件</span>
      </summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}

/** 網址參數（?cat=hotpot&diet=veg&tag=gift&gift=cake&q=…）帶入初始條件 */
function fromUrl(): Partial<F> {
  if (typeof window === "undefined") return {};
  const u = new URLSearchParams(window.location.search);
  const out: Partial<F> = {};
  const cat = u.get("cat");
  if (cat && cat in CATEGORIES) out.cat = cat as Category;
  const tag = u.get("tag");
  if (tag && tag in TAGS) out.tag = tag as Tag;
  const gift = u.get("gift");
  if (gift && gift in GIFTS) out.gift = gift as GiftKind;
  const diet = u.get("diet");
  if (diet === "veg" || diet === "meat") out.diet = diet;
  if (u.get("zero") === "1") out.zero = true;
  const sort = u.get("sort");
  if (sort === "free" || sort === "new") out.sort = sort;
  if (u.get("q")) out.q = u.get("q")!;
  return out;
}

export default function OfferBrowser({ offers, party = false, initial = {}, lockCat = false, home = false }: Props) {
  const base = useMemo<F>(() => ({ ...EMPTY, ...(party && { people: 6 }), ...initial }), [party, initial]);
  const [f, setF] = useState<F>(base);
  const set = (p: Partial<F>) => setF((x) => ({ ...x, ...p }));
  const { ctx: ctx0, where, loading } = useCtx(offers, party);
  const [members] = useMembers();
  const ctx = useMemo(() => ({ ...ctx0, members }), [ctx0, members]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const u = fromUrl();
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.keys(u).length) setF((x) => ({ ...x, ...u }));
  }, []);

  const list = useMemo(() => filterOffers(offers, f, ctx), [offers, f, ctx]);
  const roomData = useMemo(() => hasRoomData(offers), [offers]);
  const maybeRoom = useMemo(() => (f.room === "need" ? roomUnknown(offers, f, ctx) : []), [offers, f, ctx]);
  const cats = useMemo(() => [...new Set(offers.map((o) => o.category))], [offers]);
  const styles = useMemo(() => {
    if (!f.cat) return [];
    const have = new Set(offers.filter((o) => o.category === f.cat).flatMap((o) => o.styles ?? []));
    return (STYLES[f.cat] ?? []).filter((s) => have.has(s));
  }, [offers, f.cat]);
  // 每個類別在「目前其他條件（地點距離、免費吃、葷素…）」下有幾家符合；0 家的類別藏起來
  const catCount = useMemo(() => {
    const m = new Map<Category, number>();
    for (const o of filterOffers(offers, { ...f, cat: "", style: "" }, ctx)) m.set(o.category, (m.get(o.category) ?? 0) + 1);
    return m;
  }, [offers, f, ctx]);
  const scrollToResults = () => setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
  // 首頁類別格子：0 家的藏起來（選中的除外）；手機只先放最多的 7 類
  const [catSheet, setCatSheet] = useState(false);
  const homeCats = (Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[]).flatMap((g) =>
    cats.filter((c) => CATEGORIES[c].group === g && (catCount.get(c) || f.cat === c)),
  );
  // 手機的 7 類用「全部優惠的家數」挑（不是目前條件下的），換條件時格子不會跳來跳去；數字照樣即時更新
  const totalCount = useMemo(() => {
    const m = new Map<Category, number>();
    for (const o of offers) m.set(o.category, (m.get(o.category) ?? 0) + 1);
    return m;
  }, [offers]);
  const topCats = new Set([...homeCats].sort((a, b) => (totalCount.get(b) ?? 0) - (totalCount.get(a) ?? 0)).slice(0, 7));
  if (f.cat) topCats.add(f.cat as Category);
  const catTile = (c: Category, mobileHidden: boolean, inSheet = false) => (
    // 是連結（搜尋引擎與沒有 JavaScript 時可以進類別頁），點了在這頁直接篩選
    <Link
      key={c}
      href={`/category/${c}`}
      onClick={(e) => {
        e.preventDefault();
        set({ cat: f.cat === c ? "" : c, style: "" });
        setCatSheet(false);
        if (f.cat !== c) scrollToResults();
      }}
      aria-pressed={f.cat === c}
      className={`tilt flex-col items-center gap-1 rounded-2xl border px-1 py-3 text-center text-[13px] transition hover:-translate-y-0.5 ${mobileHidden && !inSheet ? "hidden sm:flex" : "flex"} ${f.cat === c ? "border-accent bg-accent-50" : "border-oat-300/70 bg-card hover:border-accent"}`}
    >
      <span className="tilt-emoji text-2xl">{CATEGORIES[c].emoji}</span>
      <span className="font-medium leading-tight">{CATEGORIES[c].label}</span>
      <span className="text-[11px] text-mute">{catCount.get(c) ?? 0} 家</span>
    </Link>
  );
  // 首頁：「更多條件」裡有選東西時自動展開
  const moreActive = Boolean(f.tag || f.gift || f.when || f.diet || f.noAdvance || f.noTier);
  const giftCount = useMemo(() => {
    const m = new Map<GiftKind, number>();
    for (const o of offers) for (const g of giftKinds(o)) m.set(g, (m.get(g) ?? 0) + 1);
    return m;
  }, [offers]);

  const near = (o: Offer) => {
    const m = ctx.dist.get(o.slug);
    if (ctx.hasPos && m != null) return `最近 ${fmtDist(m)}`;
    const a = ctx.area.get(o.slug);
    if (a) return a.confirmed ? `${where.area?.district ?? where.area?.city ?? ""} ${a.n} 間` : `${where.area?.city.slice(0, 2)}有店・位置未確認`;
    return undefined;
  };

  const shown = showAll ? list : list.slice(0, 30);
  const next = RADII[RADII.indexOf(f.radius) + 1];

  // 地點與距離：一般頁面放最上面；首頁放在類別格子後面（先逛分類，想看附近再設定）
  const whereBlock = (
    <>
      <WhereBar {...(home && { hint: "設定地點（可略過），附近的優惠由近到遠排" })} />
      {where.pos && (
        <Row label="距離">
          {RADII.map((r) => (
            <button key={r} type="button" className={chip(f.radius === r)} onClick={() => set({ radius: r })}>
              {r ? `${r} 公里內` : "不限距離"}
            </button>
          ))}
        </Row>
      )}
    </>
  );

  return (
    <div className="space-y-4">
      {!home && whereBlock}
      {home && (
        <section aria-label="依類別找" className="space-y-2">
          {/* 手機：最熱門的 7 類＋「全部類別」（打開下方面板，不用左右滑）；電腦：全部列出 */}
          <div data-tour="cats" className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {homeCats.map((c) => catTile(c, !topCats.has(c)))}
            <button
              type="button"
              onClick={() => setCatSheet(true)}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-oat-300 bg-card px-1 py-3 text-center text-[13px] transition hover:border-accent sm:hidden"
            >
              <span className="text-2xl">🗂️</span>
              <span className="font-medium leading-tight">全部類別</span>
              <span className="text-[11px] text-mute">{homeCats.length} 類</span>
            </button>
          </div>
          <Sheet open={catSheet} onClose={() => setCatSheet(false)} title="全部類別">
            <div className="space-y-4">
              {(Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[])
                .filter((g) => homeCats.some((c) => CATEGORIES[c].group === g))
                .map((g) => (
                  <div key={g} className="space-y-2">
                    <p className="text-xs font-semibold text-mute">{CATEGORY_GROUPS[g]}</p>
                    <div className="grid grid-cols-4 gap-2">{homeCats.filter((c) => CATEGORIES[c].group === g).map((c) => catTile(c, false, true))}</div>
                  </div>
                ))}
              {f.cat && (
                <button type="button" onClick={() => { set({ cat: "", style: "" }); setCatSheet(false); }} className="w-full rounded-2xl border border-oat-300 py-2.5 text-sm text-mute">
                  不限類別
                </button>
              )}
            </div>
          </Sheet>
        </section>
      )}

      {home && <div data-tour="where" className="space-y-4">{whereBlock}</div>}

      <div className="space-y-4 rounded-3xl border border-oat-300/70 bg-card p-4">
        <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="搜尋品牌，例如：原燒、饗食天堂" className="w-full rounded-xl border border-oat-300 bg-card px-3 py-2 text-sm outline-none focus:border-accent" />

        {party && (
          <>
            <Row label="這次有壽星嗎？">
              <button type="button" className={chip(f.hasBirthday)} onClick={() => set({ hasBirthday: true })}>🎂 有壽星</button>
              <button type="button" className={chip(!f.hasBirthday)} onClick={() => set({ hasBirthday: false })}>沒有壽星</button>
            </Row>
            <div className="grid gap-3 rounded-2xl bg-accent-50/60 p-3 sm:grid-cols-3">
              <div className="text-sm">
                <span className="mb-1 block text-xs text-mute">幾個人</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => set({ people: Math.max(1, f.people - 1) })} className="h-8 w-8 rounded-full bg-card">－</button>
                  <span className="w-10 text-center text-lg font-bold">{f.people}</span>
                  <button type="button" onClick={() => set({ people: Math.min(40, f.people + 1) })} className="h-8 w-8 rounded-full bg-card">＋</button>
                </div>
              </div>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-mute">{f.hasBirthday ? "壽星優惠低消不超過" : "低消不超過"}</span>
                <select value={f.budget} onChange={(e) => set({ budget: Number(e.target.value) })} className="w-full rounded-lg border border-oat-300 bg-card px-2 py-1.5">
                  <option value={0}>不限</option>
                  <option value={500}>$500</option>
                  <option value={1000}>$1,000</option>
                  <option value={2000}>$2,000</option>
                  <option value={3000}>$3,000</option>
                </select>
              </label>
              {roomData && (
                <div className="text-sm">
                  <span className="mb-1 block text-xs text-mute">包廂</span>
                  <div className="flex gap-2">
                    <button type="button" className={chip(f.room === "any")} onClick={() => set({ room: "any" })}>不需要</button>
                    <button type="button" className={chip(f.room === "need")} onClick={() => set({ room: "need" })}>要包廂</button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {!lockCat && !home && (
          <Row label="類別">
            <button type="button" className={chip(!f.cat)} onClick={() => set({ cat: "", style: "" })}>全部類別</button>
            {(Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[]).flatMap((g) =>
              cats
                .filter((c) => CATEGORIES[c].group === g)
                .map((c) => (
                  <button type="button" key={c} className={chip(f.cat === c)} onClick={() => set({ cat: f.cat === c ? "" : c, style: "" })}>
                    {CATEGORIES[c].emoji} {CATEGORIES[c].label}
                  </button>
                )),
            )}
          </Row>
        )}
        {styles.length > 0 && (
          <Row label={`${CATEGORIES[f.cat as Category].label}類型`}>
            {styles.map((s) => (
              <button key={s} type="button" className={chip(f.style === s)} onClick={() => set({ style: f.style === s ? "" : s })}>{s}</button>
            ))}
          </Row>
        )}

        {home && (
          <div data-tour="quick" className="flex flex-wrap gap-2">
            {/* 首頁常用的快速條件，其餘收在「更多條件」 */}
            <button type="button" className={chip(f.tag === "free-meal")} onClick={() => set({ tag: f.tag === "free-meal" ? "" : "free-meal" })}>{TAGS["free-meal"].emoji} 壽星免費吃</button>
            <button type="button" className={chip(f.when === "day")} onClick={() => set({ when: f.when === "day" ? "" : "day" })}>📅 生日當天</button>
            <button type="button" className={chip(f.zero)} onClick={() => set({ zero: !f.zero })}>🙌 零門檻</button>
            <button type="button" className={chip(f.noAdvance)} onClick={() => set({ noAdvance: !f.noAdvance })}>不用先加入會員</button>
            {members.size > 0 && <button type="button" className={chip(f.mine)} onClick={() => set({ mine: !f.mine })}>🪪 我的會員能用</button>}
            <button type="button" className={chip(f.diet === "veg")} onClick={() => set({ diet: f.diet === "veg" ? "" : "veg" })}>🥬 素食可</button>
          </div>
        )}
        <MoreBox home={home} open={moreActive}>
        {!(party && !f.hasBirthday) && (
          <>
            <Row label="優惠種類">
              {(Object.keys(TAGS) as Tag[]).map((t) => (
                <button type="button" key={t} className={chip(f.tag === t)} onClick={() => set({ tag: f.tag === t ? "" : t })}>
                  {TAGS[t].emoji} {TAGS[t].label}
                </button>
              ))}
            </Row>
            <Row label="送什麼">
              {(Object.keys(GIFTS) as GiftKind[])
                .filter((g) => giftCount.get(g))
                .map((g) => (
                  <button type="button" key={g} className={chip(f.gift === g)} onClick={() => set({ gift: f.gift === g ? "" : g })}>
                    {GIFTS[g].emoji} {GIFTS[g].label} <span className="opacity-60">{giftCount.get(g)}</span>
                  </button>
                ))}
            </Row>
            <Row label="優惠期間">
              {(
                [
                  ["", "不限"],
                  ["day", "只限生日當天"],
                  ["near", "生日前後幾天"],
                  // 「整個生日月」拿掉：八成優惠都是整個生日月能用，跟「不限」幾乎一樣
                ] as [When, string][]
              ).map(([k, label]) => (
                <button key={k} type="button" className={chip(f.when === k)} onClick={() => set({ when: k })}>{label}</button>
              ))}
            </Row>
          </>
        )}
        <Row label="其他">
          <button type="button" className={chip(f.diet === "meat")} onClick={() => set({ diet: f.diet === "meat" ? "" : "meat" })}>🍖 葷食</button>
          <button type="button" className={chip(f.diet === "veg")} onClick={() => set({ diet: f.diet === "veg" ? "" : "veg" })}>🥬 素食可</button>
          <button type="button" className={chip(f.noAdvance)} onClick={() => set({ noAdvance: !f.noAdvance })}>不用先加入會員</button>
          {!home && <button type="button" className={chip(f.zero)} onClick={() => set({ zero: !f.zero })}>🙌 零門檻</button>}
          <button type="button" className={chip(f.noTier)} onClick={() => set({ noTier: !f.noTier })}>🏅 不要等級門檻</button>
          {!home && members.size > 0 && <button type="button" className={chip(f.mine)} onClick={() => set({ mine: !f.mine })}>🪪 我的會員能用</button>}
        </Row>
        </MoreBox>
        {f.zero && <p className="text-xs text-mute">「零門檻」＝條件裡沒有要消費、沒有要先加會員或下載 App、也不用預約，帶證件去就能拿。條件沒寫清楚的不算在內；出門前仍請看一下店家規定。</p>}
        {f.mine && <p className="text-xs text-mute">「我的會員能用」＝不用加會員的優惠，加上你在「我的生日 → 我的會員」標記過的品牌。</p>}
        {f.diet === "veg" && <p className="text-xs text-mute">「素食可」包含純素／蔬食品牌，以及官網或報導寫到有素食餐點的店；素食種類請向店家確認。</p>}
      </div>

      <div id="results" className="flex scroll-mt-20 items-center justify-between">
        <p className="text-sm text-mute">
          {loading ? "載入分店位置中…" : <>共 <b className="text-ink">{list.length}</b> 個品牌</>}
        </p>
        {!(party && !f.hasBirthday) && (
          <label className="ml-auto mr-3 flex items-center gap-1 text-xs text-mute">
            排序
            <select value={f.sort} onChange={(e) => set({ sort: e.target.value as Sort })} className="rounded-lg border border-oat-300 bg-card px-1.5 py-1 text-xs text-ink">
              {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
                <option key={k} value={k}>{k === "" && ctx.hasPos ? "由近到遠" : SORT_LABEL[k]}</option>
              ))}
            </select>
          </label>
        )}
        {JSON.stringify(f) !== JSON.stringify(base) && (
          <button type="button" onClick={() => setF(base)} className="text-xs text-mute underline">清除條件</button>
        )}
      </div>
      <div data-tour="results" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((o) => (
          <OfferCard key={o.slug} o={o} near={near(o)} noBirthday={party && !f.hasBirthday} />
        ))}
      </div>
      {list.length > shown.length && (
        <button type="button" onClick={() => setShowAll(true)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {list.length} 個</button>
      )}
      {!list.length && !loading && (
        <div className="space-y-2 py-8 text-center text-sm text-mute">
          <p>沒有符合的優惠。</p>
          {ctx.hasPos && f.radius > 0 && next !== undefined && (
            <button type="button" onClick={() => set({ radius: next })} className="rounded-full bg-accent px-4 py-2 font-medium text-white">{next ? `放大到 ${next} 公里` : "不限距離"}</button>
          )}
        </div>
      )}

      {f.room === "need" && maybeRoom.length > 0 && (
        <details className="rounded-3xl border border-dashed border-oat-300 p-4">
          <summary className="cursor-pointer text-sm font-semibold">📞 包廂未確認、但其他條件都符合的（{maybeRoom.length}）</summary>
          <p className="mt-1 text-xs text-mute">包廂常依分店不同，網站還沒查到。訂位前打電話問分店最準。</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {maybeRoom.slice(0, 30).map((o) => (
              <OfferCard key={o.slug} o={o} near={near(o)} noBirthday={party && !f.hasBirthday} />
            ))}
          </div>
        </details>
      )}

      <Wizard offers={offers} f={f} setF={setF} ctx={ctx} party={party} roomData={roomData} />
    </div>
  );
}
