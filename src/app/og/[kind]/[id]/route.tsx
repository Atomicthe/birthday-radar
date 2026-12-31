import { ImageResponse } from "next/og";
import { coverLines, widthOf } from "@/lib/cover";
import { getArticle, getBrand, getOffers } from "@/lib/data";
import { CATEGORIES, type Category } from "@/lib/offers";
import { brandOg, categoryOg, festivalOg, monthOg, newsOg, ogHash, ogPath, type OgKind, type OgSpec } from "@/lib/og-url";
import { DEFS } from "@/lib/festivals";
import { SITE_NAME } from "@/lib/site";
import { TONE } from "../../../news/Cover";

/** 傳到 LINE、社群時的縮圖：品牌、類別、月份、文章共用。第一次有人分享時畫，之後 CDN 直接給 */
async function specOf(kind: string, id: string): Promise<OgSpec | null> {
  if (kind === "brand" && /^[a-z0-9-]{1,80}$/.test(id)) {
    const o = (await getBrand(id))?.o;
    return o ? brandOg(o) : null;
  }
  if (kind === "category" && Object.hasOwn(CATEGORIES, id)) return categoryOg(id as Category, (await getOffers()).filter((o) => !o.expired && o.category === id).length);
  if (kind === "month" && /^(?:[1-9]|1[0-2])$/.test(id)) return monthOg(Number(id));
  if (kind === "festival") {
    const f = DEFS.find((x) => x.id === id);
    return f ? festivalOg(f) : null;
  }
  if (kind === "news" && /^[a-z0-9-]{1,80}$/.test(id)) {
    const a = await getArticle(id);
    return a ? newsOg(a, TONE[a.kind] ?? TONE.daily) : null;
  }
  return null;
}

/** 只下載圖上用到的那幾個字（中文字型整包有好幾 MB）；偶爾連不上，再試一次 */
async function font(text: string, weight: 700 | 900, again = true): Promise<ArrayBuffer> {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@${weight}&text=${encodeURIComponent([...new Set(text)].join(""))}`, { cache: "no-store", signal: AbortSignal.timeout(5000) })).text();
    const url = css.match(/src: url\((https:\/\/[^)]+)\) format\('(?:opentype|truetype)'\)/)?.[1];
    if (!url) throw new Error("字型讀不到");
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`字型 HTTP ${r.status}`);
    return await r.arrayBuffer();
  } catch (e) {
    if (again) return font(text, weight, false);
    throw e;
  }
}
const TEXT_W = 715;
const cut = (s: string, w: number) => {
  let line = "";
  for (const c of s) {
    if (widthOf(line + c) > w - 1) return `${line.trimEnd()}…`;
    line += c;
  }
  return line;
};

export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const s = await specOf(kind, id);
  if (!s) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=0, s-maxage=3600" } });
  // 舊的、亂打的代碼：轉到目前這張，不重畫
  if (new URL(req.url).searchParams.get("v") !== ogHash(s)) return new Response(null, { status: 307, headers: { Location: ogPath(kind as OgKind, id, s), "Cache-Control": "public, max-age=0, s-maxage=3600" } });

  // 店名太長（「台北君悅酒店 凱菲屋」）才斷成兩行
  const lines = s.whole && widthOf(s.title) <= 11 ? [s.title] : coverLines(s.title);
  // 右邊 840 之後是圖示：字縮到不會疊上去
  const big = Math.min(lines.length > 1 ? 92 : 108, Math.floor(TEXT_W / Math.max(1, ...lines.map(widthOf))));
  const sub = cut(s.sub, lines.length > 1 ? 20 : 40);
  let fonts: ArrayBuffer[];
  try {
    fonts = await Promise.all([font(`${s.kicker}${sub}${SITE_NAME}`, 700), font(lines.join(""), 900)]);
  } catch {
    // 字型真的載不到：先給網站的通用縮圖，不要讓分享變成沒有圖；不存，下次再試
    return new Response(null, { status: 307, headers: { Location: "/opengraph-image.png", "Cache-Control": "no-store" } });
  }
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "70px 72px 56px", color: "#fff", fontFamily: "bold", backgroundImage: `linear-gradient(135deg, ${s.tone[0]}, ${s.tone[1]})` }}>
        <div style={{ position: "absolute", right: 90, top: 170, fontSize: 270, display: "flex" }}>{s.emoji}</div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <div style={{ display: "flex", background: "rgba(255,255,255,0.92)", color: s.tone[0], borderRadius: 40, padding: "10px 34px", fontSize: 38 }}>{s.kicker}</div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: lines.length > 1 ? 40 : 56, fontFamily: "heavy", fontSize: big, lineHeight: 1.25 }}>
            {lines.map((l) => (
              <div key={l} style={{ display: "flex" }}>{l}</div>
            ))}
          </div>
          {sub && <div style={{ display: "flex", marginTop: 22, fontSize: 36, lineHeight: 1.4, opacity: 0.92, maxWidth: TEXT_W + 10 }}>{sub}</div>}
        </div>
        <div style={{ display: "flex", fontSize: 32, opacity: 0.85 }}>🎂 {SITE_NAME}</div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "Cache-Control": "public, max-age=86400, s-maxage=31536000, immutable" },
      fonts: [{ name: "bold", data: fonts[0], weight: 700, style: "normal" }, { name: "heavy", data: fonts[1], weight: 900, style: "normal" }],
    },
  );
}
