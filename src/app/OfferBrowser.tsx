"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_GROUPS, GIFTS, STYLES, TAGS, type Category, type GiftKind, type Offer, type Tag } from "@/lib/offers";
import { byCats, endedHits, nearNames, readUrl, searchHit, EMPTY, filterOffers, giftCounts, hasRoomData, hasZeroBar, NO_BIRTHDAY, placeUnknown, relaxOptions, roomUnknown, SORT_LABEL, styleKey, toggled, withCats, writeUrl, type Ctx, type F, type Relax, type Sort } from "@/lib/filter";
import type { Deal } from "@/lib/deals";
import { migrateSaved, useMembers } from "@/lib/mine";
import { clearWhere } from "@/lib/prefs";
import { useCtx } from "@/lib/use-ctx";
import { useToday } from "@/lib/use-day";
import { useUrl } from "@/lib/use-url";
import { fmtDist } from "@/lib/where";
import AskShop from "./AskShop";
import OtherSide from "./OtherSide";
import SearchBox from "./SearchBox";
import BirthdaySwitch from "./BirthdaySwitch";
import CatGroups from "./CatGroups";
import OfferCard from "./OfferCard";
import TypoHint from "./TypoHint";
import Unplaced, { UnplacedHint } from "./Unplaced";
import { CatChips, CatTiles, chip, QuickFilters, Row, ShareList, WhereBlock, type Quick } from "./FilterParts";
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
  /** 「沒有壽星」那邊的品牌，搜尋時指路用 */
  others?: string[];
  /** 聚餐頁：各品牌不用生日也能用的優惠 */
  deals?: Record<string, Deal[]>;
  day?: string;
};

/** 不看地點 */
const NOWHERE: Ctx = { hasPos: false, hasArea: false, dist: new Map(), area: new Map(), party: false };

export default function OfferBrowser({ offers: all, party = false, initial = {}, lockCat = false, home = false, general = 0, others, deals, day = "" }: Props) {
  const base = useMemo<F>(() => ({ ...EMPTY, ...(party && { people: 6 }), ...initial }), [party, initial]);
  // 活動期限已過的不列，數字才會跟標題一致
  const offers = useMemo(() => all.filter((o) => !o.expired), [all]);
  const [f, setF] = useState<F>(base);
  const set = (p: Partial<F>) => setF((x) => ({ ...x, ...p }));
  /** 多選的開關；連點很快也不會用到舊的選擇 */
  const flip = <K extends "tags" | "styles" | "gifts" | "whens">(k: K, v: F[K][number]) => setF((x) => ({ ...x, [k]: toggled<string>(x[k], v) }));
  const { ctx: ctx0, where, loading, failed } = useCtx(offers, party);
  const [members] = useMembers();
  const today = useToday();
  const ctx = useMemo(() => ({ ...ctx0, members, day: today }), [ctx0, members, today]);
  const [showAll, setShowAll] = useState(false);
  /** 條件面板（「全部類別」和「更多條件」打開的是同一個） */
  const [panel, setPanel] = useState(false);

  useEffect(() => migrateSaved(all), [all]);
  useEffect(() => {
    const u = readUrl(window.location.search);
    if (lockCat) delete u.cats;
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.keys(u).length) setF((x) => ({ ...x, ...u }));
  }, [lockCat]);
  useUrl(useCallback((search: string) => writeUrl(f, base, search), [f, base]));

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
  /** 選了哪幾類，就列出那幾類各自的類型（麻辣鍋、壽司…）；類別頁本來就只有一類 */
  const styles = useMemo(() => {
    const of = lockCat && cats.length === 1 ? cats : f.cats;
    return of.flatMap((c) => {
      const have = new Set(offers.filter((o) => o.category === c).flatMap((o) => o.styles ?? []));
      const list = (STYLES[c] ?? []).filter((s) => have.has(s));
      return list.length > 1 || f.styles.some((s) => s.startsWith(`${c}:`)) ? [{ c, list }] : [];
    });
  }, [offers, lockCat, cats, f.cats, f.styles]);
  // 每個類別在「目前其他條件（地點距離、免費吃、葷素…）」下有幾家符合；0 家的類別藏起來
  const catCount = useMemo(() => {
    const m = new Map<Category, number>();
    for (const o of filterOffers(offers, { ...f, cats: [], styles: [] }, ctx)) m.set(o.category, (m.get(o.category) ?? 0) + 1);
    return m;
  }, [offers, f, ctx]);
  const totalCount = useMemo(() => {
    const m = new Map<Category, number>();
    for (const o of offers) m.set(o.category, (m.get(o.category) ?? 0) + 1);
    return m;
  }, [offers]);
  // 首頁類別格子：有品牌的類別都固定在那裡，符合數 0 的只變淡；換條件時格子不會少一排、整頁跳動
  const homeCats = (Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[]).flatMap((g) => cats.filter((c) => CATEGORIES[c].group === g && (totalCount.get(c) || f.cats.includes(c))));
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

  // 整頁本來就都符合（免消費頁的「壽星免費吃」、素食頁的「素食可」）或都不符合的條件：按了沒差，不放
  const useless = useMemo(() => {
    const n = (p: Partial<F>) => filterOffers(offers, { ...EMPTY, ...p }, NOWHERE).length;
    const test: [string, Partial<F>][] = [["free", { tags: ["free-meal"] }], ["day", { whens: ["day"] }], ["join", { noAdvance: true }], ["veg", { diet: "veg" }], ["meat", { diet: "meat" }]];
    return new Set(test.filter(([, p]) => [0, offers.length].includes(n(p))).map(([k]) => k));
  }, [offers]);

  // 聚餐頁選「沒有壽星」：只留跟壽星優惠無關的條件
  const bday = !(party && !f.hasBirthday);
  // 常用條件放外面，其他的在「更多條件」；同一個條件不要兩邊都放
  const quick: Quick[] = [
    ...(bday
      ? [
          { key: "free", label: `${TAGS["free-meal"].emoji} 壽星免費吃`, on: f.tags.includes("free-meal"), toggle: () => flip("tags", "free-meal") },
          { key: "day", label: "📅 生日當天", on: f.whens.includes("day"), toggle: () => flip("whens", "day") },
          ...(zeroData ? [{ key: "zero", label: "🙌 零門檻", on: f.zero, toggle: () => set({ zero: !f.zero }) }] : []),
          { key: "join", label: "不用先加入會員", on: f.noAdvance, toggle: () => set({ noAdvance: !f.noAdvance }) },
          ...(members.size > 0 ? [{ key: "mine", label: "🪪 我的會員能用", on: f.mine, toggle: () => set({ mine: !f.mine }) }] : []),
        ]
      : [{ key: "meat", label: "🍖 葷食", on: f.diet === "meat", toggle: () => set({ diet: f.diet === "meat" ? "" : "meat" }) }]),
    { key: "veg", label: "🥬 素食可", on: f.diet === "veg", toggle: () => set({ diet: f.diet === "veg" ? "" : "veg" }) },
  ].filter((x) => x.on || !useless.has(x.key));
  /** 選到 3 類以上：每一類的口味會排成好幾排，把結果推很遠，改放進「更多條件」面板 */
  const manyCats = bday && f.cats.length > 2;
  const picked = !bday
    ? []
    : [
        ...(manyCats ? f.styles.map((k) => ({ label: `${CATEGORIES[k.split(":")[0] as Category].emoji} ${k.slice(k.indexOf(":") + 1)}`, off: () => flip("styles", k) })) : []),
        ...f.tags.filter((t) => t !== "free-meal").map((t) => ({ label: `${TAGS[t].emoji} ${TAGS[t].label}`, off: () => flip("tags", t) })),
        ...f.gifts.map((g) => ({ label: `送${GIFTS[g].emoji} ${GIFTS[g].label}`, off: () => flip("gifts", g) })),
        ...f.whens.filter((w) => w !== "day").map((w) => ({ label: w === "near" ? "📆 生日前後幾天" : "🗓️ 整個生日月", off: () => flip("whens", w) })),
        ...(f.diet === "meat" ? [{ label: "🍖 葷食", off: () => set({ diet: "" }) }] : []),
        ...(f.noTier ? [{ label: "🏅 不要等級門檻", off: () => set({ noTier: false }) }] : []),
      ];
  const catItems = homeCats.map((c) => ({ key: c as string, emoji: CATEGORIES[c].emoji, label: CATEGORIES[c].label, n: catCount.get(c) ?? 0, total: totalCount.get(c) ?? 0, group: CATEGORY_GROUPS[CATEGORIES[c].group], href: `/category/${c}` }));
  const pickCat = (c: string) => setF((x) => ({ ...x, ...withCats(x, toggled(x.cats, c as Category)) }));
  const styleRows = styles.map(({ c, list }) => (
    <Row key={c} label={`${CATEGORIES[c].emoji} ${CATEGORIES[c].label}類型`}>
      {list.map((s) => {
        const k = styleKey(c, s);
        return (
          <button key={k} type="button" aria-pressed={f.styles.includes(k)} className={chip(f.styles.includes(k))} onClick={() => flip("styles", k)}>{s}</button>
        );
      })}
    </Row>
  ));
  const moreRows = bday && (
    <>
      {home && <CatChips items={catItems} selected={f.cats} onToggle={pickCat} />}
      {manyCats && styleRows}
      <Row label="優惠種類">
        {(Object.keys(TAGS) as Tag[])
          .filter((t) => t !== "free-meal")
          .map((t) => (
            <button type="button" key={t} aria-pressed={f.tags.includes(t)} className={chip(f.tags.includes(t))} onClick={() => flip("tags", t)}>
              {TAGS[t].emoji} {TAGS[t].label}
            </button>
          ))}
      </Row>
      <Row label="送什麼">
        {(Object.keys(GIFTS) as GiftKind[])
          .filter((g) => giftAll.get(g))
          .map((g) => {
            const on = f.gifts.includes(g);
            return (
              <button type="button" key={g} aria-pressed={on} className={`${chip(on)} ${giftCount.get(g) || on ? "" : "border-dashed [&]:text-mute"}`} onClick={() => flip("gifts", g)}>
                {GIFTS[g].emoji} {GIFTS[g].label} <span className={on ? "" : "text-mute"}>{giftCount.get(g) ?? 0}</span>
              </button>
            );
          })}
      </Row>
      <Row label="什麼時候能用">
        <button type="button" aria-pressed={f.whens.includes("near")} className={chip(f.whens.includes("near"))} onClick={() => flip("whens", "near")}>📆 生日前後幾天</button>
        <button type="button" aria-pressed={f.whens.includes("month")} className={chip(f.whens.includes("month"))} onClick={() => flip("whens", "month")}>🗓️ 整個生日月</button>
      </Row>
      <Row label="其他">
        <button type="button" aria-pressed={f.diet === "meat"} className={chip(f.diet === "meat")} onClick={() => set({ diet: f.diet === "meat" ? "" : "meat" })}>🍖 葷食</button>
        <button type="button" aria-pressed={f.noTier} className={chip(f.noTier)} onClick={() => set({ noTier: !f.noTier })}>🏅 不要等級門檻</button>
      </Row>
    </>
  );
  /** 面板裡的「清除」：只清面板看得到的條件 */
  const clearPanel = () => set({ ...(home && { cats: [] }), ...((home || manyCats) && { styles: [] }), tags: f.tags.filter((t) => t === "free-meal"), gifts: [], whens: f.whens.filter((w) => w === "day"), noTier: false, ...(f.diet === "meat" && { diet: "" as const }) });
  const apply = (r: Relax) => {
    set(r.patch);
    if (r.anywhere) clearWhere();
  };
  /** 選了兩類以上：依類別分開列 */
  const groups =
    f.cats.length > 1
      ? byCats(list, f.cats, (o) => o.category).map(({ cat, items }) => {
          const r = items.length || loading ? undefined : relaxOptions(offers, { ...f, cats: [cat] }, ctx, RADII, true)[0];
          return { key: cat, emoji: CATEGORIES[cat].emoji, label: CATEGORIES[cat].label, items, unplaced: elsewhere.filter((o) => o.category === cat).length, ...(r && { relax: { label: r.label, n: r.n, go: () => apply(r) } }) };
        })
      : [];
  /** 傳給朋友的網址：不帶自己的會員和距離 */
  const shareQuery = home ? writeUrl({ ...f, mine: false, radius: base.radius }, base) : "";
  const card = (o: Offer) => <OfferCard key={o.slug} o={o} near={near(o)} noBirthday={party && !f.hasBirthday} deals={deals?.[o.slug]} day={day} />;
  // 地點與距離：一般頁面放最上面；首頁放在類別格子後面（先逛分類，想看附近再設定）
  const whereBlock = <WhereBlock radius={f.radius} onRadius={(radius) => set({ radius })} note={loading ? undefined : `${list.length} 個品牌`} {...(home && { hint: "設定地點（可略過），附近的優惠由近到遠排" })} />;

  return (
    <div className="space-y-4">
      {home && <BirthdaySwitch birthday cats={f.cats} counts={{ birthday: offers.length, general }} />}
      {!home && whereBlock}
      {home && (
        <CatTiles items={catItems} selected={f.cats} onToggle={pickCat} onClear={() => set({ cats: [], styles: [] })} onAll={() => setPanel(true)} n={list.length} loading={loading} />
      )}

      {home && <div data-tour="where" className="space-y-4">{whereBlock}</div>}

      <div className="space-y-4 rounded-3xl border border-oat-300/70 bg-card p-4">
        <SearchBox value={f.q} onChange={(q) => set({ q })} label="搜尋品牌或類別" placeholder="找品牌或類別，例如：原燒、麻辣鍋" />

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
          <Row label="類別（可多選）">
            <button type="button" aria-pressed={!f.cats.length} className={chip(!f.cats.length)} onClick={() => set({ cats: [], styles: [] })}>全部類別</button>
            {(Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[]).flatMap((g) =>
              cats
                .filter((c) => CATEGORIES[c].group === g)
                .map((c) => (
                  <button type="button" key={c} aria-pressed={f.cats.includes(c)} className={chip(f.cats.includes(c))} onClick={() => pickCat(c)}>
                    {CATEGORIES[c].emoji} {CATEGORIES[c].label}
                  </button>
                )),
            )}
          </Row>
        )}
        {!manyCats && styleRows}

        <QuickFilters items={quick} picked={picked} n={list.length} loading={loading} open={panel} onOpen={setPanel} title={home ? "挑類別和條件" : "更多條件"} dirty={picked.length > 0 || (home && f.cats.length > 0)} onClear={clearPanel}>{moreRows}</QuickFilters>
        {f.zero && <p className="text-xs text-mute">「零門檻」＝條件裡沒有要消費、沒有要先加會員或下載 App、也不用預約，帶證件去就能拿。條件沒寫清楚的不算在內；出門前仍請看一下店家規定。</p>}
        {f.mine && <p className="text-xs text-mute">只列你在「我的生日 → 我的會員」標記過的 {members.size} 個品牌。</p>}
        {f.diet === "veg" && <p className="text-xs text-mute">「素食可」包含純素／蔬食品牌，以及官網或報導寫到有素食餐點的店；素食種類請向店家確認。</p>}
      </div>

      <div id="results" className="flex scroll-mt-20 items-center justify-between">
        <p className="text-sm text-mute">
          {loading ? "載入分店位置中…" : <>共 <b className="text-ink">{list.length}</b> 個品牌<UnplacedHint n={elsewhere.length} /></>}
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
      {others && <OtherSide q={f.q} others={others} birthday only={!offers.some((o) => searchHit(o, f.q) === 2)} />}
      <h2 className="sr-only">優惠清單</h2>
      {groups.length > 0 && list.length > 0 ? (
        <div data-tour="results">
          <CatGroups groups={groups} card={card} />
        </div>
      ) : (
        <div data-tour="results" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map(card)}</div>
      )}
      {!groups.length && list.length > shown.length && (
        <button type="button" onClick={() => setShowAll(true)} className="w-full rounded-2xl border border-oat-300 py-3 text-sm">看全部 {list.length} 個</button>
      )}
      {home && shareQuery && list.length > 0 && !f.mine && !loading && (
        <ShareList
          birthday
          labels={[
            ...f.cats.flatMap((c) => {
              const mine = f.styles.filter((s) => s.startsWith(`${c}:`)).map((s) => s.slice(c.length + 1));
              return mine.length ? mine : [CATEGORIES[c].label];
            }),
            ...quick.filter((x) => x.on).map((x) => x.label),
            ...picked.map((x) => x.label),
            f.q.trim() && `「${f.q.trim()}」`,
          ]}
          {...(f.cats[0] && { emoji: CATEGORIES[f.cats[0]].emoji })}
          {...(!ctx.hasPos && !ctx.hasArea && { total: list.length })}
          top={(groups.length ? groups.flatMap((g) => g.items.slice(0, Math.ceil(4 / groups.length))) : list).slice(0, 4).map((o) => ({ icon: CATEGORIES[o.category].emoji, name: o.brand, text: o.perks[0]?.text ?? "" }))}
          path={`/?${shareQuery}`}
        />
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
          <TypoHint names={typo} onPick={(q) => set({ q })} />
          {unknown && <AskShop q={f.q} />}
          {/* 搜尋的品牌就列在下面：不要叫人清掉搜尋 */}
          {relax.length > 0 && !(f.q.trim() && elsewhere.length + over.length > 0) && (
            <>
              <p className="text-xs">{relax[0].anywhere ? "這一帶還沒有收錄到，可以先看：" : "放寬條件就有："}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {relax.map((r) => (
                  <button key={r.label} type="button" onClick={() => apply(r)} className="rounded-full bg-accent px-4 py-2 font-medium text-on-accent">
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

      {!loading && <Unplaced items={f.cats.length > 1 ? byCats(elsewhere, f.cats, (o) => o.category).flatMap((g) => g.items) : elsewhere} card={(o) => <OfferCard key={o.slug} o={o} near="位置未收錄" noBirthday={party && !f.hasBirthday} deals={deals?.[o.slug]} day={day} />} />}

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
