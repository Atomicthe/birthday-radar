import "server-only";
import { createHash } from "node:crypto";
import type { GeminiSession } from "./gemini";
import { UA } from "./sources";
import { allowedByRobots } from "./web";

/**
 * 官網壽星頁「優惠只放在圖片裡」：把圖片上的字抄下來，之後照一般文字流程整理＋查核。
 * - 做法同手搖菜單：Flash Lite、不開思考、每張最多等 45 秒（Flash＋思考看圖常超時、卡住整輪）
 * - 只抄字、不整理：整理交給原本的 extractOffers，查核規則（數字要在原文）就對「抄下來的字」做
 * - 圖片沒變（指紋相同）就不再花 AI
 */

const BD_IMG = /壽星|生日|birthday|bday|hbd|member|會員|vip|權益|禮遇|好禮|優惠/i;
const SKIP_IMG = /logo|icon|favicon|sprite|arrow|btn|button|qr-?code|social|facebook|instagram|line[-_]?(?:icon|logo)|youtube|loading|spinner|placeholder|blank|pixel|\.svg|\.gif/i;
const MAX_IMAGES = 2;

/** 頁面上可能寫著壽星優惠的圖片：檔名、說明有壽星／會員字樣的優先；從「壽星」連結點進來的頁面，再補內文的大圖 */
export function offerImages(html: string, base: string, fromBirthdayLink: boolean): string[] {
  const scored: { url: string; score: number }[] = [];
  // 頁首頁尾的圖多半是商標、選單
  const body = html.replace(/<(header|footer|nav)[\s\S]*?<\/\1>/gi, " ");
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = tag.match(/\b(?:data-src|data-lazy-src|data-original|src)=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/i)?.[1];
    if (!src || SKIP_IMG.test(src)) continue;
    const alt = tag.match(/\b(?:alt|title)=["']([^"']*)["']/i)?.[1] ?? "";
    const w = Number(tag.match(/\bwidth=["']?(\d+)/i)?.[1] ?? 0);
    if (w && w < 200) continue; // 小圖示
    const score = BD_IMG.test(`${src} ${alt}`) ? 2 : fromBirthdayLink ? 1 : 0;
    if (!score) continue;
    try {
      scored.push({ url: new URL(src, base).href, score });
    } catch {}
  }
  const seen = new Set<string>();
  return scored
    .filter((x) => !seen.has(x.url) && seen.add(x.url))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_IMAGES)
    .map((x) => x.url);
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    birthday: { type: "BOOLEAN", description: "圖片上有寫壽星／生日優惠嗎" },
    text: { type: "STRING", description: "圖片上所有的文字，照原樣抄下（數字、日期、條件都要），看不清楚的字不要猜；沒有字就空字串" },
  },
  required: ["birthday", "text"],
};

/**
 * 讀圖片：回傳抄下來的文字（只收有壽星優惠的圖）和這次的圖片指紋。
 * lastHashes 跟這次一樣 → 不花 AI，回傳 unchanged。
 */
export async function readOfferImages(ai: GeminiSession, brand: string, urls: string[], lastHashes = ""): Promise<{ text: string; hashes: string; unchanged: boolean; failed: boolean; read: number }> {
  const parts: string[] = [];
  const bufs: { url: string; buf: Buffer; mime: string; hash: string }[] = [];
  for (const url of urls) {
    if (!(await allowedByRobots(url))) continue;
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30_000), cache: "no-store" }).catch(() => null);
    if (!res || res.status !== 200) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 15_000 || buf.length > 6_000_000) continue; // 太小是圖示；太大不送
    const mime = (res.headers.get("content-type") ?? "").split(";")[0] || (/\.png/i.test(url) ? "image/png" : /\.webp/i.test(url) ? "image/webp" : "image/jpeg");
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) continue;
    bufs.push({ url, buf, mime, hash: createHash("sha1").update(buf).digest("hex").slice(0, 12) });
  }
  const hashes = bufs.map((b) => b.hash).join(",");
  if (!bufs.length) return { text: "", hashes, unchanged: false, failed: false, read: 0 };
  if (hashes === lastHashes) return { text: "", hashes, unchanged: true, failed: false, read: 0 };
  let failed = false;
  let read = 0;
  for (const b of bufs) {
    const r = await ai.json<{ birthday: boolean; text: string }>(
      `這是台灣品牌「${brand}」官網上的一張圖片。如果上面有寫壽星或生日優惠，把圖片上的文字照原樣抄下來（優惠內容、數字、期間、條件、注意事項都要），不要整理、不要補充、看不清楚的不要猜。沒有壽星優惠就 birthday=false。`,
      SCHEMA,
      { images: [{ mimeType: b.mime, data: b.buf.toString("base64") }], job: "look", timeoutMs: 45_000 },
    );
    if (!r.data) {
      failed = true;
      continue;
    }
    read++;
    const t = (r.data.text ?? "").trim();
    if (r.data.birthday && t.length >= 20 && /壽星|生日/.test(t)) parts.push(t.slice(0, 4000));
  }
  return { text: parts.join("\n"), hashes: failed ? "" : hashes, unchanged: false, failed, read };
}
