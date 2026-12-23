"use client";

import { useEffect, useMemo, useState } from "react";
import type { Offer } from "./offers";
import { buildCtx, type Ctx } from "./filter";
import { useWhere } from "./prefs";
import { loadRows, type Row } from "./where";

/** 依使用者的地點，算出每個品牌的最近分店距離、在不在選的地區（分店資料整頁共用一份） */
export function useCtx(offers: Offer[], party = false) {
  const w = useWhere();
  const [rows, setRows] = useState<Row[] | null>(null);
  // 分店資料載入失敗：不要當成「附近一家都沒有」，照沒設地點的樣子列全部，並告訴使用者
  const [failed, setFailed] = useState(false);
  const need = Boolean(w.pos || w.area);
  useEffect(() => {
    if (!need) return;
    loadRows()
      .then((r) => {
        setRows(r);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [need]);

  const ctx: Ctx = useMemo(() => buildCtx(offers, rows, w, party), [rows, w, offers, party]);

  return { ctx, where: w, loading: need && !rows && !failed, failed: need && !rows && failed };
}
