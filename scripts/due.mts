// 排程觸發時先問：離上一次真的跑完夠久了嗎？還沒就結束，不安裝套件、不碰資料庫。
// GitHub 的排程時有時無（一天大約觸發 5 次），所以觸發時間設得密，由這裡控制一天實際跑多久。
// 執行（GitHub Actions）：node scripts/due.mts → 在 GITHUB_OUTPUT 寫 go=1 或 go=0
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const STEP = "執行 agent"; // agent.yml 裡那個步驟的名字：有跑到這一步才算真的跑過
type Job = { completed_at?: string | null; steps?: { name: string; conclusion?: string | null }[] };

/** 這次執行真的跑完 agent 的時間（毫秒）；被略過、取消、失敗的不算，讓下一次觸發可以馬上補跑 */
export const finishedAt = (jobs: Job[]): number =>
  Math.max(0, ...jobs.filter((j) => j.completed_at && j.steps?.some((s) => s.name === STEP && s.conclusion === "success")).map((j) => Date.parse(j.completed_at!) || 0));

/** 休息夠久了嗎；從來沒跑過也算 */
export const rested = (last: number, now: number, restHours: number) => !last || now - last >= restHours * 3600_000;

async function main() {
  const { GH_TOKEN, REPO, REST_HOURS } = process.env;
  const rest = Number(REST_HOURS || 3);
  const get = async (path: string) => {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/${path}`, { headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
    return r.json();
  };
  let go = true;
  try {
    const { workflow_runs = [] } = (await get("workflows/agent.yml/runs?status=completed&per_page=15")) as { workflow_runs?: { id: number; updated_at: string }[] };
    let last = 0;
    for (const run of workflow_runs) {
      if (Date.now() - Date.parse(run.updated_at) > rest * 3600_000) break; // 新的排前面：再往下都更早，不用查了
      last = Math.max(last, finishedAt(((await get(`runs/${run.id}/jobs`)) as { jobs?: Job[] }).jobs ?? []));
      if (last) break;
    }
    go = rested(last, Date.now(), rest);
    console.log(last ? `上一次跑完：${new Date(last).toISOString()}，至少休息 ${rest} 小時 → ${go ? "開始" : "這次略過"}` : `最近 ${rest} 小時內沒有跑過 → 開始`);
  } catch (e) {
    console.log(`查不到上一次的紀錄（${(e as Error).message}）→ 照常跑`);
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `go=${go ? 1 : 0}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
