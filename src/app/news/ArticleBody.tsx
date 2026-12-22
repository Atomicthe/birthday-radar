import type { Article, Block } from "@/lib/agents/writer";
import { splitEmoji } from "@/lib/share";

/**
 * 文章內文：有編輯排好的版面（layout）就照積木畫；
 * 還沒編排的舊文章，用規則把條列裡的「（活動至 2026-12-28，限門市）」拆成標籤，至少不會像一大段字。
 */

const HEAD_ICONS: [RegExp, string][] = [
  [/價|元|划算|省|折/, "💰"],
  [/日期|時間|截止|期間|什麼時候|檔期/, "📅"],
  [/會員|App|APP|註冊|加入/, "📱"],
  [/門市|分店|地點|哪裡|外送/, "📍"],
  [/注意|提醒|限制|條件/, "⚠️"],
  [/怎麼|步驟|攻略|技巧|建議/, "✅"],
  [/新品|口味|推薦|必喝|必吃/, "🆕"],
  [/壽星|生日/, "🎂"],
  [/結論|總結|重點/, "💡"],
];
const headIcon = (h: string) => splitEmoji(h).icon ?? HEAD_ICONS.find(([r]) => r.test(h))?.[1] ?? "✨";
const md = (iso: string) => iso.replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, _y, m, d) => `${Number(m)}/${Number(d)}`);

function H({ text, id }: { text: string; id: string }) {
  return (
    <h2 id={id} className="flex scroll-mt-20 items-start gap-2 pt-2 text-lg font-bold">
      <span aria-hidden>{headIcon(text)}</span>
      <span>{splitEmoji(text).text}</span>
    </h2>
  );
}

function Tag({ children, tone = "mute" }: { children: React.ReactNode; tone?: "mute" | "accent" }) {
  return <span className={`rounded-lg px-2 py-0.5 text-[11px] font-medium ${tone === "accent" ? "bg-accent-50 text-accent" : "bg-oat-200 text-mute"}`}>{children}</span>;
}

function Items({ items, fallback = "✅" }: { items: string[]; fallback?: string }) {
  return (
    <ul className="space-y-1.5">
      {items.map((x) => {
        const e = splitEmoji(x);
        return (
          <li key={x} className="flex gap-2 rounded-xl bg-oat-200/50 px-3 py-2">
            <span aria-hidden className="shrink-0">{e.icon ?? fallback}</span>
            <span>{md(e.text)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function BlockView({ b, id }: { b: Block; id: string }) {
  switch (b.t) {
    case "tldr":
      return (
        <div className="rounded-3xl border border-accent/30 bg-accent-50 p-4">
          <p className="mb-2 text-sm font-bold text-accent">⚡ 30 秒看重點</p>
          <ul className="space-y-1.5 text-[15px]">
            {b.items.map((x) => {
              const e = splitEmoji(x);
              return (
                <li key={x} className="flex gap-2">
                  <span aria-hidden className="shrink-0">{e.icon ?? "👉"}</span>
                  <span className="font-medium">{md(e.text)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      );
    case "h":
      return <H text={b.text} id={id} />;
    case "p":
      return <p className="leading-relaxed">{md(b.text)}</p>;
    case "deals":
      return (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {b.deals.map((d) => (
            <div key={d.name + d.offer} className="flex flex-col gap-1.5 rounded-2xl border border-oat-300/70 bg-card p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
              <p className="text-xs text-mute">{d.name}</p>
              <p className="text-lg font-extrabold leading-snug text-accent">{md(d.offer)}</p>
              {(d.until || d.tags.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {d.until && <Tag tone="accent">⏰ {/^\d/.test(d.until) ? `到 ${md(d.until)}` : md(d.until)}</Tag>}
                  {d.tags.map((t) => (
                    <Tag key={t}>{t}</Tag>
                  ))}
                </div>
              )}
              {d.note && <p className="text-xs leading-relaxed text-mute">{md(d.note)}</p>}
            </div>
          ))}
        </div>
      );
    case "steps":
      return (
        <ol className="space-y-2">
          {b.items.map((x, n) => (
            <li key={x} className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-white">{n + 1}</span>
              <span className="pt-0.5">{md(splitEmoji(x).text)}</span>
            </li>
          ))}
        </ol>
      );
    case "tip":
      return <p className="rounded-2xl border-l-4 border-leaf bg-leaf/10 p-3 text-sm leading-relaxed">💡 {md(splitEmoji(b.text).text)}</p>;
    case "warn":
      return <p className="rounded-2xl border-l-4 border-warn bg-warn-bg p-3 text-sm leading-relaxed">⚠️ {md(splitEmoji(b.text).text)}</p>;
    case "list":
      return <Items items={b.items} fallback="•" />;
  }
}

/** 還沒編排的條列：「標籤：內容（活動至 2026-12-28，限門市）」→ 粗體標籤＋內容＋小標籤 */
function RawItem({ x }: { x: string }) {
  const e = splitEmoji(x);
  let text = e.text;
  const tags: string[] = [];
  const paren = text.match(/[（(]([^（()）]+)[）)]\s*$/);
  if (paren) {
    text = text.slice(0, paren.index).trim();
    for (const p of paren[1].split(/[，,、]/).map((s) => s.trim()).filter(Boolean)) tags.push(md(p.replace(/^活動至\s*/, "到 ").replace(/^活動限\s*/, "只有 ")));
  }
  const label = text.match(/^([^：:]{2,14})[：:]\s*(.+)$/);
  return (
    <li className="flex flex-col gap-1.5 rounded-2xl border border-oat-300/70 bg-card p-3">
      <p className="leading-relaxed">
        {e.icon && <span aria-hidden>{e.icon} </span>}
        {label ? (
          <>
            <b>{label[1]}</b>
            <span className="text-mute">｜</span>
            {md(label[2])}
          </>
        ) : (
          md(text)
        )}
      </p>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <Tag key={t} tone={/^到 |^只有 /.test(t) ? "accent" : "mute"}>
              {/^到 |^只有 /.test(t) ? `⏰ ${t}` : t}
            </Tag>
          ))}
        </div>
      )}
    </li>
  );
}

export default function ArticleBody({ a }: { a: Pick<Article, "sections" | "layout"> }) {
  if (a.layout?.length) {
    const heads = a.layout.flatMap((b) => (b.t === "h" ? [b.text] : []));
    let h = 0;
    return (
      <div className="space-y-3.5">
        {a.layout.map((b, n) => {
          const id = b.t === "h" ? `s${h++}` : "";
          const view = <BlockView key={n} b={b} id={id} />;
          // 重點之後放目錄（3 段以上才放）
          if (n === 0 && b.t === "tldr" && heads.length >= 3)
            return (
              <div key={n} className="space-y-3.5">
                {view}
                <nav aria-label="目錄" className="flex flex-wrap gap-1.5">
                  {heads.map((x, k) => (
                    <a key={x} href={`#s${k}`} className="rounded-full border border-oat-300 bg-card px-3 py-1 text-xs hover:border-accent">
                      {headIcon(x)} {splitEmoji(x).text}
                    </a>
                  ))}
                </nav>
              </div>
            );
          return view;
        })}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {a.sections.map((s, k) => (
        <section key={s.h} className="space-y-2.5">
          <H text={s.h} id={`s${k}`} />
          {s.p.map((p) => (
            <p key={p} className="leading-relaxed">
              {md(p)}
            </p>
          ))}
          {s.items.length > 0 && (
            <ul className="space-y-2">
              {s.items.map((x) => (
                <RawItem key={x} x={x} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
