/** 手搖頁的篩選條件 ↔ 網址：重新整理、從品牌頁按上一頁、傳給朋友，條件都還在 */
export type DrinkF = { kind: string; channel: string; when: string; noMember: boolean; flavors: string[]; q: string; cap: number; radius: number; /** 只看今天能用（預設開） */ today: boolean };
export const DRINK_BASE: DrinkF = { kind: "", channel: "", when: "", noMember: false, flavors: [], q: "", cap: 0, radius: 3, today: true };
type Known = { kinds: string[]; channels: string[]; whens: string[]; flavors: string[]; caps: [number, number]; stops: number[] };

export function readDrink(search: string, k: Known): Partial<DrinkF> {
  const u = new URLSearchParams(search);
  const out: Partial<DrinkF> = {};
  const one = (key: string, list: string[]) => (list.includes(u.get(key) ?? "") ? u.get(key)! : undefined);
  const kind = one("kind", k.kinds), channel = one("ch", k.channels), when = one("when", k.whens);
  if (kind) out.kind = kind;
  if (channel) out.channel = channel;
  if (when) out.when = when;
  if (u.get("nojoin") === "1") out.noMember = true;
  if (u.get("any") === "1") out.today = false;
  const flavors = [...new Set((u.get("flavor") ?? "").split(","))].filter((f) => k.flavors.includes(f));
  if (flavors.length) out.flavors = flavors;
  if (u.get("q")) out.q = u.get("q")!.slice(0, 60);
  const cap = Number(u.get("cap"));
  if (Number.isInteger(cap) && cap >= k.caps[0] && cap < k.caps[1]) out.cap = cap;
  const km = u.get("km");
  if (km && k.stops.includes(Number(km))) out.radius = Number(km);
  return out;
}

export function writeDrink(f: DrinkF, search = ""): string {
  const u = new URLSearchParams(search);
  const put = (key: string, v: string) => (v ? u.set(key, v) : u.delete(key));
  put("kind", f.kind);
  put("ch", f.channel);
  put("when", f.when);
  put("nojoin", f.noMember ? "1" : "");
  put("any", f.today ? "" : "1");
  put("flavor", f.flavors.join(","));
  put("q", f.q.trim());
  put("cap", f.cap ? String(f.cap) : "");
  put("km", f.radius === DRINK_BASE.radius ? "" : String(f.radius));
  return u.toString().replace(/%2C/g, ",");
}
