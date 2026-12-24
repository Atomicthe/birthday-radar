// 自己解析 .osm.pbf：抓出全部商店（點、面取中心）和有門牌的點，存成小檔。一塊一塊讀，不佔記憶體
import fs from "node:fs"; import zlib from "node:zlib";
const [src, out] = process.argv.slice(2);
class R { constructor(b) { this.b = b; this.p = 0; } get end() { return this.p >= this.b.length; }
  v() { let r = 0, m = 1, c; do { c = this.b[this.p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; }
  s() { const n = this.v(); return n % 2 ? -(n + 1) / 2 : n / 2; }
  bytes() { const n = this.v(); const x = this.b.subarray(this.p, this.p + n); this.p += n; return x; }
  skip(t) { if (t === 0) this.v(); else if (t === 2) this.bytes(); else if (t === 1) this.p += 8; else if (t === 5) this.p += 4; else throw new Error("wire " + t); }
  each(f) { while (!this.end) { const k = this.v(); f(Math.floor(k / 8), k % 8); } } }
const pack = (b, signed) => { const r = new R(b), a = []; while (!r.end) a.push(signed ? r.s() : r.v()); return a; };
const fd = fs.openSync(src, "r"); const size = fs.fstatSync(fd).size;
function* blobs() { let pos = 0; const h = Buffer.alloc(4); while (pos < size) { fs.readSync(fd, h, 0, 4, pos); const n = h.readUInt32BE(); const hb = Buffer.alloc(n); fs.readSync(fd, hb, 0, n, pos + 4); let type = "", len = 0; const r = new R(hb); r.each((f, t) => { if (f === 1) type = r.bytes().toString(); else if (f === 3) len = r.v(); else r.skip(t); }); const at = pos + 4 + n; pos = at + len; yield { type, read: () => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, at); let z, raw; const q = new R(b); q.each((f, t) => { if (f === 3) z = q.bytes(); else if (f === 1) raw = q.bytes(); else q.skip(t); }); return raw ?? zlib.inflateSync(z); } }; } }
function block(buf, on) { let st = [], groups = [], gran = 100, la0 = 0, lo0 = 0; const r = new R(buf);
  r.each((f, t) => { if (f === 1) { const q = new R(r.bytes()); q.each((g, w) => (g === 1 ? st.push(q.bytes()) : q.skip(w))); } else if (f === 2) groups.push(r.bytes()); else if (f === 17) gran = r.v(); else if (f === 19) la0 = r.v(); else if (f === 20) lo0 = r.v(); else r.skip(t); });
  const memo = new Map(); const S = (i) => { let v = memo.get(i); if (v === undefined) memo.set(i, (v = st[i].toString("utf8"))); return v; };
  const L = (v, o) => (o + gran * v) * 1e-9;
  for (const g of groups) { const q = new R(g); q.each((f, t) => {
    if (f === 2 && on.node) { let id, la, lo, kv = []; const d = new R(q.bytes()); d.each((a, w) => { if (a === 1) id = pack(d.bytes(), true); else if (a === 8) la = pack(d.bytes(), true); else if (a === 9) lo = pack(d.bytes(), true); else if (a === 10) kv = pack(d.bytes()); else d.skip(w); }); let i0 = 0, a0 = 0, o0 = 0, k = 0; for (let i = 0; i < id.length; i++) { i0 += id[i]; a0 += la[i]; o0 += lo[i]; let tags = null; while (k < kv.length && kv[k] !== 0) { (tags ??= []).push(kv[k], kv[k + 1]); k += 2; } k++; on.node(i0, L(a0, la0), L(o0, lo0), tags, S); } }
    else if (f === 3 && on.way) { const d = new R(q.bytes()); let id, ks = [], vs = [], rf = []; d.each((a, w) => { if (a === 1) id = d.v(); else if (a === 2) ks = pack(d.bytes()); else if (a === 3) vs = pack(d.bytes()); else if (a === 8) rf = pack(d.bytes(), true); else d.skip(w); }); if (ks.length) on.way(id, ks.flatMap((x, i) => [x, vs[i]]), rf, S); }
    else q.skip(t); }); } }
const T = (tags, S) => { const o = {}; for (let i = 0; i < tags.length; i += 2) o[S(tags[i])] = S(tags[i + 1]); return o; };
// 有名字的店家：吃喝、商店、住宿、娛樂
const FOOD = /^(restaurant|cafe|fast_food|bar|pub|biergarten|food_court|ice_cream|cinema|karaoke_box|nightclub|theatre|events_venue|public_bath|spa)$/;
const TOUR = /^(hotel|hostel|guest_house|motel|resort|apartment|chalet|theme_park|attraction|zoo|aquarium|museum|gallery|camp_site)$/;
const keep = (o) => (o.name || o.brand) && (o.shop || FOOD.test(o.amenity ?? "") || TOUR.test(o.tourism ?? "") || /^(amusement_arcade|water_park|resort|bowling_alley|escape_game|trampoline_park|sports_centre|dance|indoor_play|hot_spring)$/.test(o.leisure ?? "") || o.building === "department_store");
const addr = (o) => o["addr:housenumber"] && (o["addr:street"] || o["addr:full"] || o["addr:place"]);
const slim = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => /^(shop|amenity|tourism|leisure|cuisine|building|name|name:ja|alt_name|old_name|official_name|name:zh|name:en|brand|brand:zh|brand:en|branch|branch:zh|operator|opening_hours|ref|disused.*|addr:.*)$/.test(k)));
import readline from "node:readline";
const shops = [], shopWays = []; let na = 0, n = 0;
const writer = (f) => { const h = fs.openSync(f, "w"); let q = [], c = 0; return { put(l) { q.push(l); if ((c += l.length) > 1e6) this.flush(); }, flush() { if (q.length) fs.writeSync(h, q.join("\n") + "\n"); q = []; c = 0; } }; };
const A = writer(out + "/addr.ndjson"), W = writer(out + "/addrway.ndjson");
const row = (o) => [o["addr:city"] ?? "", o["addr:district"] ?? o["addr:town"] ?? "", o["addr:street"] ?? o["addr:place"] ?? "", o["addr:housenumber"], o["addr:full"] ?? ""];
let ids = new Float64Array(1 << 16), m = 0; const add = (x) => { if (m === ids.length) { const b = new Float64Array(m * 2); b.set(ids); ids = b; } ids[m++] = x; };
for (const b of blobs()) { if (b.type !== "OSMData") continue; block(b.read(), {
  node: (id, la, lo, tags, S) => { if (!tags) return; const o = T(tags, S); if (keep(o)) shops.push({ type: "node", id, lat: la, lon: lo, tags: slim(o) }); if (addr(o)) { na++; A.put(JSON.stringify([...row(o), +la.toFixed(5), +lo.toFixed(5)])); } },
  way: (id, tags, rf, S) => { const o = T(tags, S); const k = keep(o), a = addr(o); if (!k && !a) return; let x = 0; const refs = rf.map((d) => (x += d)); if (k) { shopWays.push({ id, tags: slim(o), refs }); refs.forEach(add); } if (a) { add(refs[0]); W.put(JSON.stringify([refs[0], ...row(o)])); } } });
  if (++n % 1500 === 0) console.log("第一趟", n, shops.length, na, m, Math.round(process.memoryUsage().rss / 1e6) + "MB"); }
A.flush(); W.flush(); ids = ids.slice(0, m).sort(); let u = 0; for (let i = 0; i < m; i++) if (!i || ids[i] !== ids[i - 1]) ids[u++] = ids[i]; ids = ids.slice(0, u);
const lo1 = new Float64Array(u), la2 = new Float64Array(u); const find = (x) => { let l = 0, h = u - 1; while (l <= h) { const c = (l + h) >> 1; if (ids[c] === x) return c; if (ids[c] < x) l = c + 1; else h = c - 1; } return -1; };
console.log("第一趟完", shops.length, na, "商店面", shopWays.length, "要查的點", u);
for (const b of blobs()) { if (b.type !== "OSMData") continue; block(b.read(), { node: (id, la, lo) => { const i = find(id); if (i >= 0) { la2[i] = la; lo1[i] = lo; } } }); }
for (const w of shopWays) { const p = w.refs.map(find).filter((i) => i >= 0 && la2[i]); if (!p.length) continue; const x = p.map((i) => la2[i]), y = p.map((i) => lo1[i]); shops.push({ type: "way", id: w.id, center: { lat: (Math.min(...x) + Math.max(...x)) / 2, lon: (Math.min(...y) + Math.max(...y)) / 2 }, tags: w.tags }); }
fs.writeFileSync(out + "/shops.json", JSON.stringify(shops));
for await (const l of readline.createInterface({ input: fs.createReadStream(out + "/addrway.ndjson") })) { const r = JSON.parse(l), i = find(r[0]); if (i >= 0 && la2[i]) { na++; A.put(JSON.stringify([...r.slice(1), +la2[i].toFixed(5), +lo1[i].toFixed(5)])); } }
A.flush(); console.log("商店", shops.length, "門牌", na);
