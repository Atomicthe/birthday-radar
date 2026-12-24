"use client";

import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_GROUPS, GIFTS, STYLES, TAGS, type Category, type GiftKind, type Offer, type Tag } from "@/lib/offers";
import { endedHits, nearNames, searchHit, EMPTY, filterOffers, giftCounts, hasRoomData, hasZeroBar, NO_BIRTHDAY, placeUnknown, relaxOptions, roomUnknown, SORT_LABEL, type Ctx, type F, type Sort } from "@/lib/filter";
import type { Deal } from "@/lib/deals";
import { migrateSaved, useMembers } from "@/lib/mine";
import { clearWhere } from "@/lib/prefs";
import { useCtx } from "@/lib/use-ctx";
import { fmtDist } from "@/lib/where";
import AskShop from "./AskShop";
import BirthdaySwitch from "./BirthdaySwitch";
import OfferCard from "./OfferCard";
import { CatTiles, chip, QuickFilters, Row, WhereBlock, type Quick } from "./FilterParts";
import { RADII } from "./RadiusBar";
import Wizard from "./Wizard";

type Props = {
  offers: Offer[];
  party?: boolean;
  initial?: Partial<F>;
  /** 固定類別（類別頁），不顯示類別選項 */
  lockCat?: boolean;
  /** 首頁：類別用大圖示格子、其他條件收在「更多條件」裡 */
  home?: boolean;
  /** 首頁：有一般優惠的品牌數（「沒有壽星」那邊） */
  general?: number;
  /** 聚餐頁：各品牌不用生日也能用的優惠 */
  deals?: Record<string, Deal[]>;
  day?: string;
};

/** 不看地點 */
const NOWHERE: Ctx = { hasPos: false, hasArea: false, dist: new Map(), area: new Map(), party: false };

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

export default function OfferBrowser({ offers: all, party = false, initial = {}, lockCat = false, home = false, general = 0, deals, day = "" }: Props) {
  const base = useMemo<F>(() => ({ ...EMPTY, ...(party && { people: 6 }), ...initial }), [party, initial]);
  // 活動期限已過的不列，數字才會跟標題一致
  const offers = useMemo(() => all.filter((o) => !o.expired), [all]);
  const [f, setF] = useState<F>(base);
  const set = (p: Partial<F>) => setF((x) => ({ ...x, ...p }));
  const { ctx: ctx0, where, loading, failed } = useCtx(offers, party);
  const [members] = useMembers();
  const ctx = useMemo(() => ({ ...ctx0, members }), [ctx0, members]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => migrateSaved(all), [all]);
  useEffect(() => {
    const u = fromUrl();
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.keys(u).length) setF((x) => ({ ...x, ...u }));
  }, []);

  const list = useMemo(() => filterOffers(offers, f, ctx), [offers, f, ctx]);
  const elsewhere = useMemo(() => placeUnknown(offers, f, ctx), [offers, f, ctx]);
  const relax = useMemo(() => (list.length || loading ? [] : relaxOptions(offers, f, ctx, RADII, lockCat)), [list.length, loading, offers, f, ctx, lockCat]);
  const over = useMemo(() => endedHits(all, f.q), [all, f.q]);
  // 搜尋的字哪裡都對不上：多半是打錯字，或真的還沒收錄
  const unknown = useMemo(() => Boolean(f.q.trim()) && !over.length && !offers.some((o) => searchHit(o, f.q)), [over.length, offers, f.q]);
  const typo = useMemo(() => (unknown ? nearNames(offers, f.q) : []), [unknown, offers, f.q]);
  // 零門檻的品牌太少就不放按鈕（從連結帶進來的照樣顯示，才能取消）
  const zeroEnough = useMemo(() => hasZeroBar(offers), [offers]);
  const zeroData = zeroEnough || f.zero;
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
  const totalCount = useMemo(() => {
    const m = new Map<Category, number>();
    for (const o of offers) m.set(o.category, (m.get(o.category) ?? 0) + 1);
    return m;
  }, [offers]);
  // 首頁類別格子：有品牌的類別都固定在那裡，符合數 0 的只變淡；換條件時格子不會少一排、整頁跳動
  const homeCats = (Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[]).flatMap((g) => cats.filter((c) => CATEGORIES[c].group === g && (totalCount.get(c) || f.cat === c)));
  // 按鈕上的數字＝點下去會看到幾家（跟著地點和其他條件變）；全站都沒有的種類才藏起來
  const giftAll = useMemo(() => giftCounts(offers, EMPTY, NOWHERE), [offers]);
  const giftCount = useMemo(() => giftCounts(offers, f, ctx), [offers, f, ctx]);

  const near = (o: Offer) => {
    const m = ctx.dist.get(o.slug);
    if (ctx.hasPos && m != null) return `最近 ${fmtDist(m)}`;
    const a = ctx.area.get(o.slug);
    if (a) return a.confirmed ? `${where.area?.district ?? where.area?.city ?? ""} ${a.n} 間` : `${where.area?.city.slice(0, 2)}有店・位置未確認`;
    return undefined;
  };

  const shown = showAll ? list : list.slice(0, 30);

  // 聚餐頁選「沒有壽星」：只留跟壽星優惠無關的條件
  const bday = !(party && !f.hasBirthday);
  // 常用條件放外面，其他的在「更多條件」；同一個條件不要兩邊都放
  const quick: Quick[] = [
    ...(bday
      ? [
          { key: "free", label: `${TAGS["free-meal"].emoji} 壽星免費吃`, on: f.tag === "free-meal", toggle: () => set({ tag: f.tag === "free-meal" ? "" : "free-meal" }) },
          { key: "day", label: "📅 生日當天", on: f.when === "day", toggle: () => set({ when: f.when === "day" ? "" : "day" }) },
          ...(zeroData ? [{ key: "zero", label: "🙌 零門檻", on: f.zero, toggle: () => set({ zero: !f.zero }) }] : []),
          { key: "join", label: "不用先加入會員", on: f.noAdvance, toggle: () => set({ noAdvance: !f.noAdvance }) },
          ...(members.size > 0 ? [{ key: "mine", label: "🪪 我的會員能用", on: f.mine, toggle: () => set({ mine: !f.mine }) }] : []),
        ]
      : [{ key: "meat", label: "🍖 葷食", on: f.diet === "meat", toggle: () => set({ diet: f.diet === "meat" ? "" : "meat" }) }]),
    { key: "veg", label: "🥬 素食可", on: f.diet === "veg", toggle: () => set({ diet: f.diet === "veg" ? "" : "veg" }) },
  ];
  const picked = !bday
    ? []
    : [
        ...(f.tag && f.tag !== "free-meal" ? [{ label: `${TAGS[f.tag].emoji} ${TAGS[f.tag].label}`, off: () => set({ tag: "" }) }] : []),
        ...(f.gift ? [{ label: `${GIFTS[f.gift].emoji} ${GIFTS[f.gift].label}`, off: () => set({ gift: "" }) }] : []),
        ...(f.when === "near" ? [{ label: "生日前後幾天", off: () => set({ when: "" }) }] : []),
        ...(f.diet === "meat" ? [{ label: "🍖 葷食", off: () => set({ diet: "" }) }] : []),
        ...(f.noTier ? [{ label: "🏅 不要等級門檻", off: () => set({ noTier: false }) }] : []),
      ];
  const moreRows = bday && (
    <>
      <Row label="優惠種類">
        {(Object.keys(TAGS) as Tag[])
          .filter((t) => t !== "free-meal")
          .map((t) => (
            <button type="button" key={t} aria-pressed={f.tag === t} className={chip(f.tag === t)} onClick={() => set({ tag: f.tag === t ? "" : t })}>
              {TAGS[t].emoji} {TAGS[t].label}
            </button>
          ))}
      </Row>
      <Row label="送什麼">
        {(Object.keys(GIFTS) as GiftKind[])
          .filter((g) => giftAll.get(g))
          .map((g) => (
            <button type="button" key={g} aria-pressed={f.gift === g} className={`${chip(f.gift === g)} ${giftCount.get(g) || f.gift === g ? "" : "border-dashed [&]:text-mute"}`} onClick={() => set({ gift: f.gift === g ? "" : g })}>
              {GIFTS[g].emoji} {GIFTS[g].label} <span className={f.gift === g ? "" : "text-mute"}>{giftCount.get(g) ?? 0}</span>
            </button>
          ))}
      </Row>
      <Row label="其他">
        <button type="button" aria-pressed={f.when === "near"} className={chip(f.when === "near")} onClick={() => set({ when: f.when === "near" ? "" : "near" })}>生日前後幾天</button>
        <button type="button" aria-pressed={f.diet === "meat"} className={chip(f.diet === "meat")} onClick={() => set({ diet: f.diet === "meat" ? "" : "meat" })}>🍖 葷食</button>
        <button type="button" aria-pressed={f.noTier} className={chip(f.noTier)} onClick={() => set({ noTier: !f.noTier })}>🏅 不要等級門檻</button>
      </Row>
    </>
  );
  // 地點與距離：一般頁面放最上面；首頁放在類別格子後面（先逛分類，想看附近再設定）
  const whereBlock = <WhereBlock radius={f.radius} onRadius={(radius) => set({ radius })} note={loading ? undefined : `${list.length} 個品牌`} {...(home && { hint: "設定地點（可略過），附近的優惠由近到遠排" })} />;

  return (
    <div className="space-y-4">
      {home && <BirthdaySwitch birthday cat={f.cat} counts={{ birthday: offers.length, general }} />}
      {!home && whereBlock}
      {home && (
        <CatTiles
          items={homeCats.map((c) => ({ key: c, emoji: CATEGORIES[c].emoji, label: CATEGORIES[c].label, n: catCount.get(c) ?? 0, total: totalCount.get(c) ?? 0, group: CATEGORY_GROUPS[CATEGORIES[c].group], href: `/category/${c}` }))}
          selected={f.cat}
          onPick={(c) => set({ cat: c as Category | "", style: "" })}
        />
      )}

      {home && <div data-tour="where" className="space-y-4">{whereBlock}</div>}

      <div className="space-y-4 rounded-3xl border border-oat-300/70 bg-card p-4">
        <input value={f.q} onChange={(e) => set({ q: e.target.value })} aria-label="搜尋品牌或類別" placeholder="搜尋品牌或類別，例如：原燒、麻辣鍋、蛋糕" className="w-full rounded-xl border border-oat-300 bg-card px-3 py-2 text-sm outline-none focus:border-accent" />

        {party && (
          <>
            <Row label="這次有壽星嗎？">
              <button type="button" className={chip(f.hasBirthday)} onClick={() => set({ hasBirthday: true })}>🎂 有壽星</button>
              <button type="button" className={chip(!f.hasBirthday)} onClick={() => set(NO_BIRTHDAY)}>沒有壽星</button>
            </Row>
            {/* 人數、低消是壽星優惠的條件，沒有壽星就不用問 */}
            {(f.hasBirthday || roomData) && (
            <div className="grid gap-3 rounded-2xl bg-accent-50/60 p-3 sm:grid-cols-3">
              {f.hasBirthday && (
                <>
                  <div className="text-sm">
                    <span className="mb-1 block text-xs text-mute">幾個人</span>
                    <div className="flex items-center gap-2">
                      <button type="button" aria-label="少一人" onClick={() => set({ people: Math.max(0, f.people - 1) })} className="h-8 w-8 rounded-full bg-card">－</button>
                      <span className="w-10 text-center text-lg font-bold">{f.people || "不限"}</span>
                      <button type="button" aria-label="多一人" onClick={() => set({ people: Math.min(40, f.people + 1) })} className="h-8 w-8 rounded-full bg-card">＋</button>
                    </div>
                  </div>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-mute">壽星優惠低消不超過</span>
                    <select value={f.budget} onChange={(e) => set({ budget: Number(e.target.value) })} className="w-full rounded-lg border border-oat-300 bg-card px-2 py-1.5">
                      <option value={0}>不限</option>
                      <option value={500}>$500</option>
                      <option value={1000}>$1,000</option>
                      <option value={2000}>$2,000</option>
                      <option value={3000}>$3,000</option>
                    </select>
                  </label>
                </>
              )}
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
            )}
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

        <QuickFilters items={quick} picked={picked} n={list.length} loading={loading}>{moreRows}</QuickFilters>
        {f.zero && <p className="text-xs text-mute">「零門檻」＝條件裡沒有要消費、沒有要先加會員或下載 App、也不用預約，帶證件去就能拿。條件沒寫清楚的不算在內；出門前仍請看一下店家規定。</p>}
        {f.mine && <p className="text-xs text-mute">只列你在「我的生日 → 我的會員」標記過的 {members.size} 個品牌。</p>}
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
      {failed && <p role="status" className="rounded-2xl bg-warn-bg p-3 text-sm text-warn">分店位置暫時載入失敗，先列出全部品牌（沒有依距離篩選）。重新整理頁面可以再試一次。</p>}
      <h2 className="sr-only">優惠清單</h2>
      <div data-tour="results" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((o) => (
          <OfferCard key={o.slug} o={o} near={near(o)} noBirthday={party && !f.hasBirthday} deals={deals?.[o.slug]} day={day} />
        ))}
      </div>
      {list.length > shown.length && (
        <button type="button" onClick={() => setShowAll(true)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {list.length} 個</button>
      )}
      {!list.length && !loading && (
        <div className="space-y-2 py-8 text-center text-sm text-mute">
          {typo.length ? (
            <p>沒有找到「{f.q.trim()}」。</p>
          ) : unknown ? (
            <p>還沒收錄「{f.q.trim()}」的壽星優惠。</p>
          ) : f.q.trim() && elsewhere.length > 0 ? (
            <p>有收錄「{f.q.trim()}」，只是還不知道{ctx.hasPos ? "你附近" : "這個地區"}有沒有店，列在下面 ↓</p>
          ) : over.length > 0 ? (
            <p>有收錄「{f.q.trim()}」，不過這一檔活動已經結束，列在下面 ↓</p>
          ) : (
            <p>{ctx.hasPos && f.radius ? `${f.radius} 公里內` : ctx.hasArea && !ctx.hasPos ? "這個地區" : ""}沒有同時符合這些條件的優惠。</p>
          )}
          {typo.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span>你是不是要找</span>
              {typo.map((n) => (
                <button key={n} type="button" onClick={() => set({ q: n })} className="rounded-full border border-accent px-4 py-2 font-medium text-accent">{n}</button>
              ))}
            </div>
          )}
          {unknown && <AskShop q={f.q} />}
          {/* 搜尋的品牌就列在下面：不要叫人清掉搜尋 */}
          {relax.length > 0 && !(f.q.trim() && elsewhere.length + over.length > 0) && (
            <>
              <p className="text-xs">{relax[0].anywhere ? "這一帶還沒有收錄到，可以先看：" : "放寬條件就有："}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {relax.map((r) => (
                  <button key={r.label} type="button" onClick={() => {
                    set(r.patch);
                    if (r.anywhere) clearWhere();
                  }} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">
                    {r.label} <span>{r.n} 家</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {over.length > 0 && (
        <section className="space-y-3 rounded-3xl border border-dashed border-oat-300 p-4">
          <p className="text-sm font-semibold">⏳ 有收錄，但這一檔活動已經結束的（{over.length}）</p>
          <p className="text-xs text-mute">品牌公布新的一檔後會自動更新；內容先給你參考，去之前請先向店家確認。</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {over.slice(0, 12).map((o) => (
              <OfferCard key={o.slug} o={o} noBirthday={party && !f.hasBirthday} deals={deals?.[o.slug]} day={day} />
            ))}
          </div>
        </section>
      )}

      {elsewhere.length > 0 && !loading && (
        <details key={list.length ? "some" : "none"} open={!list.length || undefined} className="rounded-3xl border border-dashed border-oat-300 p-4">
          <summary className="cursor-pointer text-sm font-semibold">📍 條件符合、但分店位置還沒收錄的（{elsewhere.length}）</summary>
          <p className="mt-1 text-xs text-mute">你附近可能也有店，網站還不知道位置。點卡片裡的「Google 地圖」就能查。</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {elsewhere.slice(0, 30).map((o) => (
              <OfferCard key={o.slug} o={o} near="位置未收錄" noBirthday={party && !f.hasBirthday} deals={deals?.[o.slug]} day={day} />
            ))}
          </div>
          {elsewhere.length > 30 && <p className="mt-2 text-xs text-mute">只列前 30 個，加上類別或其他條件可以縮小範圍。</p>}
        </details>
      )}

      {f.room === "need" && maybeRoom.length > 0 && (
        <details className="rounded-3xl border border-dashed border-oat-300 p-4">
          <summary className="cursor-pointer text-sm font-semibold">📞 包廂未確認、但其他條件都符合的（{maybeRoom.length}）</summary>
          <p className="mt-1 text-xs text-mute">包廂常依分店不同，網站還沒查到。訂位前打電話問分店最準。</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {maybeRoom.slice(0, 30).map((o) => (
              <OfferCard key={o.slug} o={o} near={near(o)} noBirthday={party && !f.hasBirthday} deals={deals?.[o.slug]} day={day} />
            ))}
          </div>
        </details>
      )}

      <Wizard offers={offers} f={f} setF={setF} ctx={ctx} party={party} roomData={roomData} />
    </div>
  );
}
