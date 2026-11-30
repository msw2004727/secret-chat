/* v62.40（§5）：
   ‧ 網路優先那條路只快取導覽請求與外殼清單上的檔案；/api/ 與 OAuth 參數照舊不碰。
   ‧ 建置後的 sw.js 內 IMMUTABLE、SHELL 確實被填入；離線仍開得出偽裝首頁。
   ‧ 動態載入的片段載不到（舊分頁遇到新部署）→ 走 needsReload／maybeReload；離線不算；一分鐘內只自動重整一次。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

await import("../scripts/build-hosting.mjs");
const sw = fs.readFileSync(".hosting-build/sw.js", "utf8");
const src = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
// 錨點字面沒被改
assert.ok(src.includes("const IMMUTABLE = new Set([]);"), "IMMUTABLE 錨點字面不可以改");
assert.match(src, /const SHELL = \[\n  "\.\/",\n  "\.\/index\.html",/);
// 建置後確實被填入
const imm = sw.match(/const IMMUTABLE = new Set\((\[[^\]]*\])\);/);
assert.ok(imm && JSON.parse(imm[1]).length > 3, "建置後 IMMUTABLE 要被填入");
const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1]);
assert.ok(shell.some((p) => /^\.\/app-[A-Z0-9]+\.js$/.test(p)), "建置後 SHELL 要換成雜湊檔名");
// skipWaiting 與 clients.claim 不可以拿掉（頁面自動重整靠它）
assert.match(src, /skipWaiting\(\)/);
assert.match(src, /clients\.claim\(\)/);

const events = {}, cache = new Map();
let offline = false;
const response = () => ({ status: 200, ok: true, type: "basic", clone() { return this; } });
const ctx = vm.createContext({
  URL, Response,
  self: { location: { origin: "https://fixture.invalid", href: "https://fixture.invalid/sw.js" }, skipWaiting() {}, clients: { claim: async () => {} }, addEventListener: (n, fn) => (events[n] = fn) },
  caches: {
    open: async () => ({ addAll: async () => {}, match: async (r) => cache.get(r.url), put: async (r, res) => cache.set(r.url, res) }),
    match: async (r) => cache.get(typeof r === "string" ? "shell:" + r : r.url),
    keys: async () => [], delete: async () => true,
  },
  fetch: async () => { if (offline) throw Error("offline"); return response(); },
});
vm.runInContext(sw, ctx);
const request = async (path, opt = {}) => {
  let p;
  events.fetch({ request: { method: "GET", url: "https://fixture.invalid" + path, mode: opt.mode || "cors" }, respondWith: (x) => (p = x) });
  const r = p ? await p : null;
  await new Promise((res) => setTimeout(res, 5));
  return r;
};
await request("/robots.txt?x=1");
await request("/whatever.json?cb=2");
assert.equal(cache.has("https://fixture.invalid/robots.txt?x=1"), false, "非外殼檔不寫進快取");
assert.equal(cache.has("https://fixture.invalid/whatever.json?cb=2"), false);
await request("/?from=home", { mode: "navigate" });
assert.equal(cache.has("https://fixture.invalid/?from=home"), true, "導覽請求照舊快取");
await request("/manifest.json");
assert.equal(cache.has("https://fixture.invalid/manifest.json"), true, "外殼清單上的檔案照舊快取");
assert.equal(await request("/api/og?u=1"), null, "/api/ 不碰");
assert.equal(await request("/?code=a&state=b", { mode: "navigate" }), null, "OAuth 參數不碰");
// 離線仍開得出偽裝首頁
cache.set("shell:./index.html", response());
offline = true;
assert.ok(await request("/new-page", { mode: "navigate" }), "離線時導覽要墊上偽裝首頁");
offline = false;

// chunkMissing
const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const fnSrc = app.slice(app.indexOf("let chunkChecking = null;"), app.indexOf("function maybeReload() {"));
const wt = app.slice(app.indexOf("function withTimeout(p, ms) {"), app.indexOf("/* 砍掉 Firebase 自己的本機資料庫。"));
async function runChunk({ online = true, live = "v2", store = new Map(), now = 1e6, fetchFails = false } = {}) {
  const S = { needsReload: false };
  let reloads = 0, fetches = 0;
  const c = vm.createContext({
    S, maybeReload: () => { reloads++; },
    navigator: { onLine: online },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    fetch: async (url, opt) => {
      fetches++;
      assert.equal(opt.cache, "no-store");
      if (fetchFails) throw new Error("offline");
      return { ok: true, text: async () => `<html><meta name="sc-shell" content="${live}"></html>` };
    },
    APP_VERSION: "v1", Date: { now: () => now }, Number, String, Promise, Error, setTimeout,
  });
  vm.runInContext(wt + fnSrc + "\n__f = chunkMissing;", c);
  const got = await c.__f();
  return { S, reloads, fetches, got };
}
{
  const r = await runChunk({ online: false });
  assert.equal(r.S.needsReload, false, "離線造成的載入失敗不算新版");
  assert.equal(r.fetches, 0);
}
{
  const r = await runChunk({ live: "v1" });
  assert.equal(r.S.needsReload, false, "站上還是同一版（片段是別的原因載不到）：不可以重整");
  assert.equal(r.reloads, 0);
}
{
  const r = await runChunk({ fetchFails: true });
  assert.equal(r.reloads, 0, "確認不了版本就不動");
}
{
  const store = new Map();
  const r = await runChunk({ live: "v2", store, now: 1e6 });
  assert.equal(r.S.needsReload, true);
  assert.equal(r.reloads, 1, "站上是新版：走既有的 maybeReload");
  const again = await runChunk({ live: "v2", store, now: 1e6 + 30000 });
  assert.equal(again.reloads, 0, "一分鐘內不再自動重整（保險絲）");
  const later = await runChunk({ live: "v2", store, now: 1e6 + 61000 });
  assert.equal(later.reloads, 1);
}
// 三個動態載入的地方都接上
assert.match(app, /else import\("\.\/rain\.js"\)\.then\(setupRain, \(\) => chunkMissing\(\)\);/);
assert.match(app, /return import\(fallback\)\.catch\(\(\) => \{ chunkMissing\(\); return null; \}\);/);
assert.match(app, /import\("\.\/petmenu\.js"\)\.catch\(\(\) => chunkMissing\(\)\)[\s\S]{0,200}\}\)\.catch\(\(\) => chunkMissing\(\)\);/);

console.log("test-sw-chunk ok");
