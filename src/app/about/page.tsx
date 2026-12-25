import type { Metadata } from "next";
import Link from "next/link";
import { getOffers, getReach } from "@/lib/data";
import { trustOf } from "@/lib/offers";
import { crumbsLd, JsonLd } from "@/lib/seo";
import { REPORT_URL } from "@/lib/site";
import ReportAny from "./ReportAny";

export const metadata: Metadata = {
  title: "資料來源與回報",
  description: "壽星優惠、超市價格怎麼整理、多久更新一次、怎麼查證，資料存在哪裡，以及發現過期時怎麼回報。",
  alternates: { canonical: "/about" },
};

export const revalidate = 86400;

const Box = ({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) => (
  <section id={id} aria-label={title} className="scroll-mt-24 space-y-3 rounded-3xl border border-oat-300/70 bg-card p-5">
    <h2 className="text-base font-bold">{title}</h2>
    {children}
  </section>
);
const Item = ({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span aria-hidden className="text-lg leading-6">{icon}</span>
    <span className="min-w-0"><b className="block">{title}</b><span className="text-mute">{children}</span></span>
  </li>
);

export default async function AboutPage() {
  const [OFFERS, REACH] = await Promise.all([getOffers(), getReach()]);
  const n = { official: 0, multi: 0, single: 0, stale: 0 };
  for (const o of OFFERS) n[trustOf(o)]++;
  return (
    <div className="max-w-2xl space-y-5 text-sm leading-relaxed">
      <JsonLd data={[crumbsLd([["資料來源與回報", "/about"]])]} />
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">ℹ️ 資料來源與回報</h1>
        <p className="text-mute">目前收錄 {OFFERS.length} 個品牌的壽星優惠。每一筆都附來源連結和查證日期，出發前請再跟店家確認。</p>
      </header>

      <Box title="✅ 每張卡片右上角的標示">
        <ul className="grid gap-2 sm:grid-cols-3">
          {([[n.official, "✓ 官方查證", "跟品牌官方公告核對過"], [n.multi, "N 個來源", "兩個以上的網站寫法一致"], [n.single, "待查證", "只有一個媒體寫過，可能已經變動"]] as const).map(([c, t, d]) => (
            <li key={t} className="rounded-2xl bg-oat-200/60 p-3">
              <b className="text-lg tabular-nums text-accent">{c}</b> <span className="font-semibold">{t}</span>
              <span className="block text-xs text-mute">{d}</span>
            </li>
          ))}
        </ul>
        <p className="text-mute">超過一年沒有來源再提到、或活動期限已經過了，會標示「可能已過期」{n.stale > 0 && `（目前 ${n.stale} 個）`}。</p>
      </Box>

      <Box title="🔎 資料怎麼來的">
        <ul className="space-y-3">
          <Item icon="📰" title="每天巡十幾輪新聞和美食網站">讀各家公開的 RSS 和新聞網站地圖，找出壽星優惠、餐飲優惠的文章，由 AI 整理成品牌、優惠、條件。</Item>
          <Item icon="🧮" title="再用規則檢查一次">品牌名稱和每一個數字都要在原文找得到，對不上就不收。同一個品牌的來源會合併在一起。</Item>
          <Item icon="🏢" title="到品牌官網核對">讀壽星、會員頁和門市頁。分店的大概位置由地址推算（© OpenStreetMap 貢獻者）。</Item>
          <Item icon="🛒" title="超市價格直接讀官網">全聯換檔就重讀，萬家福線上購物大約每 3 天讀一次，單位價格由程式換算，不經過 AI。每天記一次價錢，才說得出現在是不是比較便宜。<Link href="/market" className="whitespace-nowrap text-accent underline underline-offset-2">看超市比價</Link></Item>
          <Item icon="🙅" title="不收錄的">銀行、信用卡的持卡人生日優惠。本站只記錄事實並附原文連結，不轉載文章，也遵守各網站的 robots.txt。</Item>
        </ul>
      </Box>

      <Box id="sources" title={`🌐 查了哪些網站（${REACH.media.length + REACH.official.length} 個）`}>
        <p><b>新聞與美食媒體 {REACH.media.length} 個</b><span className="text-mute">，每天看十幾次有沒有新文章：{REACH.media.join("、")}。</span></p>
        {REACH.official.length > 0 && (
          <details className="expand group rounded-2xl bg-oat-200/60">
            <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3">
              <span><b>品牌官網 {REACH.official.length} 個</b><span className="text-mute">，已經拿來對照優惠內容</span></span>
              <span aria-hidden className="chev text-xs text-mute transition-transform duration-300">▾</span>
            </summary>
            <p className="break-words px-4 pb-4 text-xs leading-relaxed text-mute [overflow-wrap:anywhere]">{REACH.official.join("、")}</p>
          </details>
        )}
        <p className="text-xs text-mute">讀不到或停止更新的網站不算在內，數量會隨時變動。本站與這些媒體、品牌沒有合作關係。</p>
      </Box>

      <Box title="🔒 你的資料只在這台裝置">
        <ul className="space-y-3">
          <Item icon="🎂" title="生日、會員、攻略、收藏、買菜清單">都存在瀏覽器裡，不用註冊，不會傳到網站。清除瀏覽器資料就會刪除。</Item>
          <Item icon="📍" title="你的位置">只在手機上算距離，不會傳到本站。查「現在在哪一區」時，由你的瀏覽器直接問內政部國土測繪中心的公開服務。</Item>
          <Item icon="📱" title="換手機">到<Link href="/me" className="text-accent underline underline-offset-2">我的生日</Link>最下面存成備份檔，在新手機打開就能接著用。</Item>
        </ul>
      </Box>

      <Box id="report" title="🚩 發現過期或寫錯？">
        <p className="text-mute">選品牌、按一下就好，不用留資料。有人按「好像沒有了」，系統會優先再讀一次那家的官網。</p>
        <ReportAny brands={OFFERS.map((o) => ({ slug: o.slug, name: o.brand, ...(o.aliases?.length && { aliases: o.aliases }) }))} />
        {REPORT_URL && <a href={REPORT_URL} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full border border-oat-300 bg-card px-4 py-2">✍️ 其他問題，填表單告訴我們</a>}
      </Box>
    </div>
  );
}
