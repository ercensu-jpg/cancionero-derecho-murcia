/* 2.4 · Notas personales sobre las partituras (PDF o imagen) del modo estudio.
 * Encima de cada página va una capa vectorial (SVG) transparente: la partitura original no se toca. Coordenadas relativas al
 * ancho de la página (0–1000), así que las notas quedan en su sitio con cualquier zoom, giro o dispositivo.
 * Se guardan solo en este dispositivo (IndexedDB «tunapp-notas»); se pasan a otro con una copia (.json).
 *
 * Entrada: el lápiz óptico (y el ratón) escribe siempre. El dedo mueve la página si se ha usado un lápiz; si no, escribe con uno
 * y mueve con dos. Mientras el lápiz está cerca o apoyado, los toques de la mano no hacen nada (palma).
 *
 * Datos por documento: { id, song, title, updated, pages: { "1": [ {i, t:"p"|"h", c, w, d:[x,y,p,…]} | {i, t:"s", s, c, z, x, y} ] } } */
(function () {
  "use strict";
  var PREF = "derechoMurcia.notas", NS = "http://www.w3.org/2000/svg";
  var PEN = ["#d0161d", "#1450c8", "#0b7a34", "#111111"], HI = ["#ffd400", "#ff7ab8", "#66d96b", "#5cc4ff"];
  var W = { p: [1.6, 3, 5.5], h: [12, 20, 32], s: [22, 30, 44], e: [5, 11, 22] };
  var STAMPS = [["pp", "pp"], ["p", "p"], ["mp", "mp"], ["mf", "mf"], ["f", "f"], ["ff", "ff"], ["<", "Creciendo (regulador)"], [">", "Disminuyendo (regulador)"], ["cresc.", "cresc."], ["dim.", "dim."], ["’", "Respiración"], ["► entra", "Entrada"], ["¡ojo!", "¡Ojo!"]];
  var X = null, on = false, doc = "", meta = {}, DOCS = {}, undo = [], redo = [], cur = null, live = null, lctx = null, host = null, bar = null;
  var P = { tool: "p", col: { p: 0, h: 0, s: 0 }, size: { p: 1, h: 1, s: 1, e: 1 }, stamp: "p", pen: false, finger: null, hide: false };
  var near = false, nearT = 0, penDown = false, pan = null;
  var $ = function (id) { return document.getElementById(id); };
  try { Object.assign(P, JSON.parse(localStorage.getItem(PREF) || "{}")); } catch (e) { /* por defecto */ }
  function savePref() { try { localStorage.setItem(PREF, JSON.stringify(P)); } catch (e) { /* nada */ } }
  function fingerDraws() { return P.finger === null ? !P.pen : P.finger; }
  function r1(n) { return Math.round(n * 10) / 10; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ---------------------------------------------------------------- guardado en el dispositivo */
  var dbp = null, saveT = 0, dirty = {};
  function db() {
    if (!dbp) dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error("idb"));
      var q = indexedDB.open("tunapp-notas", 1);
      q.onupgradeneeded = function () { q.result.createObjectStore("docs", { keyPath: "id" }); };
      q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); };
    });
    return dbp;
  }
  function tx(mode, f) {
    return db().then(function (d) { return new Promise(function (res, rej) {
      var t = d.transaction("docs", mode), q = f(t.objectStore("docs"));
      t.oncomplete = function () { res(q && q.result); }; t.onerror = t.onabort = function () { rej(t.error); };
    }); });
  }
  function load(id) {
    if (!DOCS[id]) DOCS[id] = tx("readonly", function (s) { return s.get(id); }).catch(function () { return null; }).then(function (d) { d = d || { id: id, song: "", title: "", pages: {} }; load.now[id] = d; return d; });
    return DOCS[id];
  }
  load.now = {};
  function flush() {
    clearTimeout(saveT); var ids = Object.keys(dirty); dirty = {};
    return Promise.all(ids.map(function (id) {
      var d = load.now[id]; if (!d) return null;
      return tx("readwrite", function (s) { return count(d) ? s.put(d) : s.delete(id); });
    })).catch(function () { X.toast("No se han podido guardar las notas en este dispositivo"); });
  }
  function touch(id) { var d = load.now[id]; d.updated = Date.now(); if (meta.id === id) { d.song = meta.song; d.title = meta.title; } dirty[id] = 1; clearTimeout(saveT); saveT = setTimeout(flush, 250); if (window.Sync) Sync.changed(); }
  function count(d) { return Object.keys((d && d.pages) || {}).reduce(function (n, k) { return n + d.pages[k].length; }, 0); }

  /* ---------------------------------------------------------------- trazo → curva (igual en pantalla y al imprimir) */
  function seg(a, i) {   // tramo del punto i: de la mitad anterior a la mitad siguiente
    var n = a.length / 3, x = a[i * 3], y = a[i * 3 + 1];
    if (n === 1) return ["M" + x + " " + y, "l.01 0"];
    var s = i ? r1((a[i * 3 - 3] + x) / 2) + " " + r1((a[i * 3 - 2] + y) / 2) : x + " " + y;
    return ["M" + s, i < n - 1 ? "Q" + x + " " + y + " " + r1((x + a[i * 3 + 3]) / 2) + " " + r1((y + a[i * 3 + 4]) / 2) : "L" + x + " " + y];
  }
  function lw(it, i) { return it.t === "h" ? it.w : r1(it.w * (0.5 + Math.round(it.d[i * 3 + 2] * 5) / 5)); }
  function runs(it) {
    var out = [], n = it.d.length / 3;
    for (var i = 0; i < n; i++) { var w = lw(it, i), s = seg(it.d, i), l = out[out.length - 1]; if (l && l.w === w) l.d += s[1]; else out.push({ w: w, d: s[0] + s[1] }); }
    return out;
  }
  function hair(it) { var a = it.z * 1.6, b = it.z * 0.3, l = it.s === "<" ? -1 : 1; return "M" + r1(it.x - a * l) + " " + r1(it.y - b) + "L" + r1(it.x + a * l) + " " + it.y + "L" + r1(it.x - a * l) + " " + r1(it.y + b); }
  function isHair(it) { return it.s === "<" || it.s === ">"; }
  function font(it) { return (/^[►¡]/.test(it.s) ? "700 " : "italic 700 ") + (it.s === "’" ? it.z * 2 : /^[►¡]/.test(it.s) ? it.z * 0.7 : it.z) + "px " + (/^[►¡]/.test(it.s) ? "Arial, sans-serif" : "Georgia, 'Times New Roman', serif"); }
  function dy(it) { return it.s === "’" ? it.z * 1.05 : it.z * 0.3; }

  /* ---------------------------------------------------------------- pantalla */
  function node(it) {
    var g = document.createElementNS(NS, "g"); g.setAttribute("data-i", it.i);
    var path = function (d, w, c) { var p = document.createElementNS(NS, "path"); p.setAttribute("d", d); p.setAttribute("stroke", c); p.setAttribute("stroke-width", w); g.appendChild(p); };
    if (it.t !== "s") { g.setAttribute("class", "nt-" + it.t); runs(it).forEach(function (r) { path(r.d, r.w, it.c); }); }
    else if (isHair(it)) { path(hair(it), 6, "#fff"); path(hair(it), 2.4, it.c); }
    else {
      var t = document.createElementNS(NS, "text"); t.setAttribute("x", it.x); t.setAttribute("y", r1(it.y + dy(it))); t.setAttribute("fill", it.c); t.setAttribute("style", "font:" + font(it)); t.textContent = it.s; g.appendChild(t);
    }
    return g;
  }
  function draw(svg) {
    var d = load.now[svg.dataset.doc]; svg.textContent = "";
    if (d && !P.hide) (d.pages[svg.dataset.n] || []).forEach(function (it) { svg.appendChild(node(it)); });
  }
  function svgOf(n) { return host && host.querySelector('.ntsvg[data-n="' + n + '"]'); }
  function drawAll() { if (host) Array.prototype.forEach.call(host.querySelectorAll(".ntsvg"), draw); }
  /* La llama el modo estudio al pintar cada página. */
  function page(el, id, n) {
    var wrap = el.parentNode, old = wrap.querySelector(".ntsvg"); if (old) old.remove();
    var s = document.createElementNS(NS, "svg"); s.setAttribute("class", "ntsvg"); s.dataset.doc = id; s.dataset.n = n; s.setAttribute("aria-hidden", "true"); s.setAttribute("preserveAspectRatio", "none");
    var fit = function () { var w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return; s.setAttribute("viewBox", "0 0 1000 " + r1(1000 * h / w)); s.style.left = el.offsetLeft + "px"; s.style.top = el.offsetTop + "px"; s.style.width = w + "px"; s.style.height = h + "px"; };
    fit(); if (window.ResizeObserver) new ResizeObserver(fit).observe(el);
    wrap.appendChild(s); load(id).then(function () { draw(s); });
  }
  /* Para imprimir: dibuja las notas sobre la página ya pintada en un lienzo. */
  function paint(cx, id, n, w) {
    return load(id).then(function (d) {
      if (P.hide) return; cx.save(); cx.scale(w / 1000, w / 1000); cx.lineCap = cx.lineJoin = "round"; cx.textAlign = "center";
      (d.pages[n] || []).forEach(function (it) {
        cx.strokeStyle = cx.fillStyle = it.c; cx.globalAlpha = it.t === "h" ? 0.45 : 1; cx.globalCompositeOperation = it.t === "h" ? "multiply" : "source-over";
        if (it.t !== "s") runs(it).forEach(function (r) { cx.lineWidth = r.w; cx.stroke(new Path2D(r.d)); });
        else if (isHair(it)) { cx.lineWidth = 2.4; cx.stroke(new Path2D(hair(it))); }
        else { cx.font = font(it); cx.lineWidth = 5; cx.strokeStyle = "#fff"; cx.strokeText(it.s, it.x, it.y + dy(it)); cx.fillText(it.s, it.x, it.y + dy(it)); }
      });
      cx.restore();
    });
  }

  /* ---------------------------------------------------------------- cambios, deshacer y rehacer */
  function set(n, arr, keep) {   // las listas no se modifican: cada cambio crea otra, y deshacer es volver a la anterior
    var d = load.now[doc]; if (!keep) { undo.push([n, d.pages[n] || []]); if (undo.length > 100) undo.shift(); redo = []; }
    if (arr.length) d.pages[n] = arr; else delete d.pages[n];
    touch(doc); var s = svgOf(n); if (s) draw(s); buttons();
  }
  function step(from, to) { var u = from.pop(); if (!u) return; to.push([u[0], load.now[doc].pages[u[0]] || []]); set(u[0], u[1], true); }

  /* ---------------------------------------------------------------- escribir */
  function at(e, c) { return [r1((e.clientX - c.r.left) * c.k), r1((e.clientY - c.r.top) * c.k)]; }
  function items(n) { return load.now[doc].pages[n] || []; }
  function hit(it, x, y, rad) {
    if (it.t === "s") { var hw = isHair(it) ? it.z * 1.6 : Math.max(it.z * 0.5, it.s.length * it.z * 0.27); return Math.abs(x - it.x) <= hw + rad && Math.abs(y - it.y) <= it.z * 0.6 + rad; }
    var d = it.d, R = rad + it.w / 2;
    for (var i = 0; i < d.length; i += 3) {
      var j = Math.min(i + 3, d.length - 3), ax = d[i], ay = d[i + 1], bx = d[j] - ax, by = d[j + 1] - ay, L = bx * bx + by * by, t = L ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / L)) : 0;
      if (Math.hypot(x - ax - bx * t, y - ay - by * t) <= R) return true;
    }
    return false;
  }
  function erase(c, x, y) {
    var x0 = c.x === undefined ? x : c.x, y0 = c.y === undefined ? y : c.y, n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 6)), left = c.arr;
    for (var i = 1; i <= n; i++) { var px = x0 + (x - x0) * i / n, py = y0 + (y - y0) * i / n; left = left.filter(function (it) { return !hit(it, px, py, W.e[P.size.e]); }); }
    c.x = x; c.y = y;
    if (left.length !== c.arr.length) { c.arr = left; var s = svgOf(c.n), keep = {}; left.forEach(function (it) { keep[it.i] = 1; }); Array.prototype.slice.call(s.childNodes).forEach(function (g) { if (!keep[g.getAttribute("data-i")]) g.remove(); }); }
  }
  function liveOn() {
    if (!live) { live = document.createElement("canvas"); live.className = "ntlive"; live.setAttribute("aria-hidden", "true"); document.body.appendChild(live); lctx = live.getContext("2d"); }
    var k = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(window.innerWidth * k), h = Math.round(window.innerHeight * k);
    if (live.width !== w || live.height !== h) { live.width = w; live.height = h; live.style.width = window.innerWidth + "px"; live.style.height = window.innerHeight + "px"; }
    live.dataset.k = k;
  }
  function liveClear() { if (live) { lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, live.width, live.height); } }
  /* Solo se dibuja lo nuevo, para que la tinta vaya pegada al lápiz. */
  function liveDraw(c) {
    var n = c.it.d.length / 3, k = +live.dataset.k;
    lctx.setTransform(k / c.k, 0, 0, k / c.k, c.r.left * k, c.r.top * k); lctx.strokeStyle = c.it.c; lctx.lineCap = lctx.lineJoin = "round";
    for (var i = Math.max(0, c.done - 1); i < n; i++) { var s = seg(c.it.d, i); lctx.lineWidth = lw(c.it, i); lctx.stroke(new Path2D(s[0] + s[1])); }
    c.done = n;
  }
  function add(c, e) {
    var p = at(e, c), d = c.it.d, l = d.length; if (l && Math.hypot(p[0] - d[l - 3], p[1] - d[l - 2]) < 0.8) return;
    d.push(p[0], p[1], e.pointerType === "pen" && e.pressure ? Math.round(Math.min(1, e.pressure) * 100) / 100 : 0.5);
  }
  function down(e) {
    if (!on) return;
    var pen = e.pointerType === "pen", mouse = e.pointerType === "mouse";
    if (pen && !P.pen) { P.pen = true; savePref(); bar.dataset.k = ""; modes(); if (P.finger === null) X.toast("Lápiz detectado: escribe con él y mueve la página con el dedo"); }
    if (pen) { penDown = true; hover(); if (cur && cur.type === "touch") abort(); }
    if (cur || (mouse && e.button !== 0) || (!pen && !mouse && (!fingerDraws() || !e.isPrimary || near))) return;
    var pg = e.target.closest && e.target.closest(".stpage"), s = pg && pg.querySelector(".ntsvg"); if (!s || !load.now[doc] || s.dataset.doc !== doc) return;
    e.preventDefault(); try { host.setPointerCapture(e.pointerId); } catch (x) { /* simulado */ }
    var r = s.getBoundingClientRect(), tool = pen && (e.button === 5 || e.buttons & 34) ? "e" : P.tool;   // goma del Surface Pen o botón lateral: borra
    var c = cur = { id: e.pointerId, type: e.pointerType, n: s.dataset.n, r: r, k: 1000 / r.width, tool: tool, t0: Date.now(), done: 0 };
    var p = at(e, c);
    if (tool === "e") { c.arr = items(c.n); erase(c, p[0], p[1]); }
    else if (tool === "s") {
      var z = W.s[P.size.s], old = items(c.n).filter(function (it) { return it.t === "s" && hit(it, p[0], p[1], 4); }).pop();   // tocar un sello lo mueve; si no, pone uno
      c.it = old ? Object.assign({}, old) : { i: uid(), t: "s", s: P.stamp, c: PEN[P.col.s], z: z, x: p[0], y: p[1] };
      c.off = [c.it.x - p[0], c.it.y - p[1]]; c.old = !!old; stampShow(c, s);
    } else { c.it = { i: uid(), t: tool, c: (tool === "h" ? HI : PEN)[P.col[tool]], w: W[tool][P.size[tool]], d: [] }; liveOn(); live.classList.toggle("hi", tool === "h"); add(c, e); liveDraw(c); }
  }
  function stampShow(c, s) { var o = s.querySelector('[data-i="' + c.it.i + '"]'), g = node(c.it); if (o) s.replaceChild(g, o); else s.appendChild(g); }
  function move(e) {
    if (e.pointerType === "pen" && on) hover();
    var c = cur; if (!c || e.pointerId !== c.id) return;
    e.preventDefault();
    var l = e.getCoalescedEvents ? e.getCoalescedEvents() : []; if (!l.length) l = [e];
    if (c.tool === "e") l.forEach(function (v) { var p = at(v, c); erase(c, p[0], p[1]); });
    else if (c.tool === "s") { var p = at(e, c); c.it.x = r1(p[0] + c.off[0]); c.it.y = r1(p[1] + c.off[1]); c.moved = true; stampShow(c, svgOf(c.n)); }
    else { l.forEach(function (v) { add(c, v); }); liveDraw(c); }
  }
  function up(e) {
    if (e.pointerType === "pen") { penDown = false; if (on) hover(); }
    var c = cur; if (!c || e.pointerId !== c.id) return;
    if (e.type === "pointercancel" && c.type === "touch") return abort();
    finish();
  }
  function finish() {
    var c = cur, all = items(c.n); cur = null;
    if (c.tool === "e") { if (c.arr.length !== all.length) set(c.n, c.arr); }
    else if (c.tool === "s") { if (!c.old) set(c.n, all.concat([c.it])); else if (c.moved) set(c.n, all.map(function (it) { return it.i === c.it.i ? c.it : it; })); }
    else { set(c.n, all.concat([c.it])); liveClear(); }
  }
  function abort() { var c = cur; cur = null; liveClear(); if (c) { var s = svgOf(c.n); if (s) draw(s); } }

  /* ---------------------------------------------------------------- lápiz, dedo y palma */
  function hover() { near = true; host.classList.add("ntnear"); clearTimeout(nearT); nearT = setTimeout(function () { if (penDown) return hover(); near = false; if (host) host.classList.remove("ntnear"); }, 600); }
  function mid(e) { var a = e.touches[0], b = e.touches[1]; return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }; }
  function tstart(e) {
    if (!on) return;
    var sty = Array.prototype.some.call(e.touches, function (t) { return t.touchType === "stylus"; });
    if (sty || penDown || near) { e.preventDefault(); e.stopPropagation(); return; }       // la mano apoyada no mueve ni amplía
    if (!fingerDraws()) return;                                                                 // el dedo se desplaza y amplía como siempre
    e.preventDefault();
    if (e.touches.length === 2) { if (cur) { if (Date.now() - cur.t0 > 400 && cur.tool !== "s") finish(); else abort(); } pan = Object.assign(mid(e), { kind: "" }); pan.x0 = pan.x; pan.y0 = pan.y; pan.d0 = pan.d; }
  }
  function tmove(e) {
    if (!on) return;
    if (penDown || near) { e.preventDefault(); e.stopPropagation(); return; }
    if (!fingerDraws() || e.touches.length !== 2 || !pan) return;
    var m = mid(e);
    if (!pan.kind) { var mv = Math.hypot(m.x - pan.x0, m.y - pan.y0), zz = Math.abs(m.d - pan.d0); if (Math.max(mv, zz) < 10) { e.preventDefault(); e.stopPropagation(); return; } pan.kind = zz > mv ? "zoom" : "pan"; }
    if (pan.kind === "pan") { e.preventDefault(); e.stopPropagation(); window.scrollBy(0, pan.y - m.y); host.scrollLeft += pan.x - m.x; pan.x = m.x; pan.y = m.y; }
  }
  function tend(e) { if (e.touches.length < 2) pan = null; }

  /* ---------------------------------------------------------------- barra de herramientas */
  var IC = {
    p: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>', h: '<path d="M8 14l8-10 4 3-7 10z"/><path d="M8 14l5 3-2 3H6z"/><path d="M3 22h18"/>',
    e: '<path d="M4 15L14 5l6 6-9 9H8z"/><path d="M9 10l6 6"/>', u: '<path d="M8 5L3 10l5 5"/><path d="M3 10h11a6 6 0 0 1 0 12h-3"/>', r: '<path d="M16 5l5 5-5 5"/><path d="M21 10H10a6 6 0 0 0 0 12h3"/>',
    d: '<path d="M9 12V5a2 2 0 0 1 4 0v6l5 1.5a2 2 0 0 1 1.5 2.3L18.5 21H10l-5-6a1.7 1.7 0 0 1 2.5-2.2L9 14z"/>'
  };
  function btn(a, k, l, inner) { return '<button type="button" ' + a + '="' + k + '" aria-label="' + l + '" title="' + l + '">' + (inner || '<svg viewBox="0 0 24 24" aria-hidden="true">' + IC[k] + "</svg>") + "</button>"; }
  function build() {
    bar = document.createElement("div"); bar.id = "ntBar"; bar.className = "ntbar"; bar.hidden = true; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Anotar en la partitura");
    bar.innerHTML = '<div class="ntrow">' + btn("data-t", "p", "Lápiz") + btn("data-t", "h", "Subrayador") + btn("data-t", "s", "Sellos", "<i>mf</i>") + btn("data-t", "e", "Goma: borra el trazo o sello que toca") + "<span></span>" + btn("data-a", "u", "Deshacer") + btn("data-a", "r", "Rehacer") + btn("data-a", "d", "Escribir con el dedo") + '<button type="button" data-a="ok" class="ntok">Listo</button></div><div class="ntrow ntopt"></div>';
    $("reader").insertBefore(bar, $("host"));
    bar.onclick = function (e) {
      var b = e.target.closest("button"); if (!b) return; var a = b.dataset;
      if (a.t) P.tool = a.t; if (a.c) P.col[P.tool] = +a.c; if (a.z) P.size[P.tool] = +a.z; if (a.s) P.stamp = a.s;
      if (a.a === "u") step(undo, redo); if (a.a === "r") step(redo, undo);
      if (a.a === "d") { P.finger = !fingerDraws(); X.toast(P.finger ? "El dedo escribe; mueve la página con dos dedos" : "El dedo mueve la página; escribe con el lápiz"); }
      if (a.a === "ok") { stop(); if (!P.told && !Sync.on() && Object.keys((load.now[doc] || { pages: {} }).pages).length) { P.told = true; savePref(); X.toast("Guardado en este dispositivo. Para verlo también en los demás: ⋯ › «Mis notas…»"); } return; }
      savePref(); modes();
    };
  }
  function buttons() { if (!bar) return; bar.querySelector('[data-a="u"]').disabled = !undo.length; bar.querySelector('[data-a="r"]').disabled = !redo.length; }
  function modes() {
    var t = P.tool, k = t + JSON.stringify([P.col[t], P.size[t], P.stamp]);
    Array.prototype.forEach.call(bar.querySelectorAll("[data-t]"), function (b) { b.setAttribute("aria-pressed", b.dataset.t === t ? "true" : "false"); });
    bar.querySelector('[data-a="d"]').setAttribute("aria-pressed", fingerDraws() ? "true" : "false");
    if (host) host.classList.toggle("ntfinger", on && fingerDraws());
    if (bar.dataset.k !== k) {
      bar.dataset.k = k; var o = bar.querySelector(".ntopt"), sl = o.scrollLeft, names = t === "h" ? ["Amarillo", "Rosa", "Verde", "Azul"] : ["Rojo", "Azul", "Verde", "Negro"];
      o.innerHTML = (t === "s" ? STAMPS.map(function (s) { return '<button type="button" class="ntst" data-s="' + X.esc(s[0]) + '" aria-label="' + X.esc(s[1]) + '" aria-pressed="' + (P.stamp === s[0]) + '">' + (s[0] === "’" ? "’ resp." : s[0] === "<" ? "&lt;" : X.esc(s[0])) + "</button>"; }).join("") : "") +
        (t === "e" ? '<small>Borra entero el trazo o sello que toca.</small>' : (t === "h" ? HI : PEN).map(function (c, i) { return '<button type="button" class="ntcol" data-c="' + i + '" aria-label="' + names[i] + '" aria-pressed="' + (P.col[t] === i) + '"><i style="background:' + c + '"></i></button>'; }).join("")) +
        ["Pequeño", "Mediano", "Grande"].map(function (l, i) { return '<button type="button" class="ntsz" data-z="' + i + '" aria-label="' + l + '" aria-pressed="' + (P.size[t] === i) + '"><i style="width:' + [5, 10, 17][i] + "px;height:" + [5, 10, 17][i] + 'px"></i></button>'; }).join("");
      o.scrollLeft = sl;
    }
    buttons();
  }
  function start(m) {
    if (on) return; meta = m; doc = m.id; undo = []; redo = []; on = true; P.hide = false; savePref();
    host.classList.add("noting"); document.body.classList.add("noting"); bar.hidden = false; bar.dataset.k = ""; modes(); liveOn();
    load(doc).then(drawAll);
    db().catch(function () { X.toast("Este navegador no deja guardar las notas: se perderán al cerrar"); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { /* nada */ });
  }
  function stop() {
    if (!on) return; if (cur) { if (cur.type === "touch") abort(); else finish(); }
    on = false; penDown = near = false; pan = null; clearTimeout(nearT); host.classList.remove("noting", "ntfinger", "ntnear"); document.body.classList.remove("noting"); bar.hidden = true; flush();
    if (live) { live.remove(); live = null; }
    if (X.onStop) X.onStop();
  }

  /* ---------------------------------------------------------------- «Mis notas»: ver u ocultar, copia y paso a otro dispositivo */
  function clean(o) {   // solo se acepta lo que la app sabe dibujar
    if (!o || o.format !== "tunapp-notas" || !Array.isArray(o.docs)) return null;
    return o.docs.map(cleanDoc).filter(function (d) { return d && count(d); });
  }
  function cleanDoc(d0) {
    var num = function (v) { return typeof v === "number" && isFinite(v) && Math.abs(v) < 20000; }, okS = STAMPS.map(function (s) { return s[0]; });
    return [d0].filter(function (d) { return d && typeof d.id === "string" && /^[a-z0-9]{4,40}$/i.test(d.id) && d.pages && typeof d.pages === "object"; }).map(function (d) {
      var pages = {};
      Object.keys(d.pages).forEach(function (n) {
        if (!/^\d{1,4}$/.test(n) || !Array.isArray(d.pages[n])) return;
        var l = d.pages[n].filter(function (it) {
          if (!it || typeof it.i !== "string" || !/^[a-z0-9]{4,30}$/.test(it.i) || !/^#[0-9a-f]{6}$/i.test(it.c)) return false;
          return it.t === "s" ? okS.indexOf(it.s) >= 0 && num(it.x) && num(it.y) && num(it.z) && it.z > 0 && it.z < 200 : (it.t === "p" || it.t === "h") && num(it.w) && it.w > 0 && it.w < 200 && Array.isArray(it.d) && it.d.length >= 3 && it.d.length % 3 === 0 && it.d.every(num);
        });
        if (l.length) pages[n] = l;
      });
      return { id: d.id, song: String(d.song || "").slice(0, 200), title: String(d.title || "").slice(0, 200), updated: +d.updated || Date.now(), pages: pages };
    })[0] || null;
  }
  function exportAll() {
    return flush().then(function () { return tx("readonly", function (s) { return s.getAll(); }); }).then(function (l) {
      if (!l.length) { X.toast("Todavía no tienes notas"); return; }
      var d = new Date(), name = "TunApp_mis_notas_" + d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2) + ".json", text = JSON.stringify({ format: "tunapp-notas", version: 1, exported: d.toISOString(), docs: l });
      var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (ios && navigator.canShare) { var f = new File([text], name, { type: "application/json" }); if (navigator.canShare({ files: [f] })) return navigator.share({ files: [f] }).catch(function (e) { if (e.name !== "AbortError") X.download(name, text); }); }
      X.download(name, text); X.toast("Copia de tus notas guardada en Descargas");
    }).catch(function () { X.toast("No se pudo preparar la copia"); });
  }
  function importText(text) {   // une: añade lo que falta y no borra nada de lo que ya hay
    var l = null; try { l = clean(JSON.parse(text)); } catch (e) { l = null; }
    if (!l) return Promise.reject(new Error("Este archivo no es una copia de notas de TunApp"));
    var added = 0;
    return flush().then(function () { return Promise.all(l.map(function (d) {
      return load(d.id).then(function (mine) {
        Object.keys(d.pages).forEach(function (n) {
          var have = {}; (mine.pages[n] || []).forEach(function (it) { have[it.i] = 1; });
          var nw = d.pages[n].filter(function (it) { return !have[it.i]; }); added += nw.length; if (nw.length) mine.pages[n] = (mine.pages[n] || []).concat(nw);
        });
        mine.song = mine.song || d.song; mine.title = mine.title || d.title; mine.updated = Date.now(); dirty[d.id] = 1; if (window.Sync) Sync.changed();
      });
    })); }).then(flush).then(function () { drawAll(); return { docs: l.length, added: added }; });
  }
  function panel(m) {
    var go = m ? load(m.id) : Promise.resolve(null);
    go.then(function (d) {
      var n = d ? count(d) : 0;
      X.overlay('<h2 id="ovTitle">Mis notas</h2><p>Tus notas <b>solo las ves tú</b>' + (Sync.on() ? " y se guardan <b>con tu código</b>, iguales en todos tus dispositivos." : ", y ahora se guardan <b>solo en este dispositivo</b>.") + "</p>" +
        '<p><button type="button" id="ntSync">' + (Sync.on() ? "Mi código" : "Tenerlas en todos mis dispositivos") + "</button></p>" +
        '<p><button type="button" id="ntHide">' + (P.hide ? "Mostrar mis notas" : "Ocultar mis notas") + "</button></p>" +
        "<h3>Copia en un archivo</h3>" + '<p class="count">' + (Sync.on() ? "Por si quieres guardar una copia aparte." : "Si no usas código y borras la app o cambias de tablet, las notas se pierden.") + " Al cargar una copia, se añade a lo que ya haya, sin borrar nada.</p>" +
        '<p><button type="button" id="ntExp">Guardar una copia</button> <button type="button" id="ntImp">Cargar una copia</button><input type="file" id="ntFile" accept=".json,application/json" hidden></p>' +
        (n ? '<p><button type="button" id="ntDel">Borrar mis notas de esta partitura (' + n + ")</button></p>" : "") + '<p><button type="button" data-close>Cerrar</button></p>', function (o, close) {
        $("ntHide").onclick = function () { P.hide = !P.hide; savePref(); drawAll(); close(); X.toast(P.hide ? "Notas ocultas" : "Notas a la vista"); };
        $("ntSync").onclick = Sync.panel;
        $("ntExp").onclick = exportAll;
        $("ntImp").onclick = function () { $("ntFile").click(); };
        $("ntFile").onchange = function () { var f = this.files[0]; if (!f) return; if (f.size > 5e7) { X.toast("El archivo es demasiado grande"); return; } f.text().then(importText).then(function (r) { close(); X.toast(r.added ? "Notas cargadas: " + r.added + " en " + r.docs + (r.docs === 1 ? " partitura" : " partituras") : "Ya tenías todas esas notas"); }, function (e) { X.toast(e.message || "No se pudo cargar la copia"); }); };
        if ($("ntDel")) $("ntDel").onclick = function () { if (!window.confirm("¿Borrar todas tus notas de esta partitura? No se puede deshacer.")) return; d.pages = {}; undo = []; redo = []; dirty[m.id] = 1; if (window.Sync) Sync.changed(); flush().then(function () { drawAll(); close(); X.toast("Notas borradas"); }); };
      }, { wide: true });
    });
  }
  function key(e) {
    if (!on) return false;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) step(redo, undo); else step(undo, redo); return true; }
    if (e.key === "Escape") { stop(); return true; }
    return false;
  }

  /* 2.5 · Lo que usa sync.js para llevar las notas a los demás dispositivos. */
  function ready() {   // carga en memoria todo lo que hay guardado
    return flush().then(function () { return tx("readonly", function (s) { return s.getAll(); }); }).catch(function () { return []; }).then(function (l) { return Promise.all((l || []).map(function (d) { return load(d.id); })); });
  }
  function apply(id, d) {
    var put = function (m) {
      if (on && doc === id && JSON.stringify(m.pages) !== JSON.stringify(d.pages)) { undo = []; redo = []; }   // deshacer volvería a una versión sin lo que acaba de llegar
      m.pages = JSON.parse(JSON.stringify(d.pages)); m.song = m.song || d.song; m.title = m.title || d.title; m.updated = Date.now(); dirty[id] = 1; flush(); drawAll(); if (on) buttons();
    };
    if (!load.now[id]) { load.now[id] = { id: id, song: "", title: "", pages: {} }; DOCS[id] = Promise.resolve(load.now[id]); }
    put(load.now[id]);
  }

  window.Notas = {
    ready: ready, apply: apply, ids: function () { return Object.keys(load.now).filter(function (i) { return count(load.now[i]); }); },
    data: function (id) { if (cur && doc === id) return null; var d = load.now[id]; return d ? { id: id, song: d.song, title: d.title, pages: d.pages } : { id: id, song: "", title: "", pages: {} }; },
    cleanOne: function (d) { return cleanDoc(d) || { id: "", song: "", title: "", pages: {} }; },
    init: function (ctx) {
      X = ctx; host = $("stDocHost"); build();
      host.addEventListener("pointerdown", down); host.addEventListener("pointermove", move); host.addEventListener("pointerup", up); host.addEventListener("pointercancel", up);
      host.addEventListener("pointerover", function (e) { if (on && e.pointerType === "pen") hover(); });
      host.addEventListener("touchstart", tstart, { passive: false, capture: true }); host.addEventListener("touchmove", tmove, { passive: false, capture: true });
      host.addEventListener("touchend", tend, true); host.addEventListener("touchcancel", tend, true);
      ["contextmenu", "dragstart", "selectstart"].forEach(function (t) { host.addEventListener(t, function (e) { if (on) e.preventDefault(); }); });
      document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden" && saveT) flush(); });
      window.addEventListener("pagehide", flush);
    },
    page: page, paint: paint, start: start, stop: stop, key: key, panel: panel,
    active: function () { return on; }, doc: function () { return on ? doc : ""; },
    has: function (id) { return load(id).then(function (d) { return !P.hide && count(d) > 0; }); },
    blocks: function (e) { return on && (e.pointerType !== "touch" || fingerDraws()); },   // toques que no deben pasar página
    _import: importText, _state: function () { return { on: on, prefs: P, undo: undo.length, redo: redo.length, data: load.now[doc], near: near }; }
  };
})();
