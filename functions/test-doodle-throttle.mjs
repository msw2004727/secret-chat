/* v62.34：塗鴉同步改成節流。連續移動時照固定間隔寫最新的值（對方看得到畫到一半），
   寫入頻率有上限；放開時立刻寫最終筆尖。 */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import { DOODLE_NIB_MS, DOODLE_STROKE_MS } from "../doodle.js";

const src = fs.readFileSync(new URL("../doodle.js", import.meta.url), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  assert.ok(i > 0 && j > i, `slice ${a}`);
  return src.slice(i, j);
};
const nibCode = cut("  let nibLast = 0, nibNext = null, strokeLast = 0;", "  function flushStroke(final) {");
const pushCode = cut("  function pushPoint(p, now) {", "  function up() {");

function harness() {
  let clock = 0;
  const timers = [];
  const writes = [];
  const ctx = vm.createContext({
    Date: { now: () => clock },
    setTimeout: (f, ms) => { const t = { f, at: clock + ms, on: true }; timers.push(t); return timers.length; },
    clearTimeout: (id) => { if (id && timers[id - 1]) timers[id - 1].on = false; },
    Math, quantize: (n) => Math.round(n * 10000),
    api: { db: {}, ref: (_d, path) => path, set: (path, v) => { writes.push({ t: clock, path, v }); return Promise.resolve(); } },
    me: "A", room: "R", nibTimer: 0, writeTimer: 0,
    drawing: null, MAX_POINTS: 180, DOODLE_W: 900, DOODLE_H: 1200,
    radius: () => 1, simplifyPts: (p) => p, paint() {},
    flushStroke: () => writes.push({ t: clock, path: "stroke" }),
    DOODLE_NIB_MS, DOODLE_STROKE_MS,
  });
  vm.runInContext("var nibTimer = 0, writeTimer = 0;" + nibCode + pushCode + "\nglobalThis.queueNib = queueNib; globalThis.pushPoint = pushPoint;", ctx);
  const advance = (ms) => {
    const end = clock + ms;
    for (;;) {
      const due = timers.filter((t) => t.on && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      clock = due.at; due.on = false; due.f();
    }
    clock = end;
  };
  return { ctx, writes, advance };
}

// 筆尖：連續移動 1 秒（每 8ms 一次），要邊畫邊送，而且每秒不超過 1000 / DOODLE_NIB_MS + 1 次
{
  const h = harness();
  for (let t = 0; t < 1000; t += 8) { h.ctx.queueNib({ x: t / 1000, y: 0.5 }, true); h.advance(8); }
  const nibs = h.writes.filter((w) => w.path.endsWith("/nib/A"));
  assert.ok(nibs.length >= 5, `連續移動時要持續送出筆尖（實際 ${nibs.length} 次）`);
  assert.ok(nibs.length <= Math.ceil(1000 / DOODLE_NIB_MS) + 1, `寫入頻率要有上限（實際 ${nibs.length} 次）`);
  for (let i = 1; i < nibs.length; i++) assert.ok(nibs[i].t - nibs[i - 1].t >= DOODLE_NIB_MS - 1e-9);
  // 放開：立刻寫最終值 on:false
  h.ctx.queueNib({ x: 0.99, y: 0.5 }, false);
  const last = h.writes.at(-1);
  assert.equal(last.v.on, false);
  assert.equal(last.v.x, 9900);
  h.advance(500);
  assert.equal(h.writes.at(-1).v.on, false, "放開之後不可以再被舊的 on:true 蓋回去");
}
// 筆畫：畫到一半就送，頻率有上限
{
  const h = harness();
  h.ctx.drawing = { pts: [], last: null, at: 0 };
  vm.runInContext("drawing = globalThis.drawing", h.ctx);
  for (let t = 0; t < 1000; t += 8) { h.ctx.pushPoint({ x: t / 1000, y: 0.5 }, t); h.advance(8); }
  const strokes = h.writes.filter((w) => w.path === "stroke");
  assert.ok(strokes.length >= 3, `畫到一半要送出（實際 ${strokes.length} 次）`);
  assert.ok(strokes.length <= Math.ceil(1000 / DOODLE_STROKE_MS) + 1, `寫入頻率要有上限（實際 ${strokes.length} 次）`);
}
assert.ok(DOODLE_NIB_MS >= 50 && DOODLE_STROKE_MS >= 150, "上限不可以設太密");
// up() 會把筆畫計時器歸零，最後一筆由 flushStroke(true) 送出
assert.match(cut("  function up() {", "flushStroke(true);"), /clearTimeout\(writeTimer\);\s*writeTimer = 0;/);

console.log("test-doodle-throttle ok");
