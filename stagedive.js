// Fixed banner at the bottom of the screen: a line-drawn guitarist plays, leaps off the stage and crowd-surfs.
// Progress 0..1 is how far down the whole page you have scrolled; the view follows the guitarist like a camera.
// Also: hand-drawn squiggles that draw in under section headings when they appear.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

  // ---------- stage dive ----------
  const wrap = document.getElementById("dive"), svg = document.getElementById("dive-svg");
  if (wrap && svg) {
    const el = (tag, attrs, parent = svg) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent.appendChild(n); return n; };
    const STAGE_X = 420, FLOOR = 430, STAGE_Y = 300;

    // static set: stage, amp stack, mic stand, barrier
    el("path", { class: "ln", d: `M-2400 ${STAGE_Y} H${STAGE_X} V${FLOOR} M-2400 ${STAGE_Y + 14} H${STAGE_X - 8}` });
    [-700, -260].forEach(ax => { el("rect", { class: "ln", x: ax, y: 150, width: 110, height: 150 }); el("circle", { class: "ln", cx: ax + 55, cy: 225, r: 26 }); }); // more amps off to the left
    el("path", { class: "ln thin", d: `M-2400 ${FLOOR} H3600` });
    el("rect", { class: "ln", x: 50, y: 150, width: 110, height: 150 });
    el("rect", { class: "ln", x: 50, y: 110, width: 110, height: 40 });
    const cones = [[105, 195], [105, 255]].map(([cx, cy]) => [el("circle", { class: "ln", cx, cy, r: 24 }), el("circle", { class: "ln thin", cx, cy, r: 8 })]);
    el("path", { class: "ln thin", d: `M330 ${STAGE_Y} L345 205 M330 ${STAGE_Y} L315 ${STAGE_Y - 2} M330 ${STAGE_Y} L345 ${STAGE_Y - 2} M345 205 L372 190` });
    el("path", { class: "ln", d: `M${STAGE_X + 20} ${FLOOR - 48} H3600`, "stroke-dasharray": "2 9" }); // pit barrier line, dotted

    // crowd: heads and two arms each
    const crowd = [];
    for (let x = 470; x <= 3600; x += 38) {
      const y = FLOOR - 70 - (x * 7 % 13), head = el("circle", { class: "ln", cx: x, cy: y, r: 11 });
      el("path", { class: "ln", d: `M${x} ${y + 11} V${FLOOR}` });
      const armL = el("path", { class: "ln" }), armR = el("path", { class: "ln" });
      crowd.push({ x, y, armL, armR, seed: x % 7 });
    }

    // the guitarist (joints computed every frame)
    const g = el("g", { class: "diver" });
    const P = {};
    ["torso", "armL1", "armL2", "armR1", "armR2", "legL1", "legL2", "legR1", "legR2"].forEach(k => P[k] = el("line", { class: "ln" }, g));
    P.head = el("circle", { class: "ln", r: 17 }, g);
    P.hair = el("path", { class: "ln thin" }, g);
    P.guitar = el("path", { class: "ln red" }, g);
    P.neck = el("line", { class: "ln red" }, g);
    const hint = el("text", { class: "hint", x: 500, y: 150 }); hint.textContent = "keep scrolling ↓";

    // keyframes: [progress, x, y(hip), rot (deg, 0 = upright, 90 = flat facing up-right), pose]
    // pose = [shoulderL, elbowL, shoulderR, elbowR, hipL, kneeL, hipR, kneeR] in degrees (0 = straight down)
    const K = [
      [0.00, 250, 217, 0,   [ 40, 70, -30, -60,  14, 0, -14, 0]],
      [0.22, 320, 217, 4,   [ 40, 70, -30, -60,  14, 0, -14, 0]],
      [0.32, 390, 238, 18,  [ 70, 40,  20, -40,  60, -90, 30, -80]], // crouch at the edge
      [0.46, 540, 185, 55,  [150, 10, 170, -10, 10, -20, -10, -30]], // airborne, arms up
      [0.62, 670, 262, 88,  [150, 0, 175, 0,  0, -10, -12, -20]],     // over the pit
      [0.80, 870, 268, 92,  [140, 10, 170, 0,  -6, -14, 8, -10]],     // surfing
      [1.00, 1500, 266, 90, [120, 30, 175, 0,  4, -20, -6, -10]],
    ];
    const D = Math.PI / 180;
    function poseAt(p) {
      let i = 0; while (i < K.length - 2 && p > K[i + 1][0]) i++;
      const a = K[i], b = K[i + 1], t = ease(clamp((p - a[0]) / (b[0] - a[0])));
      return { x: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), rot: lerp(a[3], b[3], t), j: a[4].map((v, k) => lerp(v, b[4][k], t)) };
    }
    const set = (ln, x1, y1, x2, y2) => { ln.setAttribute("x1", x1); ln.setAttribute("y1", y1); ln.setAttribute("x2", x2); ln.setAttribute("y2", y2); };

    function draw(p, s = 0) {
      const { x, y, rot, j } = poseAt(p);
      const strum = p < 0.3 ? Math.sin(s / 14) * 22 : 0; // strumming while playing; scrolling is the tempo
      const r = rot * D, up = [Math.sin(r), -Math.cos(r)];              // torso direction from hip to neck
      const nx = x + up[0] * 70, ny = y + up[1] * 70;                     // neck
      const hx = x + up[0] * 92, hy = y + up[1] * 92;                     // head centre
      set(P.torso, x, y, nx, ny);
      P.head.setAttribute("cx", hx); P.head.setAttribute("cy", hy);
      P.hair.setAttribute("d", `M${hx - 12} ${hy - 6} q-10 ${8 + strum / 6} -6 22 M${hx - 4} ${hy - 13} q-14 2 -16 18`);
      const limb = (ox, oy, a1, a2, l1, l2, A, B) => {
        const t1 = r + a1 * D, ex = ox + Math.sin(t1) * l1, ey = oy + Math.cos(t1) * l1;
        const t2 = t1 + a2 * D, wx = ex + Math.sin(t2) * l2, wy = ey + Math.cos(t2) * l2;
        set(A, ox, oy, ex, ey); set(B, ex, ey, wx, wy); return [wx, wy];
      };
      const sx = x + up[0] * 62, sy = y + up[1] * 62;                     // shoulders
      limb(sx, sy, j[0], j[1], 38, 34, P.armL1, P.armL2);
      limb(sx, sy, j[2] + strum, j[3], 38, 34, P.armR1, P.armR2);
      limb(x, y, j[4], j[5], 44, 40, P.legL1, P.legL2);
      limb(x, y, j[6], j[7], 44, 40, P.legR1, P.legR2);
      // guitar strapped across the torso: body below the chest, neck pointing up-left
      const bx = x + up[0] * 22 + Math.cos(r) * 14, by = y + up[1] * 22 + Math.sin(r) * 14;
      P.guitar.setAttribute("d", `M${bx - 20} ${by} q0 -20 18 -18 q10 -15 22 2 q12 15 -5 28 q-20 12 -35 -12z`);
      const na = r - 1.1;
      set(P.neck, bx - 6, by - 4, bx - 6 + Math.sin(na) * 78, by - 4 - Math.cos(na) * 78);

      // crowd arms: reach up as the diver approaches over the pit
      for (const c of crowd) {
        const near = p > 0.42 ? Math.exp(-(((c.x - x) / 150) ** 2)) : 0;
        const wave = Math.sin(s / 40 + c.seed) * 6;
        const lift = clamp(near * 1.2 + 0.15 + (c.seed % 3) * 0.05);
        const reach = lerp(14, 70, lift), spread = lerp(16, 6, lift);
        c.armL.setAttribute("d", `M${c.x} ${c.y + 18} l${-spread} ${-reach + wave}`);
        c.armR.setAttribute("d", `M${c.x} ${c.y + 18} l${spread} ${-reach - wave}`);
      }
      // speakers pulse while the song is playing
      const thump = p < 0.35 ? 1 + 0.12 * Math.abs(Math.sin(s / 25)) : 1;
      cones.forEach(([c]) => c.setAttribute("r", 24 * thump));
      hint.style.opacity = clamp(1 - p * 6);
      // camera: show the scene band y 80..440 at the banner's aspect ratio, following the guitarist
      const vh = 360, vw = vh * (svg.clientWidth || 1200) / (svg.clientHeight || 120);
      const vx = clamp(x - vw * 0.4, -2400, 3600 - vw);
      svg.setAttribute("viewBox", `${vx.toFixed(1)} 80 ${vw.toFixed(1)} ${vh}`);
      hint.setAttribute("x", Math.max(x + 160, vx + 20)); hint.setAttribute("y", 170);
    }

    let ticking = false;
    const progress = () => { const span = document.documentElement.scrollHeight - innerHeight; return span > 0 ? clamp(scrollY / span) : 0; };
    if (reduce) { draw(0.85); addEventListener("resize", () => draw(0.85)); }
    else {
      const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; draw(progress(), scrollY); }); } };
      addEventListener("scroll", onScroll, { passive: true }); addEventListener("resize", onScroll);
      draw(progress(), scrollY);
    }
  }

  // ---------- squiggles that draw in under section labels ----------
  const labels = document.querySelectorAll(".band .label");
  labels.forEach((lab, k) => {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("class", "squig"); s.setAttribute("viewBox", "0 0 240 16"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", k % 2 ? "M2 9 C30 1 40 15 70 8 S120 2 150 9 S210 14 238 6" : "M2 7 Q20 14 40 7 T80 7 T120 7 T160 7 T200 7 T238 7");
    s.appendChild(p); lab.appendChild(s);
    if (reduce) { s.classList.add("on"); return; }
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { s.classList.add("on"); o.disconnect(); } }, { threshold: 1 }).observe(lab);
  });
})();
