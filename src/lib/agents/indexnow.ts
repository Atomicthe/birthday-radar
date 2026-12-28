import "server-only";

/**
 * IndexNow：有品牌新增或更新時，通知 Bing 等搜尋引擎來抓（免費；Google 不支援，Google 靠 sitemap）。
 * 金鑰不是秘密，它就放在 public/4356e3f7ec08494f6b8332e942aa8d37.txt 讓搜尋引擎驗證。
 */
export const INDEXNOW_KEY = "4356e3f7ec08494f6b8332e942aa8d37";

export async function pingIndexNow(paths: string[]): Promise<string> {
  const site = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  if (!site || /localhost|127\.0\.0\.1/.test(site) || !paths.length) return "搜尋引擎通知：略過（本機或沒有要通知的頁）";
  const host = new URL(site).host;
  try {
    const r = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `${site}/${INDEXNOW_KEY}.txt`, urlList: [...new Set(paths)].slice(0, 500).map((p) => site + p) }),
      signal: AbortSignal.timeout(20_000),
    });
    return `IndexNow ${r.status}（${paths.length} 頁）`;
  } catch (e) {
    return `IndexNow 失敗：${(e as Error).message.slice(0, 60)}`;
  }
}
