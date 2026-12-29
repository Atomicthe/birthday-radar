import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { finishedAt, rested, STEP } from "../scripts/due.mjs";
import { checkMenus, type MenuState } from "../src/lib/agents/menus";
import { shape } from "../src/lib/agents/neon-budget";
import { allowance, FLASH_KEEP, lastHours } from "../src/lib/agents/quota";

const H = 3600_000;
const at = Date.parse("2026-12-29T04:00:00Z");
const job = (conclusion: string, end = "2026-12-29T04:00:00Z") => ({ completed_at: end, steps: [{ name: "npm ci", conclusion: "success" }, { name: STEP, conclusion }] });

test("休息夠久才跑：被略過、失敗、還沒結束的都不算跑過", () => {
  assert.equal(finishedAt([job("success")]), at);
  assert.equal(finishedAt([job("skipped")]), 0);
  assert.equal(finishedAt([job("failure")]), 0);
  assert.equal(finishedAt([{ completed_at: null, steps: [{ name: STEP, conclusion: null }] }]), 0);
  assert.equal(finishedAt([]), 0);
  assert.equal(rested(at, at + 2.9 * H, 3), false);
  assert.equal(rested(at, at + 3 * H, 3), true);
  assert.equal(rested(0, at, 3), true, "從來沒跑過就跑");
});

test("排程設定：步驟名字對得上，每個花時間的步驟都會看「夠久了嗎」", () => {
  const yml = readFileSync(new URL("../.github/workflows/agent.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const steps = yml.split(/\n {6}- /).slice(1);
  const agent = steps.find((s) => s.startsWith(`name: ${STEP} #`));
  assert.ok(agent, "agent.yml 的步驟名字要跟 due.mts 一樣");
  for (const s of steps.filter((x) => /npm ci|scripts\/agent\.mts|id: budget/.test(x))) assert.match(s, /if: steps\.due\.outputs\.go != '0'/);
  // 一輪最多 30＋25 分鐘、至少休息 3 小時：就算 GitHub 每次都準時觸發，一天也不到 6 小時
  const num = (k: string) => Number(yml.match(new RegExp(`${k}: "([\\d.]+)"`))![1]);
  assert.equal(num("LOOP_HOURS"), 0);
  const round = (30 + num("QUIET_MINUTES") + 3) / 60;
  assert.ok((24 / (round + num("REST_HOURS"))) * round < 6);
});

test("一天只有幾輪：額度份量算到下一輪開始前，資料庫預算也照間隔放大", () => {
  assert.equal(allowance(1200, 0, 1, 5), 250);
  assert.equal(allowance(1200, 5, 1, 5), 500);
  assert.equal(allowance(1200, 19, 1, 5), 1200);
  // 一天 4～5 輪、每輪把份量用完，額度就能用到九成以上
  for (const hours of [[1, 7, 13, 19], [3, 9, 16, 22], [0, 5, 10, 15, 21]]) assert.ok(allowance(1100, hours.at(-1)!, 1, 5) >= 1100 * 0.9);
  assert.ok(lastHours(20) && !lastHours(19), "文章還沒寫時 gemini.ts 用 19 點的規則替它留 Flash");
  assert.ok(FLASH_KEEP > 0);
  assert.equal(shape(5 * 5 - 6).minutes, 30);
});

test("菜單檢查：一輪看不完全部時，最久沒看的先，不會每天都只看前面幾個", async () => {
  const brands = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`b${i}`, { name: `茶 ${i}`, site: `https://b${i}.test/`, count: 10 - i }]));
  const old = globalThis.fetch;
  globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  try {
    const menus: MenuState = {};
    const seen = new Set<string>();
    for (const day of ["2026-12-20", "2026-12-21", "2026-12-22"]) {
      await checkMenus({ json: async () => ({}) } as never, { brands } as never, menus, day, () => 9e9, 3, () => true);
      for (const [k, m] of Object.entries(menus)) if (m.checkAt === day) seen.add(k);
    }
    assert.equal(seen.size, 7);
  } finally {
    globalThis.fetch = old;
  }
});
