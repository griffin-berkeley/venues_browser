// Hero soundwave: a row of level-meter bars that react to the cursor.
// - bars near the pointer swell (and turn red); faster movement = louder
// - click / tap sends a pulse rippling outward
// - idles with a slow wobble; pauses off-screen; static under prefers-reduced-motion
// Runs once per <canvas class="wave"> on the page (intro and the end of section 04).
document.querySelectorAll("canvas.wave").forEach(cv => {
  const ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const BAR = 5, GAP = 3;
  let W = 0, H = 0, dpr = 1, bars = [], visible = true, raf = 0;
  const ptr = { x: -1e4, energy: 0, lastX: null, lastT: 0, inside: false };
  const pulses = []; // {x, t0}

  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  let INK = "#111", RED = "#e4202a";
  const readColors = () => { INK = css("--ink") || INK; RED = css("--blue") || css("--red") || RED; };

  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.floor((W + GAP) / (BAR + GAP));
    bars = Array.from({ length: n }, (_, i) => bars[i] || { h: 0, seed: Math.random() * 1000 });
    bars.length = n;
    if (reduce) draw(0);
  }

  function target(i, t) {
    const x = i * (BAR + GAP) + BAR / 2, b = bars[i];
    // idle: a few slow sines, so it reads as a quiet signal rather than noise
    let a = 0.14 + 0.08 * Math.sin(t * 0.0011 + i * 0.21) + 0.06 * Math.sin(t * 0.0023 + b.seed) + 0.05 * Math.sin(t * 0.0047 + i * 0.67);
    // cursor: gaussian bump around the pointer, scaled by how energetically it moves
    const d = (x - ptr.x) / 90;
    a += Math.exp(-d * d) * (0.28 + ptr.energy * 0.7) * (0.75 + 0.25 * Math.sin(t * 0.02 + b.seed));
    // click pulses: a ring travelling outward and fading
    for (const p of pulses) {
      const age = (t - p.t0) / 1000, r = age * 700, dist = Math.abs(x - p.x) - r;
      a += Math.exp(-(dist * dist) / 900) * Math.max(0, 1 - age / 1.4) * 0.9;
    }
    return Math.min(1, a);
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i], tg = target(i, t);
      b.h += (tg - b.h) * (tg > b.h ? 0.35 : 0.08); // fast attack, slow release, like a VU meter
      const h = Math.max(2, b.h * H), x = i * (BAR + GAP);
      const near = Math.abs(x - ptr.x) < 70 || b.h > 0.62;
      ctx.fillStyle = near ? RED : INK;
      ctx.fillRect(x, H - h, BAR, h);
    }
  }

  function loop(t) {
    ptr.energy *= 0.95;
    while (pulses.length && t - pulses[0].t0 > 1500) pulses.shift();
    draw(t);
    raf = visible ? requestAnimationFrame(loop) : 0;
  }
  const start = () => { if (!reduce && !raf && visible) raf = requestAnimationFrame(loop); };

  const local = e => e.clientX - cv.getBoundingClientRect().left;
  window.addEventListener("pointermove", e => {
    const x = local(e), now = performance.now();
    if (ptr.lastX != null) {
      const v = Math.abs(x - ptr.lastX) / Math.max(8, now - ptr.lastT); // px per ms
      ptr.energy = Math.min(1, ptr.energy + v * 0.12);
    }
    ptr.x = x; ptr.lastX = x; ptr.lastT = now;
  }, { passive: true });
  document.addEventListener("pointerleave", () => { ptr.x = -1e4; ptr.lastX = null; });
  (cv.closest(".hero, .band") || cv.parentElement).addEventListener("pointerdown", e => {
    pulses.push({ x: local(e), t0: performance.now() });
    ptr.energy = Math.min(1, ptr.energy + 0.4);
    start();
  });

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }).observe(cv);
  const ro = new ResizeObserver(size); ro.observe(cv);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readColors(); if (reduce) draw(0); });
  readColors(); size(); start();
});
