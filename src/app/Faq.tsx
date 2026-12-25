import type { QA } from "@/lib/faq";
import { faqLd, JsonLd } from "@/lib/seo";

/** 常見問題：畫面和搜尋引擎用同一份 */
export default function Faq({ list }: { list: QA[] }) {
  return (
    <section aria-labelledby="faq" className="space-y-2">
      <JsonLd data={[faqLd(list)]} />
      <h2 id="faq" className="font-bold">常見問題</h2>
      {list.map((x) => (
        <details key={x.q} className="expand group rounded-2xl border border-oat-300/70 bg-card text-sm">
          <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 font-medium">
            <h3>{x.q}</h3>
            <span aria-hidden className="chev text-xs text-mute transition-transform duration-300">▾</span>
          </summary>
          <p className="border-t border-oat-300/60 px-4 py-3 leading-relaxed text-mute">{x.a}</p>
        </details>
      ))}
    </section>
  );
}
