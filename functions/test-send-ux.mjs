/* v62.30：兩批同時上傳時進度列不會被先完成的那批收掉；送出失敗不蓋掉新打的字；
   貼圖送出／匯入在離房後不在偽裝首頁跳提示。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  assert.ok(i > 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};
const code = cut("async function buildPhoto(", "/* 取回原檔")
  + cut("async function buildVideo(", "/* ────────────────────────── 5b.");

// A10：兩批同時上傳
{
  const tasks = [], timers = [];
  const el = () => ({ hidden: true, textContent: "", style: {} });
  const els = { upBar: el(), upFill: el(), upText: el() };
  const S = {
    gen: 1, key: "K", roomId: "R", send: async () => {}, replyTo: null,
    fb: { storage: {}, st: {
      ref: (_s, path) => ({ path }),
      uploadBytesResumable() {
        const t = { on(_n, prog, err, done) { this.done = done; }, cancel() {} };
        tasks.push(t); return t;
      },
    } },
  };
  const ctx = vm.createContext({
    S, CFG: { photoMaxUploadMB: 6 }, $: (id) => els[id], toast() {}, console: { error() {} },
    setTimeout: (f) => timers.push(f), Uint8Array, Blob, Promise, Error, String, Math, Object,
    crypto: { getRandomValues: (a) => a, subtle: { encrypt: async () => new ArrayBuffer(4) } },
    decodeImage: async () => ({ close() {} }),
    scaleImage: async (_f, o) => (o.wantBlob ? { blob: new Blob(["x"]), w: 4, h: 3 } : { url: "d" }),
    mediaId: () => "m" + tasks.length, b64: () => "iv", Media: { put() {} },
    withNick: (x) => x, withReply: (x) => x, withBurn: (x) => x, setReply() {},
    fmtBytes: String, fmtDur: String, maybeIncompatible: () => false, probeVideo: async () => ({}),
  });
  vm.runInContext(code, ctx);
  const tick = () => new Promise((r) => setImmediate(r));
  const wait = async (n) => { for (let i = 0; i < 50 && tasks.length < n; i++) await tick(); assert.equal(tasks.length, n); };
  const flush = () => { while (timers.length) timers.shift()(); };
  const img = { type: "image/png" };
  const a = ctx.sendPhotos([img]);
  await wait(1);
  const b = ctx.sendPhotos([img]);
  await wait(2);
  tasks[0].done(); await a; flush();
  assert.equal(els.upBar.hidden, false, "第二批還在傳，進度列不可以被收掉");
  tasks[1].done(); await b; flush();
  assert.equal(els.upBar.hidden, true, "最後一批結束才收進度列");
  // 離房歸零
  const c = ctx.sendPhotos([img]);
  await wait(3);
  S.gen++; ctx.upCancelAll(); ctx.upBarReset();
  assert.equal(els.upBar.hidden, true);
  tasks[2].done(); await c; flush();
  const d = ctx.sendPhotos([img]);
  await wait(4); tasks[3].done(); await d; flush();
  assert.equal(els.upBar.hidden, true, "離房歸零後計數不會卡住");
}

// A9：送出失敗把沒送出的放回前面，新打的字保留在後面；回覆只在現在沒有時才還原
const sendNow = cut("const sendNow = async () => {", "let skipCompositionInput");
assert.match(sendNow, /const now = input\.value;\s*input\.value = now\.trim\(\) \? `\$\{text\}\\n\$\{now\}` : text;/);
assert.match(sendNow, /if \(!S\.replyTo\) setReply\(reply\);/);
assert.doesNotMatch(sendNow, /input\.value = text; autoGrow\(\); setReply\(reply\);/);

// 貼圖送出與匯入：離房後不跳提示
const stickerSend = cut("async function sendSticker(", "/* 「其他」那一頁的格子");
assert.match(stickerSend, /const gen = S\.gen;/);
assert.match(stickerSend, /catch \(err\) \{\s*if \(gen !== S\.gen\) return;/);
const importer = cut('$("fileInput").addEventListener("change"', "/* --- 一鍵清除");
assert.match(importer, /const gen = S\.gen;/);
assert.match(importer, /if \(gen !== S\.gen\) return;\s*toast\(`已加入/);
assert.match(importer, /if \(gen === S\.gen\) toast\("有一張圖片讀不到"\)/);

console.log("test-send-ux ok");
