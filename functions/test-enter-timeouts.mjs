/* v62.35（§3）：進房流程在訂閱訊息之前的每一步都不可以無限等待。
   每一步分別讓它「永遠不回應」，幾秒（測試裡縮成幾百毫秒）內仍要掛上訊息訂閱並設好 S.send；
   推播對帳逾時時一律算 unknown，推播訂閱不可以被刪。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  assert.ok(i > 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};
// 時間常數縮小 100 倍，測試才不用等好幾秒
const consts = cut("const ENTER_STEP_MS = 4000;", "function withTimeout(p, ms) {")
  .replace("= 4000;", "= 40;").replace("= 8000;", "= 80;").replace("= 6000;", "= 60;");
const helpers = consts + cut("function withTimeout(p, ms) {", "/* 砍掉 Firebase 自己的本機資料庫。")
  + cut("async function serverOffset(f) {", "async function decodeMsg(snap) {").replace("}, 2000);", "}, 20);");
const enter = cut("async function enterChat() {", "\nasync function ");
const pushReconcile = cut("  async reconcile(rec, save = S.savePush, live = () => true) {", "  /* 關掉。");

/* 萬用替身：任何沒特別提供的函式、DOM、模組都回它自己；await 或 .then 它會立刻得到 undefined。 */
function makeStub() {
  const fn = function () {};
  const h = {
    get(_t, k) {
      if (k === "then") return (ok) => { try { if (typeof ok === "function") ok(undefined); } catch (_) {} return stub; };
      if (k === Symbol.iterator) return function* () {};
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === "hidden") return false;
      if (k === "length" || k === "size") return 0;
      return stub;
    },
    set() { return true; },
    apply() { return stub; },
    construct() { return stub; },
    has() { return true; },
  };
  const stub = new Proxy(fn, h);
  return stub;
}
const stub = makeStub();

async function run(hang) {
  const subs = [];
  const writes = [];
  const never = new Promise(() => {});
  const snapOf = (path) => ({
    val: () => (path.endsWith("/push/dev") ? { ep: "E", k: "K", a: "A", nm: true } : null),
    exists: () => path.endsWith("/push/dev"),
    forEach() {}, key: "k",
  });
  const f = {
    db: {},
    ref: (_db, path) => ({ path: path || "" }),
    query: (r) => r, orderByKey: () => 0, orderByChild: () => 0, limitToLast: () => 0, limitToFirst: () => 0, endBefore: () => 0, endAt: () => 0,
    get: (r) => { if (hang === "get:" + r.path.split("/").slice(2).join("/")) { hit++; return never; } return Promise.resolve(snapOf(r.path)); },
    set: (r, v) => { writes.push(["set", r.path, v]); return Promise.resolve(); },
    update: (r, v) => { writes.push(["update", r.path, v]); return Promise.resolve(); },
    remove: (r) => { writes.push(["remove", r.path]); return Promise.resolve(); },
    push: (r) => { const p = Promise.resolve(); p.key = "nk"; return p; },
    increment: () => 0, serverTimestamp: () => ({}),
    onValue: (r, cb) => {
      subs.push(["value", r.path]);
      if (r.path === ".info/serverTimeOffset") { if (hang === "offset") hit++; else setTimeout(() => cb({ val: () => 0 }), 0); }
      return () => {};
    },
    onChildAdded: (r) => { subs.push(["child", r.path]); return () => {}; },
    onDisconnect: () => ({ remove: () => Promise.resolve() }),
    runTransaction: () => Promise.resolve(),
  };
  let reconciled = 0, dropped = 0, hit = 0;
  const S = {
    gen: 0, roomId: "R".repeat(32), key: {}, clientId: "dev", subs: [], keys: new Set(), msgs: [],
    failed: new Set(), pending: new Set(), deletedKeys: new Set(), open: false, stealth: false,
  };
  const ctx = vm.createContext(new Proxy({
    S, console: { error() {}, warn() {}, log() {} },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Promise, Date, Math, JSON, Number, String, Object, Array, Set, Map, Error, Symbol,
    connect: async () => f,
    readReceiptSend: () => true,
    bondId: () => "HM",
    ReadMark: { load: () => "LOCAL" },
    ttlHours: () => 1,
    CFG: { pageSize: 50 },
    Push: {
      supported: () => true,
      reconcile: hang === "reconcile" ? () => { reconciled++; hit++; return never; } : async () => { reconciled++; return "ok"; },
    },
    window: { BallRain: hang === "rain" ? undefined : null },
    import: undefined,
  }, {
    has: () => true,
    get: (t, k) => (k in t ? t[k] : k === "undefined" ? undefined : stub),
    set: (t, k, v) => { t[k] = v; return true; },
  }));
  const box = {};
  ctx.__box = box;
  vm.runInContext(helpers + "\n" + enter + "\n__box.fn = enterChat;", ctx);
  // dropPush 會在 enterChat 裡被設定；包一層計數
  const t0 = Date.now();
  const p = box.fn();
  if (process.env.DBG) p.then(() => console.log("ENTER DONE", hang, S.gen), (e) => console.log("ENTER ERR", hang, String(e && e.stack).split("\n").slice(0, 3).join(" | ")));
  const deadline = t0 + 2000;
  while (Date.now() < deadline) {
    if (S.send && subs.some(([k, path]) => k === "child" && path.endsWith("/m"))) break;
    await new Promise((r) => setTimeout(r, 5));
  }
  if (typeof S.dropPush === "function") { const d = S.dropPush; S.dropPush = () => { dropped++; return d(); }; }
  await new Promise((r) => setTimeout(r, 150));
  return {
    ms: Date.now() - t0, sendReady: typeof S.send === "function",
    subscribed: subs.some(([k, path]) => k === "child" && path.endsWith("/m")),
    writes, reconciled, dropped, hit, S, p,
  };
}

const R = "rooms/" + "R".repeat(32);
for (const hang of ["get:read/dev", "get:hm/HM", "get:push/dev", "reconcile", "offset", "get:m"]) {
  const r = await run(hang);
  assert.ok(r.hit > 0, `${hang}：測試要真的卡到那一步`);
  assert.ok(r.subscribed, `${hang} 永遠不回應時，仍要掛上訊息訂閱`);
  assert.ok(r.sendReady, `${hang} 永遠不回應時，仍要設好 S.send`);
  assert.ok(r.ms < 1500, `${hang}：要在上限內進房（實際 ${r.ms}ms）`);
  const pushRemoved = r.writes.some(([op, path]) => op === "remove" && /\/push\//.test(path));
  assert.equal(pushRemoved, false, `${hang}：推播訂閱不可以被刪`);
  assert.equal(r.dropped, 0, `${hang}：不可以走到 dropPush`);
}
// 已讀位置讀不到：退回本機那一筆
{
  const r = await run("get:read/dev");
  assert.equal(r.S.entryReadKey, "LOCAL");
}
// 推播對帳在背景跑：卡住也不影響進房，而且有被呼叫
{
  const r = await run("reconcile");
  assert.equal(r.reconciled, 1);
}

// reconcile 用開始那一輪的寫入函式，換房後不動 S.pushRec
{
  const S = { savePush: null, pushRec: "B" };
  const obj = vm.runInNewContext(`({${pushReconcile}})`, {
    S, Date, Promise,
  });
  obj.supported = () => true;
  obj.permission = () => "granted";
  obj.key = () => "k";
  obj.reg = async () => ({ pushManager: { getSubscription: async () => ({ toJSON: () => ({ endpoint: "NEW", keys: { p256dh: "p", auth: "a" } }) }) } });
  const saved = [];
  const stateA = await obj.reconcile({ ep: "OLD" }, async (v) => saved.push(v), () => false);
  assert.equal(stateA, "ok");
  assert.equal(saved.length, 1, "寫回開始那一輪的那一間");
  assert.equal(S.pushRec, "B", "已經換房就不可以改 S.pushRec");
}

// 靜態：輪次守衛（訂閱前那一道）保留
assert.match(enter, /await pruneStale\(f, `\$\{base\}\/m`, cutoff, Date\.now\(\) \+ PRUNE_BUDGET_MS\);[\s\S]*?if \(myGen !== S\.gen\) return;/);
assert.doesNotMatch(enter, /await import\("\.\/rain\.js"\)/);
assert.doesNotMatch(enter, /await Push\.reconcile/);

console.log("test-enter-timeouts ok");
