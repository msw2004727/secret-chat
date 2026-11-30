/* v62.27：照片／影片上傳綁在「開始上傳的那一輪進房」。
   A 房上傳卡住 → 離房 →（進 B 房）→ 上傳放行：B 房零送出、零 media/<B> 上傳、首頁零提示。 */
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

function setup() {
  const log = { toasts: [], uploads: [], encKeys: [], puts: [], sendA: [], sendB: [], tasks: [], replies: [] };
  const sendA = async (p) => { log.sendA.push(p); };
  const sendB = async (p) => { log.sendB.push(p); };
  const S = {
    gen: 1, key: "KEY_A", roomId: "ROOM_A", send: sendA, replyTo: { k: "r1" },
    fb: {
      storage: {},
      st: {
        ref: (_s, path) => ({ path }),
        uploadBytesResumable(ref) {
          log.uploads.push(ref.path);
          const t = { cbs: null, canceled: false,
            on(_n, prog, err, done) { this.cbs = { prog, err, done }; },
            cancel() { this.canceled = true; this.cbs?.err(Object.assign(new Error("canceled"), { code: "storage/canceled" })); },
            finish() { this.cbs?.prog({ bytesTransferred: 10, totalBytes: 10 }); this.cbs?.done(); },
          };
          log.tasks.push(t);
          return t;
        },
      },
    },
  };
  const el = () => ({ hidden: true, textContent: "", style: {} });
  const els = { upBar: el(), upFill: el(), upText: el() };
  const ctx = vm.createContext({
    S, CFG: { photoMaxUploadMB: 6, videoMaxUploadMB: 50, videoMaxSeconds: 30 },
    $: (id) => els[id],
    toast: (m) => log.toasts.push(m),
    console: { error() {} },
    setTimeout: () => 0,
    Uint8Array, Blob, Promise, Error, String, Math, Object,
    crypto: {
      getRandomValues: (a) => a,
      subtle: { encrypt: async (_alg, key) => { log.encKeys.push(key); return new ArrayBuffer(4); } },
    },
    decodeImage: async () => ({ close() {} }),
    scaleImage: async (_f, o) => (o.wantBlob ? { blob: new Blob(["x"]), w: 4, h: 3 } : { url: "data:thumb" }),
    probeVideo: async () => ({ dur: 3, w: 16, h: 9, poster: "" }),
    mediaId: () => "m" + log.uploads.length,
    b64: () => "iv",
    Media: { put: (p) => log.puts.push(p) },
    withNick: (x) => x, withReply: (x) => x, withBurn: (x) => x,
    setReply: (r) => log.replies.push(r),
    fmtBytes: String, fmtDur: String, maybeIncompatible: () => false,
  });
  vm.runInContext(code, ctx);
  const leave = () => {                 // 跟 leaveChat 一樣：gen++、金鑰房號清空、取消上傳
    S.gen++; S.key = null; S.roomId = null; S.send = null;
    ctx.upCancelAll?.();
  };
  const enterB = () => { S.gen++; S.key = "KEY_B"; S.roomId = "ROOM_B"; S.send = sendB; S.replyTo = null; };
  const tick = () => new Promise((r) => setImmediate(r));
  const waitUpload = async (n) => { for (let i = 0; i < 50 && log.tasks.length < n; i++) await tick(); assert.equal(log.tasks.length, n); };
  return { S, ctx, log, leave, enterB, tick, waitUpload };
}
const settle = (run) => Promise.race([run.then(() => "done"), new Promise((r) => setTimeout(() => r("hung"), 300))]);
const photo = (n) => ({ type: "image/jpeg", name: `p${n}.jpg` });
const video = { type: "video/mp4", name: "v.mp4", size: 1000, arrayBuffer: async () => new ArrayBuffer(4) };
const noLeak = (log) => {
  assert.equal(log.sendB.length, 0, "B 房不可以收到 A 房的媒體");
  assert.equal(log.sendA.length, 0, "離房後也不可以再送進 A 房");
  assert.ok(log.uploads.every((p) => !p.includes("ROOM_B")), "不可以上傳到 media/<B>");
  assert.ok(!log.encKeys.includes("KEY_B"), "不可以用 B 房金鑰加密");
  assert.equal(log.toasts.length, 0, "首頁不可以跳提示");
  assert.equal(log.puts.length, 0, "不寫本機媒體暫存");
  assert.equal(log.replies.length, 0, "不動回覆狀態");
};

// 1. 照片：A 房 3 張，第 1 張卡住 → 離房 → 進 B → 上傳放行（不取消也一樣要擋）
for (const mode of ["cancel", "finish"]) {
  const t = setup();
  const run = t.ctx.sendPhotos([photo(1), photo(2), photo(3)]);
  await t.waitUpload(1);
  if (mode === "cancel") t.leave(); else { t.S.gen++; t.S.key = null; t.S.roomId = null; t.S.send = null; }
  t.enterB();
  t.log.tasks[0].finish();
  const st = await settle(run);
  assert.equal(t.log.uploads.length, 1, `${mode}：後面兩張不處理（實際上傳 ${t.log.uploads.join(",")}）`);
  assert.equal(st, "done");
  if (mode === "cancel") assert.equal(t.log.tasks[0].canceled, true);
  noLeak(t.log);
}

// 2. 照片：離房後停在首頁（沒有進別間）
{
  const t = setup();
  const run = t.ctx.sendPhotos([photo(1), photo(2)]);
  await t.waitUpload(1);
  t.leave();
  await run;
  noLeak(t.log);
}

// 3. 影片：同樣兩條
{
  const t = setup();
  const run = t.ctx.sendVideo(video);
  await t.waitUpload(1);
  t.leave(); t.enterB();
  t.log.tasks[0].finish();
  await run;
  noLeak(t.log);
}
{
  const t = setup();
  const run = t.ctx.sendVideo(video);
  await t.waitUpload(1);
  t.leave();
  await run;
  noLeak(t.log);
}

// 4. 正常：3 張都進 A 房，用 A 房金鑰、路徑在 media/ROOM_A
{
  const t = setup();
  const run = t.ctx.sendPhotos([photo(1), photo(2), photo(3)]);
  for (let n = 1; n <= 3; n++) { await t.waitUpload(n); t.log.tasks[n - 1].finish(); }
  await run;
  assert.equal(t.log.sendA.length, 3);
  assert.equal(t.log.sendB.length, 0);
  assert.ok(t.log.uploads.every((p) => p.startsWith("media/ROOM_A/")));
  assert.deepEqual(t.log.encKeys, ["KEY_A", "KEY_A", "KEY_A"]);
  assert.equal(t.log.puts.length, 3);
  assert.equal(t.log.toasts.length, 0);
}
// 正常影片也照常進 A 房
{
  const t = setup();
  const run = t.ctx.sendVideo(video);
  await t.waitUpload(1); t.log.tasks[0].finish();
  await run;
  assert.equal(t.log.sendA.length, 1);
  assert.deepEqual(t.log.encKeys, ["KEY_A"]);
}

// 5. 靜態：buildPhoto／buildVideo 不再直接讀 S.key／S.roomId；leaveChat 會取消上傳；文字送出失敗離房後不跳提示
assert.doesNotMatch(code, /encrypt\([^)]*S\.key/);
assert.doesNotMatch(code, /media\/\$\{S\.roomId\}/);
assert.doesNotMatch(cut("async function sendPhotos(", "/* 一次送一支影片"), /await S\.send\(/);
assert.doesNotMatch(cut("async function sendVideo(", "/* ────────────────────────── 5b."), /await S\.send\(/);
const leaveSrc = cut("function leaveChat() {", "S.games?.close();");
assert.match(leaveSrc, /S\.gen\+\+;[^\n]*\n\s*upCancelAll\(\);/);
const sendNow = cut("const sendNow = async () => {", "let skipCompositionInput");
assert.match(sendNow, /const gen = S\.gen;/);
assert.match(sendNow, /catch \(err\) \{[\s\S]*?if \(gen !== S\.gen\) return;[\s\S]*?toast\("送出失敗/);

console.log("test-upload-room-bound ok");
