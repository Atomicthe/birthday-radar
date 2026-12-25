import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/site";

const icon = { src: "/icon-192.png", sizes: "192x192", type: "image/png" };
/** 加到手機主畫面後的樣子；長按圖示可以直接跳到常用的幾頁 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: "壽星優惠、手搖買一送一、超市特價比單價，會員提前註冊提醒",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f5f0",
    theme_color: "#f7f5f0",
    lang: "zh-Hant-TW",
    categories: ["food", "shopping", "lifestyle"],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      icon,
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "超市優惠", url: "/market", icons: [icon] },
      { name: "我的買菜清單", short_name: "買菜清單", url: "/market?my=buy", icons: [icon] },
      { name: "手搖雷達", url: "/drinks", icons: [icon] },
      { name: "我的生日", url: "/me", icons: [icon] },
    ],
  };
}
