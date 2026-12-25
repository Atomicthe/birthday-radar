"use client";

import { useEffect, useState } from "react";
import { openCodes, itemKey, priceLive, type Priced } from "@/lib/my-items";
import { MAX_EXTRA, splitWords } from "@/lib/extras-list";
import { addExtras, useExtras } from "@/lib/use-extras";
import { addFavs, useItems } from "@/lib/use-items";
import { Failed, Line, Loading, usePrices } from "./Compare";

/** 有人傳來的買菜清單（?list=…）：看得到現在的價錢，可以整份加進自己的收藏。換手機也用這個 */
export default function GotList({ day, compare }: { day: string; /** 只有一項時直接把比價打開 */ compare: (i: Priced) => React.ReactNode }) {
  const [raw, setRaw] = useState("");
  const [words, setWords] = useState<string[]>([]);
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    // 網址參數只在打開頁面時讀一次
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRaw(u.get("list") ?? "");
    setWords(splitWords(u.get("more") ?? "").slice(0, MAX_EXTRA));
  }, []);
  const { data, failed, retry } = usePrices(Boolean(raw));
  const mine = useItems();
  const extras = useExtras();
  const close = () => {
    const u = new URL(window.location.href);
    u.searchParams.delete("list");
    u.searchParams.delete("more");
    window.history.replaceState(null, "", u);
    setRaw("");
    setWords([]);
  };
  if (!raw && !words.length) return null;
  const { found, lost } = data && raw ? openCodes(raw, data.all.filter((i) => priceLive(i, day))) : { found: [], lost: 0 };
  if (!words.length && data && !found.length && !lost) return null; // 網址亂打的
  const fresh = found.filter((f) => !mine.find((x) => x.k === itemKey(f.i))?.fav);
  const one = found.length === 1 && !lost && !words.length ? found[0].i : undefined;
  const more = words.filter((w) => !extras.some((x) => x.t === w && !x.got));
  const n = fresh.length + more.length;
  return (
    <section aria-label="收到的清單" className="space-y-2 rounded-3xl border border-accent/50 bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold">{one ? "⚖️ 朋友傳來的比價" : `🧾 收到一份買菜清單${data || !raw ? `・${found.length + words.length} 項` : ""}`}</h2>
        <button type="button" onClick={close} className="rounded-full border border-oat-300 px-3 py-1 text-xs text-mute">關掉</button>
      </div>
      {raw && failed ? <Failed retry={retry} /> : raw && !data ? <Loading /> : one ? (
        <>
          <ul><Line i={one} /></ul>
          {compare(one)}
        </>
      ) : (
        <>
          {found.length > 0 && <ul className="max-h-[50dvh] overflow-y-auto">{found.map((f) => <Line key={itemKey(f.i)} i={f.i} {...(f.n > 1 && { note: `要 ${f.n} 份` })} />)}</ul>}
          {lost > 0 && <p className="text-xs text-mute">{found.length ? `另外 ${lost} 項` : `這份清單的 ${lost} 項`}現在已經沒有特價了。</p>}
          {words.length > 0 && <p className="text-sm leading-relaxed">✏️ {words.join("、")}</p>}
          {found.length + words.length > 0 && (
            <button type="button" disabled={!n} onClick={() => (fresh.length > 0 && addFavs(found), more.length > 0 && addExtras(more.join("、")))} className="w-full rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent disabled:bg-oat-300 disabled:text-ink">
              {n ? `❤️ 把 ${n} 項加進我的${words.length ? "清單" : "收藏"}` : "✅ 都在你的清單裡了，到「我的清單」看"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
