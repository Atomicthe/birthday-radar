import { fmtFull, type Todo } from "./birthday";
import { SITE_NAME } from "./site";

const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
export const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const size = new TextEncoder();
/** 每行最多 75 個位元組（iCalendar 規定），超過要折行，不然有些日曆 App 匯入會失敗或截斷 */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = size.encode(ch).length;
    if (bytes + b > 73) {
      out.push(cur);
      cur = " ";
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  return [...out, cur].join("\r\n");
}

/** 生日月攻略的行程（某天去哪幾家） */
export type PlanEvent = { date: Date; title: string; desc: string };

/** 產生 .ics：每件事一個全天事件，前一天早上 9 點提醒；plan＝生日月攻略排好的行程 */
export function buildIcs(todos: Todo[], birthday: Date, plan: PlanEvent[] = []): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const ev = (uid: string, date: Date, title: string, desc: string) => {
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    return [
      "BEGIN:VEVENT",
      `UID:${uid}@birthday-radar`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(date)}`,
      `DTEND;VALUE=DATE:${ymd(end)}`,
      `SUMMARY:${esc(title)}`,
      `DESCRIPTION:${esc(desc)}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${esc(title)}`,
      "TRIGGER:-PT15H",
      "END:VALARM",
      "END:VEVENT",
    ];
  };
  const events = todos.flatMap((t, i) =>
    ev(`${ymd(t.date)}-${i}`, t.date, `🎂 ${t.what}`, `最晚 ${fmtFull(t.date)} 前完成，才拿得到：${t.offers.map((o) => o.brand).join("、")} 的壽星優惠。\n優惠以官方公告為準。`),
  );
  plan.forEach((p, i) => events.push(...ev(`plan-${ymd(p.date)}-${i}`, p.date, p.title, p.desc)));
  events.push(...ev(`bday-${ymd(birthday)}`, birthday, "🎂 生日快樂！記得帶證件", `${SITE_NAME}：出門前再確認一次店家規定。`));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${SITE_NAME}//ZH-TW`, "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

export function downloadIcs(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
