import { createHash } from "node:crypto";
import { getOffers, sortOffers } from "@/lib/data";
import { trustOf } from "@/lib/offers";
import { SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * 可訂閱的月份日曆：/ics/3.ics ＝「3 月壽星」。只用月份，不需要生日（隱私照舊：生日不上傳）。
 * 手機日曆訂閱後會自己定期回來抓，有新的「要提前註冊」品牌會自動出現。
 * 跟列表頁一樣是 ISR：12 個檔、跟著每日流程最多每 6 小時更新一次，CDN 上的副本給日曆 App 抓，不算 ISR 寫入。
 */
export const revalidate = 86400;
export const dynamicParams = false;
export function generateStaticParams() {
  return Array.from({ length: 12 }, (_, i) => ({ m: `${i + 1}.ics` }));
}

const pad = (n: number) => String(n).padStart(2, "0");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** 每行最多 75 個位元組（iCalendar 規定），超過要折行 */
function fold(line: string) {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > 73) {
      out.push(cur);
      cur = " ";
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n");
}
const uid = (s: string) => `${createHash("sha1").update(s).digest("hex").slice(0, 16)}@birthday-radar`;

export async function GET(_req: Request, { params }: { params: Promise<{ m: string }> }) {
  const m = Number((await params).m.replace(/\.ics$/, ""));
  if (!Number.isInteger(m) || m < 1 || m > 12) return new Response("not found", { status: 404 });
  const offers = sortOffers(await getOffers()).filter((o) => trustOf(o) !== "stale");
  const now = new Date(Date.now() + 8 * 3600_000); // 台灣日期
  // 下一個「m 月」：今年的 m 月還沒過完就用今年
  const year = now.getUTCMonth() + 1 <= m ? now.getUTCFullYear() : now.getUTCFullYear() + 1;
  const prevY = m === 1 ? year - 1 : year;
  const prev = m === 1 ? 12 : m - 1;
  const lastPrev = new Date(Date.UTC(prevY, prev, 0)).getUTCDate();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

  // 依截止日分組（同一天、同一件事的品牌合併）
  const groups = new Map<string, { day: number; what: string; brands: string[] }>();
  for (const o of offers)
    for (const a of o.advance ?? []) {
      if (a.kind === "daysBefore") continue; // 預約要看實際生日，月份日曆不放
      const day = a.kind === "beforeMonth" ? lastPrev : Math.max(1, a.day - 1);
      const key = `${day}|${a.what}`;
      const g = groups.get(key) ?? { day, what: a.what, brands: [] };
      if (!g.brands.includes(o.brand)) g.brands.push(o.brand);
      groups.set(key, g);
    }

  const ev = (id: string, y: number, mo: number, d: number, title: string, desc: string, alarm: boolean) => {
    const start = `${y}${pad(mo)}${pad(d)}`;
    const e = new Date(Date.UTC(y, mo - 1, d + 1));
    const end = `${e.getUTCFullYear()}${pad(e.getUTCMonth() + 1)}${pad(e.getUTCDate())}`;
    return [
      "BEGIN:VEVENT",
      `UID:${uid(id)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      // 每年重複：明年同一個月也會提醒（內容以日曆 App 下次抓到的為準）
      "RRULE:FREQ=YEARLY",
      `SUMMARY:${esc(title)}`,
      `DESCRIPTION:${esc(desc)}`,
      `URL:${SITE_URL}/month/${m}`,
      "TRANSP:TRANSPARENT",
      ...(alarm ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(title)}`, "TRIGGER:-PT15H", "END:VALARM"] : []),
      "END:VEVENT",
    ];
  };

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${SITE_NAME}//ZH-TW`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`${SITE_NAME}・${m} 月壽星`)}`,
    `X-WR-CALDESC:${esc(`${m} 月生日的壽星優惠提醒：哪些品牌要在 ${prev} 月先加入會員、先下載 App。資料每天更新，優惠以官方公告為準。`)}`,
    "X-WR-TIMEZONE:Asia/Taipei",
    "REFRESH-INTERVAL;VALUE=DURATION:P1D",
    "X-PUBLISHED-TTL:P1D",
  ];
  for (const g of [...groups.values()].sort((a, b) => a.day - b.day)) {
    const list = g.brands.slice(0, 12).join("、") + (g.brands.length > 12 ? ` 等 ${g.brands.length} 個品牌` : "");
    lines.push(...ev(`m${m}|${g.day}|${g.what}`, prevY, prev, g.day, `🎂 ${g.what}（${m} 月壽星）`, `最晚 ${prev}/${g.day} 前完成，才拿得到 ${m} 月的壽星優惠：${list}。\n詳情：${SITE_URL}/month/${m}\n優惠以官方公告為準。`, true));
  }
  lines.push(...ev(`m${m}|start`, year, m, 1, `🎉 ${m} 月壽星月開始`, `這個月可以用的壽星優惠共 ${offers.length} 個品牌，記得帶證件。\n${SITE_URL}/month/${m}`, false));
  lines.push("END:VCALENDAR");

  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `inline; filename="birthday-radar-${m}.ics"` },
  });
}
