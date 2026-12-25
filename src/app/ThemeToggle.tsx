"use client";

import { useEffect, useState } from "react";
import { local } from "@/lib/local";

/** 深淺色切換：系統 → 淺 → 深，存在 localStorage */
type Mode = "system" | "light" | "dark";
import { THEME_KEY as KEY } from "@/lib/theme";

export function applyTheme(mode: Mode) {
  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#131210" : "#f7f5f0");
}

const ICON: Record<Mode, string> = { system: "🌗", light: "☀️", dark: "🌙" };
const LABEL: Record<Mode, string> = { system: "跟隨系統", light: "淺色", dark: "深色" };

export default function ThemeToggle() {
  const [mode, setMode] = useState<Mode>("system");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode((local.getItem(KEY) as Mode) || "system");
    // 手機瀏覽器最上面那一條的顏色也要跟著深色，不然一打開是亮的
    applyTheme((local.getItem(KEY) as Mode) || "system");
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => (local.getItem(KEY) || "system") === "system" && applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const next = () => {
    const order: Mode[] = ["system", "light", "dark"];
    const m = order[(order.indexOf(mode) + 1) % 3];
    setMode(m);
    try {
      local.setItem(KEY, m);
    } catch {}
    applyTheme(m);
  };
  return (
    <button
      type="button"
      onClick={next}
      title={`外觀：${LABEL[mode]}（點一下切換）`}
      aria-label={`外觀：${LABEL[mode]}`}
      className="flex h-9 w-9 items-center justify-center rounded-full border border-oat-300 bg-card text-base transition hover:scale-105"
    >
      <span suppressHydrationWarning>{ICON[mode]}</span>
    </button>
  );
}
