import "server-only";
import type { Branch, Offer } from "../offers";
import { distance, houseNo, normCity, parseAddress, roadOf } from "../geo";
// OSM 服務要求清楚的機器人名稱（一樣老實報上身分）
const USER_AGENT = "BirthdayRadarBot/0.1 (+https://github.com/Atomicthe/birthday-radar)";

/**
 * 分店 agent：OpenStreetMap（開放地圖資料，ODbL 授權，需標示「© OpenStreetMap 貢獻者」），不花 AI。
 * 官網門市頁常只列部分縣市，或要點 JavaScript 才看得到；地圖資料補上缺的分店和正確座標。
 *
 * 用 Overpass 一次查一批品牌（全台、沒有筆數上限），取代舊的「每個品牌查 9 次、一次最多 50 筆」：
 * - 一次 50 個品牌約 6 秒，所以新品牌當輪就查得到
 * - 結果是完整的 → 地圖上已經拿掉的店（歇業）也能跟著拿掉
 * - 查詢失敗會丟錯，不會被當成「查過了、沒有分店」
 */
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
/** 一次查幾個品牌（名稱比對式太長會變慢） */
export const OSM_BATCH = 50;

/** 比對規則版本：改了規則就加 1，所有品牌會重查一次 */
export const OSM_V = 2;

export type El = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 查 Overpass；忙線（429／504）或連不上換備援站，都不行就丟錯 */
export async function overpass(query: string, seconds = 60): Promise<El[]> {
  let last = "";
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "user-agent": USER_AGENT, "content-type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(`[out:json][timeout:${seconds}];${query}`),
        signal: AbortSignal.timeout((seconds + 10) * 1000),
        cache: "no-store",
      });
      if (r.ok) {
        const body = await r.text();
        // 忙線時會回 200 但內容是 XML／HTML 的說明頁
        if (!body.trimStart().startsWith("{")) throw new Error("伺服器忙線，下一輪再試");
        const j = JSON.parse(body) as { elements?: El[]; remark?: string };
        // 逾時時 Overpass 會回 200、附一句 remark：資料不完整，不能當成結果
        if (!j.remark && Array.isArray(j.elements)) return j.elements;
        last = j.remark ?? "沒有結果欄位";
      } else last = `HTTP ${r.status}`;
    } catch (e) {
      last = (e as Error).message;
    }
    await sleep(2_000);
  }
  throw new Error(`OpenStreetMap：${last.slice(0, 80)}`);
}

/* ───────── 品牌名稱比對 ───────── */

/** 比對用的寫法：全半形、大小寫、台臺、日文漢字統一，去掉空白和標點 */
export const nameKey = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/台/g, "臺").replace(/焼/g, "燒").replace(/楽/g, "樂").replace(/恵/g, "惠").replace(/沢/g, "澤").replace(/[^\p{L}\p{N}]/gu, "");

// 品牌名後面常接的通稱，依種類分開：「屋馬燒肉」＝「屋馬」，但「千葉火鍋」≠「千葉居酒屋」、「雪莉牛排」≠「雪莉鬆餅店」
const MOD = "(?:國際|精緻|頂級|平價|日式|韓式|泰式|泰國|港式|廣式|臺式|美式|義式|新日本|日本|北海道|和風|創作|無煙|麻辣|養生|鴛鴦|昆布|石頭|脆皮|個人|和牛|炭火|高級肉|冷藏|熟成|專業)";
const KIND_WORDS: Record<string, string> = {
  hotpot: "火鍋|鍋物|涮涮鍋|鍋",
  bbq: "燒肉|烤肉|燒烤|放題|食放題",
  steak: "牛排海鮮餐廳|牛排館|牛排|鐵板燒|海鮮",
  buffet: "自助餐廳|自助餐|自助百匯|海陸百匯|百匯|吃到飽|海鮮餐廳",
  japanese: "壽司|拉麵|壽喜燒|鍋物|日本料理|迴轉壽司|丼飯",
  bakery: "烘焙坊|烘焙|麵包店|麵包|蛋糕|貝果",
  dessert: "甜點|蛋糕|烘焙坊|烘焙",
  cafe: "咖啡館|咖啡廳|咖啡|早午餐|餐廳",
  drinks: "茶飲|手搖飲|飲料店|人文茶館|茗品|島嶼紅茶|本位製茶堂|咖啡蛋糕烘焙|咖啡館|咖啡廳|咖啡",
  bar: "居酒屋|酒吧|餐酒館",
  fastfood: "炸雞|漢堡|披薩|餐廳",
  fun: "主題樂園|樂園",
};
const NEUTRAL = "創作料理|料理|餐廳|餐酒館|餐酒|專門店|專門|專賣店|專賣|本店|旗艦店";
const ALL_KINDS = [...new Set(Object.values(KIND_WORDS).join("|").split("|"))].sort((x, y) => y.length - x.length).join("|");
const GENERIC = `(?:${MOD}*(?:${ALL_KINDS}|${NEUTRAL}))`;
const TAIL = new RegExp(`${GENERIC}+$`);
const ONLY_GENERIC = new RegExp(`^${GENERIC}+$`);
/** 店名裡有這些字，就不是單純的分店名（「雪莉鬆餅店」的「鬆餅店」） */
const FOOD_WORD = /鍋|燒|烤|餅|麵|飯|菜|茶|飲|咖啡|餐|食|酒|冰|湯|雞|牛|豬|魚|海鮮|蛋糕|甜|壽司|便當|小吃|早/;
/** 品牌名後面剩下的字是不是「通稱＋分店名」；kinds＝這個品牌自己的種類 */
function restOk(rest: string, kinds: string, bareShort: boolean): boolean {
  if (!rest) return true;
  // 自己的種類前面可以多幾個字（夏慕尼「新香榭鐵板燒」）
  const own = new RegExp(`^(?:${bareShort ? "" : "[^\\da-z]{0,3}?"}${MOD}*(?:${kinds ? `${kinds}|` : ""}${NEUTRAL}))+`);
  const cut = rest.replace(own, "");
  if (!cut) return true;
  if (!bareShort && new RegExp(`^${MOD}+(?:${ALL_KINDS})$`).test(rest)) return true; // 阪前「和牛鐵板燒」
  // 品牌名太短（兩個字，還是去掉通稱來的）時，後面一定要先接自己的種類才算
  if (cut === rest && bareShort) return false;
  return /^.{1,12}(店|館|門市|專櫃)$/.test(cut) && !FOOD_WORD.test(cut.slice(0, -1));
}
const CITY = /(臺北|新北|基隆|桃園|新竹|苗栗|臺中|彰化|南投|雲林|嘉義|臺南|高雄|屏東|宜蘭|花蓮|臺東|澎湖|金門|馬祖)[市縣]?/;
const CITY_ALL = new RegExp(CITY.source, "g");
const HOTEL_TAIL = /(國際)?(大飯店|大酒店|酒店|飯店|行旅|旅店|商旅|旅館|度假村|渡假村)/;
const hotelWord = (s: string) => s.match(HOTEL_TAIL)?.[2].replace("大", "") ?? "";
const latin = (s: string) => /^[a-z0-9]+$/.test(s);

type Matcher = {
  /** 查詢用的字（原本的寫法） */
  words: string[];
  /** 完整寫法（品牌名、別名） */
  names: string[];
  /** 去掉通稱的寫法（屋馬燒肉 → 屋馬） */
  bare: string[];
  kinds: string;
  hotel?: { core: string; rest: string; word: string };
  key: string;
  city?: string;
  category: Offer["category"];
};

/** 一個品牌的各種寫法 → 比對器；名字太短或太常見（一個字、「火鍋」）就不查，避免抓到同名小店 */
export function matcherOf(o: Pick<Offer, "brand" | "aliases" | "category">): Matcher | null {
  const raws = [o.brand, ...(o.aliases ?? [])].flatMap((s) => {
    const inner = [...s.matchAll(/[（(](.+?)[）)]/g)].map((m) => m[1]);
    return [...s.replace(/[（(].*?[）)]/g, "").split(/[／/｜|]/), ...inner];
  });
  const names = new Set<string>();
  const bares = new Set<string>();
  const words = new Set<string>();
  for (const raw of raws) {
    const k = nameKey(raw);
    // 「SUNMERRY 聖瑪莉」：招牌常只寫中文或只寫英文
    const mix = k.match(/^([a-z]{4,})(\p{Script=Han}{3,})$/u);
    if (mix && !ONLY_GENERIC.test(mix[2])) names.add(mix[2]);
    if (mix && mix[1].length >= 7) names.add(mix[1]);
    const bare = k.replace(TAIL, "");
    // 只剩縣市名、通稱、一個字的不能拿來比
    const good = (x: string) => x.length >= 2 && !(latin(x) && x.length < 3) && x.replace(CITY_ALL, "").length >= 2 && !ONLY_GENERIC.test(x);
    if (good(k)) names.add(k);
    if (good(bare) && bare.length < k.length) bares.add(bare);
  }
  const all = [...names, ...bares];
  for (const n of all) if (!all.some((x) => x !== n && n.startsWith(x))) words.add(n);
  const key = nameKey(o.brand);
  const city = key.match(CITY)?.[1];
  // 飯店：「台北君悅酒店」→ 君悅、「福容大飯店福隆」→ 福容＋福隆
  const noCity = key.replace(CITY_ALL, "");
  const h = noCity.match(new RegExp(`^(.{2,}?)${HOTEL_TAIL.source}(.*)$`));
  let hotel: Matcher["hotel"];
  if (h) hotel = { core: h[1], rest: TAIL.test(h[4]) || h[4].length > 6 ? "" : h[4], word: h[3].replace("大", "") };
  else if (o.category === "hotel") hotel = { core: noCity, rest: "", word: "" };
  if (hotel) words.add(hotel.core);
  if (!words.size) return null;
  return { words: [...words], names: [...names], bare: [...bares].filter((x) => !names.has(x)), kinds: KIND_WORDS[o.category] ?? "", ...(hotel && { hotel }), key, ...(city && { city }), category: o.category };
}

const FOOD = /^(amenity:(restaurant|cafe|fast_food|bar|pub|ice_cream|food_court|biergarten)|shop:(bakery|pastry|confectionery|beverages|tea|coffee|chocolate|deli|food))$/;
const HOTEL = /^tourism:(hotel|motel|guest_house|hostel|resort|apartment)$/;
const FUN = /^(tourism:(theme_park|attraction|zoo|aquarium|museum|gallery)|amenity:(cinema|theatre|karaoke_box|spa|public_bath)|leisure:(water_park|amusement_arcade|sports_centre|bowling_alley|escape_game|resort|trampoline_park|ice_rink))$/;

const sorted = (s: string) => [...s].sort().join("");

/** 地圖上的這個地點是不是這個品牌。回傳 null＝不是；"hotel"＝飯店（要再確認縣市） */
export function matchPlace(m: Matcher, tags: Record<string, string>): "shop" | "hotel" | null {
  const kinds = ["amenity", "shop", "tourism", "leisure"].filter((k) => tags[k]).map((k) => `${k}:${tags[k]}`);
  const all = [tags.name, tags["name:zh"], tags["name:zh-Hant"], tags.alt_name, tags.brand, tags["brand:zh"], tags["name:en"]].filter(Boolean);
  if (!all.length || /歇業|停業|已關|整修中/.test(tags.name ?? "") || kinds.some((k) => k.startsWith("disused"))) return null;
  if (kinds.some((k) => HOTEL.test(k))) {
    for (const n of all) {
      const full = nameKey(n);
      // 名字裡寫了別的縣市（台北／台中洲際酒店）：不是這一家
      const city = full.match(CITY)?.[1];
      if (m.city && city && city !== m.city) continue;
      const k = full.replace(CITY_ALL, "");
      const core = k.replace(new RegExp(`${HOTEL_TAIL.source}.*$`), "");
      if (core.length < 2) continue;
      if (m.hotel) {
        const { core: c, rest, word } = m.hotel;
        const same = core === c || (c.length >= 4 && (core.startsWith(c) || sorted(core) === sorted(c)));
        // 「高雄洲際酒店」＝「高雄勤美洲際酒店」：縣市、飯店種類都寫一樣，中間多兩個字
        const wider = Boolean(m.city) && city === m.city && word === hotelWord(k) && core.endsWith(c) && core.length - c.length === 2;
        if ((same || wider) && (!rest || k.includes(rest))) return "hotel";
      }
      // 飯店裡的餐廳（「台北新板希爾頓 悅．市集」）：品牌名裡有飯店名
      if (core.length >= 4 && m.key.replace(CITY_ALL, "").includes(core)) return "hotel";
    }
    return null;
  }
  // 名字開頭一樣的另一個品牌
  if (/coco.?(壹|一)番屋/i.test(nameKey(all.join("")))) return null;
  const life = m.category === "fun" ? FUN : m.category === "shopping" || m.category === "beauty" ? /^shop:/ : m.category === "hotel" ? /^$/ : FOOD;
  if (!kinds.some((k) => life.test(k))) return null;
  for (const n of all) {
    // 從每一段開頭比（「凱達大飯店 百宴自助餐廳」「PUTIEN 莆田」），不比字中間（「老乾杯燒肉」≠「乾杯燒肉」）
    const parts = n.normalize("NFKC").split(/[^\p{L}\p{N}]+|(?<=[A-Za-z0-9])(?=\p{Script=Han})/u).map(nameKey).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const joined = parts.slice(i).join("");
      const afterHan = i === 0 || !/[a-z0-9]$/.test(parts[i - 1]);
      for (const x of new Set([joined, joined.replace(new RegExp(`^${CITY.source}`), "")])) {
        for (const v of [...m.names, ...m.bare]) {
          if (!x.startsWith(v)) continue;
          const rest = x.slice(v.length);
          if (latin(v)) {
            if (i > 0 && v.length <= 3) continue; // 「CU部隊鍋&BBQ」不是 bb.q
            // 只寫「CoCo」：同名的咖啡館、酒吧很多，地圖標明是飲料店才算
            if (m.category === "drinks" && !rest && /^[a-z]{1,4}$/.test(v) && !kinds.some((k) => /^shop:(beverages|tea)$/.test(k)) && !/tea/.test(tags.cuisine ?? "")) continue;
            // 英文名前後都不能再接英文（PAUL ≠ Paul's Kitchen）
            if (afterHan && !/^[a-z0-9]/.test(rest) && (m.category !== "drinks" || restOk(rest, m.kinds, false))) return "shop";
          } else if (restOk(rest, m.kinds, v.length <= 2 && !m.names.includes(v)) || m.names.some((y) => latin(y) && rest === y)) return "shop";
        }
      }
    }
  }
  return null;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\"]/g, "");
/** 比對用寫法 → 查詢用寫法：中間可能有空白或標點，台臺、燒焼都要找得到 */
const toQuery = (w: string) =>
  (latin(w) ? [...w] : [...w]).map((c) => (c === "臺" ? "(臺|台)" : c === "燒" ? "(燒|焼)" : c === "樂" ? "(樂|楽)" : esc(c))).join(".?");

/** 一次查一批品牌在台灣的所有地點 → 每個品牌符合的地點 */
export async function osmPlaces(list: { slug: string; brand: string; aliases?: string[]; category: Offer["category"] }[]): Promise<{ found: Map<string, El[]>; asked: Set<string> }> {
  const ms = list.map((o) => ({ slug: o.slug, m: matcherOf(o) })).filter((x): x is { slug: string; m: Matcher } => Boolean(x.m));
  const found = new Map<string, El[]>();
  const asked = new Set(ms.map((x) => x.slug));
  if (!ms.length) return { found, asked };
  const re = [...new Set(ms.flatMap((x) => x.m.words))].map(toQuery).join("|");
  const els = await overpass(`area["ISO3166-1"="TW"]["admin_level"="2"]->.t;(nwr["name"~"${re}",i][~"^(amenity|shop|tourism|leisure)$"~"."](area.t);nwr["brand"~"${re}",i][~"^(amenity|shop)$"~"."](area.t););out center tags;`, 90);
  for (const e of els) {
    if (!e.tags) continue;
    for (const { slug, m } of ms) {
      const kind = matchPlace(m, e.tags);
      if (!kind) continue;
      // 飯店名字常撞名（台北／板橋凱撒大飯店）：縣市等一下查座標時再確認
      (found.get(slug) ?? found.set(slug, []).get(slug)!).push(e);
    }
  }
  return { found, asked };
}

/* ───────── 座標 → 縣市、行政區、路名 ───────── */

/** 新竹市、嘉義市的查詢結果沒有「區」（鄉鎮市區欄也寫縣市名），用村里代碼前 8 碼判斷 */
const WARD: Record<string, string> = { "10018010": "東區", "10018020": "北區", "10018030": "香山區", "10020010": "東區", "10020020": "西區" };
const towns = new Map<string, { city: string; district: string } | null>();
/** 座標 → 縣市、行政區（內政部國土測繪中心，免費）；查詢失敗丟錯，查得到但不在台灣回 null */
async function townOf(lat: number, lon: number): Promise<{ city: string; district: string } | null> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const hit = towns.get(key);
  if (hit !== undefined) return hit;
  // 海上、國外的點會正常回「查無地號」；404、5xx 是服務偶爾不穩，等一下再試
  let x = "";
  for (let i = 0; !x; i++) {
    try {
      const r = await fetch(`https://api.nlsc.gov.tw/other/TownVillagePointQuery/${lon}/${lat}/4326`, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      x = await r.text();
      if (!x.includes("townVillageItem")) throw new Error("回應格式不對");
    } catch (e) {
      x = "";
      if (i >= 2) throw new Error(`國土測繪中心 ${(e as Error).message}`);
      await sleep(1_000 * (i + 1));
    }
  }
  const city = x.match(/<ctyName>([^<]+)/)?.[1];
  const district = WARD[x.match(/<villageCode>(\d{8})/)?.[1] ?? ""] ?? x.match(/<townName>([^<]+)/)?.[1];
  const v = city && district ? { city: normCity(city), district } : null;
  towns.set(key, v);
  return v;
}

/** 座標 → 最近的路名（地圖上沒寫地址時用；每秒最多 1 次） */
async function roadAt(lat: number, lon: number): Promise<string> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=zh-TW&lat=${lat}&lon=${lon}`, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!r.ok) return "";
    return ((await r.json()) as { address?: { road?: string } }).address?.road ?? "";
  } catch {
    return "";
  } finally {
    await sleep(1_100);
  }
}

const at = (e: El) => ({ lat: Math.round((e.lat ?? e.center?.lat ?? 0) * 1e5) / 1e5, lon: Math.round((e.lon ?? e.center?.lon ?? 0) * 1e5) / 1e5 });
const srcOf = (e: El) => `https://www.openstreetmap.org/${e.type}/${e.id}`;
const located = (b: Branch): b is Branch & { lat: number; lon: number } => b.lat != null && b.lon != null;

/**
 * 同一間店的官網資料（只有估算位置）和地圖資料（準確座標）合成一筆：留官網的店名、地址、電話，座標用地圖的。
 * 同行政區，而且：同一條路、門牌不衝突；或附近 800 公尺內就只有彼此。
 */
export function mergeTwins(list: Branch[]): { list: Branch[]; merged: number } {
  const osm = list.filter((b) => b.precision === "osm" && located(b));
  const gone = new Set<Branch>();
  for (const b of list) {
    if (b.precision !== "road" && b.precision !== "none") continue;
    const cand = osm.filter((x) => !gone.has(x) && x.city === b.city && x.district === b.district);
    if (!cand.length) continue;
    const road = roadOf(b.address);
    const no = houseNo(b.address);
    let hit = cand.find((x) => road && roadOf(x.address) === road && no && houseNo(x.address) === no);
    if (!hit && located(b)) {
      const near = cand.filter((x) => distance(b, x as { lat: number; lon: number }) < 800);
      const rivals = list.filter((x) => x !== b && x.precision !== "osm" && located(x) && distance(b, x) < 1_600);
      const same = near.filter((x) => road && roadOf(x.address) === road && (!no || !houseNo(x.address)));
      if (same.length === 1) hit = same[0];
      else if (near.length === 1 && !rivals.length && !(road && roadOf(near[0].address) === road)) hit = near[0];
    }
    if (!hit) continue;
    Object.assign(b, { lat: hit.lat, lon: hit.lon, precision: "exact" as const });
    gone.add(hit);
  }
  return { list: list.filter((b) => !gone.has(b)), merged: gone.size };
}

export type BranchSync = { added: number; removed: number; merged: number; cities: string[]; complete: boolean; /** 查縣市失敗：這個品牌完全沒動，下一輪再補 */ error?: string };

/**
 * 把地圖上找到的地點併進一個品牌的分店清單（直接改 branches[slug]）。
 * - 跟既有分店 150 公尺內＝同一間；官網只有估算位置的，換成地圖座標
 * - 以前從地圖來、現在地圖上已經沒有的＝歇業或改名，拿掉
 * - 時間不夠做完回 complete=false，下一輪再做
 */
export async function syncBranches(o: Pick<Offer, "slug" | "brand" | "aliases" | "category">, els: El[], branches: Record<string, Branch[]>, today: string, timeLeft: () => number, budget: { roads: number }): Promise<BranchSync> {
  const m = matcherOf(o);
  const have = [...(branches[o.slug] ?? [])];
  const ids = new Set(els.map(srcOf));
  const kept = have.filter((b) => b.precision !== "osm" || !b.source.includes("openstreetmap.org") || ids.has(b.source));
  const out: BranchSync = { added: 0, removed: have.length - kept.length, merged: 0, cities: [], complete: true };
  const kept0 = new Set(kept);
  const list = kept;
  // 要查縣市的先一起查（同時 4 個），一個一個等太久
  const fresh = els.filter((e) => !list.some((b) => b.source === srcOf(e) || (b.precision !== "road" && located(b) && distance(at(e), b) < 150)));
  const queue = [...fresh];
  // 以前存的「新竹市新竹市」（沒有區）：重查一次補上
  const noWard = list.filter((b) => b.district === b.city && located(b));
  try {
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let e = queue.shift(); e && timeLeft() > 40_000; e = queue.shift()) await townOf(at(e).lat, at(e).lon);
      }),
    );
    for (const b of noWard) {
      if (timeLeft() < 40_000) break;
      const w = await townOf(b.lat!, b.lon!);
      if (!w || w.district === b.district) continue;
      if (b.name === b.district || b.name === `${b.district}店`) b.name = `${w.district}店`;
      b.address = `${w.city}${w.district}${b.address.replace(new RegExp(`^(?:${b.city}|${w.city})+`), "")}`;
      Object.assign(b, w);
    }
  } catch (e) {
    return { added: 0, removed: 0, merged: 0, cities: [], complete: false, error: (e as Error).message };
  }
  for (const e of els) {
    if (timeLeft() < 40_000) {
      out.complete = false;
      break;
    }
    const p = at(e);
    const src = srcOf(e);
    if (!p.lat || list.some((b) => b.source === src)) continue;
    // 估算位置的官網分店不算「已經有了」，留給 mergeTwins 換成準確座標
    if (list.some((b) => b.precision !== "road" && located(b) && distance(p, b) < 150)) continue;
    const where = await townOf(p.lat, p.lon);
    if (!where) continue;
    // 飯店：品牌寫了縣市就要在那個縣市
    if (m?.city && !where.city.startsWith(m.city) && e.tags?.tourism) continue;
    const t = e.tags ?? {};
    let street = t["addr:street"] ?? "";
    if (!street && t["addr:full"]) street = roadOf(t["addr:full"]) ?? "";
    if (!street && budget.roads > 0) {
      budget.roads--;
      street = await roadAt(p.lat, p.lon);
    }
    const no = t["addr:housenumber"] ? `${t["addr:housenumber"].replace(/號.*$/, "")}號` : "";
    const name = (t.branch ?? t["branch:zh"] ?? "").trim() || cutBrand(t.name ?? "", m ? [...m.names, ...m.bare] : []) || `${where.district}店`;
    list.push({ slug: o.slug, name: name.slice(0, 40), address: `${where.city}${where.district}${street}${street && no}`, city: where.city, district: where.district, ...p, precision: "osm", source: src, at: today });
    out.added++;
    if (!out.cities.includes(where.city)) out.cities.push(where.city);
  }
  if (!out.complete) {
    // 時間不夠、還沒全部查完：這次還不能說舊的已經不在，先留著（附近已經有新的才換掉）
    const back = have.filter((b) => !kept0.has(b) && !(located(b) && list.some((x) => located(x) && distance(b, x) < 150)));
    list.push(...back);
    out.removed -= back.length;
  }
  const tw = mergeTwins(list);
  out.merged = tw.merged;
  if (tw.list.length) branches[o.slug] = tw.list;
  else delete branches[o.slug];
  return out;
}

/** 地圖上的店名去掉品牌，剩下的是分店名（「屋馬燒肉文心店」→「文心店」）；剩下的不像分店名就不要 */
export function cutBrand(name: string, names: string[]): string {
  const k = nameKey(name);
  for (const v of [...names].sort((a, b) => b.length - a.length)) {
    const i = k.indexOf(v);
    if (i < 0) continue;
    const rest = k.slice(i + v.length).replace(new RegExp(`^${GENERIC}`), "");
    if (/^.{2,14}(店|館|門市|專櫃)$/.test(rest)) return rest;
  }
  return "";
}

/* ───────── 地址 → 座標 ───────── */

/** 過期多久再試：查不到的地址前 3 次每天，之後 30 天一次（不要每天重查同樣查不到的） */
export const geocodeDue = (b: Branch, today: string) => {
  if (b.lat != null || b.precision === "road") return false;
  if (!b.tried) return true;
  const days = (Date.parse(today) - Date.parse(b.tried)) / 86400_000;
  return days >= ((b.tries ?? 1) >= 3 ? 30 : 1);
};

/**
 * 一批地址換成約略座標（同行政區、同路名那條路的中段），一次查詢最多 40 個地址。
 * 舊做法一個一個問，而且「大道」「16路」「重複的縣市名」都查不到。
 */
export async function geocodeRoads(list: Branch[], today: string): Promise<number> {
  const todo = list.map((b) => ({ b, road: roadOf(b.address) })).slice(0, 40);
  const ask = todo.filter((x): x is { b: Branch; road: string } => Boolean(x.road));
  const q = ask
    .map(({ b, road }) => `area["name"="${esc(b.city)}"]["boundary"="administrative"]["admin_level"="4"]->.c;rel(area.c)["name"="${esc(b.district)}"]["boundary"="administrative"];map_to_area->.d;way(area.d)["highway"]["name"~"^${esc(road).replace(/臺/g, "(臺|台)")}$"];out center tags 40;out count;`)
    .join("");
  const els = ask.length ? await overpass(q) : [];
  let i = 0;
  let cur: El[] = [];
  let ok = 0;
  for (const e of els) {
    if (e.type !== "count") {
      cur.push(e);
      continue;
    }
    const b = ask[i++]?.b;
    if (b && cur.length) {
      // 路的中段：取中位數，不會被路尾的小段拉走
      const mid = (xs: number[]) => xs.sort((a, c) => a - c)[Math.floor(xs.length / 2)];
      const lat = mid(cur.map((x) => at(x).lat));
      const near = cur.reduce((a, c) => (Math.abs(at(c).lat - lat) < Math.abs(at(a).lat - lat) ? c : a));
      Object.assign(b, { ...at(near), precision: "road" as const });
      ok++;
    }
    cur = [];
  }
  for (const { b } of todo) {
    b.tried = today;
    b.tries = (b.tries ?? 0) + 1;
    if (b.lat != null) delete b.tries;
  }
  return ok;
}

/** 舊資料的行政區切錯（「前鎮區」被切成「前鎮」）→ 依地址重切；回傳改了幾筆 */
export function fixDistricts(set: Record<string, Branch[]>): number {
  let n = 0;
  for (const list of Object.values(set))
    for (const b of list) {
      const { city, district } = parseAddress(b.address);
      if (!city || !district || (city === b.city && district === b.district)) continue;
      Object.assign(b, { city, district });
      if (b.lat == null) {
        delete b.tried; // 行政區改對了，座標可以馬上重查
        delete b.tries;
      }
      n++;
    }
  return n;
}
