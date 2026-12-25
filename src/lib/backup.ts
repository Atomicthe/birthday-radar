import { MAX_EXTRA, parseExtras } from "./extras-list";
import { MAX_ITEMS, parseSaved } from "./my-items";
import { parseRecent } from "./recent-list";

/**
 * 換手機、換瀏覽器：把存在這台裝置的資料存成一個檔案，在另一台打開就接著用。
 * 檔案只在使用者手上，不經過網站。不含定位（那是現在在哪裡，換手機沒有意義）。
 */
const LISTS = { "br:members": 300, "br:claimed": 300, "br:picks": 60 } as const;
export const BACKUP_KEYS = ["br:birthday", "br:area", "br:plan-dates", "br:items", "br:extra", "br:recent", ...Object.keys(LISTS)];
export type Backup = { app: "birthday-radar"; v: 1; at: string; data: Record<string, string> };
type Get = (key: string) => string | null;

export function makeBackup(get: Get, at: string): Backup {
  return { app: "birthday-radar", v: 1, at, data: Object.fromEntries(BACKUP_KEYS.flatMap((k) => (get(k) ? [[k, get(k)!]] : []))) };
}
const json = (raw: string | null | undefined): unknown => {
  try {
    return JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
};
const strings = (raw: string | null | undefined) => {
  const v = json(raw);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length < 120) : [];
};
const plain = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** 檔案可能不是我們的、或被改過：看不懂就回 null */
export function readBackup(text: string): Backup | null {
  if (text.length > 500_000) return null;
  const v = json(text);
  return plain(v) && v.app === "birthday-radar" && plain(v.data) ? { app: "birthday-radar", v: 1, at: typeof v.at === "string" ? v.at.slice(0, 10) : "", data: Object.fromEntries(Object.entries(v.data).filter((x): x is [string, string] => BACKUP_KEYS.includes(x[0]) && typeof x[1] === "string")) } : null;
}

/** 併進這台：清單是「兩邊加起來」，不會把這台原本有的弄不見；生日、地區用檔案裡的 */
export function mergeBackup(get: Get, b: Backup): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, max] of Object.entries(LISTS)) {
    const more = strings(b.data[k]);
    if (more.length) out[k] = JSON.stringify([...new Set([...strings(get(k)), ...more])].slice(0, max));
  }
  const items = parseSaved(b.data["br:items"] ?? null);
  if (items.length) {
    const mine = parseSaved(get("br:items"));
    const have = new Set(mine.map((x) => x.k));
    out["br:items"] = JSON.stringify([...mine, ...items.filter((x) => !have.has(x.k))].slice(0, MAX_ITEMS));
  }
  const extra = parseExtras(b.data["br:extra"] ?? null);
  if (extra.length) {
    const mine = parseExtras(get("br:extra"));
    const have = new Set(mine.map((x) => x.t));
    out["br:extra"] = JSON.stringify([...mine, ...extra.filter((x) => !have.has(x.t))].slice(0, MAX_EXTRA));
  }
  const bd = json(b.data["br:birthday"]);
  if (plain(bd) && Number.isInteger(bd.m) && Number.isInteger(bd.d) && (bd.m as number) >= 1 && (bd.m as number) <= 12 && (bd.d as number) >= 1 && (bd.d as number) <= 31) out["br:birthday"] = JSON.stringify({ m: bd.m, d: bd.d });
  const area = json(b.data["br:area"]);
  if (plain(area) && typeof area.city === "string" && area.city.length < 10) out["br:area"] = JSON.stringify({ city: area.city, ...(typeof area.district === "string" && area.district.length < 10 && { district: area.district }) });
  const dates = json(b.data["br:plan-dates"]);
  if (plain(dates)) {
    const mine = json(get("br:plan-dates"));
    out["br:plan-dates"] = JSON.stringify({ ...(plain(mine) ? mine : {}), ...Object.fromEntries(Object.entries(dates).filter(([, v]) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))) });
  }
  const recent = parseRecent(b.data["br:recent"] ?? null);
  if (recent.length && !get("br:recent")) out["br:recent"] = JSON.stringify(recent);
  return out;
}
/** 檔案裡有什麼（給人看的一句話） */
export function describeBackup(b: Backup): string {
  const n = (k: string) => strings(b.data[k]).length;
  const items = parseSaved(b.data["br:items"] ?? null).length;
  const extra = parseExtras(b.data["br:extra"] ?? null).length;
  return [json(b.data["br:birthday"]) ? "生日" : "", n("br:picks") && `生日攻略 ${n("br:picks")} 家`, n("br:members") && `我的會員 ${n("br:members")} 家`, items && `超市收藏・追蹤 ${items} 項`, extra && `自己加的 ${extra} 項`].filter(Boolean).join("、") || "沒有資料";
}
