import { readJson } from "@/lib/store";
import { HEALTH_KEY, linkSummary, type HealthState } from "@/lib/agents/health";

const box = "rounded-xl border border-oat-300/70 bg-card p-4";

/** 健檢：資料檢查、入會連結覆蓋率、每週連結檢查（agent 每輪更新） */
export default async function HealthPanel() {
  let h: HealthState | null = null;
  try {
    h = await readJson<HealthState>(HEALTH_KEY);
  } catch {
    // 資料庫連不上：其他區塊會顯示錯誤
  }
  if (!h) return <section className={box}><h2 className="font-semibold">🩺 健檢</h2><p className="text-mute">還沒有資料（agent 跑過一輪後出現）。</p></section>;
  const c = linkSummary(h);
  const a = h.audit;
  const j = h.join;
  const dups = Object.entries(h.dups ?? {});
  const joined = dups.filter(([, d]) => d.merged).sort((x, y) => y[1].at.localeCompare(x[1].at));
  return (
    <section className={`${box} space-y-3`}>
      <h2 className="font-semibold">🩺 健檢</h2>
      {a && (
        <div>
          <p className="text-xs text-mute">資料檢查（{a.at}）</p>
          <p>重複品牌 {a.dupBrands.length} 組・本輪清掉台灣外座標 {a.fixedCoords} 個・分店名對不起來 {a.nameMismatch.length} 筆</p>
          {a.dupBrands.length > 0 && <p className="text-xs text-warn">重複：{a.dupBrands.map((d) => d.join(" / ")).join("；")}</p>}
          {a.nameMismatch.length > 0 && (
            <details className="text-xs text-mute">
              <summary className="cursor-pointer">分店名對不起來（可能抓錯）</summary>
              <p>{a.nameMismatch.join("、")}</p>
            </details>
          )}
        </div>
      )}
      {dups.length > 0 && (
        <div>
          <p className="text-xs text-mute">品管 agent：疑似重複的品牌（每一組只問 AI 一次）</p>
          <p>
            比對過 {dups.length} 組，合併 <b>{joined.length}</b> 組
          </p>
          {joined.length > 0 && <p className="text-xs text-mute">{joined.slice(0, 10).map(([k, d]) => `${d.at} ${k.replace("|", " ＋ ")}（${Math.round(d.p * 100)}%）`).join("；")}</p>}
        </div>
      )}
      {j && (
        <div>
          <p className="text-xs text-mute">入會連結（{j.at}）</p>
          <p>
            要會員的 {j.need} 家，已找到官方入會連結 <b>{j.have}</b> 家（{j.need ? Math.round((j.have / j.need) * 100) : 0}%）
          </p>
          {j.missing.length > 0 && (
            <details className="text-xs text-mute">
              <summary className="cursor-pointer">有官網但還沒找到入會連結的（{j.missing.length}）</summary>
              <p>{j.missing.join("、")}</p>
            </details>
          )}
        </div>
      )}
      <div>
        <p className="text-xs text-mute">連結檢查（每週；上次跑完 {h.linkAt ?? "還沒"}）</p>
        <p>
          正常 {c.ok}・被網站擋（人打得開）{c.blocked}・404 {c.dead}・連不上 {c.down}・robots 不允許 {c.skipped}
        </p>
        {(h.linkActions?.length ?? 0) > 0 && (
          <ul className="mt-1 list-disc pl-5 text-xs">
            {h.linkActions!.slice(0, 10).map((x) => (
              <li key={x.at + x.text}>{x.at} {x.text}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
