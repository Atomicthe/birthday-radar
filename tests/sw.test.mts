import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** 假的瀏覽器環境：快取放在記憶體，網路由測試決定 */
function boot(net: (url: string) => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (n: string) => {
    const m = stores.get(n) ?? stores.set(n, new Map()).get(n)!;
    return { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r), delete: async (k: string) => m.delete(k), keys: async () => [...m.keys()] };
  };
  const on: Record<string, (e: unknown) => void> = {};
  const self = { addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f), location: { origin: "https://a.example" }, skipWaiting() {}, clients: { claim() {} }, registration: {} };
  const ctx = vm.createContext({ self, caches: { open, keys: async () => [...stores.keys()], delete: async (k: string) => stores.delete(k) }, fetch: (r: { url: string } | string) => net(typeof r === "string" ? r : r.url), URL, Response, Headers, setTimeout, clearTimeout, console });
  vm.runInContext(readFileSync("public/sw.js", "utf8"), ctx);
  const get = async (path: string, mode = "navigate", method = "GET") => {
    let answer: Promise<Response> | undefined;
    const wait: Promise<unknown>[] = [];
    on.fetch({ request: { url: `https://a.example${path}`, mode, method }, respondWith: (p: Promise<Response>) => (answer = Promise.resolve(p)), waitUntil: (p: Promise<unknown>) => wait.push(p) });
    const r = await answer;
    await Promise.all(wait);
    return r;
  };
  return { get, stores, bucketOf: ctx.bucketOf as (u: string, m: string, o: string) => string | null };
}
const page = (t: string, status = 200) => {
  const r = new Response(`<!DOCTYPE html><html lang="zh">${t}`, { status, headers: { "content-type": "text/html" } });
  Object.defineProperty(r, "type", { value: "basic" });
  Object.defineProperty(r, "clone", { value: () => page(t, status) });
  return r;
};

test("離線程式：後台、回報、別的網站都不碰", async () => {
  const { bucketOf, get } = boot(async () => page("x"));
  const O = "https://a.example";
  for (const p of ["/admin", "/admin/login", "/api/report", "/api/find", "/api/revalidate", "/sitemap.xml"]) assert.equal(bucketOf(O + p, p === "/sitemap.xml" ? "cors" : "navigate", O), null, p);
  assert.equal(bucketOf("https://b.example/market", "navigate", O), null);
  assert.equal(await get("/market", "navigate", "POST"), undefined);
  assert.equal(await get("/market?_rsc=1", "cors"), undefined);
  assert.match(bucketOf(`${O}/market?my=buy`, "navigate", O)!, /pages/);
  assert.match(bucketOf(`${O}/api/market`, "cors", O)!, /data/);
  assert.match(bucketOf(`${O}/_next/static/a.js`, "no-cors", O)!, /static/);
});
test("離線程式：有網路一定給新的；斷線、伺服器壞掉才給上次存的，並註明時間", async () => {
  let mode: "a" | "b" | "off" | "down" = "a";
  const { get } = boot(async () => {
    if (mode === "off") throw new TypeError("斷線");
    return mode === "down" ? page("壞掉", 503) : page(mode);
  });
  assert.match(await (await get("/market"))!.text(), /a$/);
  mode = "b";
  assert.match(await (await get("/market?my=buy"))!.text(), /b$/);
  mode = "off";
  const old = await (await get("/market?view=rank"))!.text();
  assert.match(old, /<html data-saved="\d{13}" lang="zh">b$/);
  const none = await get("/drinks");
  assert.equal(none!.status, 503);
  assert.match(await none!.text(), /現在連不上網路/);
  mode = "down";
  assert.match(await (await get("/market"))!.text(), /b$/); // 壞掉的那次也沒有蓋掉好的
});
test("離線程式：存太多會清掉最久沒用的", async () => {
  const { get, stores } = boot(async (u) => page(u));
  for (let i = 0; i < 45; i++) await get(`/brand/b${i}`);
  const keys = [...stores.get("br-1-pages")!.keys()];
  assert.equal(keys.length, 40);
  assert.equal(keys[0], "/brand/b5");
});
