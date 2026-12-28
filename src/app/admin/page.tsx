import type { Metadata } from "next";
import type { Usage } from "@/lib/agents/gemini";
import QuotaPanel from "./QuotaPanel";
import type { Change } from "@/lib/agents/merge";
import { K, type QueueItem, type RunLog, type SeenEntry, type Signal } from "@/lib/agents/run";
import { SOURCES } from "@/lib/agents/sources";
import { trustOf, type Offer } from "@/lib/offers";
import { readJson, storeKind } from "@/lib/store";
import type { Branch } from "@/lib/offers";
import type { OfficialState } from "@/lib/agents/official";
import type { DiscoveryState } from "@/lib/agents/discovery";
import type { Plan } from "@/lib/agents/governor";
import { chainStats, type ChainState } from "@/lib/agents/chains";
import type { Traffic } from "@/lib/agents/traffic";
import type { ArticleState } from "@/lib/agents/writer";
import type { DrinkState } from "@/lib/agents/drinks";
import type { FoodDealState } from "@/lib/agents/food-deals";
import type { MenuState } from "@/lib/agents/menus";
import HealthPanel from "./HealthPanel";
import SafetyPanel from "./SafetyPanel";
import TrafficPanel from "./TrafficPanel";

export const metadata: Metadata = { title: "後台狀態", robots: { index: false } };
export const dynamic = "force-dynamic";

const box = "rounded-2xl border border-oat-300/70 bg-card p-4";
const fmt = (iso: string) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });

export default async function AdminPage() {
  let error = "";
  let data: {
    offers: Offer[] | null;
    runs: RunLog[] | null;
    queue: QueueItem[] | null;
    seen: Record<string, SeenEntry> | null;
    history: Change[] | null;
    usage: Usage | null;
    signals: { at: string; list: Signal[] } | null;
    branches: Record<string, Branch[]> | null;
    official: OfficialState | null;
    discovery: DiscoveryState | null;
    governor: Plan | null;
    chains: ChainState | null;
    traffic: Traffic | null;
    articles: ArticleState | null;
    drinks: DrinkState | null;
    food: FoodDealState | null;
    menus: MenuState | null;
  } = { offers: null, runs: null, queue: null, seen: null, history: null, usage: null, signals: null, branches: null, official: null, discovery: null, governor: null, chains: null, traffic: null, articles: null, drinks: null, food: null, menus: null };
  try {
    const [offers, runs, queue, seen, history, usage, signals, branches, official, discovery, governor, chains, traffic, articles, drinks, food, menus] = await Promise.all([
      readJson<Offer[]>(K.offers),
      readJson<RunLog[]>(K.runs),
      readJson<QueueItem[]>(K.queue),
      readJson<Record<string, SeenEntry>>(K.seen),
      readJson<Change[]>(K.history),
      readJson<Usage>("gemini-usage"),
      readJson<{ at: string; list: Signal[] }>(K.signals),
      readJson<Record<string, Branch[]>>(K.branches),
      readJson<OfficialState>(K.official),
      readJson<DiscoveryState>(K.discovery),
      readJson<Plan>("governor"),
      readJson<ChainState>(K.chains),
      readJson<Traffic>("traffic"),
      readJson<ArticleState>(K.articles),
      readJson<DrinkState>(K.drinks),
      readJson<FoodDealState>(K.foodDeals),
      readJson<MenuState>(K.menus),
    ]);
    data = { offers, runs, queue, seen, history, usage, signals, branches, official, discovery, governor, chains, traffic, articles, drinks, food, menus };
  } catch (e) {
    error = (e as Error).message;
  }
  const offers = data.offers ?? [];
  const trust = { official: 0, multi: 0, single: 0, stale: 0 };
  for (const o of offers) trust[trustOf(o)]++;
  const last = data.runs?.[0];
  const days = Object.entries(data.usage ?? {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
  const allBranches = Object.values(data.branches ?? {}).flat();
  const withCoord = allBranches.filter((b) => b.lat).length;
  const officialList = Object.entries(data.official ?? {}).filter(([, v]) => v.crawlAt).sort((a, b) => (b[1].crawlAt ?? "").localeCompare(a[1].crawlAt ?? "")).slice(0, 20);
  const seenList = Object.entries(data.seen ?? {}).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 15);

  return (
    <div className="min-w-0 space-y-5 break-words text-sm [overflow-wrap:anywhere]">
      <h1 className="text-xl font-bold">後台狀態</h1>
      <p className="text-xs text-mute">資料庫：{storeKind() === "postgres" ? "Neon Postgres" : "本機檔案 .data/"}・自動流程：GitHub Actions（觸發後每小時一輪，最多連跑 5.5 小時）</p>
      {error && <p className="rounded-xl bg-red-100 p-3 text-red-800">⚠️ 資料庫讀取失敗：{error}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["收錄品牌", offers.length],
          ["多來源／官方", `${trust.multi}／${trust.official}`],
          ["待讀文章", data.queue?.length ?? 0],
          ["讀過的文章", Object.keys(data.seen ?? {}).length],
          ["有官網的品牌", offers.filter((o) => o.website).length],
          ["分店／有座標", `${allBranches.length}／${withCoord}`],
          ["官網讀過", Object.values(data.official ?? {}).filter((v) => v.crawlAt).length],
          ["新類別已分類", offers.filter((o) => (o.catV ?? 0) >= 2).length],
        ].map(([k, v]) => (
          <div key={k} className={box}>
            <div className="text-xs text-mute">{k}</div>
            <div className="text-2xl font-bold">{v}</div>
          </div>
        ))}
      </div>

      <SafetyPanel offers={offers} />
      <QuotaPanel usage={data.usage} plan={data.governor} articles={data.articles} />
      <HealthPanel />

      <TrafficPanel
        traffic={data.traffic}
        offers={offers}
        articles={(data.articles?.list ?? []).map((a) => ({ slug: a.slug, title: a.title, date: a.date }))}
        history={data.history ?? []}
        counts={{
          deals: (data.drinks?.deals ?? []).length,
          news: (data.drinks?.news ?? []).length,
          menus: Object.values(data.menus ?? {}).filter((m) => m.images.some((i) => i.items?.length) || m.textItems?.length).length,
          general: (data.food?.deals ?? []).length,
          generalBrands: Object.keys(data.food?.brands ?? {}).length,
          drinkBrands: Object.keys(data.drinks?.brands ?? {}).length,
        }}
      />

      {(data.articles?.list.length ?? 0) > 0 && (
        <section className={box}>
          <h2 className="mb-2 font-semibold">壽星雷達報（最近 10 篇）</h2>
          <ul className="space-y-1 text-xs">
            {data.articles!.list.slice(0, 10).map((a) => (
              <li key={a.slug}>
                {a.date}・{a.kind}・
                <a href={`/news/${a.slug}`} className="underline">
                  {a.title}
                </a>
                {a.image ? `・📷 ${1 + (a.photos?.length ?? 0)} 張官網照片` : "・emoji 封面"}・{a.model}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={box}>
        <h2 className="mb-2 font-semibold">最近執行</h2>
        {!data.runs?.length ? (
          <p className="text-mute">還沒有執行紀錄。</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left text-mute">
              <tr><th>時間</th><th>執行者</th><th>新文章</th><th>讀了</th><th>整理出</th><th>變動</th><th>剩餘</th><th>AI 次數</th><th>分類</th><th>官網</th><th>分店</th><th>座標</th><th>秒</th><th>錯誤</th></tr>
            </thead>
            <tbody>
              {data.runs.slice(0, 10).map((r) => (
                <tr key={r.at} className="border-t border-oat-200">
                  <td>{fmt(r.at)}</td><td>{r.runner ?? "vercel"}</td><td>{r.discovered}</td><td>{r.read}</td><td>{r.offersFound}</td><td>{r.changes}</td><td>{r.queueLeft}</td><td>{r.aiCalls}</td><td>{r.classified ?? 0}</td><td>{r.officialCrawled ?? 0}</td><td>{r.branches ?? 0}</td><td>{r.geocoded ?? 0}</td><td>{Math.round(r.ms / 1000)}</td>
                  <td className="text-red-700">{r.errors.length || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {last && (last.errors.length > 0 || last.notes.length > 0) && (
          <ul className="mt-3 space-y-1 text-xs">
            {last.errors.map((e) => <li key={e} className="text-red-700">⚠️ {e}</li>)}
            {last.notes.map((n) => <li key={n} className="text-mute">・{n}</li>)}
          </ul>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">來源健康（最近一次偵察）</h2>
        <ul className="grid gap-1 text-xs sm:grid-cols-2">
          {SOURCES.map((s) => {
            const f = data.runs?.find((r) => r.feeds.length)?.feeds.find((x) => x.id === s.id);
            return (
              <li key={s.id}>
                {f ? (f.ok ? "🟢" : "🔴") : "⚪"} {s.name}：{f ? (f.ok ? f.note ?? `${f.items} 篇，相關 ${f.hits}` : `${f.error}${data.discovery?.down?.[s.id] ? `（${data.discovery.down[s.id].since} 起）` : ""}`) : "尚未讀取"}
              </li>
            );
          })}
        </ul>
        {data.signals && (
          <div className="mt-3 text-xs">
            <p className="font-medium">Google 新聞雷達：近 30 天常寫壽星優惠的網站（★＝還不在來源清單）</p>
            <p className="text-mute">
              {data.signals.list.slice(0, 15).map((s) => `${s.inSources ? "" : "★"}${s.site}（${s.count}）`).join("、")}
            </p>
          </div>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">調度員（最近一次的決定）</h2>
        {data.governor ? (
          <div className="space-y-1 text-xs">
            <p>{fmt(data.governor.at)}・最多 {data.governor.minutes} 分鐘・呼叫間隔 ×{data.governor.gapFactor}・次要額度 ×{data.governor.paceBoost}・標籤頁 {data.governor.backfillPages} 頁・驗證 {data.governor.verifyMax} 個・連鎖品牌 {data.governor.chainMax ?? "-"} 個{data.governor.saveEvery ? `・每 ${data.governor.saveEvery} 分鐘存檔` : ""}</p>
            <ul className="list-disc pl-5">
              {data.governor.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-mute">還沒有資料（GitHub 下一輪執行後出現）。</p>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">來源（自動發現與品質）</h2>
        {data.discovery ? (
          <div className="space-y-2 text-xs">
            <p>自動加入：{data.discovery.extra.length ? data.discovery.extra.map((x) => `${x.name}（${x.addedAt}，壽星文章 ${x.hits}${x.fails ? `，失敗 ${x.fails}` : ""}）`).join("、") : "還沒有"}</p>
            <p>候選：{Object.entries(data.discovery.candidates).sort((a, b) => b[1].mentions - a[1].mentions).slice(0, 10).map(([h, c]) => `${h}（${c.mentions}${c.triedAt ? "，已審" : ""}）`).join("、") || "無"}</p>
            <p>未通過：{Object.entries(data.discovery.rejected).slice(-8).map(([h, r]) => `${h}（${r.why}）`).join("、") || "無"}</p>
            <table className="w-full">
              <thead className="text-left text-mute"><tr><th>來源</th><th>讀到</th><th>壽星文章</th><th>收錄優惠</th><th>統計起</th></tr></thead>
              <tbody>
                {Object.entries(data.discovery.stats).sort((a, b) => b[1].offers - a[1].offers).map(([id, st]) => (
                  <tr key={id}><td>{id}</td><td>{st.items}</td><td>{st.hits}</td><td>{st.offers}</td><td>{st.since}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-mute">還沒有資料（下一輪執行後出現）。</p>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">連鎖品牌 agent（沒有媒體寫過的品牌）</h2>
        {data.chains ? (
          (() => {
            const c = chainStats(data.chains);
            const label = { offer: "✓ 有壽星優惠", none: "沒有壽星優惠", nosite: "找不到官網", error: "讀取失敗" } as const;
            return (
              <div className="space-y-1 text-xs">
                <p>清單更新：{c.listAt ?? "還沒"}・清單 {c.total} 個・餐飲 {c.food} 個・有官網 {c.withSite}・已讀 {c.checked}・找到優惠 {c.offer}・沒有優惠 {c.none}・找不到官網 {c.nosite}</p>
                <ul className="list-disc pl-5">
                  {c.recent.map((r) => (
                    <li key={r.name}>
                      {r.name}（分店 {r.count}）：{r.result ? label[r.result] : "待讀"}{r.note ? `・${r.note}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()
        ) : (
          <p className="text-mute">還沒有資料（下一輪執行後出現）。</p>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">官網 agent（最近 20 個）</h2>
        {!officialList.length ? (
          <p className="text-mute">還沒讀過官網。</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {officialList.map(([slug, v]) => (
              <li key={slug}>
                {v.crawlAt}・{offers.find((o) => o.slug === slug)?.brand ?? slug}：{v.note}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">Gemini 用量（最近 7 天）</h2>
        <table className="w-full text-xs">
          <thead className="text-left text-mute"><tr><th>日期</th><th>成功次數（依模型）</th><th>失敗</th><th>tokens</th><th>用完的模型</th><th>Decision 2</th></tr></thead>
          <tbody>
            {days.map(([d, u]) => (
              <tr key={d} className="border-t border-oat-200">
                <td>{d}</td>
                <td>{Object.entries(u.calls).map(([m, n]) => `${m.replace("gemini-", "")}×${n}`).join("、") || "0"}</td>
                <td>{u.failures}</td>
                <td>{u.tokens.toLocaleString()}</td>
                <td>{u.exhausted.join("、")}</td><td>{u.decisions ?? 0}{u.decisionFails ? `（失敗 ${u.decisionFails}）` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">最近變動</h2>
        <ul className="space-y-1 text-xs">
          {(data.history ?? []).slice(0, 30).map((c, i) => (
            <li key={i}>
              {c.at}・{c.type === "new" ? "🆕 新品牌" : c.type === "update" ? "✏️ 更新" : "➕ 來源"}・<a href={`/brand/${c.slug}`} className="underline">{c.brand}</a>
              {c.note ? `（${c.note}）` : ""}・<a href={c.url} target="_blank" rel="noopener noreferrer" className="text-mute underline">原文</a>
            </li>
          ))}
        </ul>
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">最近讀過的文章</h2>
        <ul className="space-y-1 text-xs">
          {seenList.map(([url, s]) => (
            <li key={url} className="truncate">
              {s.at}・{s.result}・<a href={url} target="_blank" rel="noopener noreferrer" className="text-mute underline">{url}</a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
