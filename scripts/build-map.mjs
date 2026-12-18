// 台灣縣市 TopoJSON → 首頁地圖用的 SVG 路徑（src/lib/taiwan-map.json）
// 資料：taiwan-atlas（MIT），原始圖資為內政部國土測繪中心（政府資料開放授權）
// 執行：node scripts/build-map.mjs
import { readFileSync, writeFileSync } from "node:fs";

const topo = JSON.parse(readFileSync(new URL("./data/counties-10t.json", import.meta.url)));
const [sx, sy] = topo.transform.scale;
const [tx, ty] = topo.transform.translate;
const arcs = topo.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]);
});
const arcPts = (i) => (i >= 0 ? arcs[i] : [...arcs[~i]].reverse());
const ring = (idxs) => idxs.flatMap((i, n) => (n ? arcPts(i).slice(1) : arcPts(i)));

// 投影：經度乘 cos(23.7°)，金門、馬祖平移成小框
const K = 100, COS = Math.cos((23.7 * Math.PI) / 180);
const SHIFT = { 金門縣: [1.05, 0.15], 連江縣: [0.15, -0.62] };
const proj = (lon, lat, name) => {
  const [dl, dt] = SHIFT[name] ?? [0, 0];
  return [((lon + dl) - 118.9) * COS * K, (25.75 - (lat + dt)) * K];
};
const TOL = 0.35; // 簡化：太近的點省略
const simplify = (pts) => pts.filter((p, i) => i === 0 || i === pts.length - 1 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > TOL || false).reduce((acc, p) => {
  const last = acc[acc.length - 1];
  if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > TOL) acc.push(p);
  return acc;
}, []);

const counties = topo.objects.counties.geometries.map((g) => {
  const name = g.properties.COUNTYNAME;
  const polys = g.type === "Polygon" ? [g.arcs] : g.arcs;
  let best = { area: 0, pts: [] };
  const d = polys
    .map((poly) =>
      poly
        .map((r) => {
          const pts = simplify(ring(r).map(([lon, lat]) => proj(lon, lat, name)));
          if (pts.length < 3) return "";
          const area = Math.abs(pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0) / 2);
          if (area > best.area) best = { area, pts };
          return "M" + pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L") + "Z";
        })
        .join(""),
    )
    .join("");
  const cx = best.pts.reduce((a, p) => a + p[0], 0) / best.pts.length;
  const cy = best.pts.reduce((a, p) => a + p[1], 0) / best.pts.length;
  return { name, d, cx: +cx.toFixed(1), cy: +cy.toFixed(1) };
});

// 地圖範圍
const all = counties.flatMap((c) => [...c.d.matchAll(/(-?\d+\.?\d*),(-?\d+\.?\d*)/g)].map((m) => [+m[1], +m[2]]));
const minX = Math.min(...all.map((p) => p[0])) - 4, maxX = Math.max(...all.map((p) => p[0])) + 4;
const minY = Math.min(...all.map((p) => p[1])) - 4, maxY = Math.max(...all.map((p) => p[1])) + 4;
const out = {
  viewBox: `${minX.toFixed(0)} ${minY.toFixed(0)} ${(maxX - minX).toFixed(0)} ${(maxY - minY).toFixed(0)}`,
  // 經緯度 → 地圖座標（分店標點用；金門、馬祖要套同樣的平移）
  proj: { K, COS, lon0: 118.9, lat0: 25.75, shift: SHIFT },
  counties,
};
writeFileSync(new URL("../src/lib/taiwan-map.json", import.meta.url), JSON.stringify(out));
console.log("縣市", counties.length, "大小", JSON.stringify(out).length, "viewBox", out.viewBox);
