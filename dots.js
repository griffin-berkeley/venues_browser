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
  const N = 30, PTS = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) PTS.push({ u: i / (N - 1) * 2 - 1, v: j / (N - 1) * 2 - 1, px: null, py: null });
  let FW = 0, FH = 0;
  function sizeField() {
    if (!fc) return;
    FW = Math.round(innerWidth * SCALE); FH = Math.round(innerHeight * SCALE);
    fc.width = FW; fc.height = FH;
    PTS.forEach(p => { p.px = p.py = null; });
  }

  // Smooth focus: instead of sorting dots into a few blur steps (which made them pop between levels),
  // pre-draw one dot at many finely spaced blur strengths and give each dot the nearest one.
  // Blur is measured relative to the dot's size, so near and far dots soften the same way.
  const SPR_R = 12, LV = 32, KMAX = 1.1;   // sprite dot radius, number of blur steps, max blur (x radius)
  let SPR = [], SPR_HALF = 0;
  // A blurred dot drawn with a radial gradient (works in every browser; canvas `filter: blur()` doesn't
  // run in Safari, which is why the title showed hard coloured dots there). k = blur as a share of radius.
  function softDot(col, R, k, size) {
    const c = document.createElement("canvas"); c.width = c.height = size;
    const x = c.getContext("2d"), m = size / 2;
    if (k < 0.02) { x.fillStyle = col; x.beginPath(); x.arc(m, m, R, 0, 6.2832); x.fill(); return c; }
    const inner = Math.max(0, R * (1 - k)), outer = R * (1 + k * 1.6);
    const g = x.createRadialGradient(m, m, inner, m, m, outer);
    // a blurred disc keeps roughly its ink: centre fades as the edge spreads
    const peak = Math.min(1, 1 / (1 + 0.9 * k * k));
    g.addColorStop(0, col); g.addColorStop(0.5, col); g.addColorStop(1, "rgba(0,0,0,0)");
    x.globalAlpha = peak; x.fillStyle = g; x.beginPath(); x.arc(m, m, outer, 0, 6.2832); x.fill();
    return c;
  }
  function buildSprites() {
    const pad = Math.ceil(SPR_R * KMAX * 1.8) + 2, size = 2 * (SPR_R + pad);
    SPR_HALF = size / 2;
    SPR = Array.from({ length: LV }, (_, i) => softDot(INK, SPR_R, KMAX * i / (LV - 1), size));
  }
  buildSprites();

  function drawField(s, t) {
    if (!fx || !SPR.length) return;
    const yaw = s * 0.0011 + t * 0.00004, pitch = 1.0 + 0.28 * Math.sin(s * 0.0006), roll = 0.3 * Math.sin(s * 0.0004 + 1);
    const focus = 2.5 + 0.9 * Math.sin(s * 0.0013 + t * 0.00025);
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const F = Math.max(FW, FH) * 0.85, CAM = 2.6;
    fx.setTransform(1, 0, 0, 1, 0, 0);
    fx.clearRect(0, 0, FW, FH);
    for (const p of PTS) {
      const x = p.u * 1.7, z = p.v * 1.7, y = 0.14 * Math.sin(p.u * 3 + s * 0.002) * Math.cos(p.v * 2.5 + t * 0.0003);
      const x1 = x * cyw - z * syw, z1 = x * syw + z * cyw;   // yaw
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;     // pitch
      const x3 = x1 * cr - y2 * sr, y3 = x1 * sr + y2 * cr;   // roll
      const d = z2 + CAM;
      if (d < 0.35) { p.px = p.py = null; continue; }
      const X = FW / 2 + x3 * F / d, Y = FH / 2 + y3 * F / d, r = 0.02 * F / d;
      // continuous blur level from distance to the (drifting) focal plane
      const lv = Math.min(1, Math.abs(d - focus) * 0.8 / KMAX) * (LV - 1), l0 = Math.floor(lv), fr = lv - l0, l1 = Math.min(LV - 1, l0 + 1);
      // motion streak: stretch the dot along its movement since the last frame (scroll is smoothed, so this stays gentle)
      const dx = p.px == null ? 0 : (X - p.px) * 3, dy = p.py == null ? 0 : (Y - p.py) * 3, len = Math.min(r * 6, Math.hypot(dx, dy));
      p.px = X; p.py = Y;
      const sc = r / SPR_R;
      if (len > 0.5) {
        const a = Math.atan2(dy, dx), ca = Math.cos(a), sa = Math.sin(a), st = 1 + len / (2 * SPR_HALF * sc);
        fx.setTransform(ca * sc * st, sa * sc * st, -sa * sc, ca * sc, X - dx * Math.min(1, len / Math.hypot(dx, dy)) / 2, Y - dy * Math.min(1, len / Math.hypot(dx, dy)) / 2);
      } else fx.setTransform(sc, 0, 0, sc, X, Y);
      fx.drawImage(SPR[fr < 0.5 ? l0 : l1], -SPR_HALF, -SPR_HALF);   // 32 fine steps: the change per step is too small to see
    }
    fx.setTransform(1, 0, 0, 1, 0, 0);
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
    // power 1.4 (was 2) lets the blur build up sooner after you start scrolling; still sharp at the very top
    const fog = reduce ? 0 : Math.min(1, 0.88 * wave(ph + 0.9 * Math.sin(ph * 0.43)) ** 1.4 + 0.14 * wave(t * 0.0009) ** 2);
    TF.v += (fog - TF.v) * 0.12;   // eased blur amount: glides instead of stepping
    const swell = 1 + TF.v * 0.35, breathe = 1 + (reduce ? 0 : 0.012 * Math.sin(t * 0.0013));
    const r = STEP * 0.44 * swell;
    tx.setTransform(tdpr, 0, 0, tdpr, 0, 0);
    tx.clearRect(0, 0, TW, TH);
    const f = TF.v, lv = f * 0.38 * (TL - 1), sc = r / T_R, h = T_HALF * sc;   // softest ~40%: dots stay readable
    // two clean layers: a faint blue/green misprint underneath, then the ink dots (no extra ghost copy)
    const off = 1.5 + f * 18;
    const layers = [[TSPR.blue, -off, off * 0.2, 0.22 * f + 0.22, 3], [TSPR.green, off, -off * 0.25, 0.22 * f + 0.22, 3], [TSPR.ink, 0, 0, 1, 0]];
    const lens = TP.lens;   // eased mouse influence, 0..1
    for (const [set, dx, dy, a, extra] of layers) {
      tx.globalAlpha = a;
      for (const [x, y] of DOTS) {
        const X = TW / 2 + (x - TW / 2) * breathe + dx, Y = TH / 2 + (y - TH / 2) * breathe + dy;
        // mouse: a soft patch of extra blur that follows the (eased) cursor
        let l = lv + extra;
        if (lens > 0.01) { const d2 = ((X - TP.sx) ** 2 + (Y - TP.sy) ** 2) / (TP.R * TP.R); if (d2 < 5) l += Math.exp(-d2) * lens * 9; }
        tx.drawImage(set[Math.min(TL - 1, Math.round(l))], X - h, Y - h, 2 * h, 2 * h);
      }
    }
    tx.globalAlpha = 1;
  }
  // pointer over the title (like the soundwave): position, and an "energy" that rises with speed and decays
  const TP = { on: false, x: 0, y: 0, sx: 0, sy: 0, lx: null, lt: 0, energy: 0, lens: 0, R: 140 };
  const TF = { v: 0 };
  if (tc && !reduce) {
    addEventListener("pointermove", e => {
      const r = tc.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, now = performance.now();
      TP.on = x > -100 && y > -100 && x < r.width + 100 && y < r.height + 100;
      if (TP.lx != null) TP.energy = Math.min(1, TP.energy + Math.hypot(x - TP.lx, y - TP.y) / Math.max(8, now - TP.lt) * 0.1);
      TP.x = x; TP.y = y; TP.lx = x; TP.lt = now;
    }, { passive: true });
    document.addEventListener("pointerleave", () => { TP.on = false; TP.lx = null; });
  }

  // title dot sprites: ink, blue and green, from sharp to very soft
  const T_R = 16, TL = 64, T_KMAX = 2.2, T_HALF = Math.ceil(16 * (1 + T_KMAX * 1.6)) + 2;
  let TSPR = { ink: [], blue: [], green: [] };
  function buildTitleSprites() {
    for (const [k, col] of [["ink", INK], ["blue", "#3557e6"], ["green", "#2fbf8a"]])
      TSPR[k] = Array.from({ length: TL }, (_, i) => softDot(col, T_R, T_KMAX * i / (TL - 1), 2 * T_HALF));
  }
  buildTitleSprites();
  if (tc) new IntersectionObserver(([e]) => { titleOn = e.isIntersecting; }).observe(tc);

  // ---------- 3. headings focus in ----------
  const heads = document.querySelectorAll(".band h2");
  if (!reduce) {
    const inIO = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) e.target.classList.add("in"); }), { rootMargin: "-12% 0px -12% 0px" });
    const outIO = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) e.target.classList.remove("in"); }), { threshold: 0 });
    heads.forEach(h => { h.classList.add("focus-in"); inIO.observe(h); outIO.observe(h); });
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
    const q = Math.round(trip * 10) / 10;
    if (Math.abs(q - tripShown) >= 0.1 || (q === 0 && tripShown !== 0)) { tripShown = q; heads.forEach(h => h.style.setProperty("--trip", q)); }
  }

  // ---------- 6. section panels on a rotating drum ----------
  // Each white section panel rides the surface of an invisible drum. While a panel covers the middle of the
  // screen it is flat (so it reads normally); as it comes up from below it tilts back hinged on its top edge,
  // and as it leaves over the top it tips back hinged on its bottom edge. Capped at a subtle angle.
  const ROLL_SEL = ".band > .wrap, .hero > .panel";
  function rollCards() {
    const mid = innerHeight / 2, MAX = innerWidth < 600 ? 22 : 35;
    const els = [...document.querySelectorAll(ROLL_SEL)];
    const m = els.map(el => {   // read phase
      const host = el.parentElement, ht = host.getBoundingClientRect().top;
      const top = ht + el.offsetTop - (el.offsetParent === host ? 0 : host.offsetTop), bottom = top + el.offsetHeight;
      return { el, host, ht, top, bottom };
    });
    for (const { el, host, ht, top, bottom } of m) {   // write phase
      let d = 0, origin = "50% 0%";
      if (top > mid) d = Math.min(1, (top - mid) / mid);                                         // still coming up
      else if (bottom < mid) { d = Math.max(-1, (bottom - mid) / mid); origin = "50% 100%"; }   // rolling away
      const tf = Math.abs(d) < 0.001 ? "" : `rotateX(${(-d * MAX).toFixed(2)}deg)`;
      if (el._tf === tf) continue;
      el._tf = tf;
      if (tf) {
        host.style.perspective = "1600px";
        host.style.perspectiveOrigin = `50% ${(mid - ht).toFixed(0)}px`;
        el.style.transformOrigin = origin;
      }
      el.style.transform = tf;
    }
  }


  // ---------- 7. intro heading drifts in and out of focus ----------
  // "you wanna go out?" pulses between sharp and blurred as you scroll past it (same idea as the dot title).
  const introH = document.getElementById("intro-heading");
  const IF = { v: 0, shown: -1 };
  function focusIntro(s, t) {
    if (!introH) return;
    const r = introH.getBoundingClientRect();
    if (r.bottom < -200 || r.top > innerHeight + 200) return;
    const ph = s / 150, w = k => 0.5 + 0.5 * Math.sin(k - Math.PI / 2);
    const fog = Math.min(1, 0.85 * w(ph + 0.7 * Math.sin(ph * 0.5) + 1.2) ** 1.3 + 0.15 * w(t * 0.0011) ** 2);
    IF.v += (fog - IF.v) * 0.1;
    const b = Math.round(IF.v * 9 * 10) / 10;
    if (b !== IF.shown) { IF.shown = b; introH.style.filter = b > 0.05 ? `blur(${b}px)` : "none"; }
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
  let t0 = null, tPrev = null, sm = scrollY;
  const frame = now => {
    if (t0 == null) t0 = tPrev = now;
    const s = scrollY, t = now - t0, dt = Math.min(64, now - tPrev); tPrev = now;
    // ease toward the real scroll position (time-based, so it's the same at any frame rate)
    sm += (s - sm) * (1 - Math.exp(-dt / 140));
    if (Math.abs(s - sm) < 0.05) sm = s;
    drawField(sm, t);
    TP.energy *= 0.95;
    // the cursor's blur patch eases in, out and along, so it never jumps
    TP.lens += ((TP.on ? 0.35 + TP.energy : 0) - TP.lens) * 0.08;
    TP.sx += (TP.x - TP.sx) * 0.18; TP.sy += (TP.y - TP.sy) * 0.18;
    if (titleOn) drawTitle(sm, t);
    updateTrip(s, t);
    shapeRail(t, s);
    rollCards();
    focusIntro(sm, t);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
