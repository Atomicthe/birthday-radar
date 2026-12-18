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

/** 從地址切出縣市、行政區（例：台北市大同區承德路… → 臺北市、大同區） */
export function parseAddress(address: string): { city?: string; district?: string } {
  const a = normCity(address.replace(/^\s*\d{3,6}\s*/, "").replace(/\s+/g, ""));
  const city = CITIES.find((c) => a.startsWith(c.name) || a.startsWith(c.name.replace("臺", "台")));
  if (!city) return {};
  const rest = a.slice(city.name.length);
  const m = rest.match(/^(.{1,4}?[區鄉鎮市])/);
  return { city: city.name, district: m?.[1] };
}

/** 兩點距離（公尺） */
export function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
