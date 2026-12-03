// Bay Area Music Venues — scrolling faceted browser.
// One filter state drives every view: type cards, map, sidebar facets, results.
// Semantics: values within one facet are OR'd, facets are AND'd. Counts are
// "disjunctive" (each facet's counts ignore its own selection).
const $ = s => document.querySelector(s);
const state = { sel: {}, q: "", sort: "", page: 0, open: {}, cap: null }; // cap: [min, max] sell capacity, or null
let CFG, ITEMS, INDEX, VALS, MAP, MARKERS = [];

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const facetOf = field => CFG.facets.find(f => f.field === field) || {};
const parts = (f, v) => (!f.hierarchy || v === f.missingLabel) ? [v] : v.split(f.hierarchy);
const fmt = n => Number(n).toLocaleString();
const idx = (arr, v) => { const k = arr.indexOf(v); return k < 0 ? 1e9 : k; };

async function init() {
  CFG = await (await fetch("config.json", { cache: "no-cache" })).json();   // always pick up edits
  ITEMS = await (await fetch(CFG.data, { cache: "no-cache" })).json();
  VALS = ITEMS.map(it => {
    const o = {};
    for (const f of CFG.facets) {
      const v = it[f.field];
      let arr = Array.isArray(v) ? v : (v == null || v === "" ? [] : [v]);
      arr = arr.map(String).filter(Boolean);
      if (f.bins) arr = arr.map(x => binOf(f, +x)).filter(Boolean);
      if (!arr.length && f.missingLabel) arr = [f.missingLabel];
      const s = new Set();
      for (const a of arr) { const p = parts(f, a); p.forEach((_, k) => s.add(p.slice(0, k + 1).join(f.hierarchy))); }
      o[f.field] = s;
    }
    return o;
  });
  INDEX = new BM25(ITEMS, CFG.searchFields);
  renderStatic();
  renderPredictions();
  renderChats();
  readHash(); render();
  initMap();
  initCapSlider();
  window.addEventListener("hashchange", () => { readHash(); render(); });
  $("#search-form").onsubmit = e => { e.preventDefault(); state.q = $("#q").value.trim(); state.page = 0; go(); };
  $("#sort").onchange = e => { state.sort = e.target.value; go(); };
  $("#close").onclick = () => $("#detail").close();
  $("#detail").addEventListener("click", e => { if (e.target === $("#detail")) $("#detail").close(); });
}

function binOf(f, x) {
  if (Number.isNaN(x)) return null;
  const b = f.bins.find(b => (b.min === undefined || x >= b.min) && (b.max === undefined || x < b.max));
  return b ? b.label : null;
}

// ---------- URL state: every view is a shareable link ----------
function go() {
  const h = new URLSearchParams();
  if (Object.keys(state.sel).length) h.set("s", JSON.stringify(state.sel));
  if (state.q) h.set("q", state.q);
  if (state.sort) h.set("sort", state.sort);
  if (state.page) h.set("p", state.page);
  if (state.cap) h.set("c", state.cap.join("-"));
  history.replaceState(null, "", h.toString() ? "#" + h : location.pathname);
  render();
}
function readHash() {
  const raw = location.hash.slice(1);
  if (raw && !raw.includes("=")) return; // plain anchor like #browse
  const h = new URLSearchParams(raw);
  try { state.sel = JSON.parse(h.get("s") || "{}"); } catch { state.sel = {}; }
  state.q = h.get("q") || ""; state.sort = h.get("sort") || ""; state.page = +h.get("p") || 0;
  const c = (h.get("c") || "").split("-").map(Number);
  state.cap = c.length === 2 && c.every(x => x > 0) ? c : null;
  $("#q").value = state.q; $("#sort").value = state.sort;
}

// ---------- filtering ----------
function matches(i, except) {
  if (state.cap && except !== "cap") {
    const c = ITEMS[i].capacity; // unknown capacity is excluded while the slider is narrowed
    if (c == null || c < state.cap[0] || c > state.cap[1]) return false;
  }
  for (const [field, vals] of Object.entries(state.sel)) {
    if (field === except || !vals.length) continue;
    if (!vals.some(v => VALS[i][field].has(v))) return false;
  }
  return true;
}
function toggle(field, v) {
  let cur = state.sel[field] || [];
  const h = facetOf(field).hierarchy;
  if (!cur.includes(v) && h) cur = cur.filter(x => !v.startsWith(x + h) && !x.startsWith(v + h)); // drill-down
  state.sel[field] = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v];
  if (!state.sel[field].length) delete state.sel[field];
  state.page = 0;
}
const counts = (pool, field) => {
  const m = new Map();
  for (const i of pool) if (matches(i, field)) for (const v of VALS[i][field]) m.set(v, (m.get(v) || 0) + 1);
  return m;
};

function render() {
  const scores = state.q ? INDEX.search(state.q) : null;
  const base = ITEMS.map((_, i) => i).filter(i => !scores || scores.has(i));
  const hits = base.filter(i => matches(i));
  renderMapTypes(base); syncCapSlider(base);
  if (state.sort) {
    const sf = CFG.sortFields.find(s => s.field + (s.desc ? ":desc" : "") === state.sort) || {};
    const f = sf.field, dir = sf.desc ? -1 : 1;
    hits.sort((a, b) => { const x = ITEMS[a][f], y = ITEMS[b][f];
      if (x == null) return y == null ? 0 : 1; if (y == null) return -1;
      return dir * (typeof x === "number" ? x - y : String(x).localeCompare(String(y))); });
  } else if (scores) hits.sort((a, b) => scores.get(b) - scores.get(a));
  renderTypes(base); renderMap(base); renderFacets(base); syncCapSlider(base); renderResults(hits, scores); renderDock(hits.length);
}

// ---------- hero ----------
// ---------- 03: essay cards (the author's own words from earlier homework) ----------
// HW3 confusion matrix (row-normalized), viridis-style colours recoloured to the site
function confusionFigure() {
  const M = CFG.essay.confusion_matrix, L = M.labels;
      const HC = [].concat(M.highlight_cols || M.highlight_col || []).map(l => L.indexOf(l)).filter(c => c >= 0), last = M.rows.length - 1;
      // viridis-style ramp, recoloured to the site: dark blue -> blue -> teal -> site green -> yellow
      const RAMP = [[0, [28, 43, 107]], [0.3, [53, 87, 230]], [0.55, [42, 150, 160]], [0.78, [47, 191, 138]], [1, [253, 231, 37]]];
      const cmColor = v => { let k = 0; while (k < RAMP.length - 2 && v > RAMP[k + 1][0]) k++;
        const [a0, c0] = RAMP[k], [a1, c1] = RAMP[k + 1], u = Math.min(1, Math.max(0, (v - a0) / (a1 - a0)));
        return `rgb(${c0.map((x, j) => Math.round(x + (c1[j] - x) * u)).join(",")})`; };
      const cell = (v, r, c) => `<td class="${HC.includes(c) ? `col col-${c}` + (r === 0 ? " top" : "") + (r === last ? " bot" : "") : ""}" style="background:${cmColor(v)};color:${v >= 0.6 ? "#1c2b6b" : "#f3e468"}" title="${esc(L[r])} → ${esc(L[c])}: ${v.toFixed(2)}">${v ? v.toFixed(2) : "·"}</td>`;
      return `<div class="fig cm"><div class="cm-scroll"><div class="cm-box"><table>
        <thead><tr><th class="ax">true ↓ / predicted →</th>${L.map((l, c) => `<th scope="col"${HC.includes(c) ? ' class="col-h"' : ""}><span>${esc(l)}</span></th>`).join("")}</tr></thead>
        <tbody>${M.rows.map((row, r) => `<tr><th scope="row">${esc(L[r])}</th>${row.map((v, c) => cell(v, r, c)).join("")}</tr>`).join("")}</tbody>
      </table>${HC.map(c => `<i class="cm-glow" data-c="${c}" aria-hidden="true"></i>`).join("")}</div></div><small>${esc(M.caption)}</small></div>`;
}

// yellow glow around the highlighted matrix column (table cells can't carry a box-shadow, so it's an overlay)
function glowCol() {
  document.querySelectorAll(".cm-box").forEach(box => {
    box.querySelectorAll(".cm-glow").forEach(g => {
      const cells = box.querySelectorAll(`td.col-${g.dataset.c}`);
      if (!cells.length) return;
      const a = cells[0], z = cells[cells.length - 1];
      Object.assign(g.style, { left: a.offsetLeft + "px", top: a.offsetTop + "px", width: a.offsetWidth + "px", height: z.offsetTop + z.offsetHeight - a.offsetTop + "px" });
    });
  });
}
function watchGlow() {
  glowCol(); document.fonts && document.fonts.ready.then(glowCol);
  if (window.ResizeObserver) document.querySelectorAll(".cm-box table").forEach(t => { if (!t._glow) { t._glow = 1; new ResizeObserver(glowCol).observe(t); } });
}

function renderEssay() {
  const E = CFG.essay; if (!E || !$("#essay")) return;   // notes section removed from the page; config kept for the matrix
  $("#essay-kicker").textContent = E.kicker || ""; $("#essay-heading").innerHTML = `<span>${esc(E.heading || "")}</span>`;
  const T = CFG.typeCards, resid = T.residual[0];
  const HF = T.handField || T.field;   // the essay compares hand labels only
  const nOther = ITEMS.filter((_, i) => VALS[i][HF].has(resid)).length;
  const pct = (a, b) => Math.round(100 * a / b) + "%";
  const stat = {
    other: () => `<div class="fig two"><div><b>${pct(E.other_sample.n, E.other_sample.total)}</b><span>HW3 sample: ${E.other_sample.n} of ${E.other_sample.total}</span></div>
      <div class="hot"><b>${pct(nOther, ITEMS.length)}</b><span>full collection now: ${nOther} of ${ITEMS.length}</span></div></div>`,
    confusion: () => confusionFigure(),
    p10: () => { const P = E.p10, ks = Object.keys(P), mean = ks.reduce((s, k) => s + P[k], 0) / ks.length;
      return `<div class="fig p10">${ks.map(k => `<div class="row${P[k] === 0 ? " zero" : ""}"><span>${esc(k)}</span><i style="--w:${100 * P[k]}%"></i><b>${P[k].toFixed(1)}</b></div>`).join("")}
      <small>precision@10 per query · mean ${mean.toFixed(2)} (HW4)</small></div>`; },
  };
  $("#essay-cards").innerHTML = E.cards.map((c, k) => `<article class="qcard${c.stat || c.wide ? " wide" : ""}">
      <p class="src">${esc(c.source)}</p>
      <blockquote>${esc(c.quote)}</blockquote>
      ${c.stat && stat[c.stat] ? stat[c.stat]() : ""}
      ${c.action ? `<button type="button" class="qgo" data-k="${k}">${esc(c.action.label)} →</button>` : ""}
    </article>`).join("");
  watchGlow();
  $("#essay-cards").querySelectorAll(".qgo").forEach(b => b.onclick = () => {
    const A = E.cards[+b.dataset.k].action;
    if (A.venue) { const i = ITEMS.findIndex(d => d.venue === A.venue); if (i >= 0) showDetail(i); return; }
    state.sel = A.sel ? JSON.parse(JSON.stringify(A.sel)) : {}; state.q = A.q || ""; state.cap = null; state.page = 0;
    $("#q").value = state.q; go(); $("#browse").scrollIntoView({ behavior: "smooth" });
  });
}

function renderStatic() {
  renderEssay();
  const S = CFG.site;
  document.title = S.title;
  $("#kicker").textContent = S.kicker || "";
  // the visible title is drawn in dots by dots.js; the h1 keeps the real text for screen readers and search
  $("#title").textContent = S.title;
  $("#title").dataset.lines = JSON.stringify(S.titleLines || S.title.split(" "));
  document.dispatchEvent(new Event("title-ready"));
  $("#intro-heading").textContent = S.introHeading || "";
  $("#intro").textContent = S.intro || "";
  $("#footer").innerHTML = S.footerHtml || "";
  $("#types-heading").textContent = CFG.typeCards.heading || "";
  $("#types-note").textContent = CFG.typeCards.note || "";
  $("#map-heading").textContent = CFG.map.heading || "";
  $("#map-note").textContent = CFG.map.note || "";
  $("#sort").innerHTML = `<option value="">${state.q ? "relevance" : "default"}</option>` +
    CFG.sortFields.map(s => `<option value="${esc(s.field + (s.desc ? ":desc" : ""))}">${esc(s.label)}</option>`).join("");

  // stats: all computed from the data
  const n = ITEMS.length, caps = ITEMS.map(d => d.capacity).filter(x => x > 0).sort((a, b) => a - b);
  const share = (field, v) => Math.round(100 * ITEMS.filter((_, i) => VALS[i][field].has(v)).length / n);
  const cities = new Set(ITEMS.map(d => d.city).filter(Boolean)).size;
  const resid = CFG.typeCards.residual[0];
  const stats = [
    [fmt(n), "venues catalogued"],
    [cities, "cities"],
    [share("place", "San Francisco") + "%", "in San Francisco"],
    [fmt(caps[Math.floor(caps.length / 2)]), "median sell capacity"],
    [Math.round(100 * ITEMS.filter(d => /^Closed/.test(d.status || "")).length / n) + "%", "now closed"],
  ];
  $("#stats").dataset.n = stats.length;   /* column count comes from CSS by data-n */
  $("#stats").innerHTML = stats.map(([b, s, hot]) => `<div class="stat${hot ? " hot" : ""}"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
}

// ---------- 01: type cards ----------
function renderTypes(base) {
  const T = CFG.typeCards, f = facetOf(T.field), c = counts(base, T.field);
  const sel = state.sel[T.field] || [];
  const all = new Set(); VALS.forEach(o => o[T.field].forEach(v => all.add(v)));
  const total = [...c.values()].reduce((a, b) => a + b, 0) || 1;
  const max = Math.max(1, ...[...all].filter(v => !T.residual.includes(v)).map(v => c.get(v) || 0));
  // how many of each type's venues got their type from the classifier rather than by hand
  const mc = new Map(); base.forEach(i => { if (ITEMS[i].machine_labeled && matches(i, T.field)) VALS[i][T.field].forEach(v => mc.set(v, (mc.get(v) || 0) + 1)); });
  const machNote = v => mc.get(v) ? `<span class="mach">incl. ${mc.get(v)} machine labeled</span>` : "";
  const card = (v, resid) => {
    const n = c.get(v) || 0, m = mc.get(v) || 0, on = sel.includes(v), q = (T.questions || {})[v];
    const cls = (resid ? "resid" : "tcard") + (on ? " on" : "") + (!resid && sel.length && !on ? " dim" : "");
    return resid
      ? `<button class="${cls}" data-v="${esc(v)}" aria-pressed="${on}"><span class="name">${esc(v)}</span><span class="n">${n} venues · ${Math.round(100 * n / total)}%</span>${machNote(v)}${q ? `<span class="q">${esc(q)}</span>` : ""}</button>`
      : `<button class="${cls}" data-v="${esc(v)}" aria-pressed="${on}">${q ? `<span class="q">${esc(q)}</span>` : ""}<span class="name">${esc(v)}</span>
         <span class="n">${n}<small>venues</small></span>${machNote(v)}<span class="bar"><i style="width:${100 * (n - m) / max}%"></i><i class="m" style="width:${100 * m / max}%"></i></span></button>`;
  };
  const main = [...all].filter(v => !T.residual.includes(v)).sort((a, b) => (c.get(b) || 0) - (c.get(a) || 0) || a.localeCompare(b));
  $("#types").innerHTML = main.map(v => card(v, false)).join("");
  $("#residual").innerHTML = T.residual.filter(v => all.has(v)).map(v => card(v, true)).join("") +
    `<p class="totals">${fmt(total)} venues · ${main.length} types · ${(k => `${k} residual bucket${k === 1 ? "" : "s"}`)(T.residual.filter(v => all.has(v)).length)}</p>`;
  document.querySelectorAll("#types button, #residual button").forEach(b => b.onclick = () => { toggle(T.field, b.dataset.v); go(); });
}

// ---------- 02: map ----------
// Light map in both themes. Three layers, bottom to top:
//   1. a bundled vector basemap (county outlines + city labels) so the map reads even when
//      tile servers are unreachable (offline demo, sandboxed previews);
//   2. CARTO raster tiles, which cover the vector layer whenever they load;
//   3. venue dots, clustered when they overlap.
const MAPC = { red: "#e4202a", ink: "#111", paper: "#fff" };
let LAND = null;
let CLUSTER, HEAT, SHOW_CLOSED = true;   // map key toggle: show closed venues (greyed out) or hide them
// washed-out version of a colour: 70% of the way to light grey
const greyed = hex => { const n = parseInt(hex.slice(1), 16), g = 0xc4, k = 0.7;
  return "#" + [16, 8, 0].map(sh => Math.round(((n >> sh) & 255) * (1 - k) + g * k).toString(16).padStart(2, "0")).join(""); };
const OPEN_REGIONS = new Set();   // map sidebar: which place regions are expanded
let CITY_OPEN = false;            // map sidebar: whole City list folded away by default
const typeColor = v => (CFG.map.typeColors || {})[v] || "#8c8c8c";
const MAP_TYPE = () => CFG.map.typeField || CFG.typeCards.field;   // hand label, else the machine label
const itemType = i => [...VALS[i][MAP_TYPE()]][0];
async function initMap() {
  if (typeof L === "undefined") { $("#map").innerHTML = `<p class="empty">Map library failed to load.</p>`; return; }
  const M = CFG.map;
  MAP = L.map("map", { scrollWheelZoom: false, zoomControl: true }).setView(M.center, M.zoom);
  MAP.createPane("base").style.zIndex = 150;
  try {
    const geo = await (await fetch(M.basemap)).json();
    LAND = geo;   // county shapes (shoreline-clipped) also mask the heatmap to land
    L.geoJSON(geo, { pane: "base", interactive: false,
      style: { color: "#9a9890", weight: 1, fillColor: "#f4f2ec", fillOpacity: 1 } }).addTo(MAP);
    for (const [city, ll] of Object.entries(M.cityCoords))
      L.marker(ll, { pane: "base", interactive: false,
        icon: L.divIcon({ className: "city-label", html: esc(city), iconSize: null }) }).addTo(MAP);
  } catch (e) { /* tiles alone are fine */ }
  // OpenStreetMap's own tiles: free, no API key (CARTO's now asks for one); greyed out by CSS
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · county outlines: US Census',
  }).addTo(MAP);
  MAP.on("click", () => MAP.scrollWheelZoom.enable()); // opt in, so scrolling the page never gets trapped
  MAP.on("mouseout", () => MAP.scrollWheelZoom.disable());
  const hint = L.control({ position: "topright" });
  hint.onAdd = () => { const d = L.DomUtil.create("div", "map-hint");
    const T = { ...CFG.typeCards, field: MAP_TYPE() }, all = new Set(); VALS.forEach(o => o[T.field].forEach(v => all.add(v)));
    const n = v => VALS.filter(o => o[T.field].has(v)).length;
    const vals = [...all].sort((x, y) => (T.residual.includes(x) - T.residual.includes(y)) || n(y) - n(x));
    d.innerHTML = `<ul class="map-key">${vals.map(v => `<li><span class="k dot" style="background:${typeColor(v)}"></span>${esc(v)}</li>`).join("")}</ul>
      <label class="heat-toggle"><input type="checkbox" id="heat-on" checked> <span class="k heat"></span> venue density heatmap</label>
      <label class="heat-toggle closed-toggle"><input type="checkbox" id="closed-on" checked> <span class="k dot closed-k"></span> closed venues (greyed out)</label>
      <p class="map-key-foot"><span class="k ring mach"></span> blue ring = machine labeled<br><span class="k ring"></span> dashed = city only (no address)</p>`;
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    return d; };
  hint.addTo(MAP);
  CLUSTER = L.markerClusterGroup ? L.markerClusterGroup({
    maxClusterRadius: 30, showCoverageOnHover: false, spiderfyOnMaxZoom: true,
    iconCreateFunction: c => { const n = c.getChildCount(), s = n < 10 ? 30 : n < 50 ? 38 : 46;
      return L.divIcon({ className: "vcluster", html: `<span>${n}</span>`, iconSize: [s, s] }); },
  }) : L.layerGroup();
  CLUSTER.addTo(MAP);
  // density heatmap of the venues currently shown, under the dots; same dark blue -> green -> yellow ramp as the confusion matrix
  if (L.heatLayer) {
    MAP.createPane("heat").style.zIndex = 350;
    HEAT = L.heatLayer([], { radius: 76, blur: 60, maxZoom: 12, max: 3.2, minOpacity: 0.18,
      gradient: { 0.2: "#1c2b6b", 0.45: "#3557e6", 0.65: "#2a96a0", 0.82: "#2fbf8a", 1: "#fde725" } });
    // keep the glow on land: after each redraw, erase everything outside the county shapes
    const redraw = HEAT._redraw;
    HEAT._redraw = function () {
      redraw.call(this);
      if (!LAND || !this._canvas) return;
      const ctx = this._canvas.getContext("2d"), path = new Path2D();
      const ring = r => r.forEach(([lon, lat], k) => { const p = MAP.latLngToContainerPoint([lat, lon]); k ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y); });
      for (const f of LAND.features) { const g = f.geometry;
        (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).forEach(poly => poly.forEach(ring)); }
      ctx.save(); ctx.globalCompositeOperation = "destination-in"; ctx.fill(path, "evenodd"); ctx.restore();
    };
    // the plugin always attaches its canvas to the overlay pane; we move it to our own pane (under the dots),
    // so it has to go back there before the plugin can detach it
    const showHeat = on => {
      if (on && !MAP.hasLayer(HEAT)) { HEAT.addTo(MAP); MAP.getPane("heat").appendChild(HEAT._canvas); }
      else if (!on && MAP.hasLayer(HEAT)) { MAP.getPanes().overlayPane.appendChild(HEAT._canvas); MAP.removeLayer(HEAT); }
    };
    showHeat(true);
    const cb = document.getElementById("heat-on"); if (cb) cb.onchange = () => showHeat(cb.checked);
  }
  { const cc = document.getElementById("closed-on"); if (cc) cc.onchange = () => { SHOW_CLOSED = cc.checked; render(); };
  }
  ITEMS.forEach((it, i) => {
    let ll = it.lat != null ? [it.lat, it.lon] : (M.cityCoords[it.city] || null);
    if (!ll) return;
    const approx = it.lat == null;
    if (approx) { // spread city-only venues around the centre so they don't stack exactly
      const a = i * 2.399963, r = 0.004 + 0.0012 * Math.sqrt(i % 40);
      ll = [ll[0] + r * Math.sin(a), ll[1] + r * 1.25 * Math.cos(a)];
    }
    const type = itemType(i), mach = !!it.machine_labeled, closed = /^Closed/.test(it.status || "");
    // closed venues keep their type colour but washed out toward grey, with a grey outline
    const m = L.circleMarker(ll, { radius: mach ? 8 : 7, weight: mach ? 3 : 2,
      color: closed ? "#9a9a9a" : mach ? (M.machineBorder || "#3557e6") : MAPC.ink,
      fillOpacity: closed ? 0.7 : approx ? 0.55 : 1, fillColor: closed ? greyed(typeColor(type)) : typeColor(type), dashArray: approx ? "3 2" : null });
    m.bindTooltip(`${esc(it.venue)} · ${esc(type)}${mach ? " (machine labeled)" : ""}${closed ? " · closed" : ""}${approx ? " · city only" : ""}`, { className: "vtip", direction: "top", offset: [0, -6] });
    m.on("click", () => showDetail(i));
    MARKERS[i] = { m, approx, closed };
  });
  MAP.fitBounds(M.bounds); // opening view; a lone outlier (Petaluma) shouldn't zoom everything out
  render();
}
function renderMap(base) {
  if (CLUSTER) {
    const hitSet = new Set(base.filter(i => matches(i)));
    CLUSTER.clearLayers();
    const show = MARKERS.filter((mk, i) => mk && hitSet.has(i) && (SHOW_CLOSED || !mk.closed)).map(mk => mk.m);
    CLUSTER.addLayers ? CLUSTER.addLayers(show) : show.forEach(m => CLUSTER.addLayer(m));
    if (HEAT) HEAT.setLatLngs(show.map(m => m.getLatLng()));   // heat follows the active filters
  }
  // city list (region > city), counts ignore the location filter
  const f = facetOf("place"), c = counts(base, "place"), sel = state.sel.place || [];
  const all = new Set(); VALS.forEach(o => o.place.forEach(v => all.add(v)));
  const tops = [...all].filter(v => parts(f, v).length === 1).sort((a, b) => (c.get(b) || 0) - (c.get(a) || 0));
  const btn = (v, label) => `<li><button class="${sel.includes(v) ? "on" : ""} ${c.get(v) ? "" : "zero"}" data-v="${esc(v)}"><span>${esc(label)}</span><span>${c.get(v) || 0}</span></button></li>`;
  // the whole list sits under one "City" heading, folded until opened (or while a place is selected)
  const listOpen = CITY_OPEN || sel.length > 0, ct = $("#city-toggle");
  $("#city-list").hidden = !listOpen;
  if (ct) { ct.setAttribute("aria-expanded", listOpen); ct.classList.toggle("open", listOpen); ct.querySelector("i").textContent = listOpen ? "▾" : "▸";
    $("#city-sel").textContent = sel.length ? `${sel.length} selected` : "";
    ct.onclick = () => { CITY_OPEN = !listOpen; renderMap(base); }; }
  // regions are collapsed until clicked open (or until one of their cities is selected)
  $("#city-list").innerHTML = tops.map(t => {
    const kids = [...all].filter(v => v.startsWith(t + "/"));
    if (!kids.length) return `<li class="region solo"><button class="${sel.includes(t) ? "on" : ""} ${c.get(t) ? "" : "zero"}" data-v="${esc(t)}"><span>${esc(t)}</span><span>${c.get(t) || 0}</span></button></li>`; // single-city region: its own heading
    const open = OPEN_REGIONS.has(t) || sel.some(v => v === t || v.startsWith(t + "/"));
    const head = `<li class="region"><button type="button" class="reg-toggle${open ? " open" : ""}" data-r="${esc(t)}" aria-expanded="${open}">
      <span><i aria-hidden="true">${open ? "▾" : "▸"}</i> ${esc(t)}</span><span>${c.get(t) || 0}</span></button></li>`;
    return head + (open ? btn(t, "all " + t) + kids.sort((a, b) => (c.get(b) || 0) - (c.get(a) || 0)).map(k => btn(k, parts(f, k).pop())).join("") : "");
  }).join("");
  document.querySelectorAll("#city-list button[data-v]").forEach(b => b.onclick = () => { toggle("place", b.dataset.v); go(); fitToHits(); });
  document.querySelectorAll("#city-list .reg-toggle").forEach(b => b.onclick = () => {
    const r = b.dataset.r; OPEN_REGIONS.has(r) ? OPEN_REGIONS.delete(r) : OPEN_REGIONS.add(r); renderMap(base);
  });
}
function fitToHits() {
  if (!MAP) return;
  const pts = MARKERS.map((mk, i) => mk && matches(i) ? mk.m.getLatLng() : null).filter(Boolean);
  if (!pts.length) return;
  if (pts.length) MAP.flyToBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 14, duration: 0.6 });
}

// ---------- 03: sidebar facets ----------
function renderFacets(base) {
  // rebuild every filter except the capacity slider, which must stay in the page so a drag isn't interrupted
  const box = $("#facets"), keep = BCAP_NODE && BCAP_NODE.parentNode === box ? BCAP_NODE : null;
  [...box.children].forEach(ch => { if (ch !== keep) ch.remove(); });
  let afterSlider = false;
  const place = node => { if (keep && !afterSlider) box.insertBefore(node, keep); else box.appendChild(node); };
  for (const f of CFG.facets) {
    if (f.sidebar === false) continue;
    if (f.slider) { if (BCAP_NODE && !keep) box.appendChild(BCAP_NODE); afterSlider = true; continue; }
    const c = counts(base, f.field), selected = state.sel[f.field] || [];
    const all = new Set(); VALS.forEach(o => o[f.field].forEach(v => all.add(v)));
    const collapsed = state.open[f.field] === undefined ? !!f.collapsed : !state.open[f.field];
    const div = document.createElement("div");
    div.className = "facet" + (collapsed ? " collapsed" : "");
    div.innerHTML = `<h3 role="button" tabindex="0" aria-expanded="${!collapsed}">${esc(f.label)} <small>${selected.length ? selected.length + " on" : ""} ${collapsed ? "+" : "–"}</small></h3>` +
      (f.description ? `<p class="desc">${esc(f.description)}</p>` : "");
    const h3 = div.querySelector("h3");
    h3.onclick = () => { state.open[f.field] = collapsed; render(); };
    h3.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); h3.onclick(); } };
    const order = vals => {
      if (Array.isArray(f.order)) return vals.sort((a, b) => idx(f.order, a) - idx(f.order, b));
      if (f.bins) { const L = f.bins.map(x => x.label); return vals.sort((a, b) => idx(L, a) - idx(L, b)); }
      return vals.sort((a, b) => (c.get(b) || 0) - (c.get(a) || 0) || a.localeCompare(b));
    };
    const sink = vals => f.missingLabel && vals.includes(f.missingLabel) ? [...vals.filter(v => v !== f.missingLabel), f.missingLabel] : vals;
    const build = (parent, depth) => {
      const ul = document.createElement("ul");
      const kids = [...all].filter(v => { const p = parts(f, v); return p.length === depth + 1 && (depth === 0 || p.slice(0, depth).join(f.hierarchy) === parent); });
      const list = sink(order(kids)), limit = f.limit || 12, showAll = state.open[f.field + ":all"];
      list.forEach((v, k) => {
        const n = c.get(v) || 0, li = document.createElement("li");
        if (!n) li.className = "zero";
        if (!showAll && depth === 0 && k >= limit && !selected.includes(v)) li.hidden = true;
        li.innerHTML = `<label><input type="checkbox" ${selected.includes(v) ? "checked" : ""}> ${esc(parts(f, v).pop())} <span class="n">${n}</span></label>`;
        li.querySelector("input").onchange = () => { toggle(f.field, v); go(); };
        if (f.hierarchy && selected.some(s => s === v || s.startsWith(v + f.hierarchy))) li.appendChild(build(v, depth + 1));
        ul.appendChild(li);
      });
      if (depth === 0 && list.length > limit) {
        const b = document.createElement("button"); b.className = "more";
        b.textContent = showAll ? "show fewer" : `show all ${list.length}`;
        b.onclick = () => { state.open[f.field + ":all"] = !showAll; render(); };
        ul.appendChild(b);
      }
      return ul;
    };
    div.appendChild(build("", 0));
    place(div);
  }
}

// ---------- results ----------
function highlight(text) {
  const s = esc(text);
  if (!state.q) return s;
  const terms = tokenize(state.q).map(t => t.replace(/[^a-z0-9]/g, "")).filter(Boolean);
  return terms.length ? s.replace(new RegExp(`\\b(${terms.join("|")})\\b`, "gi"), "<mark>$&</mark>") : s;
}
function snippetFor(it) {
  const t = String(it.text || ""); if (!t || !state.q) return "";
  const terms = tokenize(state.q); const m = t.toLowerCase().search(new RegExp(`\\b(${terms.join("|")})\\b`));
  if (m < 0) return "";
  const st = Math.max(0, m - 60); return (st ? "…" : "") + t.slice(st, st + 170) + "…";
}
const maxCap = () => Math.max(...ITEMS.map(d => d.capacity || 0));
function renderResults(hits, scores) {
  const per = CFG.pageSize || 24, pages = Math.ceil(hits.length / per);
  state.page = Math.min(state.page, Math.max(0, pages - 1));
  $("#count").textContent = `${hits.length} of ${ITEMS.length} venues`;
  const T = CFG.typeCards, lmax = Math.log10(maxCap());
  $("#results").innerHTML = hits.slice(state.page * per, (state.page + 1) * per).map(i => {
    const it = ITEMS[i], type = [...VALS[i][T.field]][0] || "";
    const capW = it.capacity ? Math.max(3, 100 * Math.log10(it.capacity) / lmax) : 0;
    const sn = snippetFor(it);
    const status = /^Closed/.test(it.status || "") ? " · closed" : it.status === "Closing or at risk" ? " · at risk" : "";
    return `<li><button class="vcard" data-i="${i}">
      <span class="stamp${T.residual.includes(type) ? " resid" : ""}${it.machine_labeled ? " mach" : ""}">${esc(type)}${it.machine_labeled ? " · machine" : ""}${esc(status)}</span>
      <h4>${highlight(it.venue)}</h4>
      ${sn ? `<p>${highlight(sn)}</p>` : ""}
      <span class="meta"><span>${esc(it.city || "")}</span><span>${it.capacity ? "cap " + fmt(it.capacity) : "cap ?"}</span></span>
      <span class="cap" title="sell capacity (log scale)"><i style="width:${capW}%"></i></span>
      ${scores ? `<span class="score">bm25 ${scores.get(i).toFixed(2)}</span>` : ""}
    </button></li>`;
  }).join("") || `<li class="empty">No venues match. Remove a filter.</li>`;
  $("#results").querySelectorAll(".vcard").forEach(b => b.onclick = () => showDetail(+b.dataset.i));
  $("#pager").innerHTML = pages > 1 ? `<button ${state.page ? "" : "disabled"} id="prev">← prev</button><span>${state.page + 1} / ${pages}</span><button ${state.page < pages - 1 ? "" : "disabled"} id="next">next →</button>` : "";
  if (pages > 1) {
    const jump = () => $("#browse .toolbar").scrollIntoView({ behavior: "smooth" });
    $("#prev").onclick = () => { state.page--; go(); jump(); };
    $("#next").onclick = () => { state.page++; go(); jump(); };
  }
}

// ---------- sticky dock: current filters, from anywhere on the page ----------
function renderDock(n) {
  const chips = [];
  if (state.q) chips.push(`<button class="chip" data-q>“${esc(state.q)}” ×</button>`);
  for (const f of CFG.facets) for (const v of state.sel[f.field] || [])
    chips.push(`<button class="chip" data-f="${esc(f.field)}" data-v="${esc(v)}">${esc(parts(f, v).pop())} ×</button>`);
  if (state.cap) chips.push(`<button class="chip" data-cap>cap ${fmt(state.cap[0])}–${fmt(state.cap[1])} ×</button>`);
  if (chips.length > 1) chips.push(`<button class="chip" data-all>clear</button>`);
  $("#dock").hidden = !chips.length;
  $("#crumbs").innerHTML = chips.join("");
  $("#dock-go").textContent = `${n} venues ↓`;
  $("#crumbs").querySelectorAll("button").forEach(b => b.onclick = () => {
    if ("q" in b.dataset) { state.q = ""; $("#q").value = ""; }
    else if ("cap" in b.dataset) state.cap = null;
    else if ("all" in b.dataset) { state.sel = {}; state.q = ""; state.cap = null; $("#q").value = ""; }
    else toggle(b.dataset.f, b.dataset.v);
    state.page = 0; go();
  });
}

// ---------- detail ----------
// ---------- text-message interludes between sections ----------
// config.chats: [{ before: "<section id>", messages: [{ from: "me" | "them", text }] }]
// Each one plays once when it scrolls into view: my bubble pops in, "Delivered" appears,
// then the other person's typing dots show for a moment before their reply lands.
function renderChats() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  (CFG.chats || []).forEach((chat, n) => {
    const before = document.getElementById(chat.before); if (!before) return;
    const box = document.createElement("div");
    box.className = "chat"; box.setAttribute("role", "group"); box.setAttribute("aria-label", "Text conversation");
    box.innerHTML = `<div class="chat-thread">${chat.messages.map((m, k) =>
      `${m.from === "them" ? `<div class="bubble typing them" data-k="${k}" aria-hidden="true"><i></i><i></i><i></i></div>` : ""}
       <div class="bubble ${m.from === "me" ? "me" : "them"}" data-k="${k}">${esc(m.text)}</div>
       ${m.from === "me" && (chat.messages[k + 1] || {}).from !== "me" ? `<div class="receipt" data-k="${k}">Delivered</div>` : ""}`).join("")}</div>`;
    before.parentNode.insertBefore(box, before);
    const steps = [...box.querySelectorAll(".bubble:not(.typing), .typing, .receipt")];
    const show = el => el.classList.add("in"), hide = el => el.classList.remove("in");
    if (reduce) { box.querySelectorAll(".bubble:not(.typing), .receipt").forEach(show); return; }
    const play = () => {
      let t = 250;
      chat.messages.forEach((m, k) => {
        const msg = box.querySelector(`.bubble:not(.typing)[data-k="${k}"]`), dots = box.querySelector(`.typing[data-k="${k}"]`), rc = box.querySelector(`.receipt[data-k="${k}"]`);
        if (m.from === "them" && dots) { setTimeout(() => show(dots), t); t += 1300; setTimeout(() => { hide(dots); show(msg); }, t); }
        else { setTimeout(() => show(msg), t); if (rc) setTimeout(() => show(rc), t + 450); t += rc ? 900 : 600; }
        t += 500;
      });
    };
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { play(); o.disconnect(); } }, { threshold: 0.6 }).observe(box);
  });
}

// ---------- 05: machine-labeled venues (types predicted by the HW3 classifier) ----------
async function renderPredictions() {
  const P = CFG.predictions; if (!P || !$("#predictions")) return;
  $("#pred-kicker").textContent = P.kicker || "";
  $("#pred-heading").textContent = P.heading || "";
  $("#pred-text").innerHTML = (P.draft ? `<p class="draft-tag">draft text</p>` : "") + (P.paragraphs || []).map(p => `<p>${esc(p)}</p>`).join("");
  let S = null;
  try { S = await (await fetch(P.summary)).json(); } catch (e) { /* summary is optional */ }
  const pct = x => Math.round(100 * x) + "%";
  const idx = ITEMS.map((it, i) => it.predicted_type ? i : -1).filter(i => i >= 0)
    .sort((a, b) => ITEMS[b].prediction_confidence - ITEMS[a].prediction_confidence);
  if (S) $("#pred-stats").dataset.n = 4;
  // held-out test (holdout_test.py): the model never saw these 100 hand-labeled venues while training
  let H = null;
  if (P.holdout) try { H = await (await fetch(P.holdout)).json(); } catch (e) { /* optional */ }
  if (S) $("#pred-stats").innerHTML = (H ? [
    [fmt(H.tested_on), `hand-labeled venues tested (trained on ${H.trained_on})`],
    [pct(H.accuracy), "matched the hand label", true],
    [pct(H.baseline.accuracy), `baseline: always "${H.baseline.label}"`],
    [fmt(S.predicted), "machine labeled venues"],
  ] : [
    [fmt(S.predicted), "machine labeled venues"],
    [pct(S.cv_accuracy), `model accuracy on labeled venues (${S.cv_folds}-fold)`, true],
    [pct(S.majority_baseline.accuracy), `baseline: always "${S.majority_baseline.label}"`],
    [pct(S.mean_confidence), "average confidence"],
  ]).map(([b, s, hot]) => `<div class="stat${hot ? " hot" : ""}"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
  // predicted type counts
  const cnt = new Map(); idx.forEach(i => cnt.set(ITEMS[i].predicted_type, (cnt.get(ITEMS[i].predicted_type) || 0) + 1));
  const rows = [...cnt.entries()].sort((a, b) => b[1] - a[1]), max = rows.length ? rows[0][1] : 1;
  $("#pred-fig").innerHTML = `<div class="fig">${rows.map(([t, n]) => `<button type="button" class="row prow" data-t="${esc(t)}"><span><em class="tdot" style="background:${typeColor(t)}"></em>${esc(t)}</span><i style="--w:${100 * n / max}%"></i><b>${n}</b></button>`).join("")}
    <small>${esc(P.caption || "")}</small></div>`;
  $("#pred-fig").querySelectorAll(".prow").forEach(b => b.onclick = () => {
    state.sel = { predicted_type: [b.dataset.t] }; state.q = ""; state.cap = null; state.page = 0; $("#q").value = ""; go();
    $("#browse").scrollIntoView({ behavior: "smooth" });
  });
  // how the same classifier mixed up the categories on hand-labeled venues (HW3)
  if ($("#pred-cm") && CFG.essay && CFG.essay.confusion_matrix) {
    $("#pred-cm").innerHTML = `<h3 class="pred-sub">${esc(P.cm_heading || "Category confusion on hand-labeled venues")}</h3>` + confusionFigure();
    watchGlow();
  }
  // venues the HW3 model wrongly called "club", grouped by their hand label (same order as the matrix rows)
  const CM = P.club_mistakes;
  if (CM && $("#pred-cm")) {
    let D = null;
    try { D = await (await fetch(CM.data)).json(); } catch (e) { /* optional */ }
    if (D) {
      const key = l => l.toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
      const norm = v => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const byName = new Map(ITEMS.map((it, i) => [norm(it.venue), i]));
      const groups = CFG.essay.confusion_matrix.labels.filter(l => key(l) !== "club" && D[key(l)] && D[key(l)].names.length)
        .map(l => { const g = D[key(l)];
          return `<li class="cm-grp"><h4>${esc(l)} <small>${g.names.length} of ${g.n} predicted club</small></h4><p>${g.names.map(nm => {
            const i = byName.get(norm(nm)); return i == null ? `<span>${esc(nm)}</span>` : `<button type="button" data-i="${i}">${esc(ITEMS[i].venue)}</button>`;
          }).join("")}</p></li>`; });
      const total = groups.length ? Object.entries(D).filter(([k]) => k !== "club").reduce((a, [, g]) => a + g.names.length, 0) : 0;
      const wrap = document.createElement("details");
      wrap.className = "pdrop cm-mist";
      wrap.innerHTML = `<summary><span>${esc(CM.heading)}</span><span class="pdrop-n">${total} venues</span></summary>
        <ul>${groups.join("")}</ul><small class="cm-note">${esc(CM.note || "")}</small>`;
      $("#pred-cm").appendChild(wrap);
      wrap.querySelectorAll("button[data-i]").forEach(b => b.onclick = () => showDetail(+b.dataset.i));
    }
  }
  // every prediction, most confident first
  // every machine guess, most confident first, folded into a click-to-open drop-down
  const line = i => { const it = ITEMS[i];
    return `<li><button type="button" data-i="${i}"><span class="pn">${esc(it.venue)}<small>${esc(it.city || "")}</small></span>
      <span class="pt"><i class="tdot" style="background:${typeColor(it.predicted_type)}"></i>${esc(it.predicted_type)}</span>
      <span class="pc"><i style="--w:${Math.round(100 * it.prediction_confidence)}%"></i>${pct(it.prediction_confidence)}</span></button></li>`; };
  $("#pred-list").innerHTML = `<details class="pdrop"><summary><span>See every machine guess</span><span class="pdrop-n">${idx.length} venues, most confident first</span></summary>
    <div class="plist-h"><span>venue</span><span>predicted type</span><span>confidence</span></div>
    <ol>${idx.map(line).join("")}</ol></details>`;
  $("#pred-list").querySelectorAll("ol button").forEach(b => b.onclick = () => showDetail(+b.dataset.i));
}

function showDetail(i) {
  const it = ITEMS[i], D = CFG.detail;
  const row = (k, label) => {
    let v = it[k]; if (v == null || v === "") return "";
    const fc = CFG.facets.find(f => f.field === k);
    let cell;
    if (k === "capacity") cell = esc(fmt(v));   // the actual sell capacity, not its bucket
    else if (fc) { const vals = [...VALS[i][k]].filter(x => !fc.hierarchy || ![...VALS[i][k]].some(w => w.startsWith(x + fc.hierarchy)));
      cell = vals.map(x => `<button class="chip" data-f="${esc(k)}" data-v="${esc(x)}">${esc(fc.bins ? `${x} (${fmt(v)})` : parts(fc, x).join(" › "))}</button>`).join(""); }
    else if (/^https?:\/\//.test(String(v))) cell = `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(String(v).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))}</a>`;
    else if (k === "text") cell = `<span class="excerpt">${esc(String(v).slice(0, 500))}${String(v).length > 500 ? "…" : ""}</span>`;
    else cell = esc(v);
    return `<dt>${esc(label)}</dt><dd>${cell}</dd>`;
  };
  // similar: same type, nearest capacity (log), then same region
  const T = CFG.typeCards.field, type = [...VALS[i][T]][0];
  const reg = [...VALS[i].place][0];
  const sim = ITEMS.map((d, j) => [j, d]).filter(([j]) => j !== i && VALS[j][T].has(type))
    .map(([j, d]) => [j, Math.abs(Math.log10((d.capacity || 500)) - Math.log10(it.capacity || 500)) + (VALS[j].place.has(reg) ? 0 : 0.3)])
    .sort((a, b) => a[1] - b[1]).slice(0, 6);
  $("#detail-body").innerHTML = `<p class="label"><span>${esc(type || "")}</span>${esc(it.city || "")}</p><h2>${esc(it.venue)}</h2>
    <dl>${D.map(([k, l]) => row(k, l)).join("")}</dl>
    ${sim.length ? `<div class="similar"><h3>Same type, similar size</h3><ul>${sim.map(([j]) => `<li><button data-j="${j}">${esc(ITEMS[j].venue)}</button></li>`).join("")}</ul></div>` : ""}
    <p class="hint">Click a value to browse by it.</p>`;
  $("#detail-body").querySelectorAll("button.chip").forEach(b => b.onclick = () => {
    state.sel = { [b.dataset.f]: [b.dataset.v] }; state.q = ""; $("#q").value = ""; state.page = 0; $("#detail").close(); go();
    $("#browse").scrollIntoView({ behavior: "smooth" });
  });
  $("#detail-body").querySelectorAll(".similar button").forEach(b => b.onclick = () => showDetail(+b.dataset.j));
  if (!$("#detail").open) $("#detail").showModal();
}

// ---------- map sidebar: venue type chips ----------
function renderMapTypes(base) {
  const T = { ...CFG.typeCards, field: MAP_TYPE() }, c = counts(base, T.field), sel = state.sel[T.field] || [];
  const all = new Set(); VALS.forEach(o => o[T.field].forEach(v => all.add(v)));
  const total = v => VALS.filter(o => o[T.field].has(v)).length; // fixed order: overall size, residual buckets last
  const vals = [...all].sort((x, y) => (T.residual.includes(x) - T.residual.includes(y)) || total(y) - total(x));
  $("#map-types").innerHTML = vals.map(v => `<button type="button" class="tchip${sel.includes(v) ? " on" : ""}${c.get(v) ? "" : " zero"}${T.residual.includes(v) ? " resid" : ""}"
    data-v="${esc(v)}" aria-pressed="${sel.includes(v)}"><i class="tdot" style="background:${typeColor(v)}"></i>${esc(v)} <b>${c.get(v) || 0}</b></button>`).join("");
  $("#map-types").querySelectorAll("button").forEach(b => b.onclick = () => { toggle(T.field, b.dataset.v); go(); });
}

// ---------- map sidebar: sell-capacity range slider (log scale) ----------
let CAP; // {lo, hi} log10 bounds
const nice = x => { const p = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1); return Math.round(x / p) * p; };
const toCap = v => v <= 0 ? 10 ** CAP.lo : v >= 1000 ? 10 ** CAP.hi : nice(10 ** (CAP.lo + (CAP.hi - CAP.lo) * v / 1000));
const toPos = c => Math.round(1000 * (Math.log10(c) - CAP.lo) / (CAP.hi - CAP.lo));
// Two copies of the slider share state.cap: "cap" in the map sidebar and "bcap" in the browse filters.
const CAP_UIS = ["cap", "bcap"];
const capEl = (pre, k) => document.getElementById(`${pre}-${k}`);
let BCAP_NODE;   // browse copy lives in a persistent node, re-attached each time the filter column is redrawn
function capSliderHTML(pre) {
  return `<div class="cap-slider" id="${pre}-slider"><div class="cap-hist" id="${pre}-hist" aria-hidden="true"></div>
      <div class="cap-track"><i id="${pre}-fill"></i></div>
      <input type="range" id="${pre}-lo" min="0" max="1000" step="1" value="0" aria-label="Minimum sell capacity">
      <input type="range" id="${pre}-hi" min="0" max="1000" step="1" value="1000" aria-label="Maximum sell capacity"></div>
    <div class="cap-ends"><span id="${pre}-min"></span><button type="button" id="${pre}-reset" hidden>reset</button><span id="${pre}-max"></span></div>
    <p class="cap-note" id="${pre}-note"></p>`;
}
function initCapSlider() {
  const caps = ITEMS.map(d => d.capacity).filter(x => x > 0);
  CAP = { lo: Math.log10(Math.min(...caps)), hi: Math.log10(Math.max(...caps)) };
  const f = CFG.facets.find(x => x.slider);
  BCAP_NODE = document.createElement("div");
  BCAP_NODE.className = "facet facet-slider";
  BCAP_NODE.innerHTML = `<h3>${esc(f ? f.label : "Sell capacity")} <small id="bcap-label"></small></h3>${capSliderHTML("bcap")}`;
  render();   // places the browse copy so its inputs exist below
  for (const pre of CAP_UIS) {
    if (!capEl(pre, "lo")) continue;
    capEl(pre, "min").textContent = fmt(Math.min(...caps)); capEl(pre, "max").textContent = fmt(Math.max(...caps));
    const lo = capEl(pre, "lo"), hi = capEl(pre, "hi");
    let frame;
    const update = () => {
      let a = +lo.value, b = +hi.value;
      if (a > b - 20) { if (document.activeElement === lo) lo.value = a = b - 20; else hi.value = b = a + 20; }
      state.cap = a <= 0 && b >= 1000 ? null : [toCap(a), toCap(b)];
      state.page = 0;
      cancelAnimationFrame(frame); frame = requestAnimationFrame(() => go()); // live, at most once per frame
    };
    lo.oninput = hi.oninput = update;
    capEl(pre, "reset").onclick = () => { state.cap = null; go(); };
  }
  render();
}
function syncCapSlider(base) {
  if (!CAP) return;
  // histogram of venues matching every other filter, 24 log-spaced bins
  const pool = base.filter(i => matches(i, "cap")), N = 24, bins = Array(N).fill(0); let unknown = 0;
  for (const i of pool) { const c = ITEMS[i].capacity; if (!(c > 0)) { unknown++; continue; }
    bins[Math.min(N - 1, Math.floor(N * (Math.log10(c) - CAP.lo) / (CAP.hi - CAP.lo)))]++; }
  const m = Math.max(1, ...bins);
  const [a, b] = state.cap ? [toPos(state.cap[0]), toPos(state.cap[1])] : [0, 1000];
  for (const pre of CAP_UIS) {
    const lo = capEl(pre, "lo"), hi = capEl(pre, "hi"); if (!lo) continue;
    if (document.activeElement !== lo) lo.value = a;
    if (document.activeElement !== hi) hi.value = b;
    const fa = +lo.value / 10, fb = +hi.value / 10;
    capEl(pre, "fill").style.cssText = `left:${fa}%;width:${fb - fa}%`;
    capEl(pre, "label").textContent = state.cap ? `${fmt(state.cap[0])} – ${fmt(state.cap[1])}` : "any";
    capEl(pre, "reset").hidden = !state.cap;
    capEl(pre, "hist").innerHTML = bins.map((n, k) => { const mid = (k + .5) / N * 100;
      return `<i class="${mid >= fa && mid <= fb ? "in" : ""}" style="height:${n ? Math.max(8, 100 * n / m) : 0}%" title="${n} venues"></i>`; }).join("");
    capEl(pre, "note").textContent = state.cap && unknown ? `${unknown} venue${unknown > 1 ? "s" : ""} with unknown capacity hidden while this is set.` : "";
  }
}

init().catch(e => { document.body.innerHTML = `<pre style="padding:1rem">Failed to load: ${esc(e.message)}\n\nServe this folder over HTTP (python3 -m http.server) rather than opening the file directly.</pre>`; });
