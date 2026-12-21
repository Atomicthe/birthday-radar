import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// 後台和 API 不給搜尋引擎爬（API 被爬會白白產生 ISR 寫入）
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/"] }, sitemap: `${SITE_URL}/sitemap.xml` };
}
