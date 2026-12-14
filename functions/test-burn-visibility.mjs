/* v62.31：閱後即焚。
   A4：比訊息區還高的長泡泡也算得到「看得到」，倒數會開始（一般泡泡判斷不變）。
   A8：renderAll 換掉泡泡節點後，倒數接著原本剩下的秒數，不會從頭來。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const i = src.indexOf("const Burn = {");
const head = src.lastIndexOf("/* 0、0.01", i);
const j = src.indexOf("\n};", i) + 3;
assert.ok(i > 0 && j > i);
const code = (head > 0 && head < i ? src.slice(head, i) : "") + src.slice(i, j) + "\nglobalThis.Burn = Burn;";

function setup(env = {}) {
  let ioCb = null, deleted = [], clock = 0;
  const observed = new Set();
  class IO {
    constructor(cb, opts) { ioCb = cb; this.opts = opts; IO.last = this; }
    observe(el) { observed.add(el); }
    unobserve(el) { observed.delete(el); }
    disconnect() { observed.clear(); }
  }
  const intervals = [];
  const ctx = vm.createContext({
    IntersectionObserver: IO,
    $: (id) => (id === "veil" ? { hidden: env.veil !== true } : id === "chat" ? { hidden: env.chatHidden === true } : {}),
    document: { hidden: env.docHidden === true },
    S: { open: false, delMsg: async (k) => { deleted.push(k); } },
    burnFeatureOn: () => true,
    isBurn: () => true, isMine: (m) => !!(m && m.mine), burnSecondsFor: () => 10,
    localStorage: { getItem: () => null, setItem() {} },
    BURN_KEY: (r) => "b" + r, toast() {},
    setInterval: (f) => { intervals.push(f); return intervals.length; },
    clearInterval: () => {},
    Date: { now: () => clock },
    Array, Map, Set, String, Math,
  });
  vm.runInContext(code, ctx);
  const bubble = (k) => ({ dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }), k });
  return { ctx, B: ctx.Burn, fire: (es) => ioCb(es), deleted, observed, IO, tick: (ms) => { clock += ms; } };
}
const entry = (target, bh, rh, shown) => ({
  target, isIntersecting: shown > 0,
  boundingClientRect: { height: bh }, rootBounds: { height: rh },
  intersectionRect: { height: shown }, intersectionRatio: bh ? shown / bh : 0,
});

// A4：長泡泡（1200px）在 500px 的訊息區裡填滿整個可視區 → 算看得到
{
  const t = setup();
  const b = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "m1" });
  assert.ok(Array.isArray(t.IO.last.opts.threshold) && t.IO.last.opts.threshold.length > 10, "要有多個門檻，長泡泡露出多少都會回報");
  t.fire([entry(b, 1200, 500, 500)]);
  assert.equal(t.B.vis.has(b), true, "長泡泡填滿可視區要算看得到");
  t.fire([entry(b, 1200, 500, 300)]);
  assert.equal(t.B.vis.has(b), false, "只露出可視區的六成不算");
}
// 一般泡泡判斷不變：露出九成才算
{
  const t = setup();
  const b = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "m2" });
  t.fire([entry(b, 100, 500, 89)]);
  assert.equal(t.B.vis.has(b), false);
  t.fire([entry(b, 100, 500, 90)]);
  assert.equal(t.B.vis.has(b), true);
  t.fire([entry(b, 100, 500, 0)]);
  assert.equal(t.B.vis.has(b), false);
}
// A8：倒數 4 秒後泡泡被 renderAll 換掉，新節點接著剩下的 6 秒
{
  const t = setup();
  const old = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.B.watch(old, { k: "m3" });
  t.fire([entry(old, 100, 500, 100)]);
  for (let n = 0; n < 16; n++) t.B.round();           // 16 × 250ms = 4 秒
  assert.ok(Math.abs(t.B.left.get(old) - 6) < 1e-9);
  old.isConnected = false;                             // renderAll 換掉
  const fresh = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.tick(2000);
  t.B.watch(fresh, { k: "m3" });
  assert.ok(Math.abs(t.B.left.get(fresh) - 6) < 1e-9, `新節點要接著剩下的秒數（實際 ${t.B.left.get(fresh)}）`);
  assert.equal(t.B.left.has(old), false, "脫離畫面的舊節點要清掉");
  assert.equal(t.observed.has(old), false, "舊節點不再被觀察");
  t.fire([entry(fresh, 100, 500, 100)]);
  for (let n = 0; n < 24; n++) t.B.round();           // 再 6 秒 → 燒掉
  assert.deepEqual(t.deleted, ["m3"]);
  assert.equal(t.B.leftK.has("m3"), false, "燒掉後不留剩餘秒數");
}
// reset 清乾淨
{
  const t = setup();
  const b = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "m4" });
  t.fire([entry(b, 100, 500, 100)]);
  t.B.round();
  t.B.reset();
  assert.equal(t.B.leftK.size, 0);
  assert.equal(t.B.left.size, 0);
}
// 只燒對方傳來的：自己送的不掛、不倒數、不刪（刪了救不回來的最後防線，要有行為測試）
{
  const t = setup();
  const b = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "own", mine: true });
  assert.equal(t.B.left.has(b), false, "自己送的不可以掛上倒數");
  assert.equal(t.observed.has(b), false, "自己送的不可以被觀察");
  for (let n = 0; n < 80; n++) t.B.round();
  assert.deepEqual(t.deleted, []);
}
// 不燒的三個條件：切到背景、閒置遮罩蓋著、退回偽裝首頁 → 不倒數、不呼叫 delMsg
for (const [name, env] of [["背景", { docHidden: true }], ["遮罩", { veil: true }], ["首頁", { chatHidden: true }]]) {
  const t = setup(env);
  const b = { dataset: {}, isConnected: true, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "m-" + name });
  t.fire([entry(b, 100, 500, 100)]);
  assert.equal(t.B.awake(), false, `${name}：awake() 要是 false`);
  for (let n = 0; n < 80; n++) t.B.round();            // 20 秒
  assert.equal(t.B.left.get(b), 10, `${name}：秒數不可以減少`);
  assert.deepEqual(t.deleted, [], `${name}：不可以刪訊息`);
}
// 對照：三個條件都不成立時才會燒
{
  const t = setup();
  assert.equal(t.B.awake(), true);
}

// v62.41：watch() 當下泡泡還沒接上畫面（rowEl 先建泡泡、掛倒數，之後才 append）。
// sweep 不可以在寬限期內把這種新泡泡 forget/unobserve —— 舊碼會，結果火焰與
// 起始秒數都在，但觀察器永遠不回報「看得到」，倒數卡住不動、訊息不燒。
{
  const t = setup();
  const b = { dataset: {}, isConnected: false, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "m-fresh" });
  t.tick(1500);
  t.B.pump();                       // 觸發 sweep（節流 1 秒已過）
  assert.equal(t.B.left.has(b), true, "剛掛上的泡泡還沒接上畫面，不可以被 sweep 清掉");
  assert.equal(t.observed.has(b), true, "剛掛上的泡泡不可以被 unobserve");
  b.isConnected = true;             // appendMsg 把整列接上畫面
  t.fire([entry(b, 100, 500, 100)]);
  for (let n = 0; n < 40; n++) t.B.round();   // 10 秒 → 燒掉
  assert.deepEqual(t.deleted, ["m-fresh"], "接上畫面後倒數要能跑完並燒掉");
}
// 對照：寬限期過了還沒接上畫面的節點，照樣被 sweep 清掉（renderAll 換掉的舊泡泡）
{
  const t = setup();
  const b = { dataset: {}, isConnected: false, querySelector: () => ({ textContent: "" }) };
  t.B.watch(b, { k: "m-stale" });
  t.tick(4000);
  t.B.pump();
  assert.equal(t.B.left.has(b), false, "寬限期過後沒接上畫面的舊節點要清掉");
  assert.equal(t.observed.has(b), false, "舊節點不再被觀察");
}

// 不燒的三個條件仍在
assert.match(src.slice(i, j), /return !document\.hidden && \$\("veil"\)\?\.hidden !== false && \$\("chat"\)\?\.hidden === false;/);

console.log("test-burn-visibility ok");
