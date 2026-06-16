/* memphisify.js — vanilla, no dependencies.
   Scatters shapes randomly across the stage (overlap allowed).
   Regenerate (button or click on the fill) re-scatters. Default shape: triangle. */
(function () {
  "use strict";

  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const rand = (a, b) => a + Math.random() * (b - a);
  // standard normal via Box–Muller
  function randGauss() {
    let u = 0, v = 0;
    while (!u) u = Math.random();
    while (!v) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // --- random triangle generator -------------------------------------------
  // MAX_VERT_WIDTH : largest horizontal span (0-100 space) the three vertices
  //                  may cover — caps how wide a triangle can get.
  // MIN_ANGLE      : smallest interior angle (degrees) allowed — keeps every
  //                  triangle from collapsing into a thin sliver.
  const MAX_VERT_WIDTH = 100;
  const MIN_ANGLE = 22;

  function makeClipPoints(maxWidth, minAngle) {
    maxWidth = maxWidth == null ? MAX_VERT_WIDTH : maxWidth;
    minAngle = minAngle == null ? MIN_ANGLE : minAngle;

    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const anglesOK = (p) => {
      const a = dist(p[1], p[2]), b = dist(p[0], p[2]), c = dist(p[0], p[1]);
      if (a < 1 || b < 1 || c < 1) return false;
      const ang = (opp, s1, s2) =>
        Math.acos(Math.max(-1, Math.min(1, (s1 * s1 + s2 * s2 - opp * opp) / (2 * s1 * s2)))) * 180 / Math.PI;
      const A = ang(a, b, c), B = ang(b, a, c), C = 180 - A - B;
      return A >= minAngle && B >= minAngle && C >= minAngle;
    };

    for (let tries = 0; tries < 60; tries++) {
      const left = rand(0, Math.max(0, 100 - maxWidth));
      const right = Math.min(100, left + maxWidth);
      const pts = [
        [rand(left, right), rand(0, 100)],
        [rand(left, right), rand(0, 100)],
        [rand(left, right), rand(0, 100)],
      ];
      if (anglesOK(pts)) return pts;
    }
    return [[50, 0], [100, 100], [0, 100]]; // fallback
  }

  function makeClip(maxWidth, minAngle) {
    const pts = makeClipPoints(maxWidth, minAngle);
    return "polygon(" + pts.map((p) => p[0].toFixed(1) + "% " + p[1].toFixed(1) + "%").join(", ") + ")";
  }

  const state = {
    colors: ["#FF3B6B", "#FFC23B", "#3BD4FF", "#7B5CFF", "#33D685"],
    density: 9,               // shapes per AREA_UNIT of stage area
    size: 8,                   // base footprint in px
    bg: "#15131C",              // stage background color
    overlap: true,              // allow triangles to overlap when scattering
  };

  const AREA_UNIT = 10000;      // px² that `density` is measured against (100×100)

  const STORAGE_KEY = "confetri-state";   // legacy single-state key (migrated)
  const DOCS_KEY = "confetri-docs";

  // ---- documents / tabs ----
  // Each tab is a saved "state": { id, name, state:{colors,density,size,bg} }.
  // The live `state` object above is the working copy of whichever tab is active.
  let docs = [];
  let activeId = null;
  let docSeq = 1;

  const newId = () => "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const snapState = () => ({ colors: state.colors.slice(), density: state.density, size: state.size, bg: state.bg, overlap: state.overlap });
  function applyDocState(s) {
    s = s || {};
    if (Array.isArray(s.colors) && s.colors.length) state.colors = s.colors.slice();
    if (typeof s.density === "number" && isFinite(s.density)) state.density = s.density;
    if (typeof s.size === "number" && isFinite(s.size)) state.size = s.size;
    if (typeof s.bg === "string") state.bg = s.bg;
    if (typeof s.overlap === "boolean") state.overlap = s.overlap;
  }
  const activeDoc = () => docs.find((d) => d.id === activeId) || docs[0];
  function syncActive() { const d = activeDoc(); if (d) d.state = snapState(); }

  function persistDocs() {
    syncActive();
    try { localStorage.setItem(DOCS_KEY, JSON.stringify({ docs, activeId, docSeq })); } catch (e) {}
  }
  // Kept for back-compat: snippet/control handlers call saveState() on every change.
  function saveState() { persistDocs(); }

  function loadState() {
    try {
      const raw = localStorage.getItem(DOCS_KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        if (obj && Array.isArray(obj.docs) && obj.docs.length) {
          docs = obj.docs.map((d) => ({ id: d.id || newId(), name: d.name || "State", state: d.state || {}, undo: Array.isArray(d.undo) ? d.undo : [] }));
          activeId = obj.activeId && docs.some((d) => d.id === obj.activeId) ? obj.activeId : docs[0].id;
          docSeq = typeof obj.docSeq === "number" ? obj.docSeq : docs.length + 1;
          applyDocState(activeDoc().state);
          return;
        }
      }
      // migrate a legacy single state into the first tab
      let initial = snapState();
      const legacy = localStorage.getItem(STORAGE_KEY);
      if (legacy) { applyDocState(JSON.parse(legacy)); initial = snapState(); }
      docs = [{ id: newId(), name: "State 1", state: initial, undo: [] }];
      activeId = docs[0].id;
      docSeq = 2;
    } catch (e) {
      docs = [{ id: newId(), name: "State 1", state: snapState(), undo: [] }];
      activeId = docs[0].id;
      docSeq = 2;
    }
  }

  // Load the active tab's state into the live working copy and refresh everything.
  function loadActiveDoc() {
    applyDocState(activeDoc().state);
    lastRecord = 0; updateUndoBtn();   // each tab keeps its own undo history
    if (typeof manualColors !== "undefined") manualColors.clear();
    refreshControls();
    applyBg();
    render();          // render() → updateSnippet() → saveState/renderContrast
    renderTabs();
  }
  function switchDoc(id) {
    if (id === activeId) return;
    persistDocs();     // stash the current tab before leaving it
    activeId = id;
    loadActiveDoc();
    persistDocs();
  }
  function addDoc() {
    persistDocs();
    const d = { id: newId(), name: "State " + (docSeq++), state: snapState(), undo: [] };
    docs.push(d);
    activeId = d.id;
    loadActiveDoc();
    persistDocs();
  }
  function closeDoc(id) {
    if (docs.length <= 1) return;
    const idx = docs.findIndex((d) => d.id === id);
    if (idx < 0) return;
    docs.splice(idx, 1);
    if (activeId === id) { activeId = docs[Math.max(0, idx - 1)].id; loadActiveDoc(); }
    else renderTabs();
    persistDocs();
  }
  function renameDoc(id, name) {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    d.name = (name || "").trim() || d.name;
    persistDocs();
    renderTabs();
  }

  function tabSwatchBg(colors) {
    const cs = (colors && colors.length ? colors : ["#888888"]).slice(0, 4);
    if (cs.length === 1) return cs[0];
    const step = 100 / cs.length;
    const stops = cs.map((c, i) => c + " " + (i * step) + "%, " + c + " " + ((i + 1) * step) + "%").join(", ");
    return "linear-gradient(90deg, " + stops + ")";
  }
  // Tabs wear their state's colors: background = the state's bg, text = the
  // readable color on it. The active tab uses the live working bg.
  function refreshTabColors() {
    const bar = document.getElementById("tabbar");
    if (!bar) return;
    bar.querySelectorAll(".tab").forEach((tab) => {
      const d = docs.find((x) => x.id === tab.dataset.id);
      if (!d) return;
      const active = d.id === activeId;
      const bg = active ? state.bg : ((d.state && d.state.bg) || state.bg);
      const tx = bestText(bg);
      tab.style.background = bg;
      tab.style.color = tx;
      tab.style.borderColor = active ? tx : "var(--line)";
      tab.style.boxShadow = active ? "0 0 0 1px " + tx + " inset" : "none";
    });
  }
  function renderTabs() {
    const bar = document.getElementById("tabbar");
    if (!bar) return;
    bar.replaceChildren();
    docs.forEach((d) => {
      const tab = document.createElement("button");
      tab.className = "tab" + (d.id === activeId ? " on" : "");
      tab.dataset.id = d.id;

      const sw = document.createElement("span");
      sw.className = "tab-swatch";
      sw.style.background = tabSwatchBg(d.state && d.state.colors);

      const nm = document.createElement("span");
      nm.className = "tab-name";
      nm.textContent = d.name;
      nm.title = "Double-click to rename";

      const cl = document.createElement("span");
      cl.className = "tab-close";
      cl.textContent = "\u00d7";
      cl.title = "Close state";

      tab.append(sw, nm);
      if (docs.length > 1) { cl.style.color = "inherit"; cl.style.opacity = "0.7"; tab.append(cl); }

      tab.addEventListener("click", (e) => {
        if (e.target === cl || nm.isContentEditable) return;
        switchDoc(d.id);
      });
      cl.addEventListener("click", (e) => { e.stopPropagation(); closeDoc(d.id); });
      nm.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        nm.contentEditable = "true";
        nm.focus();
        const sel = window.getSelection();
        if (sel) sel.selectAllChildren(nm);
      });
      nm.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); nm.blur(); }
        else if (e.key === "Escape") { nm.textContent = d.name; nm.blur(); }
      });
      nm.addEventListener("blur", () => {
        nm.contentEditable = "false";
        renameDoc(d.id, nm.textContent);
      });

      bar.appendChild(tab);
    });
    refreshTabColors();

    const add = document.createElement("button");
    add.className = "tab-add";
    add.title = "New state";
    add.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    add.addEventListener("click", addDoc);
    bar.appendChild(add);
  }

  // ---- undo history (scoped per state/tab) ----
  let lastRecord = 0;
  function curUndo() {
    const d = activeDoc();
    if (!d) return [];
    if (!Array.isArray(d.undo)) d.undo = [];
    return d.undo;
  }
  function snapshot() {
    return { colors: state.colors.slice(), density: state.density, size: state.size, bg: state.bg, overlap: state.overlap };
  }
  // Capture the pre-change state. Coalesces rapid changes (e.g. slider drags,
  // typing) so one interaction yields a single undo step.
  function recordHistory() {
    const now = Date.now();
    const u = curUndo();
    if (u.length && now - lastRecord < 500) { lastRecord = now; return; }
    lastRecord = now;
    u.push(snapshot());
    if (u.length > 100) u.shift();
    updateUndoBtn();
  }
  function refreshControls() {
    const dEl = document.getElementById("ctl-density");
    const sEl = document.getElementById("ctl-size");
    if (dEl) dEl.value = state.density;
    if (sEl) sEl.value = state.size;
    setText("val-density", state.density.toFixed(1));
    setText("val-size", Math.round(state.size) + "px");
    const bsw = document.getElementById("bg-swatch");
    const bhx = document.getElementById("bg-hex");
    if (bsw) { bsw.value = state.bg; bsw.classList.remove("bad"); }
    if (bhx) { bhx.value = state.bg; bhx.classList.remove("bad"); }
    renderColors();
    updateBrandDots();
    updateOverlapUI();
  }
  function undo() {
    const u = curUndo();
    if (!u.length) return;
    const s = u.pop();
    state.colors = s.colors.slice();
    state.density = s.density;
    state.size = s.size;
    state.bg = s.bg;
    if (typeof s.overlap === "boolean") state.overlap = s.overlap;
    lastRecord = 0;
    manualColors.clear();
    refreshControls();
    applyBg();
    render();
    updateUndoBtn();
  }
  function updateUndoBtn() {
    const b = document.getElementById("undo-btn");
    if (b) b.disabled = curUndo().length === 0;
  }

  const stage = document.getElementById("stage");
  const stageArea = document.querySelector(".stage-area");

  function bestText(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return "#fff";
    const n = parseInt(m[1], 16);
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return L > 0.36 ? "#000" : "#fff";
  }

  // Plate behind the memphisified texts: when the stage bg is light (text
  // color would be black) use the dark-mode panel; when the stage bg is dark
  // (text color would be light) use the light-mode panel — always contrasting.
  function applyTypePlate() {
    const plate = document.getElementById("type-plate");
    if (!plate) return;
    const dark = bestText(state.bg) === "#000";
    plate.style.background = dark ? "var(--plate-dark)" : "var(--plate-light)";
    plate.style.borderColor = dark ? "var(--plate-line-dark)" : "var(--plate-line-light)";
  }

  // ---- contrast checker ----
  // WCAG 2.x relative luminance of a #rgb or #rrggbb color.
  function wcagLuminance(hex) {
    let h = String(hex || "").replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
    if (!/^[0-9a-f]{6}$/i.test(h)) return 0;
    const n = parseInt(h, 16);
    const ch = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  }

  // Contrast ratio between two colors, 1:1 → 21:1.
  function wcagRatio(a, b) {
    const la = wcagLuminance(a), lb = wcagLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  // WCAG grade for normal-size text.
  function wcagGrade(ratio) {
    if (ratio >= 7) return { label: "AAA", ok: true };
    if (ratio >= 4.5) return { label: "AA", ok: true };
    return { label: "Low", ok: false };
  }

  // ---- auto-adjust colors for accessibility ----
  let a11yFix = false;

  function hexToHsl(hex) {
    const n = parseInt(String(hex).replace(/^#/, ""), 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0, s = 0;
    if (d) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s * 100, l: l * 100 };
  }

  // Keep hue + saturation, shift lightness just enough to reach AA (4.5:1)
  // against `textColor` — the same criteria the accessibility panel grades.
  function adjustForContrast(hex, textColor) {
    if (wcagRatio(hex, textColor) >= 4.5) return hex;
    const hsl = hexToHsl(hex);
    const darken = textColor === "#fff";   // white text → color must get darker
    let lo = darken ? 0 : hsl.l;
    let hi = darken ? hsl.l : 100;
    let best = darken ? 0 : 100;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const c = hslToHex(hsl.h, hsl.s, mid);
      if (wcagRatio(c, textColor) >= 4.6) {   // small margin over 4.5
        best = mid;
        if (darken) lo = mid; else hi = mid;  // creep back toward the original
      } else {
        if (darken) hi = mid; else lo = mid;
      }
    }
    return hslToHex(hsl.h, hsl.s, best);
  }

  // When the option is on, the palette is remapped at render time — the
  // user's colors in `state.colors` are never mutated, so unchecking the box
  // restores them instantly. Colors the user edits by hand while the fix is
  // on are let through as-is (until the bg changes or the fix is re-applied).
  let manualColors = new Set();
  function fxColors() {
    const cs = state.colors.length ? state.colors : ["#888888"];
    if (!a11yFix) return cs;
    const t = bestText(state.bg);
    return cs.map((c, i) => manualColors.has(i) ? c : adjustForContrast(c, t));
  }

  function renderContrast() {
    const list = document.getElementById("a11y-list");
    if (!list) return;

    const textColor = bestText(state.bg);
    const cap = document.getElementById("a11y-caption");
    if (cap) cap.innerHTML = "Contrast vs. button text <b>" + textColor.toUpperCase() + "</b> — graded AAA (7:1), AA (4.5:1), or Low.";

    const rows = [{ name: "Background", hex: state.bg }].concat(
      fxColors().map((hex, i) => ({ name: "Color " + (i + 1), hex }))
    );

    list.replaceChildren();
    for (const row of rows) {
      const ratio = wcagRatio(row.hex, textColor);
      const grade = wcagGrade(ratio);

      const li = document.createElement("li");
      li.className = "a11y-item " + (grade.ok ? "ok" : "bad");

      const sw = document.createElement("span");
      sw.className = "a11y-sw";
      sw.style.background = row.hex;

      const name = document.createElement("span");
      name.className = "a11y-name";
      name.textContent = row.name;

      const ratioEl = document.createElement("span");
      ratioEl.className = "a11y-ratio";
      ratioEl.textContent = ratio.toFixed(2) + ":1";

      const gradeEl = document.createElement("span");
      gradeEl.className = "a11y-grade";
      gradeEl.textContent = grade.label;
      gradeEl.title = grade.ok
        ? "Meets WCAG " + grade.label + " for normal text"
        : "Below WCAG AA (4.5:1) for normal text";

      li.append(sw, name, ratioEl, gradeEl);
      list.appendChild(li);
    }
  }

  function applyBg() {
    if (stageArea) stageArea.style.background = state.bg;
    const triBtn = document.getElementById("tri-button");
    if (triBtn) triBtn.style.background = state.bg;
    const iconBtn = document.getElementById("tri-icon-btn");
    if (iconBtn) iconBtn.style.background = state.bg;
    const icon = document.querySelector(".tri-icon");
    if (icon) icon.style.color = bestText(state.bg);
    const lbl = document.querySelector(".tri-label");
    if (lbl) lbl.style.color = bestText(state.bg);
    const field = document.getElementById("type-field");
    if (field) {
      field.style.background = state.bg;
      const ft = field.querySelector(".type-field-text");
      if (ft) ft.style.color = bestText(state.bg);
    }
    document.querySelectorAll("#type-specimen .type-line")
      .forEach((el) => { el.style.backgroundColor = state.bg; });
    document.querySelectorAll(".heart-fill")
      .forEach((el) => { el.style.backgroundColor = state.bg; });
    applyTypePlate();
    refreshTabColors();
    updateSnippet();
  }

  // Pick `count` centers in a w×h box. When overlap is blocked, uses a spatial-grid
  // rejection sample so no two centers are closer than the shape footprint. Falls back
  // gracefully (returns fewer points) when the box is too crowded to fit them all.
  function placePositions(w, h, size, count, allowOverlap) {
    const pts = [];
    if (allowOverlap) {
      for (let i = 0; i < count; i++) pts.push([Math.random() * w, Math.random() * h]);
      return pts;
    }
    const minDist = Math.max(1, size);
    const min2 = minDist * minDist;
    const cell = minDist;
    const grid = new Map();
    const key = (cx, cy) => cx + "," + cy;
    const maxTries = count * 20;
    let tries = 0;
    while (pts.length < count && tries < maxTries) {
      tries++;
      const x = Math.random() * w, y = Math.random() * h;
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
      let ok = true;
      for (let ix = gx - 1; ix <= gx + 1 && ok; ix++) {
        for (let iy = gy - 1; iy <= gy + 1 && ok; iy++) {
          const arr = grid.get(key(ix, iy));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const dx = arr[k][0] - x, dy = arr[k][1] - y;
            if (dx * dx + dy * dy < min2) { ok = false; break; }
          }
        }
      }
      if (ok) {
        const p = [x, y];
        pts.push(p);
        const k = key(gx, gy);
        let bucket = grid.get(k);
        if (!bucket) { bucket = []; grid.set(k, bucket); }
        bucket.push(p);
      }
    }
    return pts;
  }

  // Scatter random triangles into any element, sized to that element's box.
  function scatter(target, footprint, density) {
    if (!target) return;
    const w = target.clientWidth;
    const h = target.clientHeight;
    if (!w || !h) return;

    const colors = fxColors();
    const count = Math.max(1, Math.round(density * (w * h) / AREA_UNIT));
    const positions = placePositions(w, h, footprint, count, state.overlap);

    const frag = document.createDocumentFragment();
    for (let i = 0; i < positions.length; i++) {
      const s = footprint;
      const x = positions[i][0];
      const y = positions[i][1];
      const el = document.createElement("div");
      el.className = "shape";
      el.style.width = s + "px";
      el.style.height = s + "px";
      el.style.left = (x - s / 2) + "px";
      el.style.top = (y - s / 2) + "px";
      el.style.background = pick(colors);
      el.style.clipPath = makeClip();
      el.style.transform = "rotate(" + rand(0, 360).toFixed(1) + "deg)";
      el.style.opacity = rand(0.85, 1).toFixed(2);
      frag.appendChild(el);
    }
    target.replaceChildren(frag);
  }

  // Fill the type-specimen glyphs with one continuous confetti field.
  // Reuses buildSVG() so the text fill matches colors / size / density live.
  function updateTypeFill() {
    const spec = document.getElementById("type-specimen");
    if (!spec) return;
    const W = spec.clientWidth, H = spec.clientHeight;
    if (!W || !H) return;
    const svg = buildSVG(W, H, true); // transparent — triangles only
    const url = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")';
    const stroke = bestText(state.bg) === "#000"
      ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.20)";
    const base = spec.getBoundingClientRect();
    spec.querySelectorAll(".type-line").forEach((el) => {
      const r = el.getBoundingClientRect();
      el.style.backgroundImage = url;
      el.style.backgroundColor = state.bg; // highlight box behind the glyphs (border-box layer)
      el.style.backgroundSize = W + "px " + H + "px";
      el.style.backgroundPosition = (-(r.left - base.left)).toFixed(1) + "px " +
        (-(r.top - base.top)).toFixed(1) + "px";
      el.style.webkitTextStroke = "0.7px " + stroke; // keep letterforms legible in sparse areas
    });
  }

  // Fill the heart row from one continuous confetti field (masked to the heart shape).
  function updateHeartFills() {
    const row = document.getElementById("heart-row");
    if (!row) return;
    const W = row.clientWidth, H = row.clientHeight;
    if (!W || !H) return;
    const svg = buildSVG(W, H, true);
    const url = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")';
    const base = row.getBoundingClientRect();
    row.querySelectorAll(".heart-fill").forEach((el) => {
      const r = el.getBoundingClientRect();
      el.style.backgroundImage = url;
      el.style.backgroundColor = state.bg; // fills the heart behind sparse triangles
      el.style.backgroundSize = W + "px " + H + "px";
      el.style.backgroundPosition = (-(r.left - base.left)).toFixed(1) + "px " +
        (-(r.top - base.top)).toFixed(1) + "px";
    });
  }

  function render() {
    scatter(stage, state.size, state.density);
    scatter(document.getElementById("tri-fill"), state.size, state.density);
    scatter(document.getElementById("tri-icon-fill"), state.size, state.density);
    scatter(document.getElementById("field-fill"), state.size, state.density);
    updateTypeFill();
    updateHeartFills();
    updateSnippet();
  }

  // ---- SVG export ----
  function buildSVG(w, h, transparent) {
    const colors = fxColors();
    const count = Math.max(1, Math.round(state.density * (w * h) / AREA_UNIT));
    const positions = placePositions(w, h, state.size, count, state.overlap);
    let shapes = "";
    for (let i = 0; i < positions.length; i++) {
      const s = state.size;
      const cx = positions[i][0];
      const cy = positions[i][1];
      const left = cx - s / 2, top = cy - s / 2;
      const pts = makeClipPoints();
      const poly = pts
        .map((p) => (left + (p[0] / 100) * s).toFixed(2) + "," + (top + (p[1] / 100) * s).toFixed(2))
        .join(" ");
      const rot = rand(0, 360).toFixed(1);
      const op = rand(0.85, 1).toFixed(2);
      shapes += '<polygon points="' + poly + '" fill="' + pick(colors) +
        '" opacity="' + op + '" transform="rotate(' + rot + ' ' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ')"/>';
    }
    const bgRect = transparent ? "" :
      '<rect width="' + w + '" height="' + h + '" fill="' + state.bg + '"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="0 0 ' + w + ' ' + h + '">' + bgRect + shapes + '</svg>';
  }

  function exportSVG(w, h, transparent) {
    const blob = new Blob([buildSVG(w, h, transparent)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "confetri-" + w + "x" + h + (transparent ? "-transparent" : "") + ".svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function exportPNG(w, h, transparent) {
    const svg = buildSVG(w, h, transparent);
    const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(svgUrl);
      canvas.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "confetri-" + w + "x" + h + (transparent ? "-transparent" : "") + ".png";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }, "image/png");
    };
    img.src = svgUrl;
  }

  function exportImage(w, h, transparent, fmt) {
    if (fmt === "png") exportPNG(w, h, transparent);
    else exportSVG(w, h, transparent);
  }

  function setText(id, t) { const e = document.getElementById(id); if (e) e.textContent = t; }

  // ---- color helpers ----
  const normalizeHex = (v) => {
    v = v.trim();
    if (v[0] !== "#") v = "#" + v;
    if (/^#[0-9a-fA-F]{3}$/.test(v)) v = "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : null;
  };

  function updateBrandDots() {
    document.querySelectorAll(".brand-dots span").forEach((s, i) => {
      s.style.background = state.colors[i % state.colors.length] || "transparent";
      s.style.visibility = i < state.colors.length ? "visible" : "hidden";
    });
  }

  // ---- editable color list ----
  const colorList = document.getElementById("color-list");

  function renderColors() {
    colorList.replaceChildren();
    state.colors.forEach((hex, i) => {
      const row = document.createElement("div");
      row.className = "color-row";

      const swatch = document.createElement("input");
      swatch.type = "color"; swatch.className = "color-swatch";
      swatch.value = hex; swatch.setAttribute("value", hex);

      const text = document.createElement("input");
      text.type = "text"; text.className = "color-hex";
      text.value = hex; text.setAttribute("value", hex);
      text.spellcheck = false; text.maxLength = 7;

      const del = document.createElement("button");
      del.className = "color-del"; del.title = "Remove color";
      del.innerHTML = "&times;"; del.disabled = state.colors.length <= 1;

      swatch.addEventListener("input", () => {
        recordHistory();
        state.colors[i] = swatch.value.toUpperCase();
        if (a11yFix) manualColors.add(i);   // hand-picked → don't remap it
        text.value = state.colors[i]; text.classList.remove("bad");
        updateBrandDots(); render();
      });
      text.addEventListener("input", () => {
        const norm = normalizeHex(text.value);
        if (norm) {
          recordHistory();
          state.colors[i] = norm; swatch.value = norm;
          if (a11yFix) manualColors.add(i);   // hand-picked → don't remap it
          text.classList.remove("bad"); updateBrandDots(); render();
        } else { text.classList.add("bad"); }
      });
      text.addEventListener("blur", () => {
        if (!normalizeHex(text.value)) { text.value = state.colors[i]; text.classList.remove("bad"); }
      });
      del.addEventListener("click", () => {
        if (state.colors.length <= 1) return;
        recordHistory();
        state.colors.splice(i, 1);
        manualColors = new Set([...manualColors].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j)));
        renderColors(); updateBrandDots(); render();
      });

      row.append(swatch, text, del);
      colorList.appendChild(row);
    });
  }

  function addColor() {
    const pool = ["#FF3B6B", "#FFC23B", "#3BD4FF", "#7B5CFF", "#33D685", "#FF6FB5", "#19F0D4", "#C44CFF"];
    recordHistory();
    state.colors.push(pool[state.colors.length % pool.length]);
    renderColors(); updateBrandDots(); render();
  }

  // ---- randomize ----
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const c = l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
      return Math.round(255 * c).toString(16).padStart(2, "0");
    };
    return ("#" + f(0) + f(8) + f(4)).toUpperCase();
  }
  function randomizeAll() {
    recordHistory();
    // palette: 3–6 vivid colors spread around a random base hue
    const n = 3 + ((Math.random() * 4) | 0);
    const base = Math.random() * 360;
    const spread = pick([360 / n, 40, 28, 90]);   // even / analogous / triadic-ish
    const colors = [];
    for (let i = 0; i < n; i++) {
      const h = (base + i * spread + rand(-12, 12) + 360) % 360;
      colors.push(hslToHex(h, rand(68, 95), rand(52, 66)));
    }
    state.colors = colors;
    // background: usually a deep tone, occasionally near-white
    state.bg = Math.random() < 0.78
      ? hslToHex(Math.random() * 360, rand(12, 45), rand(8, 17))
      : hslToHex(Math.random() * 360, rand(6, 22), rand(90, 96));
    state.density = +rand(2, 22).toFixed(1);
    // size follows a half-gaussian peaking at 18px — small confetti is the norm,
    // big pieces are rare. Dense fields cap at 80px so they don't become a wall.
    const maxSize = state.density > 3 ? 80 : 150;
    const sigma = (maxSize - 18) / 3;
    state.size = Math.round(Math.min(maxSize, 18 + Math.abs(randGauss()) * sigma));
    state.overlap = Math.random() < 0.6;
    manualColors.clear();
    refreshControls();
    applyBg();
    render();
  }

  function initBg() {
    const sw = document.getElementById("bg-swatch");
    const tx = document.getElementById("bg-hex");
    if (!sw || !tx) return;
    sw.value = state.bg; sw.setAttribute("value", state.bg);
    tx.value = state.bg; tx.setAttribute("value", state.bg);
    sw.addEventListener("input", () => {
      recordHistory();
      state.bg = sw.value.toUpperCase(); tx.value = state.bg; tx.classList.remove("bad");
      manualColors.clear();    // bg changed → the fix re-applies to every color
      applyBg();
      if (a11yFix) render();   // adjusted palette depends on the bg's text color
    });
    tx.addEventListener("input", () => {
      const norm = normalizeHex(tx.value);
      if (norm) {
        recordHistory(); state.bg = norm; sw.value = norm; tx.classList.remove("bad");
        manualColors.clear();
        applyBg();
        if (a11yFix) render();
      }
      else tx.classList.add("bad");
    });
    tx.addEventListener("blur", () => {
      if (!normalizeHex(tx.value)) { tx.value = state.bg; tx.classList.remove("bad"); }
    });

    const fix = document.getElementById("a11y-fix");
    if (fix) {
      try { a11yFix = localStorage.getItem("confetri-a11yfix") === "1"; } catch (e) {}
      fix.checked = a11yFix;
      fix.addEventListener("change", () => {
        a11yFix = fix.checked;
        try { localStorage.setItem("confetri-a11yfix", a11yFix ? "1" : "0"); } catch (e) {}
        manualColors.clear();   // re-applying the fix covers every color again
        render();   // re-scatter with (or without) the adjusted palette
      });
    }
  }

  // ---- live JSON snippet ----
  function updateSnippet() {
    const out = document.getElementById("snippet-out");
    if (!out) return;
    out.textContent =
      '<div\n' +
      '  data-memphisify\n' +
      '  data-colors="' + fxColors().join(",") + '"\n' +
      '  data-background="' + state.bg + '"\n' +
      '  data-density="' + state.density + '"\n' +
      '  data-size="' + state.size + '"\n' +
      '  data-overlap="' + state.overlap + '">\n' +
      '  <span style="font-size:48px">hello world</span>\n' +
      '</div>\n' +
      '\n' +
      '<script type="module">\n' +
      "import { memphisify } from 'https://unpkg.com/memphisify/dist/index.js';\n" +
      '\n' +
      'document.querySelectorAll(\'[data-memphisify]\').forEach(el => memphisify(el));\n' +
      '<\/script>';
    saveState();
    renderContrast();
  }

  function bindSlider(name, fn) {
    const el = document.getElementById("ctl-" + name);
    if (el) el.addEventListener("input", () => fn(parseFloat(el.value)));
    return el;
  }

  function updateOverlapUI() {
    document.querySelectorAll("#overlap-seg .seg-btn").forEach((b) => {
      b.classList.toggle("on", (b.dataset.overlap === "true") === state.overlap);
    });
  }

  function init() {
    loadState();
    try {
      if (localStorage.getItem("confetri-theme") === "light")
        document.documentElement.setAttribute("data-theme", "light");
    } catch (e) {}

    bindSlider("density", (v) => { recordHistory(); state.density = v; setText("val-density", v.toFixed(1)); render(); });
    bindSlider("size", (v) => { recordHistory(); state.size = v; setText("val-size", Math.round(v) + "px"); render(); });

    document.querySelectorAll("#overlap-seg .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.overlap === "true";
        if (val === state.overlap) return;
        recordHistory();
        state.overlap = val;
        updateOverlapUI();
        render();
      });
    });
    updateOverlapUI();

    document.getElementById("add-color").addEventListener("click", addColor);
    stage.addEventListener("click", render);
    const triBtn = document.getElementById("tri-button");
    if (triBtn) triBtn.addEventListener("click", render);
    const iconBtn = document.getElementById("tri-icon-btn");
    if (iconBtn) iconBtn.addEventListener("click", render);

    const exportBtn = document.getElementById("export-btn");
    const exportMenu = document.getElementById("export-menu");
    function closeExport() {
      if (exportMenu) exportMenu.hidden = true;
      if (exportBtn) exportBtn.classList.remove("open");
    }
    if (exportBtn && exportMenu) {
      exportBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = exportMenu.hidden;
        exportMenu.hidden = !willOpen;
        exportBtn.classList.toggle("open", willOpen);
      });
      let exportFmt = "svg";
      const fmtRow = document.getElementById("export-format-row");
      if (fmtRow) {
        fmtRow.addEventListener("click", (e) => {
          e.stopPropagation();
          const btn = e.target.closest(".fmt-btn");
          if (!btn) return;
          exportFmt = btn.dataset.fmt;
          fmtRow.querySelectorAll(".fmt-btn").forEach((b) => b.classList.toggle("on", b === btn));
        });
      }
      let exportW = 500, exportH = 500;
      const sizeRow = document.getElementById("export-size-row");
      if (sizeRow) {
        sizeRow.addEventListener("click", (e) => {
          e.stopPropagation();
          const btn = e.target.closest(".fmt-btn");
          if (!btn) return;
          exportW = parseInt(btn.dataset.w, 10);
          exportH = parseInt(btn.dataset.h, 10);
          sizeRow.querySelectorAll(".fmt-btn").forEach((b) => b.classList.toggle("on", b === btn));
        });
      }
      const downloadBtn = document.getElementById("export-download");
      if (downloadBtn) {
        downloadBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const transparent = !!(document.getElementById("export-transparent") || {}).checked;
          exportImage(exportW, exportH, transparent, exportFmt);
          closeExport();
        });
      }
      const transRow = document.getElementById("export-transparent-row");
      if (transRow) transRow.addEventListener("click", (e) => e.stopPropagation());
      document.addEventListener("click", closeExport);
    }

    const undoBtn = document.getElementById("undo-btn");
    if (undoBtn) undoBtn.addEventListener("click", undo);
    updateUndoBtn();
    const randomBtn = document.getElementById("random-btn");
    if (randomBtn) randomBtn.addEventListener("click", randomizeAll);
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z") && !e.shiftKey) {
        const t = e.target;
        if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) return;
        e.preventDefault();
        undo();
      }
    });

    const themeToggle = document.getElementById("theme-toggle");
    if (themeToggle) themeToggle.addEventListener("click", () => {
      const isLight = document.documentElement.getAttribute("data-theme") === "light";
      const next = isLight ? "dark" : "light";
      if (next === "light") document.documentElement.setAttribute("data-theme", "light");
      else document.documentElement.removeAttribute("data-theme");
      try { localStorage.setItem("confetri-theme", next); } catch (e) {}
    });

    const copyBtn = document.getElementById("copy-snippet");
    if (copyBtn) copyBtn.addEventListener("click", () => {
      const out = document.getElementById("snippet-out");
      if (!out) return;
      const lbl = copyBtn.querySelector("span");
      navigator.clipboard.writeText(out.textContent).then(() => {
        if (lbl) lbl.textContent = "Copied";
        copyBtn.classList.add("copied");
        clearTimeout(copyBtn._t);
        copyBtn._t = setTimeout(() => {
          if (lbl) lbl.textContent = "Copy";
          copyBtn.classList.remove("copied");
        }, 1400);
      });
    });

    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(render, 120); });

    // npm install dropdown
    const npmBtn = document.getElementById("npm-btn");
    const npmMenu = document.getElementById("npm-menu");
    const npmCopy = document.getElementById("npm-copy");
    function closeNpm() {
      if (npmMenu) npmMenu.hidden = true;
      if (npmBtn) npmBtn.setAttribute("aria-expanded", "false");
    }
    if (npmBtn && npmMenu) {
      npmBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = npmMenu.hidden;
        npmMenu.hidden = !willOpen;
        npmBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      });
      npmMenu.addEventListener("click", (e) => e.stopPropagation());
      document.addEventListener("click", closeNpm);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeNpm(); });
    }
    if (npmCopy) npmCopy.addEventListener("click", () => {
      const cmd = document.getElementById("npm-cmd");
      navigator.clipboard.writeText(cmd ? cmd.textContent : "npm install memphisify").then(() => {
        npmCopy.classList.add("copied");
        clearTimeout(npmCopy._t);
        npmCopy._t = setTimeout(() => npmCopy.classList.remove("copied"), 1400);
      });
    });

    // seed control values
    const dEl = document.getElementById("ctl-density");
    const sEl = document.getElementById("ctl-size");
    if (dEl) dEl.value = state.density;
    if (sEl) sEl.value = state.size;
    setText("val-density", state.density.toFixed(1));
    setText("val-size", Math.round(state.size) + "px");

    renderColors();
    updateBrandDots();
    initBg();
    applyBg();
    render();
    renderTabs();

    // info helper: position tooltip with fixed coords so it escapes the scroll container
    document.querySelectorAll(".info-wrap").forEach((wrap) => {
      const btn = wrap.querySelector(".info-btn");
      const pop = wrap.querySelector(".info-pop");
      if (!btn || !pop) return;
      const place = () => {
        const r = btn.getBoundingClientRect();
        const w = pop.offsetWidth || 250;
        let left = r.right - w;
        if (left < 8) left = 8;
        pop.style.left = left + "px";
        pop.style.top = (r.bottom + 9) + "px";
      };
      wrap.addEventListener("mouseenter", place);
      wrap.addEventListener("focusin", place);
    });
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
