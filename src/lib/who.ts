import { createHash } from "node:crypto";

/**
 * 同一個來源（IP）今天的代號。不存 IP：只留「IP＋日期＋密鑰」的雜湊，隔天就對不起來。
 * 看的是 IP，不是瀏覽器：開無痕、清 Cookie、換瀏覽器都算同一個人（同一個 Wi-Fi 的人也會算在一起）。
 * IPv6 每支手機會一直換後半段，只看前面 64 位元（同一條網路）。
 */
export function whoOf(headers: Headers, day: string, use = ""): string {
  const raw = (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || headers.get("x-real-ip") || "?";
  return createHash("sha256").update(`${use}${netOf(raw)}|${day}|${process.env.CRON_SECRET ?? ""}`).digest("hex").slice(0, 16);
}

export function netOf(ip: string): string {
  const v4 = ip.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/); // 「::ffff:1.2.3.4」也是 IPv4
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("%")[0].split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

/** 只收本站網頁送來的。Origin 可能是字串 "null"（隱私模式、內嵌頁）：當成不是本站，不要噴錯 */
export function sameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin") ?? "";
  return URL.canParse(origin) && new URL(origin).host === (headers.get("host") ?? "");
}

export const taipeiDay = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

/** 同一台伺服器上的短時間限流（擋連點、擋腳本，不用叫醒資料庫）；真正的次數上限記在資料庫 */
export function limiter(max: number, windowMs: number) {
  const recent = new Map<string, number[]>();
  return (who: string): boolean => {
    const now = Date.now();
    const times = (recent.get(who) ?? []).filter((t) => now - t < windowMs);
    if (times.length >= max) return false;
    if (recent.size > 5_000) recent.clear();
    recent.set(who, [...times, now]);
    return true;
  };
}
