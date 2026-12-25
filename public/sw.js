/*
 * 沒訊號也打得開（地下室超市、電梯裡）：看過的頁面、買菜清單的價格留一份在手機。
 * 原則：一律先抓新的；連不上、或等太久才用上次存的。後台、回報、找店家都不碰。
 * 要停用：把這個檔案換成只有 self.registration.unregister() 的版本再上線。
 */
const V = "br-1";
const [PAGES, STATIC, DATA] = [`${V}-pages`, `${V}-static`, `${V}-data`];
const MAX = { [PAGES]: 40, [STATIC]: 220, [DATA]: 40 };
/** 有存過的，最多等這麼久就先給舊的（毫秒） */
const WAIT = 5000;
const DATA_PATHS = ["/api/market", "/api/market/prices", "/api/branches", "/api/deal-branches", "/api/drink-branches", "/api/drink-menus", "/api/cakes"];

/** 這個網址歸哪一種；null＝不管它，照平常走 */
function bucketOf(url, mode, origin) {
  const u = new URL(url);
  if (u.origin !== origin) return null;
  const p = u.pathname;
  if (p.startsWith("/_next/static/")) return STATIC;
  if (DATA_PATHS.includes(p) || p.startsWith("/stores/")) return DATA;
  if (mode !== "navigate" || p.startsWith("/api") || p.startsWith("/admin")) return null;
  return PAGES;
}
/** 頁面不看 ? 後面的條件（條件是瀏覽器自己讀的），同一頁只存一份 */
const keyOf = (url) => new URL(url).pathname;

async function trim(name) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX[name]))) await c.delete(k);
}
async function save(name, key, res) {
  // 轉址過的、錯誤頁不存
  if (!res.ok || res.redirected || res.type !== "basic") return;
  const headers = new Headers(res.headers);
  headers.set("x-saved", String(Date.now()));
  headers.delete("content-encoding");
  headers.delete("content-length");
  const c = await caches.open(name);
  await c.delete(key); // 先刪再放：最近用過的排到最後，清舊的時候才不會清掉它
  await c.put(key, new Response(await res.blob(), { status: 200, headers }));
  await trim(name);
}
const find = async (name, key) => (await caches.open(name)).match(key, { ignoreVary: true });

/** 上次存的頁面：在 <html> 上註明是哪時候存的，畫面會告訴使用者 */
async function oldPage(hit) {
  const html = (await hit.text()).replace("<html", `<html data-saved="${hit.headers.get("x-saved") ?? ""}"`);
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
const OFFLINE = `<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>沒有網路｜壽星雷達</title><style>:root{color-scheme:light dark}body{font-family:system-ui,"Noto Sans TC",sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;padding:24px;text-align:center;line-height:1.7;background:#f7f5f0;color:#26221e}a,button{display:inline-block;margin:6px;padding:10px 18px;border-radius:99px;border:1px solid #d8cfc0;background:#fff;color:inherit;font:inherit;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#12110f;color:#f1ece4}a,button{background:#1d1b18;border-color:#3a352e}}</style><div><p style="font-size:44px;margin:0">📴</p><h1 style="font-size:20px">現在連不上網路</h1><p>這一頁還沒看過，所以手機裡沒有存。<br>看過的頁面沒網路也打得開：</p><p><a href="/market?my=buy">🧾 買菜清單</a><a href="/me">🎂 我的生日</a></p><button onclick="location.reload()">再試一次</button></div></html>`;

async function fresh(event, name, key) {
  const net = (async () => (event.preloadResponse && (await event.preloadResponse)) || fetch(event.request))();
  const kept = net.then((r) => save(name, key, r.clone()).catch(() => {})).catch(() => {});
  event.waitUntil(kept);
  const hit = await find(name, key);
  const old = () => (name === PAGES ? oldPage(hit) : hit);
  if (!hit)
    return net.catch((e) => {
      if (name !== PAGES) throw e;
      return new Response(OFFLINE, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
    });
  let timer;
  const slow = new Promise((r) => (timer = setTimeout(() => r(null), WAIT)));
  // 伺服器出錯（5xx）也用上次存的
  const res = await Promise.race([net.catch(() => null), slow]);
  clearTimeout(timer);
  return res && res.status < 500 ? res : old();
}
async function fixed(request) {
  const key = keyOf(request.url);
  const hit = await find(STATIC, key);
  if (hit) return hit;
  const res = await fetch(request);
  save(STATIC, key, res.clone()).catch(() => {});
  return res;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith("br-") && !k.startsWith(`${V}-`)) await caches.delete(k);
      await self.registration.navigationPreload?.enable().catch(() => {});
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const b = bucketOf(e.request.url, e.request.mode, self.location.origin);
  if (!b) return;
  // 程式檔的網址帶指紋，內容不會變：存過就直接用
  e.respondWith(b === STATIC ? fixed(e.request) : fresh(e, b, keyOf(e.request.url)));
});
/** 剛啟用時，目前這一頁是在啟用前載入的：請瀏覽器把它用到的檔案補存一份 */
self.addEventListener("message", (e) => {
  if (!Array.isArray(e.data?.keep)) return;
  e.waitUntil(
    Promise.all(
      e.data.keep.slice(0, 80).map(async (url) => {
        const page = url === e.data.page;
        const b = bucketOf(url, page ? "navigate" : "cors", self.location.origin);
        if (!b || (await find(b, keyOf(url)))) return;
        await fetch(url, { cache: b === STATIC ? "force-cache" : "default" }).then((r) => save(b, keyOf(url), r)).catch(() => {});
      }),
    ),
  );
});
