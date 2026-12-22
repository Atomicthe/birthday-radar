import "server-only";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { htmlToText } from "./web";
import { UA } from "./sources";

/**
 * 要 JavaScript 才看得到內容的官網（React／Vue 做的網站，原始 HTML 幾乎是空的）：
 * 用無頭 Chrome 打開、等程式跑完，再把畫面上的 HTML 拿回來（chrome --dump-dom，不用額外套件）。
 * - 只在 GitHub Actions 上開（RENDER_JS=1；GitHub 的 Ubuntu 主機內建 Chrome）。Vercel 上沒有 Chrome，不會用到。
 * - 只用在官網（壽星頁、門市頁），而且原始 HTML 真的看不到字才用；遵守 robots.txt 由呼叫的地方檢查。
 * - 不載入圖片、同時最多開 2 個、每頁最多 30 秒。
 */

const CANDIDATES = [process.env.CHROME_BIN, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium", "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"];
let chrome: string | null | undefined;
const chromePath = () => (chrome !== undefined ? chrome : (chrome = CANDIDATES.find((p): p is string => Boolean(p) && existsSync(p!)) ?? null));
export const renderEnabled = () => process.env.RENDER_JS === "1" && Boolean(chromePath());

let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

export const renderStats = { tried: 0, ok: 0 };
const BOT_WALL = /anticc|startPow|pow-redirect|cf-challenge|challenge-platform|cf_chl_|Just a moment\.\.\.|captcha|hcaptcha|recaptcha|Attention Required|Access denied|DDoS protection|bot verification/i;

/** 原始 HTML 看起來是「要跑 JavaScript 才有內容」的網頁 */
export function needsRender(html: string): boolean {
  // 防機器人驗證頁（工作量證明、Cloudflare 挑戰、驗證碼）：網站不想讓機器人進來，尊重它，不用瀏覽器繞過
  if (BOT_WALL.test(html)) return false;
  if (htmlToText(html).text.length >= 300) return false;
  return /<div[^>]+id=["'](?:root|app|__next|__nuxt|main-app)["']|ng-version|data-reactroot|window\.__NUXT__|<script[^>]+src=[^>]+(?:chunk|bundle|main|app)[.-]/i.test(html) || (html.match(/<script\b/gi)?.length ?? 0) >= 5;
}

/** 用無頭 Chrome 打開網頁，回傳執行完 JavaScript 的 HTML；失敗回傳 null */
export function renderHtml(url: string, timeoutMs = 30_000): Promise<string | null> {
  const bin = chromePath();
  if (!bin || !/^https?:\/\//.test(url)) return Promise.resolve(null);
  renderStats.tried++;
  return slot(
    () =>
      new Promise<string | null>((resolve) => {
        const args = [
          "--headless=new",
          "--disable-gpu",
          "--no-sandbox",
          "--disable-dev-shm-usage",
          "--no-first-run",
          "--disable-extensions",
          "--mute-audio",
          "--blink-settings=imagesEnabled=false",
          `--user-agent=${UA}`,
          "--lang=zh-TW",
          "--virtual-time-budget=12000", // 讓網頁的程式跑最多 12 秒（虛擬時間），通常資料都載入了
          "--dump-dom",
          url,
        ];
        const p = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"] });
        const chunks: Buffer[] = [];
        let size = 0;
        p.stdout.on("data", (c: Buffer) => {
          size += c.length;
          if (size < 8_000_000) chunks.push(c);
        });
        const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
        p.on("error", () => {
          clearTimeout(timer);
          resolve(null);
        });
        p.on("close", () => {
          clearTimeout(timer);
          const html = Buffer.concat(chunks).toString("utf8");
          if (html.length > 500) renderStats.ok++;
          resolve(html.length > 500 ? html : null);
        });
      }),
  );
}
