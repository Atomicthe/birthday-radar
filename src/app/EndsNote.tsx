"use client";

import { useEffect, useState } from "react";
import { loadBirthday, nextBirthday, STORAGE_KEY } from "@/lib/birthday";
import { ymdKey } from "@/lib/plan";

/** 活動截止日在你下一個生日之前：提醒到時候可能已經換檔（生日只存在這台裝置） */
export default function EndsNote({ until }: { until: string }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const sync = () => {
      const b = loadBirthday();
      setLate(Boolean(b && ymdKey(nextBirthday(b)) > until));
    };
    sync();
    window.addEventListener(STORAGE_KEY, sync);
    return () => window.removeEventListener(STORAGE_KEY, sync);
  }, [until]);
  return late ? <span className="text-warn">（在你下次生日之前就結束，到時候可能換成新的一檔）</span> : null;
}
