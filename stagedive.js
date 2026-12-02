// Fixed banner at the bottom of the screen: a line-drawn band plays on stage while fans
// climb up from the pit and stage-dive back into the crowd: one fan per third of the page.
// Scrolling is the timeline (and the tempo for strumming, drumming and the crowd's waving).
// Also: hand-drawn squiggles that draw in under section labels.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const D = Math.PI / 180;

  const wrap = document.getElementById("dive"), svg = document.getElementById("dive-svg");
  if (wrap && svg) {
    const el = (tag, attrs, parent = svg) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent.appendChild(n); return n; };
    const set = (ln, x1, y1, x2, y2) => { ln.setAttribute("x1", x1); ln.setAttribute("y1", y1); ln.setAttribute("x2", x2); ln.setAttribute("y2", y2); };
    const STAGE_X = 420, FLOOR = 430, STAGE_Y = 300;

    // ---- set: stage, amps, mic stand, pit barrier, floor
    el("path", { class: "ln", d: `M-2400 ${STAGE_Y} H${STAGE_X} V${FLOOR} M-2400 ${STAGE_Y + 14} H${STAGE_X - 8}` });
    el("path", { class: "ln thin", d: `M-2400 ${FLOOR} H3600` });
    const cones = [];
    for (const ax of [-760, -520, -330]) {
      el("rect", { class: "ln", x: ax, y: 150, width: 110, height: 150 }); el("rect", { class: "ln", x: ax, y: 110, width: 110, height: 40 });
      for (const cy of [195, 255]) { cones.push(el("circle", { class: "ln", cx: ax + 55, cy, r: 24 })); el("circle", { class: "ln thin", cx: ax + 55, cy, r: 8 }); }
    }
    el("path", { class: "ln thin", d: `M345 ${STAGE_Y} L355 210 M345 ${STAGE_Y} L330 ${STAGE_Y - 2} M345 ${STAGE_Y} L360 ${STAGE_Y - 2}` });
    el("path", { class: "ln", d: `M${STAGE_X + 20} ${FLOOR - 48} H3600`, "stroke-dasharray": "2 9" });

    // ---- drum kit (drummer sits behind it)
    const KX = 40;
    el("circle", { class: "ln", cx: KX + 40, cy: 262, r: 36 });
    el("circle", { class: "ln thin", cx: KX + 40, cy: 262, r: 12 });
    el("ellipse", { class: "ln", cx: KX + 92, cy: 238, rx: 22, ry: 7 });
    el("path", { class: "ln thin", d: `M${KX + 92} 245 V${STAGE_Y} M${KX - 22} 300 V214` });
    const cymbal = el("line", { class: "ln" }), hat = el("line", { class: "ln" });

    // ---- crowd
    const crowd = [];
    for (let x = 470; x <= 3600; x += 38) {
      const y = FLOOR - 70 - (x * 7 % 13);
      el("circle", { class: "ln", cx: x, cy: y, r: 11 }); el("path", { class: "ln", d: `M${x} ${y + 11} V${FLOOR}` });
      crowd.push({ x, y, armL: el("path", { class: "ln" }), armR: el("path", { class: "ln" }), seed: x % 7 });
    }

    // ---- a stick figure; pose = [shoulderL, elbowL, shoulderR, elbowR, hipL, kneeL, hipR, kneeR] (deg, 0 = straight down, + = toward the crowd)
    function figure(opts = {}) {
      const g = el("g", {}), P = {};
      ["torso", "armL1", "armL2", "armR1", "armR2", "legL1", "legL2", "legR1", "legR2"].forEach(k => P[k] = el("line", { class: "ln" }, g));
      P.head = el("circle", { class: "ln", r: 17 }, g);
      P.hair = el("path", { class: "ln thin" }, g);
      if (opts.instrument) { P.body = el("path", { class: "ln red" }, g); P.neck = el("line", { class: "ln red" }, g); }
      if (opts.mic) { P.mic = el("line", { class: "ln red" }, g); P.micHead = el("circle", { class: "ln red", r: 6 }, g); }
      const limb = (ox, oy, r, a1, a2, l1, l2, A, B) => {
        const t1 = r + a1 * D, ex = ox + Math.sin(t1) * l1, ey = oy + Math.cos(t1) * l1;
        const t2 = t1 + a2 * D, wx = ex + Math.sin(t2) * l2, wy = ey + Math.cos(t2) * l2;
        set(A, ox, oy, ex, ey); set(B, ex, ey, wx, wy); return [wx, wy, t2];
      };
      return (x, y, rotDeg, j, hairSwing = 0, hair = "long", show = true) => {
        g.style.display = show ? "" : "none";
        const r = rotDeg * D, up = [Math.sin(r), -Math.cos(r)];
        const nx = x + up[0] * 70, ny = y + up[1] * 70, hx = x + up[0] * 92, hy = y + up[1] * 92;
        set(P.torso, x, y, nx, ny);
        P.head.setAttribute("cx", hx); P.head.setAttribute("cy", hy);
        const ux = up[0], uy = up[1], tx = -uy, ty = ux; // head's "up" and "sideways" directions
        const at = (a, b) => `${(hx + ux * a + tx * b).toFixed(1)} ${(hy + uy * a + ty * b).toFixed(1)}`;
        P.hair.setAttribute("d",
          hair === "mohawk" ? `M${at(14, -10)} L${at(30, -6)} L${at(17, -2)} L${at(33, 2)} L${at(17, 6)} L${at(30, 10)} L${at(15, 12)}` :
          hair === "beanie" ? `M${at(8, -17)} Q${at(30, 0)} ${at(8, 17)} Z M${at(30, 0)} m0 0 l${(ux * 6).toFixed(1)} ${(uy * 6).toFixed(1)}` :
          hair === "none" ? "" :
          `M${hx - 14} ${hy - 6} q-10 ${8 + hairSwing} -6 22 M${hx - 5} ${hy - 15} q-14 2 -16 18`);
        const sx = x + up[0] * 62, sy = y + up[1] * 62;
        limb(sx, sy, r, j[0], j[1], 38, 34, P.armL1, P.armL2);
        const [hxR, hyR, tR] = limb(sx, sy, r, j[2], j[3], 38, 34, P.armR1, P.armR2);
        limb(x, y, r, j[4], j[5], 44, 40, P.legL1, P.legL2);
        limb(x, y, r, j[6], j[7], 44, 40, P.legR1, P.legR2);
        if (P.body) {
          const L = opts.instrument === "bass" ? 100 : 78;
          const bx = x + up[0] * 22 + Math.cos(r) * 14, by = y + up[1] * 22 + Math.sin(r) * 14;
          P.body.setAttribute("d", `M${bx - 20} ${by} q0 -20 18 -18 q10 -15 22 2 q12 15 -5 28 q-20 12 -35 -12z`);
          const na = r - 1.1; set(P.neck, bx - 6, by - 4, bx - 6 + Math.sin(na) * L, by - 4 - Math.cos(na) * L);
        }
        if (P.mic) {
          const mx = hxR + Math.sin(tR) * 16, my = hyR + Math.cos(tR) * 16;
          set(P.mic, hxR, hyR, mx, my); P.micHead.setAttribute("cx", mx); P.micHead.setAttribute("cy", my);
        }
      };
    }

    // ---- the band plays the whole time
    const BAND = [
      { name: "guitarist", fig: figure({ instrument: "guitar" }), x: -150, y: 217, rot: -3 },
      { name: "drummer",   fig: figure(),                         x: KX + 10, y: 250, rot: 4 },
      { name: "bassist",   fig: figure({ instrument: "bass" }),   x: 175, y: 217, rot: 3 },
      { name: "singer",    fig: figure({ mic: true }),            x: 290, y: 217, rot: -4 },
    ];
    function playPose(name, beat) {
      if (name === "singer") return [-130 + Math.sin(beat * 0.7) * 10, 20, 40, 120, 12, 0, -12, 0];
      if (name === "drummer") { const h = Math.sin(beat * 1.3); return [140 + h * 22, 60, 120 - h * 22, 60, 80, -80, 70, -80]; }
      const sp = name === "bassist" ? 0.5 : 1;
      return [40, 70, -30 + Math.sin(beat * sp) * (name === "bassist" ? 18 : 24), -60, 12, 0, -14, 0];
    }

    // ---- fans who climb up and dive, one per third of the page
    const FANS = [{ hair: "long" }, { hair: "mohawk" }, { hair: "beanie" }].map(f => ({ ...f, fig: figure() }));
    const N = FANS.length, SURF = 2400; // surf speed: scene units per full page of scrolling
    const P_CROWD = [-150, 20, 150, -20, 8, 0, -8, 0];            // in the pit, arms up
    const P_CLIMB = [-110, 30, -80, 40, -70, 110, 5, 0];           // hauling onto the stage, one knee up
    const P_CHEER = [-160, 10, 160, -10, 10, 0, -10, 0];           // on stage, arms up
    const P_CROUCH = [70, 40, 20, -40, 60, -90, 30, -80], P_AIR = [150, 10, 170, -10, 10, -20, -10, -30];
    const P_LAND = [150, 0, 175, 0, 0, -10, -12, -20], P_SURF = [120, 30, 175, 0, 4, -20, -6, -10];
    // keyframes within a fan's turn: [t, x, hipY, rot, pose]
    const FK = [
      [0.00, 478, 346, 0,   P_CROWD],
      [0.10, 470, 346, -6,  P_CROWD],
      [0.17, 440, 300, -35, P_CLIMB],  // climbing the stage front
      [0.24, 380, 217, 0,   P_CHEER],  // up on stage
      [0.30, 392, 217, 8,   P_CHEER],
      [0.35, 394, 238, 18,  P_CROUCH],
      [0.42, 540, 205, 55,  P_AIR],    // dive
      [0.50, 680, 262, 88,  P_LAND],   // caught
    ];
    const mix = (A, B, t) => A.map((v, k) => lerp(v, B[k], t));
    function fanState(i, p, beat) {
      const t = (p - i / N) * N;                 // < 0: not their turn yet; 0..1: their turn; > 1: still surfing
      if (t < 0) return null;
      if (t < FK[FK.length - 1][0]) {
        let k = 0; while (k < FK.length - 2 && t > FK[k + 1][0]) k++;
        const a = FK[k], b = FK[k + 1], u = ease(clamp((t - a[0]) / (b[0] - a[0])));
        return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), rot: lerp(a[3], b[3], u), j: mix(a[4], b[4], u), surfing: t > 0.42 };
      }
      const since = (t - FK[FK.length - 1][0]) / N;   // page units since being caught
      const x = 680 + since * SURF;
      if (x > 3500) return null;
      return { x, y: 264 + Math.sin(beat * 0.4 + i) * 3, rot: 88 + Math.sin(beat * 0.3 + i) * 4, j: mix(P_LAND, P_SURF, clamp(since * 30)), surfing: true };
    }

    const hint = el("text", { class: "hint", x: 560, y: 170 }); hint.textContent = "keep scrolling ↓";

    function draw(p, s = 0) {
      const beat = s / 14;
      for (const m of BAND) m.fig(m.x, m.y, m.rot, playPose(m.name, beat), Math.sin(beat + m.x) * 5);
      const hit = Math.sin(beat * 1.3 + Math.PI);
      set(cymbal, KX - 52, 212 + hit * 3, KX + 8, 206 - hit * 3); set(hat, KX - 40, 214, KX - 4, 214);
      const st = FANS.map((f, i) => fanState(i, p, beat));
      FANS.forEach((f, i) => { const q = st[i]; if (q) f.fig(q.x, q.y, q.rot, q.j, Math.sin(beat + i) * 5, f.hair, true); else f.fig(0, 0, 0, P_CROWD, 0, f.hair, false); });
      // crowd reaches up for anyone surfing over them
      const surfers = st.filter(q => q && q.surfing).map(q => q.x);
      for (const cr of crowd) {
        const near = surfers.reduce((mx, sx) => Math.max(mx, Math.exp(-(((cr.x - sx) / 150) ** 2))), 0);
        const wave = Math.sin(s / 40 + cr.seed) * 6, lift = clamp(near * 1.2 + 0.15 + (cr.seed % 3) * 0.05);
        const reach = lerp(14, 70, lift), spread = lerp(16, 6, lift);
        cr.armL.setAttribute("d", `M${cr.x} ${cr.y + 18} l${-spread} ${-reach + wave}`);
        cr.armR.setAttribute("d", `M${cr.x} ${cr.y + 18} l${spread} ${-reach - wave}`);
      }
      const thump = 1 + 0.12 * Math.abs(Math.sin(s / 25));
      cones.forEach(cn => cn.setAttribute("r", 24 * thump));
      hint.style.opacity = clamp(1 - p * 18);
      // camera: keep the band and stage front in shot until the current fan is caught, then follow them
      const cur = st[Math.min(N - 1, Math.floor(p * N))];
      const vh = 360, vw = vh * (svg.clientWidth || 1200) / (svg.clientHeight || 120);
      const focus = cur && cur.surfing ? cur.x : 330;
      const vx = clamp(focus - vw * 0.42, -2400, 3600 - vw);
      svg.setAttribute("viewBox", `${vx.toFixed(1)} 80 ${vw.toFixed(1)} ${vh}`);
      hint.setAttribute("x", Math.max(560, vx + 20));
    }

    let ticking = false;
    const progress = () => { const span = document.documentElement.scrollHeight - innerHeight; return span > 0 ? clamp(scrollY / span) : 0; };
    if (reduce) { const still = () => draw(0.95); still(); addEventListener("resize", still); }
    else {
      const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; draw(progress(), scrollY); }); } };
      addEventListener("scroll", onScroll, { passive: true }); addEventListener("resize", onScroll);
      draw(progress(), scrollY);
    }
  }

  document.querySelectorAll(".band .label").forEach((lab, k) => {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("class", "squig"); s.setAttribute("viewBox", "0 0 240 16"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", k % 2 ? "M2 9 C30 1 40 15 70 8 S120 2 150 9 S210 14 238 6" : "M2 7 Q20 14 40 7 T80 7 T120 7 T160 7 T200 7 T238 7");
    s.appendChild(p); lab.appendChild(s);
    if (reduce) { s.classList.add("on"); return; }
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { s.classList.add("on"); o.disconnect(); } }, { threshold: 1 }).observe(lab);
  });
})();
