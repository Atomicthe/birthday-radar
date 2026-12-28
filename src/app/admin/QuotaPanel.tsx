import type { Usage } from "@/lib/agents/gemini";
import type { Plan } from "@/lib/agents/governor";
import { capacity, fitBook, JOB_LABEL, short, usedOf, type Job, type ModelQuota, type QuotaBook } from "@/lib/agents/quota";
import type { QuietLog } from "@/lib/agents/quiet";
import type { AuditState } from "@/lib/agents/audit";
import type { ArticleState } from "@/lib/agents/writer";
import { readJson } from "@/lib/store";

const box = "rounded-xl border border-oat-300/70 bg-card p-4";
const TIER = { lite: "🐎 量大", flash: "✍️ 寫文章", extra: "🔎 支援" } as const;
const STATE: Record<ModelQuota["state"], string> = { ok: "使用中", new: "等考試", alias: "別名（共用額度）", nofree: "沒有免費額度", gone: "已下架", weak: "考試沒過" };
const SRC = { google: "Google 說的", learned: "實測", guess: "預設值" } as const;
const read = <T,>(key: string) => readJson<T>(key).catch(() => null);

/** 額度管理員＋對照巡查員：上限怎麼學來的、今天花在哪裡、查到什麼 */
export default async function QuotaPanel({ usage, plan, articles }: { usage: Usage | null; plan: Plan | null; articles: ArticleState | null }) {
  const [saved, quiet, audit] = await Promise.all([read<QuotaBook>("quota"), read<QuietLog[]>("quiet"), read<AuditState>("audit")]);
  const book = fitBook(saved);
  const days = Object.entries(usage ?? {}).sort((a, b) => b[0].localeCompare(a[0]));
  const [day, today] = days[0] ?? [];
  const used = usedOf(today);
  const cap = capacity(book);
  const jobs = Object.entries(today?.jobs ?? {}).sort((a, b) => b[1] - a[1]) as [Job, number][];
  const models = Object.entries(book.models).sort(([, a], [, b]) => b.rpd - a.rpd);
  const using = models.filter(([, q]) => q.state === "ok");
  const others = models.filter(([, q]) => q.state !== "ok");
  const flags = Object.values(audit?.flags ?? {}).sort((a, b) => b.at.localeCompare(a.at));
  const held = Object.values(articles?.held ?? {}).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
  return (
    <>
      <section className={`${box} space-y-3`}>
        <h2 className="font-semibold">🔋 AI 免費額度（自動學上限）</h2>
        <p>
          今天用了 <b>{used}</b>／{cap} 次（{cap ? Math.round((used / cap) * 100) : 0}%）・判斷題 {(today?.decisions ?? 0).toLocaleString()}／{book.decision.rpd.toLocaleString()} 次（每分鐘 {book.decision.tpm.toLocaleString()} 個 token）{day && <span className="text-xs text-mute">（額度日 {day}，台灣下午 3～4 點換日）</span>}
        </p>
        {jobs.length > 0 && <p className="text-xs">花在：{jobs.map(([j, n]) => `${JOB_LABEL[j] ?? j} ${n}`).join("・")}</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-mute"><tr><th>模型</th><th>用途</th><th>今天／每天上限</th><th>每分鐘</th><th>上限來源</th></tr></thead>
            <tbody>
              {using.map(([m, q]) => (
                <tr key={m} className="border-t border-oat-200 align-top">
                  <td>{short(m)}</td>
                  <td>{TIER[q.tier]}</td>
                  <td>{today?.calls[m] ?? 0}／{q.rpd}</td>
                  <td>{q.rpm}</td>
                  <td>{SRC[q.src]}{q.at ? `（${q.at}）` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-mute">「預設值」表示還沒碰過上限；碰到時 Google 會說數字，就自動改成真的。</p>
        {others.length > 0 && (
          <details className="text-xs text-mute">
            <summary className="cursor-pointer">沒在用的模型（{others.length}）</summary>
            <ul className="list-disc pl-5">{others.map(([m, q]) => <li key={m}>{short(m)}：{STATE[q.state]}{q.of ? `，同 ${short(q.of)}` : ""}{q.why ? `・${q.why}` : ""}</li>)}</ul>
          </details>
        )}
        {plan?.level !== undefined && <p className="text-xs text-mute">加班程度 {plan.level}／3（昨天沒用完就加一級、用太快就減一級）・每輪替對照原文留 {plan.keep} 次</p>}
        {book.log.length > 0 && (
          <details className="text-xs text-mute">
            <summary className="cursor-pointer">上限和模型的變動（{book.log.length}）</summary>
            <ul className="list-disc pl-5">{book.log.map((x) => <li key={x.at + x.text}>{x.at}・{x.text}</li>)}</ul>
          </details>
        )}
      </section>

      <section className={`${box} space-y-3`}>
        <h2 className="font-semibold">🔍 對照巡查員（文章和優惠回原文對一次）</h2>
        {quiet?.length ? (
          <ul className="space-y-1 text-xs">
            {quiet.slice(0, 6).map((q) => (
              <li key={q.at}>
                <details>
                  <summary className="cursor-pointer">{new Date(q.at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}・{q.text}</summary>
                  <ul className="list-disc pl-5 text-mute">{q.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-mute">還沒有資料（GitHub 下一輪執行後出現）。</p>
        )}
        {held.length > 0 && (
          <div className="text-xs">
            <p className="font-semibold text-warn">沒發或下架的文章</p>
            <ul className="list-disc pl-5">{held.map((h) => <li key={h.at + h.title}>{h.at}・{h.title}（{h.n} 次）：{h.why.slice(0, 3).join("；")}</li>)}</ul>
          </div>
        )}
        {flags.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-warn">原文對不上、請你看一下的壽星優惠（{flags.length}）</summary>
            <ul className="list-disc pl-5">{flags.slice(0, 40).map((f) => <li key={f.text}>{f.at}・{f.text}{f.n > 1 ? `（${f.n} 次）` : ""}</li>)}</ul>
          </details>
        )}
      </section>
    </>
  );
}
