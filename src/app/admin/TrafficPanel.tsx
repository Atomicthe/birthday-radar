import type { Change } from "@/lib/agents/merge";
import type { Row, Traffic } from "@/lib/agents/traffic";
import type { Offer } from "@/lib/offers";

/**
 * 後台「流量與觀察」：Vercel Web Analytics（GitHub Actions 每小時抓一次存進資料庫）、
 * 內容成長、各項免費額度。圖表單色 var(--c-chart)（已過色彩檢查），每根長條滑過有數字。
 */

const box = "rounded-2xl border border-oat-300/70 bg-card p-4";
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const fmtN = (n: number) => n.toLocaleString("zh-TW");

const PAGE_NAME: Record<string, string> = {
  "/": "首頁",
  "/offers": "找優惠",
  "/drinks": "手搖雷達",
  "/deals": "餐廳優惠（不用生日）",
  "/market": "超市・超商優惠",
  "/party": "聚餐",
  "/near": "附近",
  "/area": "依地區",
  "/me": "我的生日",
  "/cake": "蛋糕",
  "/veg": "素食",
  "/news": "壽星雷達報",
  "/about": "關於",
};
function referrerName(h: string) {
  if (!h) return "直接進入（網址、書籤、App 內開啟）";
  if (/google\./.test(h)) return "Google 搜尋";
  if (/bing\./.test(h)) return "Bing";
  if (/yahoo\./.test(h)) return "Yahoo";
  if (/line\.me|line-apps/.test(h)) return "LINE";
  if (/facebook|fb\.com/.test(h)) return "Facebook";
  if (/instagram/.test(h)) return "Instagram";
  if (/threads/.test(h)) return "Threads";
  if (/t\.co$|twitter|x\.com/.test(h)) return "X";
  if (/dcard/.test(h)) return "Dcard";
  if (/ptt/.test(h)) return "PTT";
  if (/birthday-radar/.test(h)) return "站內";
  return h;
}
/** 最近 n 天的台灣日期（頁面產生當下算） */
const lastDays = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.now() + 8 * 3600_000 - (n - 1 - i) * 86400_000).toISOString().slice(0, 10));
const DEVICE: Record<string, string> = { mobile: "📱 手機", desktop: "💻 電腦", tablet: "平板" };

/** 橫向長條排行：單色、標籤在左、數字在右（文字用一般字色） */
function Ranked({ title, rows, label, empty = "還沒有資料" }: { title: string; rows: Row[]; label?: (k: string) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className={box}>
      <h3 className="mb-2 font-semibold">{title}</h3>
      {rows.length ? (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-[12px]" title={`${label ? label(r.k) : r.k}：${fmtN(r.n)}`}>
              <span className="truncate">{label ? label(r.k) : r.k}</span>
              <span className="tabular-nums text-mute">{fmtN(r.n)}</span>
              <span className="col-span-2 h-1.5 rounded-full bg-oat-200">
                <span className="block h-1.5 rounded-full bg-[var(--c-chart)]" style={{ width: `${Math.max(2, (r.n / max) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-mute">{empty}</p>
      )}
    </div>
  );
}

/** 小直條圖（每天新增品牌）：滑過看數字 */
function MiniBars({ title, rows }: { title: string; rows: Row[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const total = rows.reduce((n, r) => n + r.n, 0);
  return (
    <div className={box}>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="font-semibold">{title}</h3>
        <span className="text-[11px] text-mute">共 {fmtN(total)}・最高 {fmtN(max)}</span>
      </div>
      <div className="flex h-20 items-end gap-[2px] border-b border-oat-300" role="img" aria-label={`${title}，共 ${total}`}>
        {rows.map((r) => (
          <div key={r.k} className="group relative flex h-full flex-1 items-end">
            <div className="w-full rounded-t-[4px] bg-[var(--c-chart)]" style={{ height: `${r.n ? Math.max(4, (r.n / max) * 100) : 0}%` }} />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[11px] text-oat group-hover:block">
              {r.k}・{fmtN(r.n)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-mute">
        <span>{rows[0]?.k}</span>
        <span>{rows.at(-1)?.k}</span>
      </div>
    </div>
  );
}

/** 每日瀏覽：直條、從底部長出、滑過顯示日期與瀏覽／訪客；只標最高值與首尾日期 */
function DailyBars({ daily }: { daily: Traffic["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.views));
  return (
    <div className={box}>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="font-semibold">每日瀏覽（近 30 天）</h3>
        <span className="text-[11px] text-mute">最高 {fmtN(max)}・滑過看每天數字</span>
      </div>
      <div className="flex h-36 items-end gap-[2px] border-b border-oat-300" role="img" aria-label={`近 30 天每日瀏覽，最高 ${max} 次`}>
        {daily.map((d) => (
          <div key={d.d} className="group relative flex h-full flex-1 items-end">
            <div className="w-full rounded-t-[4px] bg-[var(--c-chart)] opacity-90 transition group-hover:opacity-100" style={{ height: `${d.views ? Math.max(2, (d.views / max) * 100) : 0}%` }} />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[11px] text-oat group-hover:block">
              {md(d.d)}・瀏覽 {fmtN(d.views)}・訪客 {fmtN(d.visitors)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-mute">
        <span>{daily[0] ? md(daily[0].d) : ""}</span>
        <span>{daily.at(-1) ? md(daily.at(-1)!.d) : ""}</span>
      </div>
      <details className="mt-2 text-[11px] text-mute">
        <summary className="cursor-pointer">看表格</summary>
        <table className="mt-1 w-full tabular-nums">
          <thead>
            <tr className="text-left">
              <th>日期</th>
              <th className="text-right">瀏覽</th>
              <th className="text-right">訪客</th>
            </tr>
          </thead>
          <tbody>
            {[...daily].reverse().map((d) => (
              <tr key={d.d}>
                <td>{md(d.d)}</td>
                <td className="text-right">{fmtN(d.views)}</td>
                <td className="text-right">{fmtN(d.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export default function TrafficPanel({
  traffic,
  offers,
  articles,
  history,
  counts,
}: {
  traffic: Traffic | null;
  offers: Offer[];
  articles: { slug: string; title: string; date: string }[];
  history: Change[];
  counts: { deals: number; news: number; menus: number; drinkBrands: number; general: number; generalBrands: number };
}) {
  const brandName = new Map(offers.map((o) => [o.slug, o.brand]));
  const articleName = new Map(articles.map((a) => [a.slug, a.title]));
  const pageName = (p: string) => {
    if (PAGE_NAME[p]) return PAGE_NAME[p];
    const [, a, b] = p.split("/");
    if (a === "brand") return `品牌：${brandName.get(b) ?? b}`;
    if (a === "news") return `文章：${articleName.get(b) ?? b}`;
    if (a === "category") return `類別：${b}`;
    if (a === "tag") return `標籤：${b}`;
    if (a === "month") return `${b} 月壽星`;
    if (a === "area") return `地區：${decodeURIComponent(p.slice(6))}`;
    return p;
  };
  const daily = traffic?.daily ?? [];
  const sum = (l: typeof daily) => l.reduce((n, d) => n + d.views, 0);
  const last7 = daily.slice(-7);
  const prev7 = daily.slice(-14, -7);
  const v7 = sum(last7);
  const p7 = sum(prev7);
  const change = p7 ? Math.round(((v7 - p7) / p7) * 100) : null;
  const today = daily.at(-1);
  const brands30 = (traffic?.pages30 ?? []).filter((r) => r.k.startsWith("/brand/")).slice(0, 10);
  const news30 = (traffic?.pages30 ?? []).filter((r) => r.k.startsWith("/news/")).slice(0, 10);
  const search = (traffic?.referrers ?? []).filter((r) => /google\.|bing\.|yahoo\./.test(r.k)).reduce((n, r) => n + r.n, 0);
  const refTotal = (traffic?.referrers ?? []).reduce((n, r) => n + r.n, 0);
  // 內容成長：最近 14 天每天新增幾個品牌
  const days14 = lastDays(14);
  const newByDay = days14.map((d) => ({ k: md(d), n: history.filter((c) => c.type === "new" && (c.at ?? "").slice(0, 10) === d).length }));

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">📈 流量與觀察</h2>
      {!traffic ? (
        <p className="rounded-2xl bg-oat-200/70 p-3 text-xs">
          還沒有流量資料：GitHub repo 的 Secrets 加上 <b>VERCEL_TOKEN</b> 之後，agent 每小時會抓一次 Vercel Web Analytics 和額度用量。
        </p>
      ) : (
        <>
          <p className="text-[11px] text-mute">
            來源：Vercel Web Analytics（不用 cookie 的匿名統計）・更新於 {new Date(traffic.at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })}・每日以 UTC 日期分（台灣早上 8 點換日）
            {traffic.error ? `・⚠️ ${traffic.error}` : ""}
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["今天瀏覽／訪客", today ? `${fmtN(today.views)}／${fmtN(today.visitors)}` : "—", ""],
              ["近 7 天瀏覽", fmtN(v7), change === null ? "" : `比前 7 天 ${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}%`],
              ["近 30 天瀏覽", fmtN(sum(daily)), `每天平均 ${fmtN(Math.round(sum(daily) / Math.max(1, daily.length)))}`],
              ["搜尋引擎帶來", refTotal ? `${Math.round((search / refTotal) * 100)}%` : "—", "近 30 天（Google、Bing、Yahoo）"],
            ].map(([k, v, sub]) => (
              <div key={k} className={box}>
                <div className="text-xs text-mute">{k}</div>
                <div className="text-2xl font-bold tabular-nums">{v}</div>
                {sub && <div className="text-[11px] text-mute">{sub}</div>}
              </div>
            ))}
          </div>
          <DailyBars daily={daily} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Ranked title="熱門頁面（近 7 天）" rows={traffic.pages7.slice(0, 12)} label={pageName} />
            <Ranked title="從哪裡來（近 30 天）" rows={traffic.referrers} label={referrerName} />
            <Ranked title="熱門品牌頁（近 30 天）" rows={brands30} label={pageName} empty="還沒有人看品牌頁" />
            <Ranked title="熱門文章（近 30 天）" rows={news30} label={pageName} empty="還沒有文章被看過" />
            <Ranked title="裝置（近 30 天）" rows={traffic.devices} label={(k) => DEVICE[k] ?? k} />
            <Ranked title="國家／地區（近 30 天）" rows={traffic.countries} label={(k) => (k === "TW" ? "🇹🇼 台灣" : k)} />
            {traffic.utm.length > 0 && <Ranked title="活動連結 utm_source（近 30 天）" rows={traffic.utm} />}
          </div>
        </>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <MiniBars title="每天新增品牌（近 14 天）" rows={newByDay} />
        <div className={box}>
          <h3 className="mb-2 font-semibold">內容數量</h3>
          <ul className="grid grid-cols-2 gap-1 text-[13px]">
            <li>壽星優惠品牌：<b>{offers.filter((o) => !o.expired).length}</b></li>
            <li>餐廳一般優惠（不用生日）：<b>{counts.general}</b> 則、{counts.generalBrands} 個品牌</li>
            <li>手搖品牌：<b>{counts.drinkBrands}</b></li>
            <li>本週手搖優惠：<b>{counts.deals}</b></li>
            <li>品牌新品（60 天）：<b>{counts.news}</b></li>
            <li>有價目表的品牌：<b>{counts.menus}</b></li>
            <li>文章：<b>{articles.length}</b></li>
          </ul>
        </div>
      </div>

      {traffic?.usage && (
        <div className={box}>
          <h3 className="mb-1 font-semibold">Vercel 免費額度（近 30 天，整個團隊共用）</h3>
          <p className="mb-2 text-[11px] text-mute">更新於 {new Date(traffic.usage.at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })}・超過 70% 標橘色、90% 標紅色</p>
          <ul className="space-y-2">
            {traffic.usage.items.map((u) => {
              const level = u.percent >= 90 ? "⛔ 快用完" : u.percent >= 70 ? "⚠️ 偏高" : "";
              return (
                <li key={u.name} className="text-[12px]">
                  <div className="flex justify-between gap-2">
                    <span>
                      {u.name} {level && <b className={u.percent >= 90 ? "text-red-600" : "text-warn"}>{level}</b>}
                    </span>
                    <span className="tabular-nums text-mute">
                      {u.used.toFixed(u.unit === "GB" ? 2 : 0)}／{u.included} {u.unit}（{u.percent.toFixed(1)}%）{u.mine !== undefined ? `・本站 ${u.mine.toFixed(u.unit === "GB" ? 2 : 0)}` : ""}
                    </span>
                  </div>
                  <span className="mt-0.5 block h-1.5 rounded-full bg-oat-200">
                    <span className={`block h-1.5 rounded-full ${u.percent >= 90 ? "bg-red-600" : u.percent >= 70 ? "bg-warn" : "bg-[var(--c-chart)]"}`} style={{ width: `${Math.min(100, Math.max(1, u.percent))}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
