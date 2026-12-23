"use client";

import "./globals.css";

/** 連外框（頁首、選單）都當掉時的最後一道畫面；要自己帶 html 和 body */
export default function GlobalError() {
  return (
    <html lang="zh-Hant-TW">
      <body className="bg-oat-50 text-ink">
        <title>出了點問題｜壽星雷達</title>
        <main className="space-y-3 px-6 py-28 text-center">
          <p className="text-4xl">🎂</p>
          <h1 className="text-lg font-bold">網站剛剛出了點問題</h1>
          <p className="text-sm text-mute">你存的生日和清單都還在，重新載入通常就會好。</p>
          <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-on-accent">
            重新載入
          </button>
        </main>
      </body>
    </html>
  );
}
