import { coverLines, coverText, LINE, widthOf } from "@/lib/cover";
import type { ArticleCard } from "@/lib/data";

// 文章封面：程式畫的（不是圖片檔），直接嵌在網頁裡，不多花流量、沒有版權問題
export const TONE: Record<ArticleCard["kind"], [string, string]> = {
  daily: ["#c4603a", "#e0a03a"],
  followup: ["#8a5a9e", "#c4603a"],
  weekly: ["#2f7d6d", "#7fb069"],
  monthly: ["#b8456b", "#e58a5e"],
  prep: ["#3a6ea5", "#6fb1c9"],
  festival: ["#8a2f4f", "#c07a2c"],
};

export default function Cover({ a, small = false }: { a: Pick<ArticleCard, "kind" | "cover" | "slug" | "title">; small?: boolean }) {
  const [c1, c2] = TONE[a.kind] ?? TONE.daily;
  const id = `g-${a.slug}`;
  const lines = coverLines(coverText(a.cover.headline, a.title));
  // 字多就縮小，不要切掉
  const size = Math.round((small ? 92 : 84) * Math.min(1, LINE / Math.max(1, ...lines.map(widthOf))));
  const sub = widthOf(a.cover.sub) <= 18 ? a.cover.sub : `${[...a.cover.sub].slice(0, 16).join("")}…`;
  return (
    <svg viewBox="0 0 1200 630" role="img" aria-label={`${a.cover.kicker}：${lines.join(" ")}`} className="block h-auto w-full">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="1" stopColor={c2} />
        </linearGradient>
      </defs>
      <rect width="1200" height="630" fill={`url(#${id})`} />
      <circle cx="1060" cy="120" r="260" fill="#fff" opacity="0.08" />
      <circle cx="120" cy="600" r="200" fill="#fff" opacity="0.06" />
      <text x="960" y="420" fontSize="300" textAnchor="middle">
        {a.cover.emoji}
      </text>
      <rect x="70" y="80" rx="30" width={Math.max(200, [...a.cover.kicker].length * 46 + 70)} height="66" fill="#fff" opacity="0.92" />
      <text x="105" y="127" fontSize="40" fontWeight="800" fill={c1} fontFamily="system-ui, 'Noto Sans TC', 'Microsoft JhengHei', sans-serif">
        {a.cover.kicker}
      </text>
      {lines.map((l, n) => (
        <text key={n} x="70" y={(lines.length > 1 ? 300 : 340) + n * 104} fontSize={size} fontWeight="900" fill="#fff" fontFamily="system-ui, 'Noto Sans TC', 'Microsoft JhengHei', sans-serif">
          {l}
        </text>
      ))}
      {!small && (
        <text x="70" y="510" fontSize="40" fill="#fff" opacity="0.92" fontFamily="system-ui, 'Noto Sans TC', 'Microsoft JhengHei', sans-serif">
          {sub}
        </text>
      )}
      <text x="70" y="580" fontSize="30" fill="#fff" opacity="0.8" fontFamily="system-ui, 'Noto Sans TC', 'Microsoft JhengHei', sans-serif">
        🎂 壽星雷達
      </text>
    </svg>
  );
}
