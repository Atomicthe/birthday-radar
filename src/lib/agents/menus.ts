import "server-only";
import { createHash } from "node:crypto";
import type { DrinkState } from "./drinks";
import { MENU_CATS, regionOfCity, type MenuRules, type Region } from "../menu";
export { regionOfCity };
import type { GeminiSession } from "./gemini";
import { UA } from "./sources";
import { allowedByRobots, getText, htmlToText, linksOf } from "./web";

/**
 * 菜單價錢 agent（手搖品牌官網）：
 * - 每天一次「輕量檢查」：只讀菜單網頁（文字），看菜單圖片網址有沒有變；網址沒變就問伺服器有沒有更新（ETag／修改時間），
 *   沒更新就不下載。確定換了新菜單才下載、算指紋，跟上次不同才請 Gemini 讀。
 * - 分區價格：很多品牌北、中、南價格不同。地區從「圖片上印的字」「圖片檔名／說明／所在的分頁標題」判斷；看不出來就記「未標示」。
 * - 價錢不在 15～250 元的不收（AI 讀錯數字的保險）。
 * 資料：kv "menus"（品牌 key → 菜單）。只記品名和價錢，不轉貼菜單圖片。
 */

export type MenuItem = { name: string; m?: number; l?: number; one?: number; hot?: boolean; cat?: string; sec?: string };
export type MenuImage = { url: string; etag?: string; lastModified?: string; hash?: string; region?: Region; readAt?: string; items?: MenuItem[]; rules?: MenuRules; note?: string; goneAt?: string /* 官網上第一次找不到這張圖的日期 */ };
export type BrandMenu = {
  page?: string; // 菜單網頁
  checkAt?: string; // 上次輕量檢查（日期）
  changedAt?: string; // 上次菜單有變（日期）
  textItems?: { region: Region; items: MenuItem[]; rules?: MenuRules }[]; // 網頁本身就有文字價錢時
  textSig?: string; // 文字價目的指紋（沒變就不重讀）
  images: MenuImage[];
  note?: string;
  v?: number; // 讀法版本：比 MENU_V 舊就整份重讀一次（例如新增了分類、糖冰規定）
};
/** 讀法版本：2＝品項分類＋菜單分區標題＋糖冰規定、加料價錢 */
export const MENU_V = 2;
export type MenuState = Record<string, BrandMenu>;

const MENU_LINK = /menu|drink|product|beverage|飲品|菜單|商品|產品|價目|飲料/i;
const MENU_IMG = /menu|price|carte|價|菜單|飲品|drink|dm/i;
const IMG_FILE = /\.(jpe?g|png|webp)(\?|$)/i;
/** 菜單圖排前面：檔名／說明是價目表的最優先，有地區線索加分；商品照（drink-pic、product）最後 */
const imgScore = (hint: string) => (/menu|price|carte|價目|菜單|價格/i.test(hint) ? 4 : 0) + (regionHint(hint) ? 1 : 0) + (/drink|飲品|dm/i.test(hint) ? 1 : 0) - (/pic|photo|product|banner|logo|icon/i.test(hint) ? 2 : 0);
const REGION_HINT: [Region, RegExp][] = [
  ["north", /北部|北區|北北基|台北|臺北|north|_n\b|-n\b|menu_?n\b/i],
  ["central", /中部|中區|台中|臺中|central|_c\b|-c\b|menu_?[cm]\b/i],
  ["south", /南部|南區|高雄|台南|臺南|south|_s\b|-s\b|menu_?s\b/i],
  ["east", /東部|東區|花蓮|台東|臺東|east|_e\b|-e\b/i],
];
const MAX_IMAGES = 6;
const daysSince = (from: string, today: string) => (Date.parse(today) - Date.parse(from)) / 86400_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 檔名、說明文字、所在分頁標題裡的地區線索 */
export function regionHint(...texts: (string | undefined)[]): Region | undefined {
  const t = texts.filter(Boolean).join(" ");
  const hits = REGION_HINT.filter(([, re]) => re.test(t)).map(([r]) => r);
  return hits.length === 1 ? hits[0] : undefined;
}

/** 從網頁找菜單圖片（含 lazy-load 的 data-src），附上前後文字當地區線索 */
function menuImages(html: string, base: string): { url: string; hint: string }[] {
  const out: { url: string; hint: string }[] = [];
  const own = /\/([a-z]{4,})\.(?:html?|php|aspx?)(?:\?|$)/i.exec(base)?.[1]; // 菜單頁 product.html 上的 product1.jpg 就是菜單
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = tag.match(/\b(?:data-src|data-lazy-src|src)=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/i)?.[1];
    if (!src) continue;
    const alt = tag.match(/\balt=["']([^"']*)["']/i)?.[1] ?? "";
    const before = html.slice(Math.max(0, (m.index ?? 0) - 300), m.index).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(-80);
    if (!MENU_IMG.test(`${src} ${alt}`) && !(own && new RegExp(`/?${own}\\d*\\.(jpe?g|png|webp)(\\?|$)`, "i").test(src))) continue;
    try {
      out.push({ url: new URL(src, base).href, hint: `${src} ${alt} ${before}` });
    } catch {}
  }
  // 直接連到圖片檔的連結（「下載菜單」「北區價目表」）
  for (const l of linksOf(html, base)) if (/\.(jpe?g|png|webp)(\?|$)/i.test(l.href) && MENU_IMG.test(`${l.href} ${l.text}`)) out.push({ url: l.href, hint: `${l.href} ${l.text}` });
  const seen = new Set<string>();
  return out.filter((x) => !seen.has(x.url) && seen.add(x.url));
}

/**
 * 網頁本身就有價目表 → 直接讀網頁文字，不用讀圖：
 * 「$55」「55元」「中：55 / 大：70」10 個以上，或整行只有價錢的（表格）25 行以上
 */
export function hasPrices(text: string): boolean {
  const marked = text.match(/(?:\$|NT\$?)\s?\d{2,3}(?!\d)|(?<!\d)\d{2,3}\s?元|(?<![\p{L}\p{N}])(?:[MLＭＬ]|[小中大]杯?)\s?[:：]?\s?\d{2,3}(?!\d)/gu) ?? [];
  if (marked.length >= 10) return true;
  return text.split("\n").filter((l) => /^\s*\d{2,3}(?:\s+\d{2,3})?\s*$/.test(l) && l.trim().split(/\s+/).every((n) => ok(+n))).length >= 25;
}

const ITEM_SCHEMA = {
  type: "OBJECT",
  properties: {
    region: { type: "STRING", enum: ["north", "central", "south", "east", "all", "unknown"], description: "菜單上有寫適用地區就填；寫全台／全門市＝all；沒寫＝unknown" },
    isMenu: { type: "BOOLEAN", description: "這是有價錢的飲料菜單嗎" },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          m: { type: "INTEGER", description: "中杯價錢，沒有就 0" },
          l: { type: "INTEGER", description: "大杯價錢，沒有就 0" },
          one: { type: "INTEGER", description: "只有一種杯型時的價錢，沒有就 0" },
          hot: { type: "BOOLEAN", description: "可做熱飲（菜單有標）" },
          cat: { type: "STRING", enum: [...MENU_CATS], description: "這杯屬於哪一類；單品咖啡豆（耶加雪菲、曼特寧…）算咖啡；茉莉、觀音、蕎麥這類算純茶；蛋糕、麵包等食物算點心・輕食；真的分不出來才用其他" },
          sec: { type: "STRING", description: "菜單上這一區的標題（例「醇茶」「鮮奶系列」「季節限定」），沒有就空字串" },
        },
        required: ["name", "m", "l", "one", "hot", "cat", "sec"],
      },
    },
    sugar: { type: "STRING", description: "菜單上寫的甜度選項，例「正常、少糖、半糖、微糖、一分、無糖」；有「固定甜度」的品項也寫；沒寫就空字串" },
    ice: { type: "STRING", description: "菜單上寫的冰量選項，例「正常、少冰、微冰、去冰、常溫、熱」；沒寫就空字串" },
    toppings: { type: "ARRAY", description: "加料和價錢（珍珠 +10 這種）", items: { type: "OBJECT", properties: { name: { type: "STRING" }, price: { type: "INTEGER" } }, required: ["name", "price"] } },
    notes: { type: "ARRAY", description: "菜單上的點餐規定，例「鮮奶類無法去冰」「冰沙不調甜度」「自備杯折 5 元」；最多 6 條，沒有就空陣列", items: { type: "STRING" } },
  },
  required: ["region", "isMenu", "items", "sugar", "ice", "toppings", "notes"],
};
type Read = {
  region: Region;
  isMenu: boolean;
  items: { name: string; m: number; l: number; one: number; hot: boolean; cat: string; sec: string }[];
  sugar: string;
  ice: string;
  toppings: { name: string; price: number }[];
  notes: string[];
};

/** 糖冰規定、加料：只收看得到的、長度合理的 */
function cleanRules(r: Read): MenuRules | undefined {
  const t = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
  const out: MenuRules = {};
  if (t(r.sugar ?? "", 80)) out.sugar = t(r.sugar, 80);
  if (t(r.ice ?? "", 80)) out.ice = t(r.ice, 80);
  const tops = (r.toppings ?? []).filter((x) => x.name?.trim() && x.price >= 0 && x.price <= 60).map((x) => ({ name: t(x.name, 12), price: x.price }));
  if (tops.length) out.toppings = tops.slice(0, 20);
  const notes = (r.notes ?? []).map((x) => t(x, 60)).filter((x) => x.length >= 4);
  if (notes.length) out.notes = notes.slice(0, 6);
  return Object.keys(out).length ? out : undefined;
}

const ok = (n: number) => Number.isFinite(n) && n >= 15 && n <= 250;
function clean(items: Read["items"]): MenuItem[] {
  const out: MenuItem[] = [];
  const seen = new Set<string>();
  for (const i of items) {
    const name = i.name.replace(/\s+/g, " ").trim().slice(0, 30);
    if (name.length < 2 || seen.has(name)) continue;
    const cat = (MENU_CATS as readonly string[]).includes(i.cat) ? i.cat : undefined;
    const sec = (i.sec ?? "").replace(/\s+/g, " ").trim().slice(0, 12) || undefined;
    const it: MenuItem = { name, ...(ok(i.m) && { m: i.m }), ...(ok(i.l) && { l: i.l }), ...(ok(i.one) && { one: i.one }), ...(i.hot && { hot: true }), ...(cat && { cat }), ...(sec && { sec }) };
    if (!it.m && !it.l && !it.one) continue;
    if (it.m && it.l && it.l < it.m) continue; // 大杯比中杯便宜：多半讀錯
    seen.add(name);
    out.push(it);
  }
  return out.slice(0, 250); // 茶的魔手一頁就有 190 種
}

const PROMPT = (brand: string, hint: string) => `這是台灣手搖飲品牌「${brand}」官網上的菜單。把每個飲料品項和價錢抄下來（只抄看得到的數字，不要猜）：
- 中杯填 m、大杯填 l；只有一種杯型填 one；沒有的填 0。
- 加料（珍珠、椰果…）、甜度冰塊說明不是品項，不要列在 items；加料和價錢放 toppings，甜度放 sugar，冰量放 ice。
- cat：這杯屬於哪一類（純茶、奶茶、鮮奶茶、水果茶、果汁・冰沙、咖啡、黑糖・珍珠、多多・檸檬、芋頭・穀物、氣泡・特調、其他）。
- sec：菜單上這杯所在區塊的標題，照抄。
- notes：菜單上寫的點餐規定（例如哪些不能去冰、不能調甜度、熱飲限定），照抄重點，沒有就空。
- 同一份菜單每杯列了好幾區的價錢（例「北部」「其他地區」「商場店」）：只抄第一區，region 填那一區。
- region：菜單上有寫適用地區（例如「北區價格」「中南部門市」「全台門市」）才填；沒寫就 unknown。
- 這不是有價錢的飲料菜單（例如只是活動海報、門市照片）就 isMenu=false、items 空陣列。
線索（檔名、說明、所在分頁）：${hint.slice(0, 200)}`;

/** 圖片 → 有變才讀；回傳 true＝讀了（花了 AI） */
async function checkImage(ai: GeminiSession, brand: string, img: MenuImage, hint: string, today: string, force = false): Promise<{ read: boolean; failed: boolean; changed: boolean }> {
  if (!(await allowedByRobots(img.url))) return { read: false, failed: false, changed: false };
  const headers: Record<string, string> = { "user-agent": UA };
  // 還沒成功讀過（沒有指紋）就不能問「有沒有更新」：上次 AI 剛好失敗的話，伺服器只會一直回「沒更新」，這張就永遠讀不到
  const fresh = !force && Boolean(img.hash);
  if (img.etag && fresh) headers["if-none-match"] = img.etag;
  if (img.lastModified && fresh) headers["if-modified-since"] = img.lastModified;
  const res = await fetch(img.url, { headers, signal: AbortSignal.timeout(30_000), cache: "no-store" });
  if (res.status === 304) return { read: false, failed: false, changed: false };
  if (res.status !== 200) {
    img.note = `HTTP ${res.status}`;
    return { read: false, failed: false, changed: false };
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const mark = () => {
    img.etag = res.headers.get("etag") ?? undefined;
    img.lastModified = res.headers.get("last-modified") ?? undefined;
  };
  if (buf.length > 6_000_000 || buf.length < 8_000) {
    img.note = buf.length < 8_000 ? "圖片太小（不是菜單）" : "圖片太大";
    return { read: false, failed: false, changed: false };
  }
  const hash = createHash("sha1").update(buf).digest("hex");
  if (hash === img.hash && !force) {
    mark();
    return { read: false, failed: false, changed: false };
  }
  const mimeType = (res.headers.get("content-type") ?? "").split(";")[0] || (/\.png/i.test(img.url) ? "image/png" : /\.webp/i.test(img.url) ? "image/webp" : "image/jpeg");
  // 看圖：Lite 先（快、額度多），不開思考，每次最多等 45 秒
  const r = await ai.json<Read>(PROMPT(brand, hint), ITEM_SCHEMA, { images: [{ mimeType, data: buf.toString("base64") }], job: "look", timeoutMs: 45_000 });
  if (!r.data) return { read: true, failed: true, changed: false };
  mark();
  img.hash = hash;
  img.readAt = today;
  const items = r.data.isMenu ? clean(r.data.items) : [];
  img.items = items.length ? items : undefined;
  img.rules = r.data.isMenu ? cleanRules(r.data) : undefined;
  img.region = items.length ? (r.data.region !== "unknown" ? r.data.region : (regionHint(hint) ?? "unknown")) : undefined;
  img.note = items.length ? undefined : "不是價目表";
  return { read: true, failed: false, changed: true };
}

/** 給 AI 讀的網頁文字：熱量、糖量、咖啡因那幾行跟價錢無關（可不可每杯有四行），拿掉才讀得完整份 */
export const priceText = (t: string) => t.split("\n").filter((l) => !/糖量[：:]|熱量|咖啡因(?:總)?(?:含)?量|kcal|大卡|原料產地/i.test(l) || /[$＄]|元/.test(l)).join("\n");

type MenuPage = { url: string; html: string; title: string; image?: true /* 連結打開直接是一張圖（功夫茶的「下載菜單」） */ };
/** 找菜單網頁：首頁上「菜單／飲品／商品」的連結（同網站），最多 3 頁；再加上菜單頁裡的分區頁（北／中／南） */
async function findMenuPages(site: string): Promise<MenuPage[]> {
  const out: MenuPage[] = [];
  if (!(await allowedByRobots(site))) return out;
  const home = await getText(site).catch(() => null);
  if (!home || home.status !== 200) return out;
  const host = new URL(home.finalUrl).hostname;
  const cands = linksOf(home.text, home.finalUrl).filter((l) => new URL(l.href).hostname === host && !IMG_FILE.test(l.href) && !/\.pdf(\?|$)/i.test(l.href) && MENU_LINK.test(`${l.href} ${l.text}`) && !/news|最新消息|門市|store|join|加盟/i.test(`${l.href} ${l.text}`));
  const queue = [...new Set(cands.map((l) => l.href))].slice(0, 3);
  const label = new Map(cands.map((l) => [l.href, l.text])); // 連結文字（「北區菜單」）當地區線索
  for (let i = 0; i < queue.length && out.length < 6; i++) {
    const u = queue[i];
    if (!(await allowedByRobots(u))) continue;
    const p = await getText(u).catch(() => null);
    await sleep(800);
    if (!p || p.status !== 200) continue;
    if (p.type?.startsWith("image/")) {
      out.push({ url: p.finalUrl, html: "", title: label.get(u) ?? "", image: true });
      continue;
    }
    out.push({ url: p.finalUrl, html: p.text, title: htmlToText(p.text).title });
    // 分區頁：連結文字有「北部／中部／南部」
    for (const l of linksOf(p.text, p.finalUrl)) if (new URL(l.href).hostname === host && !IMG_FILE.test(l.href) && regionHint(l.text) && queue.length < 8 && !queue.includes(l.href)) queue.push(l.href);
  }
  // 首頁本身的菜單圖（或「北區菜單」圖片連結）也算，放最後
  if (menuImages(home.text, home.finalUrl).length) out.push({ url: home.finalUrl, html: home.text, title: htmlToText(home.text).title });
  return out;
}

/**
 * 每天輕量檢查幾個品牌（今天還沒檢查過的、有官網的；有優惠或分店多的先）。
 * 回傳讀了幾張菜單（花 AI 的次數）、幾個品牌菜單有變。
 */
export async function checkMenus(ai: GeminiSession, drinks: DrinkState, menus: MenuState, today: string, timeLeft: () => number, max: number, aiOk: () => boolean) {
  let read = 0;
  let changed = 0;
  let failed = 0;
  const due = Object.entries(drinks.brands)
    .filter(([k, b]) => b.site && menus[k]?.checkAt !== today)
    // 最久沒看的先：一天看不完全部時，排後面的品牌也輪得到
    .sort((a, b) => (menus[a[0]]?.checkAt ?? "").localeCompare(menus[b[0]]?.checkAt ?? "") || Number(Boolean(b[1].slug)) - Number(Boolean(a[1].slug)) || (b[1].count ?? 0) - (a[1].count ?? 0))
    .slice(0, max);
  for (const [k, b] of due) {
    if (timeLeft() < 150_000) break;
    const m = (menus[k] ??= { images: [], v: MENU_V });
    m.checkAt = today;
    // 讀法改版（新增分類、糖冰規定）：這次全部重讀；全部讀成功才標成新版本
    const redo = (m.v ?? 1) < MENU_V;
    let redoFailed = false;
    try {
      const all = await findMenuPages(b.site!);
      if (!all.length) {
        m.note = "找不到菜單頁";
        continue;
      }
      const pages = all.filter((p) => !p.image);
      m.page = (pages[0] ?? all[0]).url;
      let brandChanged = false;
      // ① 文字價錢（網頁本身就寫了價錢）
      const textPages = pages.filter((p) => hasPrices(htmlToText(p.html).text)).filter((p, i, a) => a.findIndex((x) => htmlToText(x.html).text === htmlToText(p.html).text) === i); // 同一頁兩種網址只讀一次
      if (textPages.length && aiOk()) {
        const sig = createHash("sha1").update(textPages.map((p) => htmlToText(p.html).text).join("\n")).digest("hex");
        if (sig !== m.textSig || redo) {
          const groups: BrandMenu["textItems"] = [];
          let missed = false;
          for (const p of textPages) {
            const r = await ai.json<Read>(PROMPT(b.name, `${p.title} ${p.url}`) + `\n\n網頁文字：\n${priceText(htmlToText(p.html).text).slice(0, 15000)}`, ITEM_SCHEMA, { job: "official" });
            read++;
            if (!r.data) {
              failed++;
              redoFailed = true;
              missed = true;
              continue;
            }
            const items = r.data.isMenu ? clean(r.data.items) : [];
            if (items.length) groups.push({ region: r.data.region !== "unknown" ? r.data.region : (regionHint(p.title, p.url) ?? "unknown"), items, rules: cleanRules(r.data) });
          }
          // 有一頁沒讀成功：原本有完整的就先留著，沒有才先用讀到的；不記指紋，下次整份重讀
          if (groups.length && (!missed || !m.textItems?.length)) {
            m.textItems = groups;
            brandChanged = true;
          }
          // 都讀完了就記指紋（AI 說不是菜單也記，內容沒變不用每天重問）
          m.textSig = missed ? undefined : sig;
        }
      }
      // ② 菜單圖片：網址清單有變就更新；同網址用 ETag／修改時間問有沒有更新
      const seenImg = new Set<string>();
      const found = all
        .flatMap((p) => (p.image ? [{ url: p.url, hint: `${p.url} ${p.title}` }] : menuImages(p.html, p.url).map((x) => ({ ...x, hint: `${x.hint} ${p.title}` }))))
        .filter((x) => !seenImg.has(x.url.replace(/\?.*$/, "")) && seenImg.add(x.url.replace(/\?.*$/, "")))
        .sort((a, b) => imgScore(b.hint) - imgScore(a.hint))
        .slice(0, MAX_IMAGES);
      // 網址後面的 ?t=亂數 每次都不同（防快取），比對時去掉，才能沿用上次的指紋
      const bare = (u: string) => u.replace(/\?.*$/, "");
      const keep = new Map(m.images.map((i) => [bare(i.url), i]));
      const missing = m.images.filter((i) => i.items?.length && !found.some((f) => bare(f.url) === bare(i.url)));
      m.images = found.map((f) => ({ ...(keep.get(bare(f.url)) ?? {}), url: f.url, goneAt: undefined }));
      for (const f of found) {
        if (timeLeft() < 120_000 || !aiOk()) {
          redoFailed = true;
          break;
        }
        const img = m.images.find((i) => i.url === f.url)!;
        // 改版重讀只重讀「之前是價目表」或還沒讀過的圖，商品照不再花 AI
        const force = redo && (Boolean(img.items?.length) || !img.hash);
        const r = await checkImage(ai, b.name, img, f.hint, today, force).catch(() => ({ read: false, failed: true, changed: false }));
        if (r.read) read++;
        if (r.failed) {
          failed++;
          redoFailed = true;
        }
        if (r.changed) brandChanged = true;
        await sleep(800);
      }
      // 官網少載到一頁或圖片晚出現時，不要讓整份價錢消失：先留 7 天；讀到新的價目表就換掉
      if (missing.length && !m.images.some((i) => i.items?.length && i.readAt === today)) m.images.push(...missing.map((i) => ({ ...i, goneAt: i.goneAt ?? today })).filter((i) => daysSince(i.goneAt, today) < 7));
      else if (missing.length) brandChanged = true;
      // 官網改成只放圖片菜單：舊的文字價錢不再留著
      if (m.textItems?.length && !textPages.length && m.images.some((i) => i.items?.length && !i.goneAt)) {
        m.textItems = undefined;
        m.textSig = undefined;
        brandChanged = true;
      }
      if (redo && !redoFailed) {
        m.v = MENU_V;
        brandChanged = true;
      }
      if (brandChanged) {
        m.changedAt = today;
        changed++;
      }
      m.note = menuItems(m).length ? undefined : "官網沒有可讀的價目表";
    } catch (e) {
      m.note = `錯誤：${(e as Error).message.slice(0, 60)}`;
    }
  }
  return { read, changed, failed, checked: due.length };
}

/** 一個品牌的點餐規定（文字與各張菜單合併） */
export function menuRules(m: BrandMenu): MenuRules | undefined {
  const all = [...(m.textItems ?? []).map((g) => g.rules), ...m.images.map((i) => i.rules)].filter((r): r is MenuRules => Boolean(r));
  if (!all.length) return undefined;
  const out: MenuRules = {};
  out.sugar = all.map((r) => r.sugar).find(Boolean);
  out.ice = all.map((r) => r.ice).find(Boolean);
  const tops = new Map<string, number>();
  for (const r of all) for (const t of r.toppings ?? []) if (!tops.has(t.name)) tops.set(t.name, t.price);
  if (tops.size) out.toppings = [...tops].map(([name, price]) => ({ name, price })).slice(0, 20);
  const notes = [...new Set(all.flatMap((r) => r.notes ?? []))].slice(0, 8);
  if (notes.length) out.notes = notes;
  for (const k of Object.keys(out) as (keyof MenuRules)[]) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : undefined;
}

/** 一個品牌所有的品項（文字＋圖片），每項帶地區 */
export function menuItems(m: BrandMenu): (MenuItem & { region: Region })[] {
  return [...(m.textItems ?? []).flatMap((g) => g.items.map((i) => ({ ...i, region: g.region }))), ...m.images.flatMap((img) => (img.items ?? []).map((i) => ({ ...i, region: img.region ?? "unknown" })))];
}
