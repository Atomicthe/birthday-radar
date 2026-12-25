import type { Offer } from "./offers";
import { SITE_NAME, SITE_URL } from "./site";

/** 結構化資料（JSON-LD）：讓 Google 看懂列表頁列了哪些品牌 */
export function itemListLd(name: string, offers: Pick<Offer, "slug" | "brand">[], max = 30) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: offers.length,
    itemListElement: offers.slice(0, max).map((o, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}/brand/${o.slug}`, name: o.brand })),
  };
}

/** 麵包屑：首頁 → … → 這一頁 */
export function crumbsLd(items: [string, string][]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [["首頁", "/"], ...items].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE_URL}${path}` })),
  };
}

/** 首頁：網站名稱與站內搜尋（Google 搜尋結果可能直接出現搜尋框） */
export function websiteLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    inLanguage: "zh-Hant-TW",
    potentialAction: { "@type": "SearchAction", target: `${SITE_URL}/?q={search_term_string}`, "query-input": "required name=search_term_string" },
  };
}

/** 頁面上看得到的問答，也給搜尋引擎一份（內容要一模一樣） */
export const faqLd = (list: { q: string; a: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: list.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
});

/** 放進頁面的 <script type="application/ld+json"> */
export function JsonLd({ data }: { data: object | object[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
