/* v62.29：斷線再連上時，重新登記在線節點的 onDisconnect，再寫節點。
   隱身零寫入；背景只登記不寫；輪次對不上什麼都不做。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cut = (a, b, from = 0) => {
  const i = src.indexOf(a, from), j = src.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};
const helper = cut("function presenceReconnect(", "async function enterChat() {");

function make({ stealth = false, hidden = false, gen = 1, odFails = false } = {}) {
  const calls = [];
  const S = { gen: 1, stealth };
  const ctx = vm.createContext({ S, document: { hidden }, Promise });
  vm.runInContext(helper, ctx);
  const meRef = { path: "rooms/R/p/dev" };
  const fn = ctx.presenceReconnect({
    meRef,
    meRec: () => ({ at: "TS" }),
    live: () => gen === S.gen,
    onDisconnect: (r) => ({ remove: () => { calls.push(["od", r.path]); return odFails ? Promise.reject(new Error("denied")) : Promise.resolve(); } }),
    set: (r, v) => { calls.push(["set", r.path, v.at]); return Promise.resolve(); },
  });
  return { fn, calls, S };
}

// 1. 一般情況：先登記 onDisconnect，再寫節點（順序不可反）
{
  const t = make();
  assert.equal(await t.fn(), true);
  assert.deepEqual(t.calls, [["od", "rooms/R/p/dev"], ["set", "rooms/R/p/dev", "TS"]]);
}
// 2. 隱身：零寫入（連 onDisconnect 都不登記）
{
  const t = make({ stealth: true });
  assert.equal(await t.fn(), false);
  assert.deepEqual(t.calls, []);
}
// 3. 背景：只登記斷線刪除，不寫節點
{
  const t = make({ hidden: true });
  await t.fn();
  assert.deepEqual(t.calls, [["od", "rooms/R/p/dev"]]);
}
// 4. 輪次對不上（已離房）：什麼都不做
{
  const t = make({ gen: 0 });
  assert.equal(await t.fn(), false);
  assert.deepEqual(t.calls, []);
}
// 5. onDisconnect 登記失敗：不寫節點、不丟出未處理的錯誤
{
  const t = make({ odFails: true });
  assert.equal(await t.fn(), false);
  assert.deepEqual(t.calls, [["od", "rooms/R/p/dev"]]);
}
// 6. 等登記回來的這段時間變成隱身：不寫
{
  const t = make();
  const p = t.fn();
  t.S.stealth = true;
  assert.equal(await p, false);
  assert.deepEqual(t.calls, [["od", "rooms/R/p/dev"]]);
}

// 7. 接線：.info/connected 只在「斷過再連上」時呼叫，而且有輪次守衛
const enter = cut("async function enterChat() {", "/* --- 6.6 一鍵清除雙方紀錄 --- */");
assert.match(enter, /const presenceOnline = presenceReconnect\(\{\s*meRef, meRec, live: \(\) => myGen === S\.gen, onDisconnect, set,/);
const conn = cut('S.subs.push(onValue(ref(db, ".info/connected")', "}));", src.indexOf("async function enterChat() {"));
assert.match(conn, /if \(myGen !== S\.gen\) return;/);
assert.match(conn, /if \(online && wasOnline === false\) presenceOnline\(\);\s*wasOnline = online;/);
// 進房那一次仍是原本的寫法，隱身時不寫
assert.match(enter, /if \(!S\.stealth\) \{\s*set\(meRef, meRec\(\)\);\s*onDisconnect\(meRef\)\.remove\(\);/);

console.log("test-presence-reconnect ok");
