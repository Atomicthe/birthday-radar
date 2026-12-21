// 菜單價錢：前後端共用的地區定義（價目表常分北、中、南）
export type Region = "north" | "central" | "south" | "east" | "all" | "unknown";
export const REGION_LABEL: Record<Region, string> = { north: "北部", central: "中部", south: "南部", east: "東部", all: "全台", unknown: "未標示地區" };

/** 縣市 → 地區 */
export function regionOfCity(city: string): Region {
  if (/臺北|台北|新北|基隆|桃園|新竹|宜蘭/.test(city)) return "north";
  if (/苗栗|臺中|台中|彰化|南投|雲林/.test(city)) return "central";
  if (/嘉義|臺南|台南|高雄|屏東/.test(city)) return "south";
  if (/花蓮|臺東|台東/.test(city)) return "east";
  return "unknown";
}

/** /api/drink-menus 的一列：[品牌 key, 地區, 品名, 中杯, 大杯, 單一杯型, 熱飲(1/0)] */
export type MenuRow = [string, Region, string, number, number, number, 0 | 1];

/** 依地區挑價目：同地區 → 全台 → 未標示 → 其他地區（要標出是哪一區） */
export function pickRegion(rows: MenuRow[], region: Region): { rows: MenuRow[]; region: Region } {
  for (const r of [region, "all", "unknown"] as Region[]) {
    const hit = rows.filter((x) => x[1] === r);
    if (hit.length) return { rows: hit, region: r };
  }
  const first = rows[0]?.[1] ?? "unknown";
  return { rows: rows.filter((x) => x[1] === first), region: first };
}
export const priceOf = (r: MenuRow) => r[4] || r[5] || r[3]; // 大杯優先（手搖最常點大杯）
