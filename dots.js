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
    if (!SHAPES) SHAPES = buildShapes();
    const mt = SHAPES && !reduce ? morphTarget() : null, sh = mt && SHAPES[mt.id], w = sh ? mt.w : 0;
    const railW = rail && rail.offsetWidth < rail.offsetHeight ? rail.offsetWidth * SCALE : 0;
    const mcx = (railW + FW) / 2, mcy = FH / 2, S = Math.min(FW - railW, FH) * 0.4;
    const swirl = Math.sin(Math.PI * w) * 0.9 * (1 - w * 0.5);   // the dots spiral in on their way to the picture
    const cs = Math.cos(swirl), ss = Math.sin(swirl);
    PTS.forEach((p, i) => {
      const x = p.u * 1.7, z = p.v * 1.7, y = 0.14 * Math.sin(p.u * 3 + s * 0.002) * Math.cos(p.v * 2.5 + t * 0.0003);
      const x1 = x * cyw - z * syw, z1 = x * syw + z * cyw;   // yaw
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;     // pitch
      const x3 = x1 * cr - y2 * sr, y3 = x1 * sr + y2 * cr;   // roll
      const d = z2 + CAM;
      let X, Y, r, k;
      if (d < 0.35) { X = mcx; Y = mcy; r = 0; k = 0; }
      else { X = FW / 2 + x3 * F / d; Y = FH / 2 + y3 * F / d; r = 0.02 * F / d; k = Math.min(LEVELS.length - 1, Math.floor(Math.abs(d - focus) * 2.2)); }
      if (w > 0.001) {
        const j = PERM[i] % sh.n, tx = mcx + sh.x[j] * S, ty = mcy + sh.y[j] * S;
        const lx = X + (tx - X) * w - mcx, ly = Y + (ty - Y) * w - mcy;
        X = mcx + lx * cs - ly * ss; Y = mcy + lx * ss + ly * cs;
        r += (Math.max(0.9, sh.r * S) - r) * w;
        if (w > 0.6) k = 0;
      } else if (d < 0.35) { p.px = p.py = null; return; }
      capsule(paths[k], X, Y, p.px ?? X, p.py ?? Y, r);
      p.px = X; p.py = Y;
    });
    fx.clearRect(0, 0, FW, FH);
    const tint = [INK, "#8a94a6", "#3557e6", "#2fbf8a"];
    paths.forEach((path, k) => { fx.fillStyle = tint[k]; fx.filter = LEVELS[k] ? `blur(${LEVELS[k]}px)` : "none"; fx.fill(path); });
    fx.filter = "none";
  }


  // ---------- 1b. section shapes ----------
  // Before each section there is an open stretch of page (the band's tall top padding). While it passes the
  // middle of the screen, the field's dots swirl out of the plane and settle into a picture of that section:
  //   venue type -> one column of dots per type, height = number of venues
  //   location   -> every venue's dot at its real latitude/longitude
  //   browse     -> a grid of index cards
  //   notes      -> the HW3 confusion matrix, each cell a cluster sized by its value
  // Shapes are built in a normalized box [-1, 1] and scaled to the screen when drawn.
  let SHAPES = null;
  const PERM = PTS.map((_, i) => i).sort((a, b) => Math.sin(a * 12.9898) * 43758.5 % 1 - Math.sin(b * 12.9898) * 43758.5 % 1);
  const fit = (xs, ys, r) => {   // centre and scale points into [-1, 1], keeping aspect
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const k = 2 / Math.max(maxX - minX, maxY - minY, 1e-9), cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    return { x: xs.map(v => (v - cx) * k), y: ys.map(v => (v - cy) * k), r: r * k, n: xs.length };
  };
  function buildShapes() {
    if (typeof ITEMS === "undefined" || !ITEMS || typeof CFG === "undefined" || !CFG) return null;
    const M = PTS.length, out = {};
    // venue type columns
    const cnt = new Map();
    ITEMS.forEach(it => { const v = it.venue_type || "Unlabeled"; cnt.set(v, (cnt.get(v) || 0) + 1); });
    const types = [...cnt.entries()].sort((a, b) => b[1] - a[1]), total = ITEMS.length;
    { const xs = [], ys = [], W = 5;
      types.forEach(([, c], col) => {
        const n = Math.max(W, Math.round(M * c / total));
        for (let j = 0; j < n; j++) { xs.push(col * (W + 1.6) + (j % W)); ys.push(-Math.floor(j / W)); }
      });
      out["types-section"] = fit(xs, ys, 0.36); }
    // venue map
    { const xs = [], ys = [], cc = (CFG.map && CFG.map.cityCoords) || {};
      const B = CFG.map && CFG.map.bounds, inB = p => !B || (p[0] >= B[0][0] && p[0] <= B[1][0] && p[1] >= B[0][1] && p[1] <= B[1][1]);
      const pts = ITEMS.map(it => it.lat != null ? [it.lat, it.lon] : cc[it.city]).filter(p => p && inB(p));   // far outliers would shrink the Bay
      const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length, kx = Math.cos(lat0 * Math.PI / 180);
      for (let j = 0; j < M; j++) {
        const [la, lo] = pts[j % pts.length], a = j * 2.39996, rr = 0.004 * Math.sqrt(Math.floor(j / pts.length));
        xs.push((lo + rr * Math.cos(a)) * kx); ys.push(-(la + rr * Math.sin(a)));
      }
      out["map-section"] = fit(xs, ys, 0.006); }
    // card grid
    { const xs = [], ys = [], C = 30;
      for (let j = 0; j < M; j++) { const i = j % C, k = Math.floor(j / C); xs.push(i + Math.floor(i / 6) * 1.4); ys.push(k + Math.floor(k / 6) * 1.4); }
      out["browse"] = fit(xs, ys, 0.36); }
    // confusion matrix
    { const cm = CFG.essay && CFG.essay.confusion_matrix, xs = [], ys = [];
      if (cm) {
        const per = Math.floor(M / cm.rows.length);
        cm.rows.forEach((row, r) => row.forEach((v, c) => {
          const n = Math.round(v * per);
          for (let j = 0; j < n; j++) { const a = j * 2.39996, rr = 0.045 * Math.sqrt(j); xs.push(c + rr * Math.cos(a)); ys.push(r + rr * Math.sin(a)); }
        }));
        out["essay"] = fit(xs, ys, 0.032);
      } }
    return out;
  }
  // how strongly each section's shape is showing (0..1): peaks when its open stretch is mid-screen
  let SECS = [];
  const findSecs = () => { SECS = ["types-section", "map-section", "browse", "essay"].map(id => document.getElementById(id)).filter(Boolean)
    .map(el => ({ id: el.id, el, pad: parseFloat(getComputedStyle(el).paddingTop) || 0 })); };
  function morphTarget() {
    let best = null;
    for (const s of SECS) {
      const top = s.el.getBoundingClientRect().top, c = top + s.pad * 0.5;
      const d = Math.abs(c - innerHeight / 2) / (s.pad * 0.5 + innerHeight * 0.35);
      const w = d >= 1 ? 0 : (t => t * t * (3 - 2 * t))(Math.min(1, (1 - d) * 1.6));
      if (w > 0 && (!best || w > best.w)) best = { id: s.id, w };
    }
    return best;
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
    const blur = fog * 9, ghost = fog * 20, swell = 1 + fog * 0.4, breathe = 1 + (reduce ? 0 : 0.012 * Math.sin(t * 0.0013));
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

  // ---------- run ----------
  const redrawStill = () => { drawField(0, 0); drawTitle(0, 0); shapeRail(0, 0); };
  sizeField(); findSecs();
  document.addEventListener("title-ready", buildTitle);
  if (document.getElementById("title")?.dataset.lines) buildTitle();
  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { sizeField(); findSecs(); buildTitle(); if (reduce) redrawStill(); }, 120); });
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
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
