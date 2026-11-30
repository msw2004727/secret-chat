/* v62.28：「已送達／已讀」小字不能讓貼底的人離開最底；貼圖面板只在原本貼底時才捲到最底。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import { createFollowController } from "../scroll-follow.js";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  assert.ok(i > 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};
const readMark = cut("function renderReadMark() {", "/* ────────────── 「愛」關鍵字");
const keepBottom = cut("function keepBottom(work) {", "/* ────────────── 置頂公告");

function run(scrolledUp) {
  const sc = { clientHeight: 500, scrollHeight: 1500, scrollTop: 1000 };
  const follow = createFollowController();
  follow.noteScroll(sc);
  if (scrolledUp) { sc.scrollTop = 600; follow.noteScroll(sc); }
  const row = { dataset: { k: "a" }, nextElementSibling: null, after() { sc.scrollHeight += 19; } };
  const list = {
    querySelectorAll: (q) => (q === ".row" ? [row] : []),
    querySelector: (q) => (q === '.row[data-k="a"]' ? row : null),
  };
  const ctx = vm.createContext({
    follow,
    $: (id) => (id === "scroller" ? sc : id === "msgList" ? list : null),
    readReceiptOn: () => true,
    S: { msgs: [{ s: "me", k: "a" }], clientId: "me", peerRecvKey: "a", peerReadKey: null },
    document: { createElement: () => ({ className: "", textContent: "" }) },
    requestAnimationFrame: (f) => f(),
  });
  vm.runInContext(keepBottom + readMark, ctx);
  ctx.renderReadMark();
  return { sc, follow };
}

{
  const { sc, follow } = run(false);
  const gap = sc.scrollHeight - sc.scrollTop - sc.clientHeight;
  assert.ok(gap <= 4, `貼底的人加了「已送達」後仍要貼底（離底 ${gap}px）`);
  assert.equal(follow.shouldFollow(sc), true, "下一則新訊息要能自動捲下來");
}
{
  const { sc } = run(true);
  assert.equal(sc.scrollTop, 600, "已經往上翻的人不可以被拉回最底");
}

// 貼圖面板：展開前先量，原本貼底才推回最新訊息
const stk = cut('$("btnStickers").addEventListener("click"', '$("btnCloseStickers")');
assert.match(stk, /const at = follow\.shouldFollow\(sc\);\s*p\.hidden = !p\.hidden;/);
assert.match(stk, /if \(at && !p\.hidden\)/);
assert.doesNotMatch(stk, /sc\.scrollTop = sc\.scrollHeight/);

console.log("test-readmark-follow ok");
