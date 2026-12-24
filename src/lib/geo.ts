// 台灣縣市與行政區（地區頁、定位用；純資料，前後端都能用）

export const CITIES: { id: string; name: string; short: string }[] = [
  { id: "taipei", name: "臺北市", short: "台北" },
  { id: "new-taipei", name: "新北市", short: "新北" },
  { id: "keelung", name: "基隆市", short: "基隆" },
  { id: "taoyuan", name: "桃園市", short: "桃園" },
  { id: "hsinchu-city", name: "新竹市", short: "新竹市" },
  { id: "hsinchu", name: "新竹縣", short: "新竹縣" },
  { id: "miaoli", name: "苗栗縣", short: "苗栗" },
  { id: "taichung", name: "臺中市", short: "台中" },
  { id: "changhua", name: "彰化縣", short: "彰化" },
  { id: "nantou", name: "南投縣", short: "南投" },
  { id: "yunlin", name: "雲林縣", short: "雲林" },
  { id: "chiayi-city", name: "嘉義市", short: "嘉義市" },
  { id: "chiayi", name: "嘉義縣", short: "嘉義縣" },
  { id: "tainan", name: "臺南市", short: "台南" },
  { id: "kaohsiung", name: "高雄市", short: "高雄" },
  { id: "pingtung", name: "屏東縣", short: "屏東" },
  { id: "yilan", name: "宜蘭縣", short: "宜蘭" },
  { id: "hualien", name: "花蓮縣", short: "花蓮" },
  { id: "taitung", name: "臺東縣", short: "台東" },
  { id: "penghu", name: "澎湖縣", short: "澎湖" },
  { id: "kinmen", name: "金門縣", short: "金門" },
  { id: "lienchiang", name: "連江縣", short: "馬祖" },
];

/** 「台」統一成「臺」，方便比對 */
export const normCity = (s: string) => s.replace(/台/g, "臺").trim();

export const cityById = (id: string) => CITIES.find((c) => c.id === id);
export const cityByName = (name: string) => {
  const n = normCity(name);
  return CITIES.find((c) => c.name === n || normCity(c.short) === n || c.name.startsWith(n));
};

// 舊制地名（官網常沒改）：縣升格、鎮改市
const OLD_CITY: [RegExp, string][] = [
  [/^臺北縣/, "新北市"],
  [/^桃園縣/, "桃園市"],
  [/^臺中縣/, "臺中市"],
  [/^臺南縣/, "臺南市"],
  [/^高雄縣/, "高雄市"],
];
const OLD_TOWN: Record<string, string> = { 頭份鎮: "頭份市", 員林鎮: "員林市" };

/** 去掉郵遞區號、空白，「台」統一成「臺」，舊縣市名換成現在的 */
function cleanAddress(address: string): string {
  let a = normCity(address.normalize("NFKC").replace(/^\s*\d{3,6}\s*/, "").replace(/\s+/g, ""));
  for (const [re, to] of OLD_CITY) a = a.replace(re, to);
  return a;
}

/**
 * 從地址切出縣市、行政區（例：台北市大同區承德路… → 臺北市、大同區）。
 * 市底下一律是「區」（前鎮區、平鎮區、新市區名字裡就有鎮、市，不能看到就切），縣底下才是鄉鎮市。
 */
export function parseAddress(address: string): { city?: string; district?: string } {
  const a = cleanAddress(address);
  const city = CITIES.find((c) => a.startsWith(c.name));
  if (!city) return {};
  let rest = a.slice(city.name.length);
  while (rest.startsWith(city.name)) rest = rest.slice(city.name.length); // 「新竹市新竹市北大路」
  const m = city.name.endsWith("縣") ? rest.match(/^(.{1,3}?[鄉鎮市])/) : (rest.match(/^(路竹區|[^路街道號]{1,3}?區)/) ?? rest.match(/^([^路街道號]{1,3}?)[鄉鎮市]/));
  if (!m) return { city: city.name };
  // 舊寫法「臺中縣大里市」→ 大里區
  const d = city.name.endsWith("縣") ? (OLD_TOWN[m[1]] ?? m[1]) : m[1].endsWith("區") ? m[1] : `${m[1]}區`;
  return { city: city.name, district: d };
}

const HAN = "零一二三四五六七八九";
/** 1～99 → 國字（路名的「3段」「16路」在地圖上是「三段」「十六路」） */
export function hanNum(n: number): string {
  if (n < 10) return HAN[n];
  if (n > 99) return String(n);
  const t = Math.floor(n / 10);
  return `${t > 1 ? HAN[t] : ""}十${n % 10 ? HAN[n % 10] : ""}`;
}

/** 地址裡的路名（含段），統一成地圖上的寫法：去掉重複的縣市行政區、里鄰村，數字換國字；看不出來回 null */
export function roadOf(address: string): string | null {
  const { city, district } = parseAddress(address);
  if (!city || !district) return null;
  let rest = cleanAddress(address);
  // 「臺中市北屯區台中市北屯區北屯路」「前金區前金區五福三路」：重複的都去掉
  for (let i = 0; i < 3; i++) {
    if (rest.startsWith(city)) rest = rest.slice(city.length);
    for (const d of [district, ...Object.keys(OLD_TOWN).filter((k) => OLD_TOWN[k] === district)]) if (rest.startsWith(d)) rest = rest.slice(d.length);
  }
  // 里、村、鄰（「內定里20鄰內定二街」）；「中正里」這種要後面還有路名才去掉
  rest = rest.replace(/^[^\d路街道號]{1,4}[里村](?=.*[路街道])/, "").replace(/^[\d一二三四五六七八九十]{1,3}鄰/, "");
  const m = rest.match(/^([^\d號巷弄()（）,，、]{1,8}?\d{0,2}(?:大道|路|街|道))(?:([一二三四五六七八九十\d]{1,2})段)?/);
  if (!m) return null;
  const num = (s: string) => s.replace(/\d+/g, (x) => hanNum(Number(x)));
  return num(m[1]) + (m[2] ? `${num(m[2])}段` : "");
}

/** 門牌號碼（同一條路上比對是不是同一間店） */
export const houseNo = (address: string): string | null => address.normalize("NFKC").match(/(\d+(?:[-之]\d+)?)號/)?.[1]?.replace("之", "-") ?? null;

/** 兩點距離（公尺） */
export function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
