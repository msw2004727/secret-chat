/* 對話區背景：從上往下鳥瞰的魚池。只有兩隻 ASCII 鯊魚和點畫面丟下的飼料，沒有其他點綴。畫布不吃點擊。
   分頁切走或離開聊天室就停；系統要求減少動效時只畫一張靜止的。 */

const CW = 6, CH = 9;
const RAMP = " .,:;-=+*x#%@";
const THEMES = {
  dark: {
    bg: "#0a0c0d", food: "#6b604c", fish: ["#3d5160", "#5a4450"],
  },
  light: {
    bg: "#ffffff", food: "#bfae8c", fish: ["#b7cfe0", "#e3c2ce"],
  },
};

function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
const L = 38, S = 5.2, STEP = 0.35;
/* 比現在慢一成又四分。擺尾頻率跟前進一起縮，波形才不會跟位移脫節。 */
export const PACE = 0.75;
const CRUISE = 2.0 * S * 4.5 * PACE;
const CRUISE_BEAT = 3.6 * PACE;
/* 有飼料時兩隻一起搶。大約半秒加到巡航的 7.5 倍，吃完再用同樣的時間緩回來。 */
export const RACE = 7.5;
const SPEED_EASE = 4.2;
const EAT_R = 7 * S;
const BODY = L * S;
const MIN_RADIUS = 2.5 * BODY;

export function halfW(i) {
  const k = i / L;
  if (k < 0.12) return 0.6 + k / 0.12 * 2.6;
  if (k < 0.35) return 3.2 + (k - 0.12) / 0.23 * 1.4;
  return Math.max(0.6, 4.6 * Math.pow(1 - (k - 0.35) / 0.65, 1.4));
}

function seedTrail(f) {
  f.trail = [];
  for (let i = 0; i <= L + 3; i++) {
    f.trail.push({ x: f.x - Math.cos(f.a) * i * S, y: f.y - Math.sin(f.a) * i * S });
  }
}
function makeFish(x, y, a) {
  const f = { x, y, a, t: 0, turn: 0, gulp: 0, sp: CRUISE, beat: CRUISE_BEAT, chase: 0, tgt: null, trail: [] };
  seedTrail(f);
  return f;
}
function pushTrail(f) {
  const last = f.trail[0];
  if (last && Math.hypot(f.x - last.x, f.y - last.y) < 0.35) return;
  if (last && Math.hypot(f.x - last.x, f.y - last.y) > 40) seedTrail(f);
  f.trail.unshift({ x: f.x, y: f.y });
  let len = 0;
  const max = (L + 4) * S;
  for (let i = 1; i < f.trail.length; i++) {
    len += Math.hypot(f.trail[i].x - f.trail[i - 1].x, f.trail[i].y - f.trail[i - 1].y);
    if (len > max) { f.trail.length = i + 1; break; }
  }
}
/* v62.33：沿軌跡找點原本每次都從頭線性走一遍，一次畫圖要呼叫幾百次，兩隻魚每秒上百萬次 hypot。
   改成「魚頭位置或軌跡一變才重算一次累積距離」，之後用二分搜尋。結果跟原本逐段走的完全一樣
   （太短的段一樣跳過，超出尾巴一樣沿最後一段外推）。 */
function trailCum(f) {
  const c = f._cum;
  if (c && c.x === f.x && c.y === f.y && c.n === f.trail.length && c.t0 === f.trail[0]) return c;
  const px = [f.x], py = [f.y], d = [0];
  let lx = f.x, ly = f.y, acc = 0;
  for (let i = 0; i < f.trail.length; i++) {
    const nx = f.trail[i].x, ny = f.trail[i].y;
    const seg = Math.hypot(nx - lx, ny - ly);
    if (seg < 1e-4) continue;
    acc += seg;
    px.push(nx); py.push(ny); d.push(acc);
    lx = nx; ly = ny;
  }
  f._cum = { x: f.x, y: f.y, n: f.trail.length, t0: f.trail[0], px, py, d };
  return f._cum;
}
function pointAlong(f, dist) {
  if (!f.trail || !f.trail.length) return { x: f.x - Math.cos(f.a) * dist, y: f.y - Math.sin(f.a) * dist };
  const c = trailCum(f);
  const d = c.d, n = d.length;
  if (n > 1 && dist <= d[n - 1]) {
    let lo = 1, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (d[mid] >= dist) hi = mid; else lo = mid + 1; }
    const seg = d[lo] - d[lo - 1];
    const t = (dist - d[lo - 1]) / seg;
    return { x: c.px[lo - 1] + (c.px[lo] - c.px[lo - 1]) * t, y: c.py[lo - 1] + (c.py[lo] - c.py[lo - 1]) * t };
  }
  const remain = dist - d[n - 1];
  const tail = f.trail[f.trail.length - 1];
  const prev = f.trail[Math.max(0, f.trail.length - 2)];
  let dx = prev.x - tail.x, dy = prev.y - tail.y;
  const dl = Math.hypot(dx, dy) || 1;
  return { x: tail.x + (dx / dl) * remain, y: tail.y + (dy / dl) * remain };
}

export function createPond(width, height) {
  const pond = {
    w: Math.max(1, width),
    h: Math.max(1, height),
    foods: [],
    fish: [],
  };
  pond.alive = [true, true];
  pond.fish = [makeFish(pond.w * 0.35, pond.h * 0.32, 0.4), makeFish(pond.w * 0.62, pond.h * 0.7, 3.4)];
  pond.resize = (w, h) => { pond.w = Math.max(1, w); pond.h = Math.max(1, h); };
  pond.reset = () => {
    pond.foods.length = 0;
    pond.alive = [true, true];
    pond.fish = [makeFish(pond.w * 0.35, pond.h * 0.32, 0.4), makeFish(pond.w * 0.62, pond.h * 0.7, 3.4)];
  };
  pond.drop = (x, y) => {
    const m = 8;
    pond.foods.push({
      x: Math.max(m, Math.min(pond.w - m, x)),
      y: Math.max(m, Math.min(pond.h - m, y)),
      age: 0,
    });
  };
  pond.step = (dt) => stepPond(pond, dt, pond.alive);
  return pond;
}

/* 頭在 f.x,f.y。身體是頭走過的軌跡，所以轉彎是同一條弧，不是繞身體中心硬轉。
   尾巴仍有一點左右擺，前段幾乎不動。 */
export function spine(f, i) {
  const dist = i * S;
  const p = pointAlong(f, dist);
  if (i < 1) return [f.x, f.y];
  const ahead = pointAlong(f, Math.max(0, dist - 3));
  const tx = ahead.x - p.x, ty = ahead.y - p.y;
  const tl = Math.hypot(tx, ty) || 1;
  const k = i / L;
  const r = Math.max(0, (k - 0.32) / 0.68);
  const amp = Math.pow(r, 1.6) * 5.2;
  const sw = Math.sin((f.t || 0) - k * 5.5) * amp;
  return [p.x + (-ty / tl) * sw, p.y + (tx / tl) * sw];
}

function eatFood(foods, tgt, fish) {
  const i = foods.indexOf(tgt);
  if (i < 0) return false;
  foods.splice(i, 1);
  fish.gulp = 0.4;
  fish.chase = 0;
  fish.tgt = null;
  return true;
}

function steer(f, ang, dt, radius, gain = 1.35, follow = 0.7) {
  const omegaMax = Math.max(0.05, f.sp / radius);
  const want = Math.max(-omegaMax, Math.min(omegaMax, ang * follow));
  f.turn += (want - f.turn) * Math.min(1, dt * gain);
  f.turn = Math.max(-omegaMax, Math.min(omegaMax, f.turn));
}

function distToSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

function outsideDist(f, pond) {
  const dx = f.x < 0 ? -f.x : f.x > pond.w ? f.x - pond.w : 0;
  const dy = f.y < 0 ? -f.y : f.y > pond.h ? f.y - pond.h : 0;
  return Math.hypot(dx, dy);
}

function reposition(pond, i) {
  const f = pond.fish[i];
  if (!f) return;
  if (i === 0) { f.x = pond.w * 0.35; f.y = pond.h * 0.32; f.a = 0.4; }
  else { f.x = pond.w * 0.62; f.y = pond.h * 0.7; f.a = 3.4; }
  f.turn = 0; f.sp = CRUISE; f.beat = CRUISE_BEAT; f.chase = 0; f.tgt = null; f.gulp = 0; f.outT = 0;
  seedTrail(f);
}

/* 頭往前游。畫面內用大弧；游出約一個多身長後再以弧線游回來。
   有飼料就維持 7.5 倍衝到嘴碰到為止，不先減速；靠近時把弧線收緊。吃完才緩回巡航。
   alive[i] === false 的魚已經死了：停在原地、不畫、也不准吃。 */
export function stepPond(pond, dt, alive) {
  const foods = pond.foods;
  for (const fd of foods) fd.age += dt;
  const living = [];
  for (let i = 0; i < pond.fish.length; i++) if (!alive || alive[i] !== false) living.push(pond.fish[i]);
  const racing = foods.length > 0 && living.length > 0;
  const bothOut = living.length > 0 && living.every((g) => outsideDist(g, pond) > 0);
  const eaten = [];
  pond.fish.forEach((f, id) => {
    if (alive && alive[id] === false) return;
    const hx = f.x, hy = f.y;
    const out = outsideDist(f, pond);
    f.outT = out > 0 ? (f.outT || 0) + dt : 0;
    let tgt = null, best = 1e9;
    for (const fd of foods) {
      const dist = Math.hypot(fd.x - hx, fd.y - hy);
      if (dist < best) { best = dist; tgt = fd; }
    }
    let sp = racing ? CRUISE * RACE : CRUISE;
    const comeHome = !tgt && (out > 0.9 * BODY || f.outT > 2.5 || bothOut);
    if (tgt) {
      if (f.tgt !== tgt) { f.tgt = tgt; f.chase = 0; }
      f.chase += dt;
      const dx = tgt.x - hx, dy = tgt.y - hy;
      const dl = Math.hypot(dx, dy) || 1;
      const lead = best < 180 ? 0 : Math.min(28, best * 0.15);
      const ta = Math.atan2(tgt.y + (dy / dl) * lead - hy, tgt.x + (dx / dl) * lead - hx);
      const ang = Math.atan2(Math.sin(ta - f.a), Math.cos(ta - f.a));
      const miss = Math.abs(ang);
      let radius, gain;
      if (miss > 0.35) {
        radius = Math.max(20, Math.min(best * 0.45, EAT_R * 0.9));
        gain = 18;
      } else if (best < 160) {
        radius = Math.max(24, best * 0.4);
        gain = 12;
      } else {
        radius = Math.min(BODY * 1.5, Math.max(80, best * 0.45));
        gain = 8;
      }
      sp = CRUISE * RACE;
      steer(f, ang, dt, radius, gain, 14);
    } else if (comeHome) {
      f.tgt = null;
      f.chase = 0;
      const ta = Math.atan2(pond.h / 2 - hy, pond.w / 2 - hx);
      const ang = Math.atan2(Math.sin(ta - f.a), Math.cos(ta - f.a));
      steer(f, ang, dt, f.outT > 2.5 || bothOut ? BODY * 0.72 : BODY * 1.35);
    } else {
      f.tgt = null;
      f.chase = 0;
      steer(f, (Math.random() - 0.5) * 0.15, dt, MIN_RADIUS);
    }
    const k = Math.min(1, dt * SPEED_EASE);
    f.sp += (sp - f.sp) * k;
    f.beat = CRUISE_BEAT * (f.sp / CRUISE);
    f.a += f.turn * dt;
    f.t += dt * f.beat;
    f.gulp = Math.max(0, f.gulp - dt);
    const x0 = f.x, y0 = f.y;
    f.x += Math.cos(f.a) * f.sp * dt;
    f.y += Math.sin(f.a) * f.sp * dt;
    if (tgt && distToSeg(tgt.x, tgt.y, x0, y0, f.x, f.y) < EAT_R && eatFood(foods, tgt, f)) eaten.push(id);
    pushTrail(f);
  });
  return eaten;
}

function reducedMotion() {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  catch (_) { return false; }
}

function themeName() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function mountPondShark(scroller, hooks) {
  const host = scroller && scroller.querySelector(".c-pond");
  const cv = host && host.querySelector("canvas");
  if (!host || !cv) return { start() {}, stop() {}, drop() {} };
  const ctx = cv.getContext("2d");
  const pond = createPond(1, 1);
  let cols = 1, rows = 1, buf = new Float32Array(1), own = new Int8Array(1);
  let raf = 0, running = false, last = 0, drawAcc = 0;
  const still = reducedMotion();

  /* v62.32：畫布像素對 CSS 尺寸用「實際比例」縮放（cv.width / w），不再假設剛好等於 dpr。
     round(w*1.5) 常常不是整數倍（例：寬 375 → 563/375），整張畫布會被重新取樣一次，
     字元邊緣糊掉、游動時閃爍；清背景也改用裝置像素填滿，最右欄、最下列才不會留半個像素的殘影。
     尺寸沒變就不重設 cv.width（重設等於清空畫布，會閃一下透明）。 */
  let sx = 1, sy = 1, mw = 0, mh = 0, mdpr = 0;
  function measure() {
    const cs = getComputedStyle(scroller);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const padT = parseFloat(cs.paddingTop) || 0;
    /* clientWidth 含左右內距。畫布從內容區左邊畫那麼寬會凸出去，捲動區就能左右滑。
       負的左右外距把它拉回內距裡，佔用的排版寬度仍等於內容區。 */
    const w = scroller.clientWidth || 1;
    const h = scroller.clientHeight || 1;
    host.style.marginLeft = (-padL) + "px";
    host.style.marginRight = (-padR) + "px";
    host.style.width = w + "px";
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    cv.style.left = "0";
    cv.style.top = (-padT) + "px";
    cv.style.width = "100%";
    cv.style.height = h + "px";
    if (w === mw && h === mh && dpr === mdpr && buf) return false;
    mw = w; mh = h; mdpr = dpr;
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    sx = cv.width / w; sy = cv.height / h;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    pond.resize(w, h);
    cols = Math.ceil(w / CW);
    rows = Math.ceil(h / CH);
    buf = new Float32Array(cols * rows);
    own = new Int8Array(cols * rows);
    return true;
  }

  function put(x, y, v, id) {
    const cx = Math.floor(x / CW), cy = Math.floor(y / CH);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return;
    const i = cy * cols + cx;
    if (v > buf[i]) { buf[i] = v; own[i] = id; }
  }

  function raster(f, id) {
    const [bx, by] = spine(f, 10), [cx2, cy2] = spine(f, 12);
    const dx = bx - cx2, dy = by - cy2, dl = Math.hypot(dx, dy) || 1;
    const ux = dx / dl, uy = dy / dl, nx = -uy, ny = ux;
    for (const s of [-1, 1]) for (let r = 0; r < 6; r += STEP) for (let w = 0; w <= (6 - r) * 0.45; w += STEP)
      put(bx + (nx * s * (4 + r) - ux * (r * 0.9 + w)) * S, by + (ny * s * (4 + r) - uy * (r * 0.9 + w)) * S, 0.45 - r * 0.03, id);
    for (let i = 0; i < L; i += STEP) {
      const [x, y] = spine(f, i);
      const [x2, y2] = spine(f, Math.min(L, i + 0.5));
      const tx = x2 - x, ty = y2 - y, tl = Math.hypot(tx, ty) || 1;
      const nX = ty / tl, nY = -tx / tl;
      let hw = halfW(i);
      if (i < 4 && f.gulp > 0) hw *= 1 + f.gulp * 0.6;
      for (let j = -hw; j <= hw; j += STEP) {
        const e = Math.abs(j) / hw;
        let v = 1 - e * 0.65;
        if (i > 30) v *= 0.85;
        put(x + nX * j * S, y + nY * j * S, v, id);
      }
    }
    const [ta, tb] = spine(f, L), [pa, pb] = spine(f, L - 3);
    const ex = ta - pa, ey = tb - pb, el = Math.hypot(ex, ey) || 1;
    const vx = ex / el, vy = ey / el, mx = -vy, my = vx;
    for (const s of [-1, 1]) for (let r = 0; r < 7; r += STEP) {
      const w = 1.6 * (1 - r / 7) + 0.4;
      for (let q = 0; q < w; q += STEP)
        put(ta + (mx * s * r + vx * (r * 0.55 + q)) * S, tb + (my * s * r + vy * (r * 0.55 + q)) * S, 0.5 - r * 0.03, id);
    }
  }

  function draw() {
    const T = THEMES[themeName()];
    buf.fill(0);
    pond.fish.forEach((f, i) => { if (!pond.alive || pond.alive[i] !== false) raster(f, i); });
    ctx.fillStyle = T.bg;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillRect(0, 0, cv.width, cv.height);   // 用裝置像素整張填滿，邊緣不留殘影
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.font = (CH + 1) + "px ui-monospace, Menlo, Consolas, monospace";
    ctx.textBaseline = "top";
    for (let id = 0; id < pond.fish.length; id++) {
      if (pond.alive && pond.alive[id] === false) continue;
      ctx.fillStyle = T.fish[id];
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const i = cy * cols + cx;
        const v = buf[i];
        if (v <= 0.05 || own[i] !== id) continue;
        const ch = RAMP[Math.min(RAMP.length - 1, Math.max(1, Math.round(v * (RAMP.length - 1))))];
        ctx.fillText(ch, cx * CW, cy * CH);
      }
    }
    /* 鳥瞰看飼料往下沉，就是在原地慢慢變小變淡；一樣要嘴碰到才消失。
       鯊魚身體蓋住的那一格不畫飼料，兩個字才不會疊在同一格。 */
    for (const fd of pond.foods) {
      const fc = Math.floor(fd.x / CW), fr = Math.floor(fd.y / CH);
      const fi = fr * cols + fc;
      if (fc >= 0 && fr >= 0 && fc < cols && fr < rows && buf[fi] > 0.05) continue;
      ctx.fillStyle = fd.age < 6 ? T.food : mix(T.food, T.bg, Math.min(0.55, (fd.age - 6) / 20));
      ctx.fillText(fd.age < 0.25 ? "*" : fd.age < 6 ? "o" : ".", Math.floor(fd.x / CW) * CW, Math.floor(fd.y / CH) * CH);
    }
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    if (document.hidden) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    const eaten = pond.step(dt) || [];
    for (const id of eaten) {
      if (hooks && hooks.onEat) hooks.onEat(id);
    }
    drawAcc += dt;
    if (drawAcc >= 0.08) { drawAcc = 0; draw(); }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    const changed = measure();
    if (still) { draw(); return; }
    /* v62.32：量完立刻畫一次。以前要等節流累積到 0.08 秒，已經在跑時重新 start 甚至完全不畫，
       切回前景或重新進聊天室時畫布會透明閃一下。 */
    if (changed || !running) draw();
    if (running) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  let down = null, armed = false;
  const release = () => { if (armed && hooks && hooks.releaseTap) hooks.releaseTap(); armed = false; };
  const emptyTap = (e) => {
    if (e.button != null && e.button !== 0) return false;
    if (hooks && hooks.isMenuOpen && hooks.isMenuOpen()) return false;
    const el = e.target;
    if (!el || !el.closest) return false;
    if (el.closest(".bub, button, a, input, textarea, label, .rx-btn, .rx-chip, .q, .c-loadbtn, .c-loadend, .cell")) return false;
    return true;
  };
  scroller.addEventListener("pointerdown", (e) => {
    if (!emptyTap(e)) { down = null; return; }
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    if (hooks && hooks.suppressTap) hooks.suppressTap();
    armed = true;
  }, { passive: true });
  scroller.addEventListener("pointermove", (e) => {
    if (!down || down.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) { down = null; release(); }
  }, { passive: true });
  scroller.addEventListener("pointerup", (e) => {
    if (!down || down.id !== e.pointerId) { release(); return; }
    const start = down;
    down = null;
    armed = false;
    if (performance.now() - start.t > 400) { release(); return; }
    const box = cv.getBoundingClientRect();
    pond.drop(start.x - box.left, start.y - box.top);
    if (still) draw();
  }, { passive: true });
  scroller.addEventListener("pointercancel", () => { down = null; release(); }, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (hooks && hooks.isChatOpen && hooks.isChatOpen()) start();
  });
  const watch = new MutationObserver(() => { if (running || still) draw(); });
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (typeof ResizeObserver === "function") new ResizeObserver(() => { if (running || still) { measure(); draw(); } }).observe(scroller);

  function reset() {
    pond.reset();
    if (running || still) draw();
  }
  function setAlive(flags) {
    const next = [!flags || flags[0] !== false, !flags || flags[1] !== false];
    const prev = pond.alive || [true, true];
    for (let i = 0; i < 2; i++) if (prev[i] === false && next[i]) reposition(pond, i);
    pond.alive = next;
    if (running || still) draw();
  }
  return { start, stop, reset, drop: pond.drop, setAlive };
}
