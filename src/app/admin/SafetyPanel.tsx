import { revalidatePath } from "next/cache";
import type { BackupState } from "@/lib/agents/backup";
import type { GscState } from "@/lib/agents/gsc";
import type { ReportsState, TipDecision } from "@/lib/agents/reports";
import type { Offer } from "@/lib/offers";
import { listAsks, readJson, writeJson } from "@/lib/store";

const box = "rounded-2xl border border-oat-300/70 bg-card p-4";
const hoursSince = (iso: string) => (Date.now() - Date.parse(iso)) / 3600_000;
const fmt = (iso: string) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });

/** 站長確認網友的「App 裡另有優惠」：只寫 tip-decisions（agent 只讀這筆，不會互相蓋掉），下一輪 agent 套用到品牌頁 */
async function decide(form: FormData) {
  "use server";
  const id = Number(form.get("id"));
  const ok = form.get("ok") === "1";
  const slug = String(form.get("slug") ?? "");
  const text = String(form.get("text") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!Number.isFinite(id) || !/^[a-z0-9-]{1,80}$/.test(slug) || (ok && text.length < 4)) return;
  const list = (await readJson<TipDecision[]>("tip-decisions")) ?? [];
  if (!list.some((d) => d.id === id)) list.push({ id, slug, text, ok, at: new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10) });
  await writeJson("tip-decisions", list.slice(-1000));
  revalidatePath("/admin");
}

export default async function SafetyPanel({ offers }: { offers: Offer[] }) {
  const [backup, mailTest, reports, decisions, gsc, asks] = await Promise.all([
    readJson<BackupState>("backup-at").catch(() => null),
    readJson<{ at: string; ok: boolean; why?: string }>("mail-test").catch(() => null),
    readJson<ReportsState>("reports-state").catch(() => null),
    readJson<TipDecision[]>("tip-decisions").catch(() => null),
    readJson<GscState>("gsc").catch(() => null),
    listAsks(60).catch(() => []),
  ]);
  const decided = new Set((decisions ?? []).map((d) => d.id));
  const pending = (reports?.pending ?? []).filter((p) => !decided.has(p.id));
  const backupAge = backup ? hoursSince(backup.at) : Infinity;
  const doubted = offers.filter((o) => o.doubtAt);
  const votes = Object.entries(reports?.votes ?? {})
    .map(([slug, v]) => ({ slug, brand: offers.find((o) => o.slug === slug)?.brand ?? slug, ok: v.ok.length, gone: v.gone.length }))
    .sort((a, b) => b.gone - a.gone)
    .slice(0, 15);

  return (
    <>
      <section className={box}>
        <h2 className="mb-2 font-semibold">安全網：備份與警示信</h2>
        <ul className="space-y-1 text-xs">
          <li>
            {backupAge < 30 ? "✅" : "⚠️"} 加密備份：
            {backup ? `${fmt(backup.at)}・${backup.keys} 筆・${(backup.bytes / 1024).toFixed(0)} KB（GitHub Actions → 那次執行 → Artifacts，保留 30 天）` : "還沒有備份（GitHub Actions 跑過一次後會有）"}
            {backup && backupAge >= 30 && "・超過 30 小時沒有新備份"}
          </li>
          <li>
            {mailTest?.ok ? "✅" : "⚠️"} 警示信：
            {mailTest ? `${fmt(mailTest.at)} 測試${mailTest.ok ? "成功" : `失敗（${mailTest.why}）`}` : "還沒測試過（GitHub Actions 手動執行，勾「寄測試信」填 1）"}
          </li>
        </ul>
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">網友回報</h2>
        <p className="text-xs text-mute">
          處理到第 {reports?.lastId ?? 0} 則・自動擋掉 {reports?.dropped ?? 0} 則・標示「可能沒有了」{doubted.length} 個品牌{doubted.length ? `（${doubted.map((o) => o.brand).join("、")}）` : ""}
        </p>
        {votes.length > 0 && (
          <p className="mt-1 text-xs">
            最近 60 天：{votes.map((v) => `${v.brand} 👍${v.ok}／👎${v.gone}`).join("・")}
          </p>
        )}
        <h3 className="mt-3 text-xs font-semibold">📱 App／會員優惠補充，等你確認（{pending.length}）</h3>
        {pending.length ? (
          <ul className="mt-1 space-y-2">
            {pending.slice(0, 30).map((p) => (
              <li key={p.id} className="rounded-xl bg-oat-200/60 p-2 text-xs">
                <form action={decide} className="space-y-1">
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="slug" value={p.slug} />
                  <p>
                    <a href={`/brand/${p.slug}`} className="font-semibold underline">{p.brand}</a>・{p.at}・AI 初審 {p.score}
                  </p>
                  <p className="text-mute">原文：{p.text}</p>
                  <input name="text" defaultValue={p.text.slice(0, 120)} className="w-full rounded-lg border border-oat-300 bg-card px-2 py-1" aria-label="公開的文字（可以修改）" />
                  <div className="flex gap-2">
                    <button name="ok" value="1" className="rounded-full bg-leaf px-3 py-1 text-on-accent">通過（公開，標未查證）</button>
                    <button name="ok" value="0" className="rounded-full border border-oat-300 px-3 py-1">不通過</button>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-mute">目前沒有。</p>
        )}
        <p className="mt-2 text-[11px] text-mute">通過後，下一輪 agent（幾個小時內）會放到品牌頁並更新頁面。</p>
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">幫我找這家（網友請網站找的店）</h2>
        {asks.length ? (
          <ul className="space-y-1 text-xs">
            {asks.map((a) => (
              <li key={a.key}>
                {{ wait: "⏳", found: "✅", none: "—", bad: "🚫" }[a.status]} {a.day}・{a.slug ? <a href={`/brand/${a.slug}`} className="underline">{a.name}</a> : a.name}
                <span className="text-mute">{a.status === "wait" ? "・排隊中" : a.note && `・${a.note}`}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-mute">目前沒有。</p>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-2 font-semibold">Search Console（每週）</h2>
        {!gsc ? (
          <p className="text-xs text-mute">還沒設定（GitHub Secrets 加 GSC_KEY 後，下一輪會開始抓）。</p>
        ) : (
          <div className="space-y-2 text-xs">
            <p>
              {fmt(gsc.at)}・{gsc.range}・曝光 {gsc.totals.impressions}・點擊 {gsc.totals.clicks}
              {gsc.error && <span className="text-red-700">・⚠️ {gsc.error}</span>}
            </p>
            {gsc.weak.length > 0 && <p>曝光多點擊少（已排重新查證）：{gsc.weak.slice(0, 15).map((w) => `${w.brand}（曝光 ${w.impressions}、點擊率 ${(w.ctr * 100).toFixed(1)}%、第 ${w.position} 名）`).join("・")}</p>}
            {gsc.wanted.length > 0 && <p>有人在搜、網站還沒有（已排進連鎖品牌清單）：{gsc.wanted.slice(0, 20).map((w) => `${w.name}（${w.impressions}）`).join("・")}</p>}
            {gsc.queries.length > 0 && <p className="text-mute">熱門搜尋：{gsc.queries.slice(0, 15).map((q) => `${q.query}（${q.impressions}）`).join("・")}</p>}
          </div>
        )}
      </section>
    </>
  );
}
