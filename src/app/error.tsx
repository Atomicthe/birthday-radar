"use client";

import Link from "next/link";

/** 頁面當掉時的畫面（沒有這個檔案會整頁空白，使用者不知道發生什麼事） */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="space-y-3 py-20 text-center">
      <p className="text-4xl">🎂</p>
      <h1 className="text-lg font-bold">這一頁剛剛出了點問題</h1>
      <p className="text-sm text-mute">你存的生日和清單都還在。先試試重新載入，還是不行就晚點再來。</p>
      <div className="flex flex-wrap justify-center gap-3 pt-2 text-sm">
        <button type="button" onClick={() => retry()} className="rounded-full bg-accent px-5 py-2.5 font-medium text-on-accent">
          再試一次
        </button>
        <Link href="/" className="rounded-full border border-oat-300 bg-card px-5 py-2.5 font-medium">
          回首頁
        </Link>
      </div>
    </div>
  );
}
