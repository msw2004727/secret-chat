/* v62.34：A11 對方輸入中時不再每 250ms 量寬度；A12 已讀標記不再每次全掃。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  assert.ok(i > 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};

// A11
{
  const peer = cut("let peerFitCache = null;", "/* 送出狀態：");
  let measures = 0, toggles = 0;
  const cls = new Set();
  const title = {
    offsetWidth: 200,
    classList: { toggle: (c, on) => { toggles++; on ? cls.add(c) : cls.delete(c); }, contains: (c) => cls.has(c), remove: (c) => cls.delete(c) },
  };
  const txt = {
    dataset: {}, title: "", get clientWidth() { measures++; return 150; },
    closest: () => title, classList: { add() {}, remove() {} },
  };
  const ctx = vm.createContext({
    $: (id) => (id === "peerDot" ? { dataset: {} } : id === "peerText" ? txt : null),
    S: { peerTyping: 1000, offset: 0, open: false, typingStyles: {}, peerTypingId: "x" },
    Date: { now: () => 2000 },
    window: { innerWidth: 360 },
    typingCode: () => "n",
    TYPING_LABELS: { n: ["正在輸入…", "輸入中…"] },
    fitTypingText: (v, ok) => v.find(ok) || v[v.length - 1],
    typingLabelWidth: () => { measures++; return 100; },
    showPeerText: (t, label) => { t.dataset.label = label; },
    renderTypingLabel() {},
  });
  vm.runInContext(peer, ctx);
  ctx.paintPeerState();
  const first = measures;
  assert.ok(first > 0, "第一次要量");
  for (let n = 0; n < 20; n++) ctx.paintPeerState();
  assert.equal(measures, first, "條件沒變時，閒置計時器每 250ms 呼叫也不再量寬度");
  title.offsetWidth = 180;            // 標題寬度變了（轉向、分割畫面）
  ctx.paintPeerState();
  assert.ok(measures > first, "寬度變了要重新量");
  assert.equal(txt.dataset.label, "正在輸入…");
}

// A12：結果跟原本「從頭找最後一筆」一樣
{
  const rm = cut("function renderReadMarkNow() {", "/* ────────────── 「愛」關鍵字");
  const tagged = [];
  const rows = ["a", "b", "c", "d", "e"].map((k) => ({ dataset: { k }, nextElementSibling: null, after(tag) { tagged.push([k, tag.textContent]); } }));
  let scans = 0;
  const list = {
    querySelectorAll: (q) => { if (q === ".row") scans++; return q === ".row" ? rows : []; },
    querySelector: (q) => rows.find((r) => q === `.row[data-k="${r.dataset.k}"]`) || null,
  };
  const ctx = vm.createContext({
    $: () => list, readReceiptOn: () => true,
    S: {
      clientId: "me",
      msgs: [{ s: "me", k: "a" }, { s: "you", k: "b" }, { s: "me", k: "c" }, { s: "me", k: "d" }, { s: "you", k: "e" }],
      peerReadKey: "c", peerRecvKey: "e",
    },
    document: { createElement: () => ({ className: "", textContent: "" }) },
  });
  vm.runInContext(rm, ctx);
  ctx.renderReadMarkNow();
  assert.deepEqual(tagged, [["c", "已讀"], ["d", "已送達"]]);
  assert.equal(scans, 0, "不可以再把所有 .row 展開來找");
}

console.log("test-chat-perf-b ok");
