"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf } from "@/lib/share";
import { chip } from "./FilterParts";
import { Sheet } from "./WhereSheet";

/**
 * 分享：可以選「字卡」或「文字」。
 * 字卡在手機上直接畫成一張 4:5 的圖（不經過伺服器、不花流量），用手機的分享選單傳出去或存成圖片。
 * 文字是排好版的 LINE 訊息，先看到內容再傳。
 */
export type CardSpec = {
  /** 漸層兩色 */
  tone: [string, string];
  emoji: string;
  kicker: string;
  title: string;
  lines: { icon: string; text: string }[];
  /** 網址路徑，例如 /brand/xxx */
  path: string;
  /** 文字訊息另外寫（沒寫就用標題＋重點組成），不含連結 */
  message?: string[];
  /** 連結前面那句（沒寫就照內容種類決定） */
  cta?: string;
};

const W = 1080;
const H = 1350;
const FONT =
  "system-ui, -apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";

/** 中文逐字換行（英文字也逐字，字卡上夠用）；超過行數用「…」收尾 */
function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxLines: number,
) {
  const out: string[] = [];
  let line = "";
  for (const ch of [...text]) {
    if (ctx.measureText(line + ch).width > width && line) {
      out.push(line);
      line = ch.trim() ? ch : "";
      if (out.length === maxLines) break;
    } else line += ch;
  }
  if (out.length < maxLines && line) out.push(line);
  else if (out.length === maxLines && line) {
    let last = out[maxLines - 1];
    while (last && ctx.measureText(last + "…").width > width)
      last = [...last].slice(0, -1).join("");
    out[maxLines - 1] = last + "…";
  }
  return out;
}

async function draw(spec: CardSpec, origin: string): Promise<Blob | null> {
  if (document.fonts?.ready) await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const [c1, c2] = spec.tone;

  // 背景：漸層＋兩個淡淡的圓
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  ctx.beginPath();
  ctx.arc(W - 90, 150, 300, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath();
  ctx.arc(90, H - 60, 240, 0, Math.PI * 2);
  ctx.fill();

  // 先量好標題和內容的高度，整組在畫面中間（內容少時不會留一大片空白）
  const TITLE = `900 78px ${FONT}`;
  const BODY = `600 48px ${FONT}`;
  const ROW = 66;
  ctx.font = TITLE;
  const titleLines = wrap(ctx, spec.title, W - 140 - 230, 3);
  const textX = 170;
  const textW = W - 50 - 60 - textX;
  ctx.font = BODY;
  const areaTop = 190;
  const areaBottom = H - 150;
  const blocks: string[][] = [];
  let bodyH = 0;
  const titleH = titleLines.length * 96;
  for (const ln of spec.lines) {
    const rows = wrap(ctx, ln.text, textW, 3);
    const h = rows.length * ROW + 34;
    if (titleH + 50 + 100 + bodyH + h > areaBottom - areaTop) break;
    blocks.push(rows);
    bodyH += h;
  }
  const panelH = bodyH + 100 - 34;
  const total = titleH + 50 + panelH;
  const y0 = areaTop + Math.max(0, (areaBottom - areaTop - total) / 2);

  // 大 emoji（右上角）
  ctx.fillStyle = "#fff";
  ctx.globalAlpha = 0.95;
  ctx.font = `180px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(spec.emoji, W - 70, 280);
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";

  // 小標膠囊
  ctx.font = `800 40px ${FONT}`;
  const kw = ctx.measureText(spec.kicker).width;
  ctx.fillStyle = "rgba(255,255,255,0.94)";
  ctx.beginPath();
  ctx.roundRect(70, 80, kw + 64, 70, 35);
  ctx.fill();
  ctx.fillStyle = c1;
  ctx.fillText(spec.kicker, 102, 129);

  // 標題
  ctx.fillStyle = "#fff";
  ctx.font = TITLE;
  let y = Math.max(y0, 200) + 76;
  for (const l of titleLines) {
    ctx.fillText(l, 70, y);
    y += 96;
  }

  // 白色內容卡（高度跟著內容）
  const top = y - 96 + 50 + 20;
  ctx.fillStyle = "rgba(255,255,255,0.96)";
  ctx.shadowColor = "rgba(0,0,0,0.12)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.roundRect(50, top, W - 100, panelH, 44);
  ctx.fill();
  ctx.shadowColor = "transparent";
  let ly = top + 50 + 46;
  blocks.forEach((rows, n) => {
    ctx.font = `50px ${FONT}`;
    ctx.fillStyle = "#3a2a20";
    ctx.fillText(spec.lines[n].icon, 92, ly);
    ctx.font = BODY;
    for (const r of rows) {
      ctx.fillText(r, textX, ly);
      ly += ROW;
    }
    ly += 34;
  });

  // 頁尾：品牌名＋網址（太長就截短）
  ctx.fillStyle = "#fff";
  ctx.font = `800 44px ${FONT}`;
  ctx.fillText("🎂 壽星雷達", 70, H - 62);
  ctx.font = `500 30px ${FONT}`;
  ctx.globalAlpha = 0.9;
  ctx.textAlign = "right";
  let addr = `${origin.replace(/^https?:\/\//, "")}${decodeURI(spec.path)}`;
  while (addr.length > 8 && ctx.measureText(addr).width > W - 70 - 420) addr = addr.slice(0, -2);
  if (addr !== `${origin.replace(/^https?:\/\//, "")}${decodeURI(spec.path)}`) addr += "…";
  ctx.fillText(addr, W - 70, H - 66);
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  return new Promise((r) => c.toBlob(r, "image/png"));
}

export default function ShareCard({
  spec,
  label = "📤 分享",
  className,
  mode = "card",
}: {
  spec: CardSpec;
  label?: string;
  className?: string;
  /** 打開時先看哪一種 */
  mode?: "card" | "text";
}) {
  const [as, setAs] = useState(mode);
  const [open, setOpen] = useState(false);
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null);
  const [msg, setMsg] = useState("");
  const [canShareFile, setCanShareFile] = useState(false);
  const made = useRef<string | null>(null);

  // 用內容當依據（每次畫面更新都會產生新的 spec 物件，內容沒變就不用重畫）
  const key = JSON.stringify(spec);
  useEffect(() => {
    if (!open || as !== "card") return;
    let live = true;
    draw(JSON.parse(key) as CardSpec, location.origin).then((blob) => {
      if (!live || !blob) return;
      const url = URL.createObjectURL(blob);
      made.current = url;
      setImg({ url, blob });
      const f = new File([blob], "壽星雷達.png", { type: "image/png" });
      setCanShareFile(Boolean(navigator.canShare?.({ files: [f] })));
    });
    return () => {
      live = false;
      if (made.current) URL.revokeObjectURL(made.current);
      made.current = null;
      setImg(null);
    };
  }, [open, as, key]);

  // 網址裡的中文要編碼，貼到 LINE 才會整段都能點
  const link = () => new URL(spec.path, location.origin).href;
  const text = () => messageOf(spec, link());
  const shareImage = async () => {
    if (!img) return;
    try {
      await navigator.share({
        files: [new File([img.blob], "壽星雷達.png", { type: "image/png" })],
        title: spec.title,
        text: text(),
      });
    } catch {
      /* 使用者取消 */
    }
  };
  const copy = async (what: string, ok: string) => {
    try {
      await navigator.clipboard.writeText(what);
      setMsg(ok);
    } catch {
      setMsg("複製失敗，請長按文字自己複製");
    }
  };
  // 手機：LINE 官方的「分享文字」網址；電腦版 LINE 不支援，改用官方分享按鈕的網頁
  const lineUrl = () =>
    matchMedia("(pointer: coarse)").matches
      ? `https://line.me/R/share?text=${encodeURIComponent(text())}`
      : `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(link())}&text=${encodeURIComponent(text())}`;
  const tab = (t: "card" | "text", name: string) => (
    <button type="button" aria-pressed={as === t} onClick={() => { setAs(t); setMsg(""); }} className={`${chip(as === t)} py-2 text-center font-medium`}>
      {name}
    </button>
  );

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setMsg("");
          setOpen(true);
        }}
        className={
          className ?? "rounded-full border border-oat-300 px-3 py-1.5"
        }
      >
        {label}
      </button>
      {open &&
        // 卡片有模糊效果，固定位置的面板放在卡片裡會被框住，所以直接放到頁面最外層
        createPortal(
          <Sheet open={open} onClose={() => setOpen(false)} title="分享">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {tab("text", "💬 文字")}
                {tab("card", "🖼️ 字卡")}
              </div>
              {as === "text" ? (
                <>
                  <p className="max-h-[50dvh] select-text overflow-y-auto whitespace-pre-wrap rounded-2xl border border-oat-300/70 bg-card px-4 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]" tabIndex={0} aria-label="訊息內容">
                    {text()}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <a href={lineUrl()} target="_blank" rel="noopener noreferrer" className="rounded-full bg-accent px-4 py-2.5 text-center font-semibold text-on-accent">
                      傳到 LINE
                    </a>
                    <button type="button" onClick={() => copy(text(), "✅ 已複製，貼到聊天室就可以")} className="rounded-full border border-oat-300 px-4 py-2.5">
                      📋 複製文字
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="mx-auto aspect-[4/5] w-full max-w-[300px] overflow-hidden rounded-2xl bg-oat-200 shadow-lg">
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element -- 手機上剛畫好的圖（blob 網址），不經過圖片最佳化
                      <img src={img.url} alt={`${spec.title} 字卡`} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-mute">字卡製作中…</div>
                    )}
                  </div>
                  <p className="text-center text-xs text-mute">手機上可以長按圖片存起來</p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    {canShareFile ? (
                      <button type="button" onClick={shareImage} disabled={!img} className="col-span-2 rounded-full bg-accent px-4 py-2.5 font-semibold text-on-accent disabled:opacity-50">
                        📤 分享圖片
                      </button>
                    ) : null}
                    <a href={img?.url} download="壽星雷達.png" className={`rounded-full border border-oat-300 px-4 py-2.5 text-center ${img ? "" : "pointer-events-none opacity-50"}`}>
                      ⬇️ 下載圖片
                    </a>
                    <button type="button" onClick={() => copy(link(), "✅ 已複製連結")} className="rounded-full border border-oat-300 px-4 py-2.5">
                      🔗 複製連結
                    </button>
                  </div>
                </>
              )}
              <p role="status" className="min-h-4 text-center text-xs text-leaf">{msg}</p>
            </div>
          </Sheet>,
          document.body,
        )}
    </>
  );
}
