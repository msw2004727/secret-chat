/* v62.36（§2）：第二道密碼。
   ‧ 只認最後一次 load：A 房比較慢的讀取晚回來，不可以把 A 的 need／fp 蓋到 B 房。
   ‧ 讀不到時有限次重試；最後仍讀不到，照舊當沒開（既定設計，不改）。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  assert.ok(i > 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};
const code = cut("function withTimeout(p, ms) {", "/* 砍掉 Firebase 自己的本機資料庫。")
  + cut("const GATE2_TRIES = 3;", "const Gate2Pad = makePad(")
    .replace("GATE2_STEP_MS = 4000", "GATE2_STEP_MS = 40").replace("GATE2_BACKOFF_MS = 700", "GATE2_BACKOFF_MS = 5")
  + "\n__box.G = Gate2;";
const FP_A = "A".repeat(32), FP_B = "B".repeat(32);

function setup(get, connectMs = 0) {
  const box = {};
  const connect = () => new Promise((r) => setTimeout(() => r({ db: {}, ref: (_d, p) => p, get }), connectMs));
  const ctx = vm.createContext({ __box: box, setTimeout, Promise, Error, $: () => ({ hidden: true }), connect });
  vm.runInContext(code, ctx);
  return box.G;
}
const snap = (v) => ({ val: () => v });

// 1. 快速換房：A 的讀取比 B 慢，A 晚回來不可以蓋掉 B
{
  let releaseA;
  const G = setup((path) => {
    if (path.startsWith("rooms/A")) return new Promise((r) => { releaseA = () => r(snap({ on: true, fp: FP_A })); });
    return Promise.resolve(snap(null));         // B 房沒開
  });
  const a = G.load("rooms/A");
  await new Promise((r) => setTimeout(r, 5));    // 等 A 的讀取真的發出去（還在飛）
  assert.equal(typeof releaseA, "function");
  G.reset();                                     // 離開 A
  const b = G.load("rooms/B");
  assert.equal(await b, false);
  releaseA();
  assert.equal(await a, false, "A 的結果已經不算數");
  assert.equal(G.need, false, "B 房不可以被 A 的 need 蓋掉");
  assert.equal(G.fp, "", "B 房不可以被 A 的指紋蓋掉");
}
// 1b. 沒有 reset、直接第二次 load（進房流程本身）也一樣
{
  let releaseA;
  const G = setup((path) => (path.startsWith("rooms/A")
    ? new Promise((r) => { releaseA = () => r(snap({ on: true, fp: FP_A })); })
    : Promise.resolve(snap({ on: true, fp: FP_B }))));
  const a = G.load("rooms/A");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(typeof releaseA, "function");
  assert.equal(await G.load("rooms/B"), true);
  releaseA(); await a;
  assert.equal(G.fp, FP_B);
}
// 2. 讀取失敗會重試，第二次成功就照常要求驗證
{
  let n = 0;
  const G = setup(() => (++n === 1 ? Promise.reject(new Error("offline")) : Promise.resolve(snap({ on: true, fp: FP_A }))));
  assert.equal(await G.load("rooms/A"), true);
  assert.equal(n, 2);
  assert.equal(G.fp, FP_A);
}
// 3. 一直不回應：每次有上限，重試有次數上限，最後照舊當沒開
{
  let n = 0;
  const G = setup(() => { n++; return new Promise(() => {}); });
  const t0 = Date.now();
  assert.equal(await G.load("rooms/A"), false, "最後仍讀不到 → 當沒開（既定設計）");
  assert.equal(n, 3, "重試有次數上限");
  assert.ok(Date.now() - t0 < 1000);
}
// 4. 一直失敗：一樣當沒開
{
  const G = setup(() => Promise.reject(new Error("denied")));
  assert.equal(await G.load("rooms/A"), false);
  assert.equal(G.need, false);
}
// 6. 連線很慢（比重試總時限還久）、雲端有開 → 仍要求驗證（連線本身不設上限）
{
  const G = setup(() => Promise.resolve(snap({ on: true, fp: FP_A })), 400);   // 3×40ms＋間隔 ≈ 135ms，連線要 400ms
  assert.equal(await G.load("rooms/A"), true, "連線慢不可以變成跳過第二道密碼");
  assert.equal(G.fp, FP_A);
}
// 7. reset（離房、停在首頁）之後舊的讀取才回來 → need 仍是 false
{
  let releaseA;
  const G = setup(() => new Promise((r) => { releaseA = () => r(snap({ on: true, fp: FP_A })); }));
  const a = G.load("rooms/A");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(typeof releaseA, "function");
  G.reset();
  releaseA();
  assert.equal(await a, false);
  assert.equal(G.need, false, "reset 之後舊讀取不可以把 need 寫回去");
  assert.equal(G.fp, "");
}
// 8. 連線失敗：當沒開（enterChat 本來就會把人送回首頁）
{
  const box = {};
  const ctx = vm.createContext({ __box: box, setTimeout, Promise, Error, $: () => ({ hidden: true }), connect: () => Promise.reject(new Error("no")) });
  vm.runInContext(code, ctx);
  assert.equal(await box.G.load("rooms/A"), false);
}
assert.doesNotMatch(cut("const GATE2_TRIES = 3;", "const Gate2Pad = makePad("), /withTimeout\(connect\(\)/, "連線不可以設上限");

// 5. 進房流程：結果回來時已經不是這一輪就不開視窗
const enter = cut("async function enterChat() {", "\nasync function ");
assert.match(enter, /const g2Gen = S\.gen;\s*Gate2\.load\(`rooms\/\$\{S\.roomId\}`\)\.then\(\(need\) => \{\s*if \(g2Gen !== S\.gen\) return;/);
// 既定設計：註解與「讀不到當沒開」仍在
assert.match(src, /讀不到就當成沒開 —— 這是輔助功能，不可以因為它讀不到就讓人進不了房/);

console.log("test-gate2-round ok");
