import assert from "node:assert/strict";
import test from "node:test";
import { articleSources, cleanTitle, mentions, siteLabel } from "../src/lib/article-sources";

test("來源標題：後面的頻道和站名拿掉，標題本身不動", () => {
  assert.equal(cleanTitle("冬至喝爆！4大超商「咖啡5元」　買5送5、買20送20限時2天開搶 | 生活 | 三立新聞網  SETN.COM"), "冬至喝爆！4大超商「咖啡5元」 買5送5、買20送20限時2天開搶");
  assert.equal(cleanTitle("星巴克吧檯喝威士忌咖啡　即日起至2027年3月指定酒款免費試飲｜壹蘋新聞網"), "星巴克吧檯喝威士忌咖啡 即日起至2027年3月指定酒款免費試飲");
  assert.equal(cleanTitle("風傳媒〈拿出身分證！對中數字姓名送牛肉〉"), "拿出身分證！對中數字姓名送牛肉");
  assert.equal(cleanTitle("星巴克｜買一送一懶人包，12月最新"), "星巴克｜買一送一懶人包，12月最新", "標題自己有直線不切");
});
test("來源網站：顯示媒體名稱，不認得的顯示網址", () => {
  assert.deepEqual(["www.setn.com", "supertaste.tvbs.com.tw", "money.udn.com", "www.example.com"].map(siteLabel), ["三立新聞", "食尚玩家", "經濟日報", "example.com"]);
});
test("來源分兩組：在講文中品牌的在前，別的主題收起來；全都不相干就全列", () => {
  const s = (title: string, n: number) => ({ title, url: `https://a.example/${n}`, site: "www.setn.com" });
  const r = articleSources([s("日本麥當勞鬼滅之刃聯名！炭治郎抱大麥克", 1), s("五六日咖啡優惠！7-11拿鐵6折", 2)], ["7-ELEVEN"]);
  assert.deepEqual([r.main.map((x) => x.url.at(-1)), r.other.map((x) => x.url.at(-1))], [["2"], ["1"]]);
  assert.equal(articleSources([s("今天天氣很好適合出門走走", 1)], ["7-ELEVEN"]).main.length, 1);
  assert.equal(articleSources([s("50家餐廳生日優惠總整理", 1)], ["甲", "乙", "丙", "丁"]).other.length, 0, "整理很多家的");
  assert.equal(mentions("享千葉生日優惠", "千葉火鍋／享千葉火鍋"), false);
  assert.equal(mentions("Starbucks 新杯子", "星巴克"), true);
});
