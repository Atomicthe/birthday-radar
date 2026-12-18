export const SITE_NAME = "壽星雷達";
export const SITE_TAGLINE = "全台壽星優惠查詢・會員提前註冊提醒・聚餐找餐廳";
// 正式網址：部署後在 Vercel 設 NEXT_PUBLIC_SITE_URL
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
// 回報過期用的表單網址（例如 Google 表單）；沒設定就不顯示回報按鈕
export const REPORT_URL = process.env.NEXT_PUBLIC_REPORT_URL || "";
