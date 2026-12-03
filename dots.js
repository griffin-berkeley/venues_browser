// Rave-flyer dot graphics, all black ink on white (white on black in dark mode):
// 1. #field: a fixed, full-screen plane of dots behind the page that tilts and rotates as you scroll.
//    Dots near the (drifting) focal distance are sharp, the rest blur; fast scrolling smears them into streaks.
// 2. #title-dots: the site title rebuilt from dots, swimming in and out of focus (blur + double vision) as you scroll.
// 3. Section headings blur into focus as they scroll into view.
// Static and sharp under prefers-reduced-motion.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let INK = "#000";
  const readInk = () => { INK = css("--ink") || "#000"; };
  readInk();

  const rail = document.getElementById("rail");
  // ---------- 1. background field ----------
  const fc = document.getElementById("field"), fx = fc && fc.getContext("2d");
  const SCALE = 0.6;                  // render below screen resolution: the dots are soft anyway
  const LEVELS = [0, 1.6, 3.6, 7];   // blur steps (render px), chosen by distance from the focal plane
  const N = 30, PTS = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) PTS.push({ u: i / (N - 1) * 2 - 1, v: j / (N - 1) * 2 - 1, px: null, py: null });
  let FW = 0, FH = 0;
  function sizeField() {
    if (!fc) return;
    FW = Math.round(innerWidth * SCALE); FH = Math.round(innerHeight * SCALE);
    fc.width = FW; fc.height = FH;
    PTS.forEach(p => { p.px = p.py = null; });
  }
  // one dot (or, when it moved since the last frame, a capsule from its old to its new position)
  function capsule(path, x, y, ox, oy, r) {
    const dx = (ox - x) * 4, dy = (oy - y) * 4, len = Math.hypot(dx, dy); // exaggerate motion into a streak
    if (len < 0.8) { path.moveTo(x + r, y); path.arc(x, y, r, 0, 6.2832); return; }
    const a = Math.atan2(dy, dx);
    path.moveTo(x + Math.cos(a + 1.5708) * r, y + Math.sin(a + 1.5708) * r);
    path.arc(x, y, r, a + 1.5708, a + 4.7124);
    path.arc(x + dx, y + dy, r, a - 1.5708, a + 1.5708);
    path.closePath();
  }
  function drawField(s, t) {
    if (!fx) return;
    const yaw = s * 0.0011 + t * 0.00004, pitch = 1.0 + 0.28 * Math.sin(s * 0.0006), roll = 0.3 * Math.sin(s * 0.0004 + 1);
    const focus = 2.5 + 0.9 * Math.sin(s * 0.0013 + t * 0.00025);
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const F = Math.max(FW, FH) * 0.85, CAM = 2.6;
    const paths = LEVELS.map(() => new Path2D());
    for (const p of PTS) {
      const x = p.u * 1.7, z = p.v * 1.7, y = 0.14 * Math.sin(p.u * 3 + s * 0.002) * Math.cos(p.v * 2.5 + t * 0.0003);
      const x1 = x * cyw - z * syw, z1 = x * syw + z * cyw;   // yaw
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;     // pitch
      const x3 = x1 * cr - y2 * sr, y3 = x1 * sr + y2 * cr;   // roll
      const d = z2 + CAM;
      if (d < 0.35) { p.px = p.py = null; continue; }
      const X = FW / 2 + x3 * F / d, Y = FH / 2 + y3 * F / d, r = 0.02 * F / d;
      const k = Math.min(LEVELS.length - 1, Math.floor(Math.abs(d - focus) * 2.2));
      capsule(paths[k], X, Y, p.px ?? X, p.py ?? Y, r);
      p.px = X; p.py = Y;
    }
    fx.clearRect(0, 0, FW, FH);
    fx.fillStyle = INK;
    paths.forEach((path, k) => { fx.filter = LEVELS[k] ? `blur(${LEVELS[k]}px)` : "none"; fx.fill(path); });
    fx.filter = "none";
  }



  // ---------- 2. dot-matrix title ----------
  const tc = document.getElementById("title-dots"), tx = tc && tc.getContext("2d");
  let DOTS = [], STEP = 8, TW = 0, TH = 0, tdpr = 1, titleOn = true;
  async function buildTitle() {
    const h1 = document.getElementById("title");
    if (!tc || !h1 || !h1.dataset.lines) return;
    let lines = JSON.parse(h1.dataset.lines).map(l => l.toUpperCase());
    if (tc.clientWidth < 600) lines = lines.flatMap(l => l.split(" "));   // narrow screens: one word per line, bigger letters
    try { await document.fonts.load('900 expanded 100px "Archivo"'); } catch (e) { /* fall back to whatever loaded */ }
    tdpr = Math.min(2, devicePixelRatio || 1);
    TW = tc.clientWidth; TH = tc.clientHeight;
    if (!TW || !TH) return;
    tc.width = Math.round(TW * tdpr); tc.height = Math.round(TH * tdpr);
    const off = document.createElement("canvas"); off.width = TW; off.height = TH;
    const ox = off.getContext("2d", { willReadFrequently: true });
    const font = px => `normal normal 900 expanded ${px}px "Archivo", "Arial Black", sans-serif`;
    ox.font = font(100); if ("fontStretch" in ox) ox.fontStretch = "expanded";
    const widest = Math.max(...lines.map(l => ox.measureText(l).width));
    const size = Math.min(100 * TW * 0.92 / widest, TH * 0.66 / (lines.length * 0.9));
    ox.font = font(size); if ("fontStretch" in ox) ox.fontStretch = "expanded";
    ox.textAlign = "center"; ox.textBaseline = "middle"; ox.fillStyle = "#000";
    const lh = size * 0.9, top = TH * 0.5 - (lines.length - 1) * lh / 2;
    lines.forEach((l, k) => ox.fillText(l, TW / 2, top + k * lh));
    const data = ox.getImageData(0, 0, TW, TH).data;
    STEP = Math.max(5, Math.round(size / 10));
    DOTS = [];
    for (let y = STEP / 2; y < TH; y += STEP)
      for (let x = STEP / 2; x < TW; x += STEP)
        if (data[((y | 0) * TW + (x | 0)) * 4 + 3] > 120) DOTS.push([x, y]);
    if (reduce) drawTitle(0, 0);
  }
  function drawTitle(s, t) {
    if (!tx || !DOTS.length) return;
    // "fog": 0 = sharp, 1 = fully out of focus. An uneven wave of scroll, plus slow breathing over time.
    // starts sharp at the top of the page; scrolling drives most of it, time adds a slow shimmer
    const ph = s / 150, wave = k => 0.5 + 0.5 * Math.sin(k - Math.PI / 2);
    const fog = reduce ? 0 : Math.min(1, 0.88 * wave(ph + 0.9 * Math.sin(ph * 0.43)) ** 2 + 0.14 * wave(t * 0.0009) ** 2);
    const blur = fog * 13, ghost = fog * 28, swell = 1 + fog * 0.5, breathe = 1 + (reduce ? 0 : 0.012 * Math.sin(t * 0.0013));
    const r = STEP * 0.44 * swell, path = new Path2D(), halo = new Path2D();
    for (const [x, y] of DOTS) {
      const X = TW / 2 + (x - TW / 2) * breathe, Y = TH / 2 + (y - TH / 2) * breathe;
      path.moveTo(X + r, Y); path.arc(X, Y, r, 0, 6.2832);
      halo.rect(X - STEP * 0.75, Y - STEP * 0.75, STEP * 1.5, STEP * 1.5);
    }
    tx.setTransform(tdpr, 0, 0, tdpr, 0, 0);
    tx.clearRect(0, 0, TW, TH);
    // a paper-coloured block behind the letters hides the background field, so the title reads clearly
    tx.fillStyle = css("--paper") || "#fff";
    tx.filter = "blur(6px)"; tx.fill(halo); tx.filter = "none"; tx.fill(halo);
    tx.fillStyle = INK;
    // misprinted colour plates: blue and green copies, slightly off-register, pulling apart as it blurs
    const off = 2.5 + ghost;
    for (const [col, dx, dy] of [["#3557e6", -off, off * 0.2], ["#2fbf8a", off, -off * 0.25]]) {
      tx.save(); tx.globalAlpha = 0.55 + 0.25 * fog; tx.fillStyle = col;
      tx.filter = `blur(${(blur * 1.3).toFixed(1)}px)`; tx.translate(dx, dy); tx.fill(path); tx.restore();
    }
    tx.fillStyle = INK;
    tx.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : "none";
    tx.fill(path);
    tx.filter = "none";
  }
  if (tc) new IntersectionObserver(([e]) => { titleOn = e.isIntersecting; }).observe(tc);

  // ---------- 3. headings focus in ----------
  const heads = document.querySelectorAll(".band h2");
  if (!reduce) {
    const io = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle("in", e.isIntersecting)), { rootMargin: "-12% 0px -12% 0px" });
    heads.forEach(h => { h.classList.add("focus-in"); io.observe(h); });
  }

  // ---------- 4. side rail: highlight the section in view ----------
  const railLinks = [...document.querySelectorAll("#rail ol a")];
  const secs = railLinks.map(a => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  const markRail = () => {
    const y = innerHeight * 0.35; let cur = -1;
    secs.forEach((el, k) => { if (el.getBoundingClientRect().top <= y) cur = k; });
    railLinks.forEach((a, k) => a.classList.toggle("on", k === cur));
    railLinks.forEach((a, k) => k === cur ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current"));
  };
  addEventListener("scroll", markRail, { passive: true }); markRail();

  // ---------- 5. liquid rail edge ----------
  // The rail's free edge is a sum of slow waves, plus a bulge that follows the current section's link.
  // Scrolling fast ("trip") makes the edge wobble harder.
  let bulgeAt = 0, trip = 0;
  function shapeRail(t, s) {
    if (!rail) return;
    const w = rail.offsetWidth, h = rail.offsetHeight, horiz = w > h * 2;
    const on = rail.querySelector("ol a.on");
    const target = on ? (horiz ? on.offsetLeft + on.offsetWidth / 2 : on.offsetTop + on.offsetHeight / 2) : -999;
    bulgeAt += (target - bulgeAt) * 0.08;
    const L = horiz ? w : h, N = Math.max(24, Math.round(L / 18)), A = (horiz ? 4 : 7) + trip * 9;
    const edge = q => {
      const bump = Math.exp(-(((q - bulgeAt) / (horiz ? 50 : 70)) ** 2)) * (horiz ? 6 : 14);
      return A * Math.sin(q * 0.013 + t * 0.0011 + s * 0.003) + A * 0.6 * Math.sin(q * 0.031 - t * 0.0017) + 3 * Math.sin(q * 0.006 + t * 0.0005) + bump;
    };
    let d;
    if (horiz) {
      const base = h - 14;
      d = `M0 0H${w}`;
      for (let i = N; i >= 0; i--) { const x = i / N * w; d += `L${x.toFixed(1)} ${(base + edge(x)).toFixed(1)}`; }
    } else {
      const base = w - 22;
      d = "M0 0";
      for (let i = 0; i <= N; i++) { const y = i / N * h; d += `L${(base + edge(y)).toFixed(1)} ${y.toFixed(1)}`; }
      d += `L0 ${h}`;
    }
    rail.style.clipPath = `path("${d}Z")`;
  }
  let lastS = scrollY, lastT = 0, tripShown = -1;
  function updateTrip(s, t) {
    const v = Math.abs(s - lastS) / Math.max(8, t - lastT);   // px per ms
    lastS = s; lastT = t;
    trip += (Math.min(1, v / 2.5) - trip) * (v / 2.5 > trip ? 0.25 : 0.04);
    const q = Math.round(trip * 50) / 50;
    if (q !== tripShown) { tripShown = q; document.documentElement.style.setProperty("--trip", q); }
  }

  // ---------- 6. section panels on a rotating drum ----------
  // Each white section panel rides the surface of an invisible drum. While a panel covers the middle of the
  // screen it is flat (so it reads normally); as it comes up from below it tilts back hinged on its top edge,
  // and as it leaves over the top it tips back hinged on its bottom edge. Capped at a subtle angle.
  const ROLL_SEL = ".band > .wrap, .hero > .panel";
  function rollCards() {
    const mid = innerHeight / 2, MAX = innerWidth < 600 ? 22 : 35;
    document.querySelectorAll(ROLL_SEL).forEach(el => {
      const top = el.offsetTop + (el.offsetParent ? el.offsetParent.getBoundingClientRect().top : 0);   // untransformed
      const bottom = top + el.offsetHeight;
      let d = 0, origin = "50% 0%";
      if (top > mid) d = Math.min(1, (top - mid) / mid);                                   // still coming up
      else if (bottom < mid) { d = Math.max(-1, (bottom - mid) / mid); origin = "50% 100%"; }   // rolling away
      if (Math.abs(d) < 0.001) { el.style.transform = ""; return; }     // flat while reading
      // the viewer's eye sits at the middle of the screen: put the section's perspective point there
      const host = el.parentElement, ht = host.getBoundingClientRect().top;
      host.style.perspective = "1600px";
      host.style.perspectiveOrigin = `50% ${(mid - ht).toFixed(0)}px`;
      el.style.transformOrigin = origin;
      el.style.transform = `rotateX(${(-d * MAX).toFixed(2)}deg)`;
    });
  }

  // ---------- run ----------
  const redrawStill = () => { drawField(0, 0); drawTitle(0, 0); shapeRail(0, 0); };
  sizeField();
  document.addEventListener("title-ready", buildTitle);
  if (document.getElementById("title")?.dataset.lines) buildTitle();
  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { sizeField(); buildTitle(); if (reduce) redrawStill(); }, 120); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readInk(); if (reduce) redrawStill(); });
  new MutationObserver(() => { readInk(); if (reduce) redrawStill(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (reduce) { redrawStill(); return; }
  let t0 = null;
  const frame = now => {
    if (t0 == null) t0 = now;
    const s = scrollY, t = now - t0;
    drawField(s, t);
    if (titleOn) drawTitle(s, t);
    updateTrip(s, t);
    shapeRail(t, s);
    rollCards();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
