/* v62.32：鯊魚畫布用實際比例縮放、清背景填滿裝置像素、尺寸沒變不重設畫布、start 量完立刻畫；
   球雨在輸入列或鍵盤改變高度時重量地板。 */
import fs from "node:fs";
import assert from "node:assert/strict";

const log = { transforms: [], fills: [], widthSets: 0, raf: [] };
const ctx = {
  setTransform: (...a) => log.transforms.push(a),
  fillRect: (...a) => log.fills.push(a),
  fillText() {}, set fillStyle(_) {}, set font(_) {}, set textBaseline(_) {},
};
let wv = 0, hv = 0;
const cv = {
  style: {},
  get width() { return wv; }, set width(v) { wv = v; log.widthSets++; },
  get height() { return hv; }, set height(v) { hv = v; },
  getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
};
const host = { style: {}, querySelector: () => cv };
const scroller = { clientWidth: 375, clientHeight: 640, querySelector: () => host, addEventListener() {} };
globalThis.window = { devicePixelRatio: 3, matchMedia: () => ({ matches: false }) };
globalThis.document = { hidden: false, documentElement: { dataset: {} }, addEventListener() {} };
globalThis.getComputedStyle = () => ({ paddingLeft: "12px", paddingRight: "12px", paddingTop: "0px" });
globalThis.requestAnimationFrame = (f) => { log.raf.push(f); return log.raf.length; };
globalThis.cancelAnimationFrame = () => {};
globalThis.MutationObserver = class { observe() {} };
globalThis.ResizeObserver = class { observe() {} };
globalThis.performance = { now: () => 0 };

const { mountPondShark } = await import("../pond-shark.js");
const api = mountPondShark(scroller, {});
api.start();
// 375 × 1.5 = 562.5 → 563，比例要用 563/375，不是 1.5
assert.equal(wv, 563);
const last = log.transforms.filter((t) => t[0] !== 1).at(-1);
assert.ok(Math.abs(last[0] - 563 / 375) < 1e-9, `水平比例要用實際的 cv.width / w（實際 ${last[0]}）`);
assert.ok(Math.abs(last[3] - 960 / 640) < 1e-9);
// start 量完立刻畫：不用等 rAF 節流
assert.ok(log.fills.length >= 1, "start 之後要立刻畫一次");
assert.deepEqual(log.fills.at(-1), [0, 0, 563, 960], "清背景要用裝置像素填滿整張");
// 已經在跑、尺寸沒變時再 start：不重設畫布（不會清空閃一下）
const sets = log.widthSets;
api.start();
assert.equal(log.widthSets, sets, "尺寸沒變不可以重設 cv.width");
// 尺寸變了：重設並立刻畫
scroller.clientHeight = 500;
const fills = log.fills.length;
api.start();
assert.equal(hv, 750);
assert.ok(log.fills.length > fills, "尺寸變了要立刻重畫");
api.stop();

// 球雨：輸入列／鍵盤改變高度時重量地板
const rain = fs.readFileSync(new URL("../rain.js", import.meta.url), "utf8");
assert.match(rain, /new ResizeObserver\(\(\) => \{ if \(st\) layout\(\); \}\)/);
assert.match(rain, /ro\.observe\(chat\);\s*if \(input\) ro\.observe\(input\);/);
assert.match(rain, /visualViewport\?\.addEventListener\("resize"/);

console.log("test-shark-canvas ok");
