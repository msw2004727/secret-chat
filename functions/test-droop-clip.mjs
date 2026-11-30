/* v62.32：泡泡截圖按字形切字（emoji 不拆半）；黏著的變形泡泡被捲出訊息區時要裁掉。 */
import fs from "node:fs";
import assert from "node:assert/strict";
import { textGraphemes, Droop } from "../droop.js";

// B3：字形切字
{
  const s = "a👍🏽b👨‍👩‍👧🇹🇼\n";
  const g = textGraphemes(s);
  assert.deepEqual(g.map((x) => x.s), ["a", "👍🏽", "b", "👨‍👩‍👧", "🇹🇼", "\n"]);
  for (const x of g) assert.equal(s.slice(x.i, x.j), x.s, "起訖位置要對得上原字串");
  // 沒有 Intl.Segmenter 的舊瀏覽器：至少代理對不能被拆開
  const keep = Intl.Segmenter;
  try {
    Intl.Segmenter = undefined;
    const f = textGraphemes("x😀y");
    assert.deepEqual(f.map((x) => x.s), ["x", "😀", "y"]);
  } finally { Intl.Segmenter = keep; }
}
for (const file of ["droop.js", "chat-performance.js"]) {
  const src = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.doesNotMatch(src, /range\.setEnd\(node, i \+ 1\)/, `${file} 不可以再按 UTF-16 單位切字`);
  assert.match(src, /for \(const g of textGraphemes\(text\)\)/);
}

// B4：place() 的裁切
const rect = (top, h) => ({ top, bottom: top + h, left: 0, width: 200, height: h });
function place(bubTop, release = null) {
  const cv = { style: { clipPath: "", transform: "" } };
  const st = { cv, w: 200, h: 40, padX: 16, padT: 14, padB: 60, release,
    bub: { getBoundingClientRect: () => rect(bubTop, 40) } };
  const self = Object.create(Droop);
  self.layer = { getBoundingClientRect: () => rect(0, 800) };
  self.scroller = { getBoundingClientRect: () => rect(100, 500) };   // 訊息區 100～600
  self.place(st, 0, 0);
  return cv.style.clipPath;
}
assert.equal(place(300), "", "泡泡整顆在訊息區裡：不裁（垂下來露出邊緣是刻意的）");
{
  const c = place(580);                 // 泡泡 580～620，下緣超出訊息區
  assert.match(c, /^inset\(0\.0px 0 \d+(\.\d)?px 0\)$/, `下緣超出要裁下面（實際 ${c}）`);
  const cut = Number(c.match(/0 ([\d.]+)px 0\)$/)[1]);
  // 畫布頂 = 泡泡中心 - h/2 - padT = 580 - 14 = 566，高 114 → 底 680，超出 600 的 80px 要裁
  assert.equal(cut, 80);
}
{
  const c = place(80);                  // 泡泡 80～120，上緣超出
  assert.match(c, /^inset\([\d.]+px 0 0\.0px 0\)$/, `上緣超出要裁上面（實際 ${c}）`);
}
assert.equal(place(700), "inset(0 0 100% 0)", "整顆捲到輸入列後面：完全藏起來");
assert.equal(place(20), "inset(0 0 100% 0)", "整顆捲到上面：完全藏起來");
assert.equal(place(700, { x: 0, y: 0 }), "", "已經鬆開往下掉：不裁");
{
  const cv = { style: { clipPath: "inset(0 0 100% 0)", transform: "" } };
  Droop.park.call(Droop, { cv, release: { x: 0, y: 0 } }, 10, 0);
  assert.equal(cv.style.clipPath, "", "往下掉時清掉裁切");
}

console.log("test-droop-clip ok");
