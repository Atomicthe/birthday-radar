import { CHANNEL_LABEL, daysLeft, DEAL_KIND, usableOn, type Deal } from "@/lib/deals";
import { dealNeedsMember } from "@/lib/drink-rules";

const WEEK = "日一二三四五六";
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

const siteOf = (d: Deal) => d.src.site.replace(/^www\./, "");

/** 一則一般優惠：今天能不能用、到哪天、條件、出處（手搖頁、「沒有壽星」頁、聚餐頁、品牌頁共用） */
export default function DealLine({ d, day, dow, link = true }: { d: Deal; day: string; dow: number; /** 卡片的標題區本身可以點，裡面不能再放連結：只寫出處名稱 */ link?: boolean }) {
  const ok = usableOn(d, day, dow);
  const left = daysLeft(d, day);
  return (
    <li className={`min-w-0 break-words rounded-2xl px-3 py-2 [overflow-wrap:anywhere] ${ok ? "bg-accent-50" : "bg-oat-200/60 opacity-80"}`}>
      <p className="text-sm">
        {DEAL_KIND[d.kind].emoji} <b>{d.text}</b>
      </p>
      <p className="text-[11px] text-mute">
        {d.from && d.from > day ? `${md(d.from)} 開始` : ok ? "今天能用" : "今天不適用"}
        {d.guess ? `・原文沒寫到哪天（${md(d.src.date)} 的報導）` : left === 0 ? <b className="text-warn">・今天最後一天</b> : d.until ? `・到 ${md(d.until)}` : ""}
        {d.days?.length ? `・限星期${d.days.map((x) => WEEK[x]).join("、")}` : ""}
        {dealNeedsMember(d) ? "・📱 要會員／App" : ""}
        {CHANNEL_LABEL[d.channel] && d.channel !== "app" ? `・${CHANNEL_LABEL[d.channel]}` : ""}
        {d.conditions && !d.text.includes(d.conditions) ? `・${d.conditions}` : ""}・
        {link ? (
          <a href={d.src.url} target="_blank" rel="noopener noreferrer" className="underline">
            {siteOf(d)}
          </a>
        ) : (
          siteOf(d)
        )}
      </p>
    </li>
  );
}

/** 卡片展開後：優惠的出處（同一篇只列一次） */
export function DealSources({ deals }: { deals: Deal[] }) {
  const list = [...new Map(deals.map((d) => [d.src.url, d])).values()];
  return (
    <p className="text-xs text-mute">
      優惠出處：
      {list.map((d, i) => (
        <span key={d.src.url}>
          {i > 0 && "、"}
          <a href={d.src.url} target="_blank" rel="noopener noreferrer" className="underline">
            {siteOf(d)}（{d.src.date}）
          </a>
        </span>
      ))}
      。參加門市與數量以店家公告為準。
    </p>
  );
}
