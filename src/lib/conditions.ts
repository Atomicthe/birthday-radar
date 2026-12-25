/**
 * 條件給人看的版本（判斷門檻仍用原本的文字，這裡只管顯示）：
 * - 「壽星」「當月壽星」「生日當月」：期間前面已經標了，等於沒說，不列
 * - 「會員」「內用」「iEAT會員」：補成一句看得懂的話
 * - 同一件事寫兩次（「需出示證件」「出示證件」）只留一次
 */
const EMPTY = /^(?:限|須為|需為)?(?:(?:生日)?(?:當日|當月|當天)|生日|[或、\/及])*(?:生日)?(?:壽星)?$/;
const same = (s: string) => s.replace(/[\s，。、]/g, "").replace(/^(?:需要?|須|請|消費時|結帳前|並)+/, "").replace(/身分證件|身份證件|有效證件|相關證件/, "證件");

export function showConditions(list: string[]): string[] {
  const seen = new Set<string>();
  return list.flatMap((raw) => {
    const c = raw.trim();
    if (!c || EMPTY.test(c.replace(/\s/g, ""))) return [];
    const text = /^會員(?:專屬)?$/.test(c) ? "限會員" : /^內用$/.test(c) ? "限內用" : /^[A-Za-z\u4e00-\u9fff/]{2,10}會員$/.test(c) && !/[需須限為加入成]/.test(c) ? `限${/^[A-Za-z]/.test(c) ? " " : ""}${c.replace(/([A-Za-z])會員/, "$1 會員")}` : c;
    const k = same(text);
    return seen.has(k) ? [] : (seen.add(k), [text]);
  });
}
