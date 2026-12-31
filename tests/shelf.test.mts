import assert from "node:assert/strict";
import { test } from "node:test";
import { GROUPS, type GroupKey } from "../src/lib/market";
import { ETC, subOf, subsOf } from "../src/lib/shelf";

const is = (c: GroupKey, want: string, names: string[]) => {
  for (const n of names) assert.equal(subOf({ n, c }), want, `${n} → ${subOf({ n, c })}，應該是 ${want}`);
};

test("冷凍：水餃、火鍋料、冰淇淋、麵飯分得開", () => {
  is("frozen", "dump", ["桂冠松露雲吞(154g)", "灣仔碼頭鮮蝦韭黃水餃(每包20顆)", "奇美港式蝦皇餃", "義美黃金鍋貼(豬肉韭菜)", "灣仔碼頭鮮筍高麗菜豬肉口味(每包30顆)"]);
  is("frozen", "hot", ["桂冠蝦餃(100g(10粒裝))", "義美台灣雞蛋蛋餃(88g(8入))", "這一鍋嚴選塔香摃丸(250g)", "桂冠筍香水晶餃"]);
  is("frozen", "ice", ["BJ巧克力餅乾冰淇淋", "哈根達斯草莓麻糬冰淇淋", "杜老爺關廟鳳梨大脆冰棒", "義大利Sammontana可可風味冰淇淋"]);
  is("frozen", "nood", ["義美奶油培根義大利麵", "桂冠蒜香牛肉蛋炒飯(270g)", "桂冠照燒豬肉炒烏龍"]);
  is("frozen", "bun", ["灣仔碼頭灌湯小籠包櫛瓜鮮蝦口味12入", "義美黑糖雙色小饅頭"]);
  is("frozen", "panc", ["蔥阿伯Mini三星蔥油餅", "派脆刻-千層青蔥厚抓餅(每包5入)"]);
  is("frozen", "tang", ["桂冠提拉米蘇湯圓"]);
  is("frozen", "soup", ["雅方紅燒羊肉爐(1000g)"]);
});

test("名字裡帶著別種食物的，不會放錯", () => {
  is("fresh", "veg", ["牛心蕃茄(產銷履歷)2~3粒/約300g"]);
  is("chill", "yog", ["林鳳營鮮奶優格(400g)"]);
  is("chill", "sweet", ["光泉鮮奶布丁(每個100g/4入)", "光泉正庄杏仁豆腐(100g*4入)"]);
  is("ready", "cake", ["義大利AD餡餅-檸檬醬風味"]);
  is("snack", "chips", ["樂事鹽烤開心果口味洋芋片(70g)", "卡迪那高蛋白脆片原味", "多力多滋爆蒜鮮蝦口味玉米片"]);
  is("pantry", "oil", ["得意的一天義大利橄欖油(2L)"]);
  is("pantry", "soy", ["金蘭甘露醬油(500ml)"]);
  is("drink", "water", ["悅氏礦泉水1500ml"]);
  is("drink", "soda", ["悅氏Light礦泉氣泡水(520ml)"]);
  is("drink", "sport", ["康貝特200P-180ml"]);
  is("home", "wet", ["舒潔濕式衛生紙(40抽*3包)"]);
  is("home", "tissue", ["春風抽取式衛生紙(130抽*12包(200*195mm))"]);
  is("care", "teeth", ["高露潔抗敏專家-修護琺瑯質"]);
  is("care", "body", ["澎澎香浴乳-亮澤滋潤型(850g)"]);
  is("care", "baby", ["安親貼身舒適活力褲L-XL(14片)", "嬌生嬰兒牛奶純米沐浴乳(750ml)"]);
  is("other", "clean", ["3M百利特級耐用絨裡手套大型(1雙)"]);
});

test("對不到的放其他，不硬塞；其他永遠排最後", () => {
  is("frozen", ETC, ["神秘商品"]);
  const list = [..."一二三"].map((x) => ({ n: `神秘商品${x}`, c: "frozen" as const })).concat({ n: "桂冠芝麻湯圓200g", c: "frozen" as const });
  const subs = subsOf(list, "frozen");
  assert.deepEqual(subs.map((s) => [s.key, s.n]), [["tang", 1], [ETC, 3]]);
  assert.deepEqual(subsOf(list, "drink"), []);
});

test("每個大分類都有小分類，代號不重複", () => {
  for (const g of Object.keys(GROUPS) as GroupKey[]) {
    const names = ["雞蛋", "衛生紙", "茶", "牛奶", "麵"].map((n) => ({ n, c: g }));
    const keys = subsOf(names, g).map((s) => s.key);
    assert.equal(new Set(keys).size, keys.length);
  }
});
