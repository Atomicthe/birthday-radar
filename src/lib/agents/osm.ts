import "server-only";
import type { Branch, Offer } from "../offers";
import { distance, normCity } from "../geo";
// OSM 服務要求清楚的機器人名稱（一樣老實報上身分）
const USER_AGENT = "BirthdayRadarBot/0.1 (+https://github.com/Atomicthe/birthday-radar)";

/**
 * 分店補齊：OpenStreetMap（開放地圖資料，ODbL 授權，需標示「© OpenStreetMap 貢獻者」）。
 * 官網門市頁常只列部分縣市，或要點 JavaScript 才看得到（例如台中分店不見了）。
 * 這裡用 OSM 的搜尋（Nominatim）以品牌名稱查台灣的餐飲類地點，座標換成縣市、行政區（內政部國土測繪中心），跟既有分店比對去重。
 */
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const KINDS = /^(amenity:(restaurant|cafe|fast_food|bar|pub|ice_cream|food_court|biergarten)|shop:(bakery|pastry|confectionery|beverages|tea|coffee|chocolate|deli))$/;
// 大城市分開查：搜尋一次最多 50 筆，而且偏向熱門地區，台中、高雄的分店常被擠掉
const BIG_CITIES = ["臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市", "新竹市", "新竹縣"];

type Hit = { osm_type: string; osm_id: number; lat: string; lon: string; name?: string; category: string; type: string; address?: Record<string, string> };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 品牌名稱的核心（去掉英文、括號、「／」後的別名），太短或太常見的不查，避免抓到同名小店 */
export function coreName(brand: string): string | null {
  const n = brand.split(/[／/｜|]/)[0].replace(/[（(].*?[）)]/g, "").replace(/\s+/g, "").trim();
  const zh = n.replace(/[A-Za-z0-9&'’.\-]+/g, "");
  const core = zh.length >= 2 ? zh : n;
  if (core.length < 2 || /^(火鍋|燒肉|牛排|咖啡|壽司|拉麵|餐廳|早午餐|甜點|麵包|飲料|茶|居酒屋)$/.test(core)) return null;
  return core;
}

async function search(q: string): Promise<Hit[]> {
  const url = `${NOMINATIM}?format=jsonv2&countrycodes=tw&limit=50&addressdetails=1&accept-language=zh-TW&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`OpenStreetMap 搜尋 ${r.status}`);
  return (await r.json()) as Hit[];
}

/** 座標 → 縣市、行政區（內政部國土測繪中心，免費） */
async function townOf(lat: number, lon: number): Promise<{ city: string; district: string } | null> {
  try {
    const x = await fetch(`https://api.nlsc.gov.tw/other/TownVillagePointQuery/${lon}/${lat}/4326`, { signal: AbortSignal.timeout(15_000) }).then((r) => r.text());
    const city = x.match(/<ctyName>([^<]+)/)?.[1];
    const district = x.match(/<townName>([^<]+)/)?.[1];
    return city && district ? { city: normCity(city), district } : null;
  } catch {
    return null;
  }
}

/**
 * 查一個品牌的分店：先查全台，再對還沒有分店資料的大城市分開查（每次查詢間隔 1.1 秒，遵守 OSM 搜尋的使用規範）。
 * 名稱必須包含品牌核心字；只收餐飲類地點；跟既有分店 150 公尺內的算重複。
 */
export async function osmBranches(o: Offer, have: Branch[], today: string, timeLeft: () => number): Promise<Branch[]> {
  const core = coreName(o.brand);
  if (!core) return [];
  const hits: Hit[] = [];
  const cities = new Set(have.map((b) => b.city));
  const queries = [core, ...BIG_CITIES.filter((c) => !cities.has(c)).map((c) => `${core} ${c}`)];
  for (const q of queries) {
    if (timeLeft() < 40_000) break;
    hits.push(...(await search(q).catch(() => [])));
    await sleep(1_100);
  }
  const out: Branch[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    if (timeLeft() < 30_000) break;
    const key = `${h.osm_type}${h.osm_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!KINDS.test(`${h.category}:${h.type}`)) continue;
    const name = h.name ?? "";
    if (!name.includes(core) || /歇業|停業|已關/.test(name)) continue;
    const lat = Number(h.lat);
    const lon = Number(h.lon);
    const near = (b: { lat?: number; lon?: number }) => b.lat != null && b.lon != null && distance({ lat, lon }, { lat: b.lat, lon: b.lon }) < 150;
    if (have.some(near) || out.some(near)) continue;
    const where = await townOf(lat, lon);
    await sleep(300);
    if (!where) continue;
    const a = h.address ?? {};
    const street = [a.road, a.house_number && `${a.house_number.replace(/號$/, "")}號`].filter(Boolean).join("");
    const branchName = name.replace(core, "").replace(/^[\s\-–—・·]+|[\s\-–—・·]+$/g, "") || a.suburb || where.district;
    out.push({
      slug: o.slug,
      name: branchName.slice(0, 40),
      address: `${where.city}${where.district}${street}`,
      city: where.city,
      district: where.district,
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      precision: "osm",
      source: `https://www.openstreetmap.org/${h.osm_type}/${h.osm_id}`,
      at: today,
    });
  }
  return out;
}
