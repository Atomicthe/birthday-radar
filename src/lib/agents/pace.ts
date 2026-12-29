/**
 * 兩輪大約隔幾小時（agent.yml 的 ROUND_HOURS；沒設＝每小時一輪）。
 * 額度份量、資料庫預算、次要步驟多久試一次都照這個算：隔得久，一輪就可以多做一點。
 */
const n = Number(process.env.ROUND_HOURS || 1);
export const ROUND_HOURS = Number.isFinite(n) ? Math.min(12, Math.max(1, n)) : 1;
