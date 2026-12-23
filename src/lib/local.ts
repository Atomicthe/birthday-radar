/**
 * 存在這台裝置的資料（生日、收藏、地區…）都走這裡。
 * 瀏覽器封鎖儲存（「封鎖所有 Cookie」）或空間滿了時改記在記憶體：這次瀏覽照常能用，關掉分頁才會不見。
 * 直接用 localStorage 在這種設定下連「讀」都會丟錯，整頁會變空白。
 */
const mem = new Map<string, string | null>();

export const local = {
  getItem(key: string): string | null {
    if (mem.has(key)) return mem.get(key) ?? null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
      mem.delete(key);
    } catch {
      mem.set(key, value);
    }
  },
  removeItem(key: string) {
    mem.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};
