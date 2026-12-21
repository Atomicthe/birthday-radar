"use client";

import { useEffect, useMemo, useState } from "react";
import { distance } from "./geo";
import type { Offer } from "./offers";
import type { Ctx } from "./filter";
import { useWhere } from "./prefs";
import { loadRows, type Row } from "./where";

/** 依使用者的地點，算出每個品牌的最近分店距離、在不在選的地區（分店資料整頁共用一份） */
export function useCtx(offers: Offer[], party = false) {
  const w = useWhere();
  const [rows, setRows] = useState<Row[] | null>(null);
  const need = Boolean(w.pos || w.area);
  useEffect(() => {
    if (need) loadRows().then(setRows).catch(() => setRows([]));
  }, [need]);

  const ctx: Ctx = useMemo(() => {
    const dist = new Map<string, number>();
    const area = new Map<string, { n: number; confirmed: boolean }>();
    if (rows && w.pos) {
      for (const r of rows) {
        if (r[4] == null || r[5] == null) continue;
        const m = distance(w.pos, { lat: r[4], lon: r[5] });
        if (m < (dist.get(r[0]) ?? Infinity)) dist.set(r[0], m);
      }
    }
    if (rows && w.area) {
      const { city, district } = w.area;
      for (const r of rows) if (r[2] === city && (!district || r[3] === district)) area.set(r[0], { n: (area.get(r[0])?.n ?? 0) + 1, confirmed: true });
      // 還沒有分店資料、但文章或官網提到在這個縣市有店的品牌：列進來但標「位置未確認」
      const withBranches = new Set(rows.map((r) => r[0]));
      for (const o of offers) if (!withBranches.has(o.slug) && o.cities?.some((c) => c.replace(/台/g, "臺") === city)) area.set(o.slug, { n: 0, confirmed: false });
    }
    return { hasPos: Boolean(w.pos && rows), hasArea: Boolean(w.area && rows), dist, area, party };
  }, [rows, w.pos, w.area, offers, party]);

  return { ctx, where: w, loading: need && !rows };
}
