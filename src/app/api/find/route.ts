import { ASK_PER_DAY, ASK_PER_PERSON, askKey, cleanShop, type AskReply } from "@/lib/asks";
import { getDeals, getDrinks, getOffers } from "@/lib/data";
import { marketOf } from "@/lib/market";
import { addAsk, asksOf, type Ask } from "@/lib/store";
import { limiter, sameOrigin, taipeiDay, whoOf } from "@/lib/who";

/**
 * 「幫我找這家」：搜尋不到的店，請每小時的 agent 去找官網、讀壽星優惠。
 * - 這裡只登記，不叫 AI（AI 額度由 agent 排隊用）
 * - 每人每天 3 家：照 IP 算、記在資料庫，開無痕或換瀏覽器不會多出次數（不存 IP，見 who.ts）
 * - 不佔次數：網站本來就有的、已經有人請網站找過的、明顯不是店名的
 * - 全站一天最多 30 家
 * body：{ name } 登記／{ check: [店名…] } 只看進度
 */
export const dynamic = "force-dynamic";

const ok = limiter(30, 10 * 60_000);

const reply = (a: Ask, name: string): AskReply => ({ status: a.status, name, ...(a.note && { note: a.note }), ...(a.slug && { href: `/brand/${a.slug}` }), ...(a.site && { site: a.site }) });

/** 網站本來就有的（讀的是快取，不會叫醒資料庫） */
async function have(name: string): Promise<AskReply | null> {
  const key = askKey(name);
  const same = (n?: string) => Boolean(n) && askKey(n!) === key;
  const o = (await getOffers()).find((x) => same(x.brand) || x.aliases?.some(same) || x.brand.split(/[／/]/).some(same));
  if (o) return { status: "have", name, href: `/brand/${o.slug}`, note: o.expired ? "這一檔壽星優惠已經結束" : "" };
  const m = marketOf(name);
  const b = (await getDeals()).brands.find((x) => same(x.name) || (m && x.key === m.key));
  if (b) return { status: "have", name, href: `/deals?q=${encodeURIComponent(b.name)}`, note: "目前收錄的是一般優惠（不用生日）" };
  if ((await getDrinks()).brands.some((x) => same(x.name))) return { status: "have", name, href: "/drinks", note: "收錄在手搖飲料頁" };
  return null;
}

export async function POST(req: Request) {
  if (!sameOrigin(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > 2_000) return Response.json({ error: "too large" }, { status: 413 });
  const body = (await req.json().catch(() => null)) as { name?: unknown; check?: unknown; website?: unknown } | null;
  if (!body || body.website) return Response.json({ error: "bad request" }, { status: 400 }); // website＝蜜罐欄位
  const day = taipeiDay();
  const who = whoOf(req.headers, day, "find|");
  if (!ok(who)) return Response.json({ error: "too many" }, { status: 429 });

  try {
    if (Array.isArray(body.check)) {
      const names = body.check.map(cleanShop).filter(Boolean).slice(0, 10);
      const rows = names.length ? await asksOf(names.map(askKey)) : [];
      return Response.json({ items: names.flatMap((n) => rows.filter((r) => r.key === askKey(n)).map((r) => reply(r, n))) });
    }
    const name = cleanShop(body.name);
    if (!name) return Response.json({ status: "bad", name: "", note: "看起來不是店名，換個寫法再試試（沒有扣次數）" } satisfies AskReply);
    const known = await have(name);
    if (known) return Response.json(known);
    const r = await addAsk({ key: askKey(name), name, who, day }, ASK_PER_PERSON, ASK_PER_DAY);
    const left = Math.max(0, ASK_PER_PERSON - r.mine);
    if (r.ask) return Response.json({ ...reply(r.ask, name), left } satisfies AskReply);
    return Response.json({ status: r.mine >= ASK_PER_PERSON ? "limit" : "full", name, left } satisfies AskReply);
  } catch {
    return Response.json({ error: "暫時存不了，請稍後再試" }, { status: 503 });
  }
}
