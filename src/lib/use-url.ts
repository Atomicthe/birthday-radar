"use client";

import { useEffect, useRef } from "react";

/**
 * 把目前的篩選條件寫進網址（不新增瀏覽紀錄、不重新載入）：
 * 重新整理、點進品牌頁再按上一頁、把網址傳給朋友，條件都還在。
 */
export function useUrl(make: (search: string) => string) {
  const first = useRef(true);
  useEffect(() => {
    // 剛打開時網址還沒讀進條件，不要先蓋掉
    if (first.current) {
      first.current = false;
      return;
    }
    // 打字時等停下來再寫：瀏覽器限制短時間內改網址的次數
    const t = setTimeout(() => {
      const q = make(window.location.search);
      const next = q ? `?${q}` : "";
      if (next === window.location.search) return;
      try {
        window.history.replaceState(null, "", `${window.location.pathname}${next}${window.location.hash}`);
      } catch {}
    }, 300);
    return () => clearTimeout(t);
  }, [make]);
}
