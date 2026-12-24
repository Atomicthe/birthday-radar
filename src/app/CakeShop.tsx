"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cakeBrandBySlug, flavorCount, money, priceRanges, rangeText, sixInch, sizesText, type CakeBrand, type CakeData } from "@/lib/cakes";
import { KIND_LABEL, loadCakes, type NearShop } from "@/lib/cake-shops";
import { fmtDist } from "@/lib/where";

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const TOP = 4;
const FLAVORS = 8;

/** 一個蛋糕品牌的價格區間、口味、招牌（官網資料）；點口味可以只看那個口味 */
export function CakeMenu({ b }: { b: CakeBrand }) {
  const [flavor, setFlavor] = useState("");
  const [all, setAll] = useState(false);
  const [allF, setAllF] = useState(false);
  const flavors = flavorCount(b.items);
  const list = flavor ? b.items.filter((i) => i.f.includes(flavor)) : b.items;
  const shown = all || flavor ? list : list.slice(0, TOP);
  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1 text-xs font-semibold text-mute">💰 價格區間</p>
        <ul className="flex flex-wrap gap-1.5">
          {priceRanges(b.items).map((r) => (
            <li key={r.size} className="rounded-lg bg-accent-50 px-2 py-1 text-xs">
              <span className="text-mute">{r.size || "整顆・整條"}</span> <b className="tabular-nums">{rangeText(r.lo, r.hi)}</b>
            </li>
          ))}
        </ul>
      </div>
      {flavors.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-mute">🍓 口味（點一個只看那種）</p>
          <div className="flex flex-wrap gap-1.5">
            {(allF ? flavors : flavors.slice(0, FLAVORS)).map(([f, n]) => (
              <button
                key={f}
                type="button"
                aria-pressed={flavor === f}
                onClick={() => setFlavor(flavor === f ? "" : f)}
                className={`rounded-full border px-2.5 py-1 text-xs transition ${flavor === f ? "border-accent bg-accent text-on-accent" : "border-oat-300 bg-card hover:border-accent"}`}
              >
                {f} {n}
              </button>
            ))}
            {!allF && flavors.length > FLAVORS && (
              <button type="button" onClick={() => setAllF(true)} className="rounded-full border border-dashed border-oat-300 px-2.5 py-1 text-xs text-mute transition hover:border-accent">
                ＋{flavors.length - FLAVORS} 種口味
              </button>
            )}
          </div>
        </div>
      )}
      <div>
        <p className="mb-1 text-xs font-semibold text-mute">{flavor ? `「${flavor}」${list.length} 款` : b.ranked ? "🔥 招牌（照官網銷量排）" : "🍰 招牌（照官網順序）"}</p>
        <ul className="divide-y divide-oat-300/60">
          {shown.map((i) => (
            <li key={i.n} className="py-2 first:pt-0 last:pb-0">
              <p className="text-sm font-semibold leading-snug">
                {i.n}
                {i.hot && <span className="ml-1.5 rounded-md bg-warn-bg px-1.5 py-0.5 text-[11px] font-medium text-warn">熱賣</span>}
              </p>
              {(i.t || i.f.length > 0) && <p className="mt-0.5 text-xs text-mute [overflow-wrap:anywhere]">{i.t ?? i.f.join("・")}</p>}
              <p className="mt-0.5 text-xs font-medium tabular-nums">
                {sizesText(i)}
                {i.w && <span className="font-normal text-mute">・{i.w}</span>}
              </p>
            </li>
          ))}
        </ul>
        {!flavor && b.items.length > TOP && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-2 w-full rounded-full border border-oat-300 bg-card py-1.5 text-xs font-medium transition hover:border-accent">
            {all ? "收起" : `看全部 ${b.items.length} 款`}
          </button>
        )}
      </div>
      <p className="text-[11px] text-mute">
        <a href={b.page} target="_blank" rel="noopener noreferrer" className="underline">
          {b.name}官網
        </a>{" "}
        {md(b.at)} 的資料；各門市現貨、尺寸和價格可能不同，生日蛋糕建議提前幾天預訂。
      </p>
    </div>
  );
}

/** 甜點品牌的卡片、品牌頁：打開才下載蛋糕資料 */
export function CakeMenuOf({ slug }: { slug: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [b, setB] = useState<CakeBrand | null>(null);
  const key = cakeBrandBySlug(slug);
  useEffect(() => {
    if (!key) return;
    const box = ref.current?.closest("details");
    const load = () => (!box || box.open) && loadCakes().then((d) => setB(d.brands.find((x) => x.key === key) ?? null)).catch(() => {}); // 載不到就先不顯示，下次展開再試
    load();
    box?.addEventListener("toggle", load);
    return () => box?.removeEventListener("toggle", load);
  }, [key]);
  if (!b) return <div ref={ref} hidden />;
  return (
    <div ref={ref} className="rounded-2xl bg-oat-200/70 p-3">
      <CakeMenu b={b} />
    </div>
  );
}

/** 一家蛋糕店：點卡片在原地展開招牌、口味、價格；沒有資料的店只列查得到的（營業時間、電話），不猜 */
export function ShopCard({ s, data, near = false }: { s: NearShop; data: CakeData | null; /** 顯示「附近壽星餐廳」 */ near?: boolean }) {
  const b = data?.brands.find((x) => x.key === s.brand);
  const perk = b?.perk || data?.sweet.find((x) => x[0] === s.slug)?.[2];
  const ranges = b ? priceRanges(b.items) : [];
  // 收合時只寫一個最有用的價格：6 吋優先，沒有就整體的
  const main = ranges.find((r) => r.size === "6 吋");
  const whole = b?.items.flatMap((i) => i.s.map((x) => x[1])) ?? [];
  const guide = data && !b ? sixInch(data.brands) : null;
  const link = "rounded-full border border-oat-300 bg-card px-3 py-1.5";
  return (
    <details className="expand w-full min-w-0 rounded-2xl border border-oat-300/70 bg-card transition open:border-accent/40 hover:border-accent/40">
      <summary className="flex items-center gap-3 p-3">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-xl">
          {KIND_LABEL[s.kind].emoji}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{s.name}</span>
          <span className="block text-xs text-mute">
            <b className="text-accent">{fmtDist(s.m)}</b>・{b ? (main ? `6 吋 ${rangeText(main.lo, main.hi)}` : rangeText(Math.min(...whole), Math.max(...whole))) : KIND_LABEL[s.kind].label}
          </span>
          {(b || perk) && (
            <span className="mt-1 flex flex-wrap gap-1">
              {b && <span className="rounded-md bg-leaf/12 px-1.5 py-0.5 text-[11px] font-medium text-leaf">招牌・口味・價格</span>}
              {perk && <span className="rounded-md bg-accent-50 px-1.5 py-0.5 text-[11px] font-medium text-accent">🎁 壽星優惠</span>}
            </span>
          )}
        </span>
        <span aria-hidden className="chev text-xs text-mute transition-transform duration-300">
          ▾
        </span>
      </summary>
      <div className="space-y-3 border-t border-oat-300/60 px-3 pb-3 pt-3 text-sm">
        {perk && <p className="rounded-xl bg-accent-50 px-3 py-2 text-xs leading-relaxed">🎁 <b>壽星優惠</b>：{perk}</p>}
        {b ? (
          <CakeMenu b={b} />
        ) : (
          <p className="text-xs leading-relaxed text-mute">
            這家的蛋糕品項和價格還沒收錄，可以從下面的 Google 地圖看菜單、照片，或打電話問。
            {guide && (
              <>
                {" "}
                抓預算可以參考：{guide.brands} 個連鎖品牌的 6 吋蛋糕多在 <b className="text-ink">{money(guide.lo)}–{money(guide.hi)} 元</b>。
              </>
            )}
          </p>
        )}
        {(s.addr || s.hours || s.phone) && (
          <ul className="space-y-1 text-xs">
            {s.addr && <li>📍 {s.addr}</li>}
            {s.hours && <li>🕒 {s.hours}</li>}
            {s.phone && (
              <li>
                📞{" "}
                <a href={`tel:${s.phone.replace(/[^\d+#]/g, "")}`} className="underline">
                  {s.phone}
                </a>
              </li>
            )}
          </ul>
        )}
        <div className="flex flex-wrap gap-1.5 text-xs">
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.addr ?? `${s.lat},${s.lon}`}`)}`} target="_blank" rel="noopener noreferrer" className={link}>
            🗺️ Google 地圖 ↗
          </a>
          {(s.web || b) && (
            <a href={s.web ?? b!.page} target="_blank" rel="noopener noreferrer" className={link}>
              官網 ↗
            </a>
          )}
          {s.slug && (
            <Link href={`/brand/${s.slug}`} prefetch={false} className={link}>
              壽星優惠詳情 →
            </Link>
          )}
          {near && (
            <Link href={`/near?lat=${s.lat}&lon=${s.lon}&from=${encodeURIComponent(s.name)}`} prefetch={false} className={link}>
              🍽️ 附近壽星餐廳 →
            </Link>
          )}
        </div>
      </div>
    </details>
  );
}
