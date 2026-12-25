"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CITIES, normCity } from "@/lib/geo";
import { clearWhere, saveArea, useWhere, whereLabel } from "@/lib/prefs";
import { useClose } from "@/lib/use-close";
import { askPos, loadRows, type Row } from "@/lib/where";

/** 選地點：用定位，或選縣市＋行政區；可以略過。onDone 在選好或略過後呼叫 */
export function WherePicker({ onDone, skipLabel = "先略過" }: { onDone: () => void; skipLabel?: string }) {
  const w = useWhere();
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [city, setCity] = useState(w.area?.city ?? "");
  const [district, setDistrict] = useState(w.area?.district ?? "");

  useEffect(() => {
    loadRows().then(setRows).catch(() => setRows([]));
  }, []);

  const districts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) if (r[2] === city) m.set(r[3], (m.get(r[3]) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [rows, city]);

  const locate = () => {
    setMsg("定位中…");
    askPos()
      .then(async (p) => {
        setMsg("");
        // 順便記下縣市、行政區（內政部國土測繪中心；在你的瀏覽器直接查，不經過本站）
        try {
          const x = await fetch(`https://api.nlsc.gov.tw/other/TownVillagePointQuery/${p.lon}/${p.lat}/4326`).then((r) => r.text());
          const cty = x.match(/<ctyName>([^<]+)/)?.[1];
          const town = x.match(/<townName>([^<]+)/)?.[1];
          if (cty) saveArea({ city: normCity(cty), ...(town && { district: town }) });
        } catch {}
        onDone();
      })
      .catch((e: Error) => setMsg(`${e.message}，可以改選地區。`));
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={locate} className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-on-accent shadow-sm shadow-accent/30 transition hover:brightness-110">
        📍 用我現在的位置
      </button>
      {msg && <p className="text-sm text-mute">{msg}</p>}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-mute">或選地區</p>
        <div className="flex flex-wrap gap-1.5">
          {CITIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCity(c.name);
                setDistrict("");
              }}
              className={`rounded-full border px-2.5 py-1 text-xs transition ${city === c.name ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card"}`}
            >
              {c.short}
            </button>
          ))}
        </div>
        {city && districts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 rounded-2xl bg-oat-200/60 p-2">
            <button type="button" onClick={() => setDistrict("")} className={`rounded-full border px-2.5 py-1 text-xs ${!district ? "border-accent bg-accent-50 text-accent" : "border-oat-300 bg-card"}`}>
              全{city.slice(0, 2)}
            </button>
            {districts.map(([d, n]) => (
              <button key={d} type="button" onClick={() => setDistrict(d)} className={`rounded-full border px-2.5 py-1 text-xs ${district === d ? "border-accent bg-accent-50 text-accent" : "border-oat-300 bg-card"}`}>
                {d} <span className="text-mute">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!city}
          onClick={() => {
            clearWhere();
            saveArea({ city, ...(district && { district }) });
            onDone();
          }}
          className="flex-1 rounded-2xl bg-ink px-4 py-2.5 text-sm font-semibold text-oat disabled:opacity-40"
        >
          {city ? `就用 ${city}${district}` : "選好地區"}
        </button>
        <button type="button" onClick={onDone} className="rounded-2xl border border-oat-300 px-4 py-2.5 text-sm text-mute">
          {skipLabel}
        </button>
      </div>
      {whereLabel(w) && (
        <button
          type="button"
          onClick={() => {
            clearWhere();
            onDone();
          }}
          className="text-xs text-mute underline"
        >
          清除地點（目前：{whereLabel(w)}）
        </button>
      )}
      <p className="text-[11px] text-mute">位置只存在這台裝置，用來算距離，不會上傳到本站。</p>
    </div>
  );
}

/** 底部彈出的面板 */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useClose(open, onClose);
  useEffect(() => {
    if (!open) return;
    // 打開時鍵盤焦點進到面板裡，關掉再回到原本按的按鈕；Tab 不會跑到後面看不到的地方
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const tab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !box.current) return;
      const list = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input,select,textarea,summary,[tabindex='0']")].filter((x) => x.getClientRects().length);
      const [first, last] = [list[0], list.at(-1)];
      const at = document.activeElement;
      if (!first || !last) return;
      if (e.shiftKey ? at === first || at === box.current : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", tab);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", tab);
      document.body.style.overflow = "";
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="關閉" onClick={onClose} className="sheet-fade absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
      <div ref={box} tabIndex={-1} className="sheet-up relative outline-none max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-oat-300/70 bg-oat p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] shadow-2xl sm:rounded-[28px]">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-oat-300 sm:hidden" />
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-full px-2 text-xl text-mute" aria-label="關閉">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** 頁面頂端的地點列：顯示目前地點，點了可以改 */
export default function WhereBar({ hint = "設定地點，只看你附近的" }: { hint?: string }) {
  const w = useWhere();
  const [open, setOpen] = useState(false);
  const label = whereLabel(w);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex w-full items-center gap-2 rounded-2xl border px-3 py-2.5 text-left text-sm transition ${label ? "border-accent/40 bg-accent-50" : "border-dashed border-oat-300 bg-card hover:border-accent"}`}
      >
        <span className="text-lg">📍</span>
        <span className="min-w-0 flex-1 truncate">{label ? <b>{label}</b> : <span className="text-mute">{hint}</span>}</span>
        <span className="shrink-0 text-xs font-medium text-accent">{label ? "更改" : "設定"}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="你在哪裡？">
        <WherePicker onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
