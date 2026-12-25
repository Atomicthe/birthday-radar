import Link from "next/link";
import { nameHit } from "@/lib/near-names";

/**
 * 搜尋的品牌在另一邊也有（或只在另一邊有）：指路過去。
 * 例如在壽星優惠找「壽司郎」，它沒有壽星優惠，但有買一送一。
 */
export default function OtherSide({ q, others, birthday, only }: { q: string; /** 另一邊（有壽星／沒有壽星）的品牌 */ others: string[]; /** 現在在「有壽星」這邊 */ birthday: boolean; /** 這邊完全沒有 */ only?: boolean }) {
  const kw = q.trim();
  if ([...kw].length < 2) return null;
  const hit = others.filter((n) => nameHit([n], kw)).slice(0, 3);
  if (!hit.length) return null;
  return (
    <Link href={`${birthday ? "/deals" : "/"}?q=${encodeURIComponent(kw)}`} className="flex items-center gap-2 rounded-2xl border border-accent/40 bg-accent-50 px-4 py-3 text-left text-sm text-ink transition hover:border-accent">
      <span aria-hidden className="text-lg">{birthday ? "🍽️" : "🎂"}</span>
      <span className="min-w-0 flex-1">
        {hit.join("、")}
        {birthday ? `${only ? "沒有壽星優惠，但有" : "另外有"}一般優惠（不用生日）` : `${only ? "目前沒有一般優惠，但有" : "另外有"}壽星優惠`}
      </span>
      <span aria-hidden className="shrink-0 text-accent">看 →</span>
    </Link>
  );
}
