/* v62.33：耗電修正。
   B5：鯊魚 pointAlong 改用累積距離＋二分搜尋，結果要跟原本逐段走的一樣。
   B2：飢餓度畫面每秒更新，不再每一幀 rAF。
   B1：房間什麼都沒顯示時貓咪迴圈休眠，設定一變就叫回來。 */
import fs from "node:fs";
import assert from "node:assert/strict";
import { createPond, stepPond, spine } from "../pond-shark.js";
import { HUNGER_PAINT_MS } from "../pond-hunger.js";

// 原本的逐段版本（v62.32 以前），拿來對照
function oldPointAlong(f, dist) {
  if (!f.trail || !f.trail.length) return { x: f.x - Math.cos(f.a) * dist, y: f.y - Math.sin(f.a) * dist };
  let remain = dist, px = f.x, py = f.y;
  for (let i = 0; i < f.trail.length; i++) {
    const nx = f.trail[i].x, ny = f.trail[i].y;
    const seg = Math.hypot(nx - px, ny - py);
    if (seg < 1e-4) continue;
    if (remain <= seg) { const t = remain / seg; return { x: px + (nx - px) * t, y: py + (ny - py) * t }; }
    remain -= seg; px = nx; py = ny;
  }
  const tail = f.trail[f.trail.length - 1];
  const prev = f.trail[Math.max(0, f.trail.length - 2)];
  const dx = prev.x - tail.x, dy = prev.y - tail.y, dl = Math.hypot(dx, dy) || 1;
  return { x: tail.x + (dx / dl) * remain, y: tail.y + (dy / dl) * remain };
}
const src = fs.readFileSync(new URL("../pond-shark.js", import.meta.url), "utf8");
const S = Number(src.match(/, S = ([\d.]+), STEP/)[1]);
const L = Number(src.match(/const L = (\d+)/)[1]);
// 用 spine(i<1 以外) 間接比對：spine 內部呼叫 pointAlong；同時直接比對幾個距離
const pond = createPond(400, 700);
pond.foods.push({ x: 300, y: 500, age: 0 });
let maxErr = 0;
for (let step = 0; step < 600; step++) {
  stepPond(pond, 0.016);
  for (const f of pond.fish) {
    for (const i of [0.5, 1, 3, 7.25, 12, L * 0.5, L - 0.5, L, L + 2, L + 9]) {
      const got = spine(f, i);
      // 用舊算法重算 spine 的位置分量
      const dist = i * S;
      const p = oldPointAlong(f, dist);
      if (i < 1) continue;
      const ahead = oldPointAlong(f, Math.max(0, dist - 3));
      const tx = ahead.x - p.x, ty = ahead.y - p.y, tl = Math.hypot(tx, ty) || 1;
      const k = i / L, r = Math.max(0, (k - 0.32) / 0.68), amp = Math.pow(r, 1.6) * 5.2;
      const sw = Math.sin((f.t || 0) - k * 5.5) * amp;
      const want = [p.x + (-ty / tl) * sw, p.y + (tx / tl) * sw];
      maxErr = Math.max(maxErr, Math.abs(got[0] - want[0]), Math.abs(got[1] - want[1]));
    }
  }
}
assert.ok(maxErr < 1e-6, `新舊 pointAlong 結果要一樣（最大誤差 ${maxErr}）`);
assert.match(src, /function trailCum\(f\)/);

// B2
assert.equal(HUNGER_PAINT_MS, 1000);
const hunger = fs.readFileSync(new URL("../pond-hunger.js", import.meta.url), "utf8");
const paint = hunger.slice(hunger.indexOf("function paintFrame()"), hunger.indexOf("const offVis"));
assert.doesNotMatch(paint, /requestAnimationFrame/, "飢餓度不可以每一幀重畫");
assert.match(paint, /setTimeout\(\(\) => \{ raf = 0; paintFrame\(\); \}, HUNGER_PAINT_MS\)/);
assert.match(paint, /clearTimeout\(raf\)/);

// B1
const pets = fs.readFileSync(new URL("../room-pets.js", import.meta.url), "utf8");
assert.match(pets, /if \(petsIdle\(\)\) \{ rafId = 0; holdTilt\(false\); return; \}\s*rafId = requestAnimationFrame\(loop\);/);
const idle = pets.slice(pets.indexOf("function petsIdle()"), pets.indexOf("function wake()"));
for (const need of [/still\("cats"\)/, /phase\.cats === "gone"/, /still\("rooster"\)/, /still\("quokka"\)/, /kitPhase !== "leaving"/, /!showPetBall\(groupsReady, groups, ball\.state\)/, /!jellies\.length/, /!soc/]) {
  assert.match(idle, need);
}
const take = pets.slice(pets.indexOf("const takeGroups = (d) => {"), pets.indexOf('window.addEventListener("sc-pet-groups"'));
assert.match(take, /\}, !!d\.animate, now\);\s*wake\(\);/, "房間設定一變要叫醒休眠的迴圈");

console.log("test-power-idle ok");
