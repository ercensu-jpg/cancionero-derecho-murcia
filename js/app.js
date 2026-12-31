/* Cancionero digital · Tuna de Derecho de Murcia · aplicación instalable (PWA)
 * - Acceso con clave: el contenido está cifrado (js/vault.js); dos perfiles: usuario y administrador.
 * - Solo el administrador puede publicar cambios: necesita su clave y un token de GitHub que
 *   se guarda cifrado únicamente en su dispositivo.
 */
(function () {
  "use strict";
  var CFG = { owner: "ercensu-jpg", repo: "cancionero-derecho-murcia", branch: "main", path: "data/vault.json" };
  var APPVER = "2.10";
  var $ = function (id) { return document.getElementById(id); };
  var qa = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  var esc = Render.esc;
  var norm = function (s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var collator = (window.Intl && Intl.Collator) ? new Intl.Collator("es", { sensitivity: "base" }) : null;
  var cmp = function (a, b) { return collator ? collator.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0); };
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  var STATUS = ["Pendiente", "Aprendiendo", "Dominada"];
  var KEY = "derechoMurcia.v3", SESS = "derechoMurcia.session", TOK = "derechoMurcia.ghtoken";
  var DEF = { home: "az", mode: "learn", night: false, diagrams: true, fingers: true, fresh: true, fit: true,
    awake: true, size: 18, weight: 500, lh: 1.2, cols2: false, review: false };
  var LIM = { size: [12, 40], lh: [1, 1.8] };

  /* ------------------------------------------------------------ estado de contenido */
  var VAULT = null, SESSION = null, C = null, PENDING_ADMIN_PW = null, mediaReady = false;
  var FIX = {}, FIXVIEW = {};   // correcciones de organizadores por canción (2.9: valen al momento) y «ver original»
  var EXTRA = [];   // canciones enviadas por organizadores (Cloudflare), 2.9: valen como las demás
  /* La corrección vigente de una canción. Si el administrador ya la guardó dentro del cancionero (fixFrom, a fecha fixAt), manda el
     cancionero, salvo que alguien la haya vuelto a corregir después. */
  function fixOf(id) { var f = FIX[id], o = C.songs[id]; return f && o && (o.fixFrom !== f.item || (o.fixAt && verOf(f) > o.fixAt)) ? f : null; }
  function verOf(x) { return x.edited || x.created; }
  function isFresh(m) { return !!m.collab && Date.now() - (m.created || 0) < 30 * 86400000; }
  function songOf(id) {
    var f = fixOf(id); if (f && !FIXVIEW[id]) return Object.assign({}, C.songs[id], { rows: mergeRows(C.songs[id].rows, f.song.rows), fixed: true });
    if (C.songs[id]) return C.songs[id]; var x = EXTRA.filter(function (e) { return e.id === id; })[0]; return x ? x.song : null; }    // cofre, {role, raw, key}, contenido descifrado
  var SONGS = [], BY = {}, BYNUM = {}, DB = null, DIRTY = false, PENDING_VAULT = null;

  function buildIndex() {
    SONGS = C.catalog.filter(function (m) { return !m.retired; }).sort(function (a, b) { return a.order - b.order; });
    var merged = {}, alias = {}; C.catalog.forEach(function (m) { if (m.fromItem) { merged[m.fromItem] = 1; alias[m.id] = "col-" + m.fromItem; } });
    Media.setAliases(alias);
    var ex = EXTRA.filter(function (e) { return !merged[e.item]; });
    if (ex.length) {
      DB = { chords: C.chords, aliases: C.aliases };
      ex.forEach(function (e) {
        var g = autoGroup(e.id).group, last = SONGS.filter(function (m) { return m.group === g; });
        e.m = { id: e.id, num: 0, title: e.title, group: g, pos: last.length + 1, order: (last.length ? last[last.length - 1].order : 0) + 0.5, pages: [], collab: true, item: e.item, who: e.who, by: e.by, created: e.created };
        SONGS.push(e.m);
      });
      SONGS.sort(function (a, b) { return a.order - b.order; });
    }
    BY = {}; BYNUM = {};
    DB = { chords: C.chords, aliases: C.aliases };
    var union = [];
    SONGS.forEach(function (m, k) {
      BY[m.id] = m; BYNUM[m.num] = m.id; m.seq = k + 1; m.total = SONGS.length;
      var s = songOf(m.id);
      if (s) {
        m.has = 1; m.chordsIds = Render.chordIds(s, DB);
        m.fresh = m.chordsIds.filter(function (c) { return union.indexOf(c) < 0; });
        m.diff = Render.difficulty(m.chordsIds, DB);
        m.review = 0; m.anchors = 0;
        s.rows.forEach(function (r) { (r.chords || []).forEach(function (c) { if (c.i !== undefined) m.anchors++; if (c.r) m.review++; }); });
        m.chordsIds.forEach(function (c) { if (union.indexOf(c) < 0) union.push(c); });
      } else {
        m.has = 0; m.chordsIds = []; m.fresh = []; m.diff = "pendiente";
        (m.v05_chords || []).forEach(function (c) { if (union.indexOf(c) < 0) union.push(c); });
      }
    });
    var n = SONGS.filter(function (s) { return s.has; }).length;
    $("homeSub").textContent = SONGS.length + " canciones · " + C.groups.length + " grupos · " + n + " fichas disponibles";
    $("fineprint").textContent = "Cancionero rev. " + VAULT.rev + " (" + VAULT.updated.slice(0, 10) + ") · app " + APPVER +
      " · perfil " + profile() + ". Uso interno de la Tuna de Derecho de Murcia.";
    $("brandSub").textContent = SESSION.role === "admin" ? "Cancionero · administrador" : "Cancionero · Tuna de Derecho de Murcia";
    $("editSong").hidden = SESSION.role !== "admin";
  }

  /* ------------------------------------------------------------ persistencia personal */
  var canPersist = true;
  function emptyStore() { return { v: 3, prefs: Object.assign({}, DEF), fav: [], status: {}, sets: [], last: "" }; }
  function cleanPrefs(p) {
    var o = Object.assign({}, DEF);
    if (!p || typeof p !== "object") return o;
    ["night", "diagrams", "fingers", "fresh", "fit", "awake", "cols2", "review"].forEach(function (k) { if (typeof p[k] === "boolean") o[k] = p[k]; });
    if (["az", "groups", "fav"].indexOf(p.home) >= 0) o.home = p.home;
    if (p.home === "all") o.home = "groups";
    if (["learn", "perform", "sing"].indexOf(p.mode) >= 0) o.mode = p.mode;
    if (["learn", "perform", "sing"].indexOf(p.view) >= 0) o.mode = p.view;
    if (typeof p.size === "number" && p.size >= LIM.size[0] && p.size <= LIM.size[1]) o.size = p.size;
    if ([400, 500, 700].indexOf(p.weight) >= 0) o.weight = p.weight;
    if (typeof p.lh === "number" && p.lh >= LIM.lh[0] && p.lh <= LIM.lh[1]) o.lh = Math.round(p.lh * 100) / 100;
    return o;
  }
  function cleanData(d, numeric) {
    var rep = { ignored: 0 };
    var id = function (x) {
      if (numeric || typeof x === "number" || /^\d+$/.test(String(x))) return BYNUM[+x] || null;
      return BY[x] ? x : null;
    };
    var out = emptyStore();
    out.prefs = cleanPrefs(d.prefs || (typeof d.night === "boolean" ? { night: d.night } : null));
    if (Array.isArray(d.fav)) d.fav.forEach(function (x) { var i = id(x); if (i && out.fav.indexOf(i) < 0) out.fav.push(i); else rep.ignored++; });
    if (d.status && typeof d.status === "object") Object.keys(d.status).forEach(function (k) {
      var i = id(k), v = +d.status[k];
      if (i && (v === 0 || v === 1 || v === 2)) { if (v) out.status[i] = v; } else rep.ignored++;
    });
    var sets = d.sets;
    if (sets && !Array.isArray(sets) && typeof sets === "object") sets = Object.keys(sets).map(function (n) { return { name: n, items: d.sets[n] }; });
    if (Array.isArray(sets)) sets.forEach(function (s) {
      if (!s || typeof s.name !== "string" || !s.name.trim() || !Array.isArray(s.items)) { rep.ignored++; return; }
      var name = s.name.trim().slice(0, 60);
      if (out.sets.some(function (x) { return x.name === name; })) { rep.ignored++; return; }
      var items = [];
      s.items.forEach(function (x) { var i = id(x); if (i && items.indexOf(i) < 0) items.push(i); else rep.ignored++; });
      out.sets.push({ name: name, items: items });
    });
    var l = id(d.last); if (l) out.last = l;
    out._rep = rep;
    return out;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } }
  function loadStore() {
    try { var t = "__t" + Date.now(); localStorage.setItem(t, "1"); localStorage.removeItem(t); } catch (e) { canPersist = false; return emptyStore(); }
    try {
      var raw = lsGet(KEY);
      if (raw) { var s = cleanData(JSON.parse(raw), false); delete s._rep; return s; }
      var old = lsGet("derechoMurciaV2");
      if (old) { var m = cleanData(JSON.parse(old), true); delete m._rep; m.migrated = "v0.5"; return m; }
    } catch (e) { /* datos dañados */ }
    return emptyStore();
  }
  var store = emptyStore(), prefs = store.prefs;
  function save() {
    if (!canPersist) return;
    if (!lsSet(KEY, JSON.stringify({ v: 3, prefs: prefs, fav: store.fav, status: store.status, sets: store.sets, last: store.last }))) { canPersist = false; $("persistWarn").hidden = false; }
    var u = JSON.stringify([store.fav, store.status, store.sets]);   // solo si cambia algo que viaja (no por abrir una canción)
    if (window.Sync && !save.quiet && save.u !== undefined && save.u !== u) Sync.changed();
    save.u = u;
  }

  /* ------------------------------------------------------------ utilidades UI */
  var toastT;
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("on"); }, 2600); }
  function code(s) { return "G" + s.group + "·" + pad(s.pos); }
  function groupName(n) { return C.groups[n - 1] ? C.groups[n - 1].name : "Grupo " + n; }

  /* ------------------------------------------------------------ catálogo: canciones nuevas, grupos y orden (administrador) */
  function slugify(t) {
    var b = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "cancion", id = b, n = 2;
    while (C.catalog.some(function (m) { return m.id === id; })) id = b + "-" + n++;
    return id;
  }
  /* Reparte posiciones (1, 2, 3…) dentro de cada grupo y el orden general según el orden de los grupos. */
  function normalizeCatalog() {
    C.groups.forEach(function (g, i) { g.n = i + 1; });
    var order = 1;
    C.groups.forEach(function (g) {
      C.catalog.filter(function (m) { return m.group === g.n && !m.retired; }).sort(function (a, b) { return a.pos - b.pos || a.order - b.order; })
        .forEach(function (m, i) { m.pos = i + 1; m.order = order++; });
    });
    C.catalog.filter(function (m) { return m.retired; }).forEach(function (m) { m.order = order++; });
  }
  /* Grupo automático: el primero en el que ya han salido todos sus acordes (contando los grupos anteriores).
     Si usa algún acorde que no sale en ninguna otra canción, va al último grupo. */
  function autoGroup(id) {
    var s = songOf(id); if (!s) return { group: C.groups.length, fresh: [] };
    var mine = Render.chordIds(s, DB), known = [], others = C.catalog.filter(function (m) { return m.id !== id && !m.retired; });
    if (!mine.length) return { group: C.groups.length, fresh: [], none: true };   // 2.0.3: sin acordes reconocidos, al último grupo (y se avisa)
    for (var g = 1; g <= C.groups.length; g++) {
      others.filter(function (m) { return m.group === g; }).forEach(function (m) {
        var c = C.songs[m.id] ? Render.chordIds(C.songs[m.id], DB) : (m.v05_chords || []);
        c.forEach(function (x) { if (known.indexOf(x) < 0) known.push(x); });
      });
      if (mine.every(function (x) { return known.indexOf(x) >= 0; })) return { group: g, fresh: [] };
    }
    return { group: C.groups.length, fresh: mine.filter(function (x) { return known.indexOf(x) < 0; }) };
  }
  function placeSong(m, group, pos) {
    var n = C.catalog.filter(function (x) { return x.group === group && !x.retired && x.id !== m.id; }).length;
    m.group = group; m.pos = Math.max(0.5, Math.min(pos || n + 1, n + 1)) - 0.5; normalizeCatalog();
  }
  function overlay(html, onReady, opt) {
    opt = opt || {};
    var o = $("overlay"); o.innerHTML = '<div class="ovbox' + (opt.wide ? " ovwide" : "") + '">' + html + "</div>"; o.hidden = false;
    var close = function () { o.hidden = true; o.innerHTML = ""; document.removeEventListener("keydown", k); };
    var k = function (e) { if (e.key === "Escape" && !opt.sticky) close(); };
    document.addEventListener("keydown", k);
    o.onclick = function (e) { if ((e.target === o && !opt.sticky) || e.target.closest("[data-close]")) close(); };
    if (onReady) onReady(o, close);
    var f = o.querySelector("input,button"); if (f) f.focus();
  }
  /* ---------------------------------------------------------------- imprimir (AirPrint en el iPhone, el servicio de impresión en Android)
     Se prepara lo que se va a imprimir en #printHost y se abre el diálogo del sistema desde un botón (en el iPhone hace falta un toque). */
  function printNow(html, what, opts) {
    opts = opts || {};
    $("printHost").innerHTML = html;
    overlay('<h2 id="ovTitle">Imprimir</h2><p>' + what + "</p>" +
      (opts.sheets ? '<label class="chk"><input id="prDg" type="checkbox"' + (opts.dg ? " checked" : "") + "> Incluir los diagramas de acordes</label>" : "") +
      '<p><button type="button" id="prGo" class="primary">Imprimir</button> <button type="button" data-close>Cancelar</button></p>' +
      '<p class="count">Se abrirá el diálogo de impresión del dispositivo: elige tu impresora wifi (en el iPhone, AirPrint). Desde ahí también puedes guardarlo como PDF.</p>', function (o, close) {
      $("prGo").onclick = function () {
        $("printHost").classList.toggle("nodg", !!opts.sheets && !$("prDg").checked);
        close(); document.body.classList.add("printing");
        setTimeout(function () { window.print(); }, 50);
      };
    });
  }
  window.addEventListener("afterprint", function () { document.body.classList.remove("printing"); });
  function sheetHTML(id) {
    var m = BY[id], s = songOf(id);
    if (!m) return "";
    if (!s) return '<article class="sheet"><h2 class="stitle">' + esc(m.title) + '</h2><p class="smeta">Ficha pendiente: aún no hay letra con acordes para esta canción.</p></article>';
    return Render.renderSong(s, m, DB, []);
  }
  function printSongs(ids, what) {
    var html = ids.map(function (id) { return '<section class="psheet">' + sheetHTML(id) + "</section>"; }).join("");
    printNow(html, what, { sheets: true, dg: prefs.mode === "learn" });
  }
  /* ---------------------------------------------------------------- ayuda: «?» de cada pantalla, sección Ayuda y novedades */
  function helpCtx() {
    if (!$("tuner").hidden && Tuner.isOpen()) return "inicio";
    if (!$("start").hidden) return "inicio";
    if (!$("agenda").hidden) return /^#\/ensayos/.test(location.hash) ? "ensayos" : "eventos";
    if (!$("reader").hidden) return $("reader").classList.contains("studying") ? "estudio" : "ficha";
    if (!$("gest").hidden) return /organizar/.test(location.hash) ? "organizar" : "admin";
    return "cancionero";
  }
  function showHelp(ctx) {
    ctx = ctx || helpCtx();
    overlay('<div class="helpov">' + Help.screen(ctx, "h2").replace("<h2>", '<h2 id="ovTitle">Ayuda · ') + "</div>" +
      '<p><button type="button" id="hAll" class="primary">Toda la ayuda y preguntas frecuentes</button> <button type="button" data-close>Cerrar</button></p>', function (o, close) {
      $("hAll").onclick = function () { close(); if (Tuner.isOpen()) Tuner.close(); tab = "help"; if (location.hash !== "#/") location.hash = "#/"; else renderHome(); window.scrollTo(0, 0); };
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-help]"); if (!b) return;
    e.preventDefault(); $("rmenu").hidden = true; $("stMenu").hidden = true; showHelp();
  });
  function renderHelp() {
    return "<h2>Ayuda</h2><p>Pulsa <b>?</b> en cualquier pantalla para ver su ayuda. Aquí tienes las preguntas frecuentes, la guía completa y las novedades.</p>" +
      '<label for="hq">Buscar en las preguntas frecuentes</label><input id="hq" type="search" placeholder="Ej.: imprimir, micrófono, instalar" autocomplete="off">' +
      '<div id="hFaq" class="hfaq">' + Help.faq("") + "</div>" +
      '<h2>Guía por pantallas</h2><div class="hguidew">' + ["inicio", "ensayos", "eventos", "cancionero", "ficha", "estudio"].concat(canOrg() ? ["organizar"] : [], SESSION.role === "admin" ? ["admin"] : []).map(function (k) {
        return '<details class="faq"><summary>' + Help.screen(k).match(/<h3>(.*?)<\/h3>/)[1] + "</summary>" + Help.screen(k).replace(/<h3>.*?<\/h3>/, "") + "</details>"; }).join("") + "</div>" +
      '<p><button type="button" id="hPrint">Imprimir la guía</button></p>' +
      "<h2>Novedades</h2>" + Help.news() +
      '<p class="count">TunApp ' + APPVER + ". ¿Una duda que no está aquí? Pregunta en «Contactar».</p>" +
      '<p class="hfoot appmail">¿Necesitas una app? <a href="#" data-u="ercensu" data-d="gmail.com">correo</a></p>';
  }
  function bindHelp() {
    mailLinks($("panel"));
    $("hq").oninput = function () { $("hFaq").innerHTML = Help.faq($("hq").value.trim()); };
    $("hPrint").onclick = function () { printNow('<section class="psheet hprint">' + Help.guide() + "</section>", "Guía rápida de TunApp con las preguntas frecuentes."); };
  }
  /* Novedades: tras actualizar, una tarjeta en el inicio con lo que ha cambiado desde la última versión vista en este dispositivo. */
  var NEWS_K = "derechoMurcia.news";
  function maybeNews() {
    var seen = lsGet(NEWS_K);
    if (seen && Help.cmp(seen, Help.latest) >= 0) { $("newsCard").hidden = true; return; }
    var from = seen || "1.5.9", html = Help.news(from);
    if (!html) return;
    $("newsWhat").textContent = "Versión " + Help.latest + " · toca para ver qué hay de nuevo";
    $("newsCard").hidden = false;
    var done = function () { lsSet(NEWS_K, Help.latest); $("newsCard").hidden = true; };
    $("newsX").onclick = done;
    $("newsOpen").onclick = function () {
      done();
      overlay('<h2 id="ovTitle">Novedades de TunApp</h2><div class="helpov">' + html + '</div><p><button type="button" data-close class="primary">Entendido</button> <button type="button" id="nHelp">Ver la ayuda</button></p>', function (o, close) {
        $("nHelp").onclick = function () { close(); showHelp(); };
      });
    };
  }
  function pwInput(id, extra) {
    return '<div class="pwrow"><input id="' + id + '" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"' + (extra || "") + '>' +
      '<button type="button" class="eye" data-for="' + id + '" aria-pressed="false" aria-label="Mostrar la clave">Mostrar</button></div>';
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest(".eye"); if (!b) return;
    var i = document.getElementById(b.dataset.for); if (!i) return;
    var show = i.type === "password"; i.type = show ? "text" : "password";
    b.textContent = show ? "Ocultar" : "Mostrar"; b.setAttribute("aria-pressed", show ? "true" : "false");
    b.setAttribute("aria-label", show ? "Ocultar la clave" : "Mostrar la clave"); i.focus();
  });
  function askPassword(title, why) {
    return new Promise(function (res) {
      overlay('<h2 id="ovTitle">' + esc(title) + "</h2><p>" + why + "</p>" + pwInput("ovPw") +
        '<p><button type="button" id="ovOk">Continuar</button></p><p><button type="button" data-close>Cancelar</button></p>', function (o, close) {
        var done = function () { var v = $("ovPw").value; close(); res(v || null); };
        $("ovOk").onclick = done; $("ovPw").onkeydown = function (e) { if (e.key === "Enter") done(); };
        o.addEventListener("click", function (e) { if (e.target.closest("[data-close]")) res(null); });
      });
    });
  }

  /* ------------------------------------------------------------ acceso */
  function fetchVault() {
    return fetch("data/vault.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); });
  }
  function unlockWith(password, remember) {
    return Vault.unlock(VAULT, password).then(function (u) {
      SESSION = { role: u.role, raw: Vault.b64(u.raw), key: u.key };
      if (remember) lsSet(SESS, JSON.stringify({ role: u.role, raw: SESSION.raw })); else lsDel(SESS);
      return Vault.readData(VAULT, u.key);
    });
  }
  function enter(content) {
    C = content; buildIndex();
    store = loadStore(); prefs = store.prefs;
    if (!canPersist) $("persistWarn").hidden = false;
    save.u = JSON.stringify([store.fav, store.status, store.sets]);
    if (store.migrated) save();
    tab = prefs.home;
    document.body.classList.remove("locked"); $("app").hidden = false;
    if (!mediaReady) { mediaReady = true; Media.init({ session: function () { return SESSION; }, oldToken: function () { var b = null; try { b = JSON.parse(lsGet(TOK) || "null"); } catch (e) { b = null; } return !!(b && b.v !== 2); },
      hasToken: function () { var b = null; try { b = JSON.parse(lsGet(TOK) || "null"); } catch (e) { b = null; } return !!(b && b.v === 2); }, getToken: getToken,
      overlay: overlay, toast: toast, esc: esc, roleChanged: roleChanged, download: download, printNow: printNow, askPassword: askPassword,
      checkAdmin: function (pw) { return Vault.unlock(VAULT, pw).then(function (u) { return u.role === "admin"; }, function () { return false; }); }, printSong: function () { if (current) printSongs([current], "Ficha de «" + esc(BY[current].title) + "» (letra y acordes)."); }, layout: function () { if (current) layout(); }, songTitle: function (id) { return BY[id] ? BY[id].title : id; }, songForm: function (e) { songForm(e); }, songsChanged: function () { loadExtra(true); },
      fontStep: function (d) { $(d > 0 ? "szUp" : "szDown").click(); }, fontFit: function () { if (!prefs.fit) $("szAuto").click(); } });
      Metro.init(); Metro.onLayout = function () { Media.dockLayout(); };
      Agenda.init({ media: Media, toast: toast, overlay: overlay, isAdmin: function () { return !!SESSION && SESSION.role === "admin"; }, songTitle: function (id) { return BY[id] ? BY[id].title : ""; },
        songs: function () { return SONGS.map(function (x) { return { id: x.id, title: x.title }; }); },
        onData: function () { if (window.Avisos) Avisos.agendaChanged(); if (!$("home").hidden) { renderRepCards(); if (tab === "sets" || tab === "rep") renderHome(); } gestRefresh(); } });
      Avisos.init({ media: Media, toast: toast, overlay: overlay });
      Tunos.init({ media: Media, toast: toast, overlay: overlay, esc: esc, ready: function () { return !!SESSION && !!C; }, raw: function () { return SESSION.raw; }, isAdmin: function () { return !!SESSION && SESSION.role === "admin"; }, roleChanged: roleChanged, undo: undo, undoKeys: undoKeys });
      Sync.init({ media: Media, toast: toast, overlay: overlay, ready: function () { return !!SESSION && !!C; }, user: { get: userData, set: userApply } });
      Tuner.init(); Tuner.onOpen(function () { Metro.stop(); var a = $("plEl"); if (a) a.pause(); qa(".rmenu").forEach(function (m) { m.hidden = true; }); }); }
    applyGlobal(); route(); maybeNews();
    setTimeout(function () { Sync.run(true); }, 1500);
    Tunos.start();
    restoreDraft();
    Media.cachedSongs().then(function (l) { if (l.length && !extraLoaded && C) applyExtra(l, true); }).then(function () { loadExtra(false); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (current) layout(); });
  }
  /* 2.7 · El administrador nombró o quitó a este tuno como organizador: se repinta lo que depende de ello, sin recargar. */
  function roleChanged() {
    if (!SESSION || !C) return;
    roleButtons(); if (!$("gest").hidden) route();
    Agenda.refresh(); Avisos.show(); if (Media.canUpload()) Avisos.agendaChanged(); loadExtra(false);
    if (current) Media.setSong(current);
    if (!$("home").hidden && tab === "settings") renderHome();
  }
  function lock(msg) {
    Media.leave(); Media.reset(); if (mediaReady) Tuner.leave(); Agenda.reset(); if (window.Avisos) Avisos.reset(); Tunos.reset(); extraSig = null;
    SESSION = null; C = null; current = "";
    document.body.classList.add("locked"); $("app").hidden = true; document.body.classList.remove("home-on");
    $("lockMsg").textContent = msg || ""; $("pw").value = ""; $("pw").focus();
  }
  $("lockForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var pw = $("pw").value; if (!pw) return;
    $("unlockBtn").disabled = true; $("lockMsg").textContent = "Comprobando…";
    (VAULT ? Promise.resolve() : fetchVault().then(function (v) { VAULT = v; })).then(function () {
      return unlockWith(pw, $("remember").checked);
    }).then(function (c) { $("lockMsg").textContent = ""; $("pw").value = ""; toStart(); enter(c); toast(SESSION.role === "admin" ? "Perfil de administrador" : "Bienvenido");
      if (SESSION.role === "admin") Media.adminOn(pw).then(function (ok) { if (ok) roleChanged(); }, function () { /* se puede activar después en Ajustes */ }); },
      function (err) { $("lockMsg").textContent = /clave/.test(err && err.message) ? "Clave incorrecta." : "No se pudo cargar el cancionero. Comprueba la conexión la primera vez."; })
      .then(function () { $("unlockBtn").disabled = false; });
  });
  /* Pantalla de carga: se ve al abrir la app al menos 1,8 s y se funde con lo que venga después (inicio o acceso). */
  var SPLASH_MIN = 1800;
  function endSplash() {
    var b = document.body; if (!b.classList.contains("booting")) return;
    var left = Math.max(0, SPLASH_MIN - performance.now());
    setTimeout(function () {
      b.classList.add("splash-out");
      setTimeout(function () { b.classList.remove("booting", "splash-out"); }, 1000);
    }, left);
  }
  /* Al abrir la app se entra siempre por el inicio (afinador), salvo un enlace directo a una canción. */
  function toStart() { if (!/^#\/(c|ev)\//.test(location.hash)) history.replaceState(null, "", location.pathname + location.search + "#/inicio"); }
  /* Aviso de versión nueva: lo primero que se ve, en el inicio y en la pantalla de acceso (y también en el cancionero). */
  /* ¿Se está haciendo algo que una recarga interrumpiría? (sonando un audio, afinando, metrónomo, una ventana o formulario abierto, cambios sin guardar) */
  function busy() {
    if ($("overlay") && !$("overlay").hidden) return true;
    if (Array.prototype.some.call(document.querySelectorAll("audio,video"), function (a) { return !a.paused; })) return true;
    try { if (window.Tuner && Tuner._state().listening) return true; } catch (e) {}
    try { if (window.Metro && Metro._state().on) return true; } catch (e) {}
    if (window.Notas && Notas.active()) return true;
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.id !== "q" && a.value) return true;
    if (document.body.classList.contains("printing")) return true;
    return false;
  }
  /* 2.0 · Nota «¿Necesitas una app?»: la dirección se monta al ejecutar (no está escrita entera en el código). */
  function mailLinks(root) {
    qa(".appmail a[data-u]", root).forEach(function (a) {
      var m = a.dataset.u + "@" + a.dataset.d; a.textContent = m;
      a.href = "mailto:" + m + "?subject=" + encodeURIComponent("Consulta desde TunApp");
    });
  }
  /* 2.6.1 · Ajustes › «Buscar actualización». */
  function checkUpdate(btn, out) {
    var say = function (t) { out.textContent = t; btn.disabled = false; };
    if (!("serviceWorker" in navigator)) { say("Este navegador no guarda la app: siempre carga la última."); return; }
    btn.disabled = true; out.textContent = "Buscando…";
    navigator.serviceWorker.getRegistration().then(function (r) {
      if (!r) throw new Error("sin registro");
      return r.update().then(function () {
        if (r.installing || r.waiting) { out.textContent = "Hay una versión nueva: descargándola. La app se recarga sola."; setTimeout(function () { btn.disabled = false; }, 20000); }
        else say("Tienes la última versión (" + APPVER + ").");
      });
    }).catch(function () { say("No se pudo comprobar. ¿Hay conexión?"); });
  }
  function showUpdate() { qa(".updbanner").forEach(function (b) { b.hidden = false; }); }
  function boot() {
    toStart(); mailLinks(document);
    if (window.Dictado && Dictado.ok) { $("q").parentNode.classList.add("hasdict"); Dictado.attach($("q"), { host: $("q").parentNode, replace: true, toast: toast }); }
    document.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a[data-rv]"); if (a && !prefs.review) { prefs.review = true; save(); } });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        reg.addEventListener("updatefound", function () {
          var w = reg.installing; if (!w) return;
          w.addEventListener("statechange", function () { if (w.state === "installed" && navigator.serviceWorker.controller) showUpdate(); });
        });
        if (reg.waiting && navigator.serviceWorker.controller) showUpdate();   // ya se descargó antes de abrir la app
        var last = Date.now(); reg.update().catch(function () { /* sin conexión */ });
        /* 2.6.1 · En Android la app sigue viva en segundo plano: al volver a ella también se mira si hay versión nueva. */
        document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && Date.now() - last > 10000) { last = Date.now(); reg.update().catch(function () { /* sin conexión */ }); } });
      }).catch(function () { /* sin SW: funciona igualmente en línea */ });
      var reloaded = false, hadCtl = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener("controllerchange", function () { if (!reloaded && window.__wantReload) { reloaded = true; location.reload(); } });
      /* 1.9.2 · La versión nueva ya está activa: se recarga sola si no se está haciendo nada; si no, queda el aviso para tocarlo. */
      navigator.serviceWorker.addEventListener("message", function (e) {
        if (e.data && e.data.type === "open" && typeof e.data.url === "string" && /^#\/[\w\/-]*$/.test(e.data.url)) { location.hash = e.data.url; return; }   // 2.2: toque en una notificación
        if (!e.data || e.data.type !== "sw-updated") return;
        if (e.source && e.source.postMessage) e.source.postMessage("sw-ack");
        if (!hadCtl || reloaded) return;   // primera instalación: nada que actualizar
        var go = function () { if (!reloaded) { reloaded = true; location.reload(); } };
        if (!busy()) go();
        else {
          showUpdate();
          document.addEventListener("visibilitychange", function v() { if (document.visibilityState === "visible" && !busy()) { document.removeEventListener("visibilitychange", v); go(); } });
        }
      });
    }
    qa(".updbanner").forEach(function (b) { b.onclick = function () {
      window.__wantReload = true; b.textContent = "Actualizando…";
      navigator.serviceWorker.getRegistration().then(function (r) { if (r && r.waiting) r.waiting.postMessage("skipWaiting"); else location.reload(); });
    }; });
    fetchVault().then(function (v) {
      VAULT = v;
      var s = null; try { s = JSON.parse(lsGet(SESS) || "null"); } catch (e) { s = null; }
      if (!s || !s.raw) { lock(); endSplash(); return; }
      return Vault.keyFromRaw(s.raw).then(function (key) {
        return Vault.readData(VAULT, key).then(function (c) { SESSION = { role: s.role === "admin" ? "admin" : "user", raw: s.raw, key: key }; enter(c); },
          function () { lsDel(SESS); lock("La contraseña ha cambiado. Introduce la nueva."); });
      });
    }).catch(function () { lock("No se pudo cargar la app. La primera vez necesitas conexión."); }).then(endSplash);
  }

  /* ------------------------------------------------------------ inicio */
  var tab = "az", homeY = 0;
  function songRow(s, label) {
    var st = store.status[s.id] || 0, fav = store.fav.indexOf(s.id) >= 0;
    var meta = (fav ? "★ " : "") + (st ? STATUS[st] + "<br>" : "") + (s.has ? "dif. " + s.diff : '<span class="pdb">ficha pendiente</span>');
    return '<button type="button" class="song" data-id="' + s.id + '"><span class="num">' + (label || code(s)) +
      '</span><span class="t">' + esc(s.title) + (isFresh(s) ? ' <span class="nuevo">nueva</span>' : "") + (mediaReady && Media.enabled() && Media.newNotes(s.id) ? ' <span class="nuevo">✏️ anotaciones nuevas</span>' : "") + '</span><span class="m">' + meta + "</span></button>";
  }
  function filtered(list) { var q = norm($("q").value.trim()); return q ? list.filter(function (s) { return norm(s.title).indexOf(q) >= 0; }) : list; }
  function tabsHint() { var t = $("tabs"); t.classList.toggle("more", t.scrollWidth - t.clientWidth - t.scrollLeft > 8); }
  function renderHome() {
    qa("#tabs [data-tab], #tabMenu [data-tab]").forEach(function (b) { b.setAttribute("aria-current", b.dataset.tab === tab ? "true" : "false"); });
    var sec = $("tabMenu").querySelector('[data-tab="' + tab + '"]');
    $("tabMore").textContent = sec ? "⋯ " + sec.textContent.replace(/^\S+\s/, "") : "⋯ Más";
    $("tabMore").setAttribute("aria-current", sec ? "true" : "false");
    if (!$("tabs").dataset.hint) { $("tabs").dataset.hint = "1"; $("tabs").addEventListener("scroll", tabsHint, { passive: true }); window.addEventListener("resize", tabsHint); }
    setTimeout(tabsHint, 0);
    $("q").parentNode.hidden = ["az", "groups", "fav", "learn"].indexOf(tab) < 0;
    var last = BY[store.last];
    $("resume").hidden = !last;
    if (last) $("resume").innerHTML = "Continuar: <b>" + esc(last.title) + "</b>";
    var p = $("panel"), h = "";
    if (tab === "az") {
      var ids = filtered(SONGS.slice().sort(function (a, b) { return cmp(a.title, b.title); })), letters = [];
      ids.forEach(function (s) { var L = norm(s.title).charAt(0).toUpperCase(); if (letters.indexOf(L) < 0) letters.push(L); });
      h = '<h2>Todas las canciones <span class="count">' + ids.length + " de " + SONGS.length + "</span></h2>";
      h += '<nav class="aznav" aria-label="Saltar a letra">' + letters.map(function (L) { return '<button type="button" data-letter="' + L + '">' + L + "</button>"; }).join("") + "</nav>";
      h += letters.map(function (L) {
        return '<section class="azsec" id="az-' + L + '"><h3>' + L + "</h3>" + ids.filter(function (s) { return norm(s.title).charAt(0).toUpperCase() === L; }).map(function (s) { return songRow(s); }).join("") + "</section>";
      }).join("");
      if (!ids.length) h += '<p class="empty">No hay canciones que coincidan con «' + esc($("q").value) + "».</p>";
    } else if (tab === "groups") {
      var q = $("q").value.trim(), any = false;
      h = "<h2>Grupos de aprendizaje</h2><p>Itinerario recomendado, de lo más sencillo a lo más difícil.</p>";
      C.groups.forEach(function (g) {
        var list = filtered(SONGS.filter(function (s) { return s.group === g.n; }));
        if (!list.length) {   // 2.1: el administrador ve también los grupos vacíos (para no perderlos de vista)
          if (!q && SESSION.role === "admin") h += '<div class="grp grpempty"><span class="gnum">' + g.n + "</span><span>" + esc(g.name) + ' <span class="gfix">vacío · solo lo ves tú</span></span><span class="count">0</span></div>';
          return;
        }
        any = true;
        h += '<details class="grp"' + (g.n === 1 || q ? " open" : "") + '><summary><span class="gnum">' + g.n + "</span><span>" + esc(g.name) +
          ' <span class="gfix">' + (g.fixed ? "fijado" : "propuesta") + '</span></span><span class="count">' + list.length + "</span></summary>" +
          list.map(function (s) { return songRow(s, pad(s.order)); }).join("") + "</details>";
      });
      if (!any) h += '<p class="empty">No hay coincidencias.</p>';
    } else if (tab === "fav") {
      var fl = filtered(SONGS.filter(function (s) { return store.fav.indexOf(s.id) >= 0; }));
      h = '<h2>Favoritas <span class="count">' + fl.length + "</span></h2>" + (fl.length ? fl.map(function (s) { return songRow(s); }).join("") :
        '<p class="empty">Aún no tienes favoritas. Márcalas desde su ficha con ☆.</p>');
    } else if (tab === "learn") {
      var dom = SONGS.filter(function (s) { return store.status[s.id] === 2; }).length, lrn = SONGS.filter(function (s) { return store.status[s.id] === 1; }).length;
      h = "<h2>Mi aprendizaje</h2><p><b>" + dom + "</b> dominadas · <b>" + lrn + "</b> aprendiendo · " + (SONGS.length - dom - lrn) + " pendientes</p>" +
        '<div class="bar" role="img" aria-label="' + dom + ' de 66 dominadas"><i style="width:' + (dom / SONGS.length * 100) + '%"></i></div>';
      C.groups.forEach(function (g) {
        var gl = SONGS.filter(function (s) { return s.group === g.n; }), gd = gl.filter(function (s) { return store.status[s.id] === 2; }).length;
        h += "<h3>" + g.n + ". " + esc(g.name) + ' <span class="count">' + gd + "/" + gl.length + "</span></h3>" +
          '<div class="bar" role="img" aria-label="' + gd + " de " + gl.length + '"><i style="width:' + (gd / gl.length * 100) + '%"></i></div>' +
          filtered(gl).map(function (s) { return songRow(s, pad(s.order)); }).join("");
      });
    } else if (tab === "sets") h = renderEvReps() + renderSets();
    else if (tab === "rep") h = renderRep();
    else if (tab === "chords") h = renderLibrary();
    else if (tab === "suggest") h = '<div id="sugBox"></div>';
    else if (tab === "settings") h = renderSettings();
    else if (tab === "help") h = renderHelp();
    p.innerHTML = h;
    if (tab === "suggest") suggestForm($("sugBox"), "");
    if (tab === "settings") { bindSettings(); Media.bindSettings(renderHome); }
    if (tab === "help") bindHelp();
    if (tab === "sets") bindSets();
    if (tab === "rep") {
      if ($("repPlay")) $("repPlay").onclick = function () { var o = Agenda.find(repKey); var ids = o.songs.filter(function (id) { return BY[id]; }); go(ids[0], "ev:" + o.key); };
      if ($("repPrint")) $("repPrint").onclick = function () { var o = Agenda.find(repKey); printSongs(o.songs.filter(function (id) { return BY[id]; }), (o.title || "Repertorio") + " · " + Agenda.longDate(o.date)); };
      qa("[data-tab-go]", p).forEach(function (b) { b.onclick = function () { tab = b.dataset.tabGo; renderHome(); }; });
    }
    renderRepCards();
    if (tab === "chords") qa(".lib .card", p).forEach(bindCard);
  }
  $("panel").addEventListener("click", function (e) {
    var b = e.target.closest(".song[data-id]");
    if (b) { go(b.dataset.id, b.dataset.ctx || ""); return; }
    var rc = e.target.closest("[data-rep]"); if (rc) { openRep(rc.dataset.rep); return; }
    var l = e.target.closest("[data-letter]");
    if (l) { var s = $("az-" + l.dataset.letter); if (s) s.scrollIntoView({ block: "start" }); }
  });
  $("tabs").addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; menuTabs(false); renderHome(); } });
  /* 2.1 · «⋯ Más»: Acordes, Ajustes, Contactar y Ayuda en un menú */
  function menuTabs(open) {
    $("tabMenu").hidden = !open; $("tabMore").setAttribute("aria-expanded", open ? "true" : "false");
    if (open) { var r = $("tabMore").getBoundingClientRect(), w = $("tabMore").closest(".tabwrap").getBoundingClientRect(); $("tabMenu").style.top = (r.bottom - w.top + 6) + "px"; }
  }
  $("repCards").addEventListener("click", function (e) { var rc = e.target.closest("[data-rep]"); if (rc) openRep(rc.dataset.rep); });
  $("tabMore").addEventListener("click", function (e) { e.stopPropagation(); menuTabs($("tabMenu").hidden); });
  $("tabMenu").addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; menuTabs(false); renderHome(); } });
  document.addEventListener("click", function (e) { if (!$("tabMenu").hidden && !e.target.closest("#tabMenu")) menuTabs(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("tabMenu").hidden) { menuTabs(false); $("tabMore").focus(); } });
  $("q").addEventListener("input", function () { $("qClear").hidden = !$("q").value; renderHome(); });
  $("q").addEventListener("keydown", function (e) { if (e.key === "Escape" && $("q").value) { e.preventDefault(); e.stopPropagation(); $("qClear").click(); } });
  $("qClear").onclick = function () { $("q").value = ""; $("qClear").hidden = true; renderHome(); $("q").focus(); };
  $("resume").addEventListener("click", function () { if (BY[store.last]) go(store.last); });

  /* ------------------------------------------------------------ repertorios */
  /* 2.1 · Repertorios por evento: tarjetas arriba del cancionero, vista del repertorio y bloque en «Repertorios». */
  var repKey = "", EVI = { certamen: "🏆", actuacion: "🎭", ronda: "🌙", embarque: "🚌", contrato: "📝", otro: "📌" };
  function evCard(o) {
    var t = Agenda.TYPES[o.type] || Agenda.TYPES.otro, d = Agenda.longDate(o.date).replace(/ de \d{4}$/, "").replace(/^(\S+), (\d+) de (\S{3})\S*/, "$1 $2 $3");
    return '<button type="button" class="repcard" data-rep="' + o.key + '" style="--tc:' + t.c + '"><span class="e" aria-hidden="true">' + (EVI[o.type] || "📌") + "</span><span><b>" + esc(o.title || t.n) + "</b><small>" +
      esc(d) + (o.time ? " · " + o.time : "") + " · " + o.songs.length + (o.songs.length === 1 ? " canción" : " canciones") + "</small></span></button>";
  }
  function renderRepCards() {
    var box = $("repCards"); if (!box) return;
    var l = window.Agenda ? Agenda.reps() : [];
    box.hidden = !l.length || ["az", "groups", "fav", "learn"].indexOf(tab) < 0;
    box.innerHTML = l.length ? '<h3>Repertorios de los próximos eventos</h3><div class="reprow">' + l.map(evCard).join("") + "</div>" : "";
  }
  function renderEvReps() {
    var l = Agenda.reps();
    return "<h2>De los próximos eventos</h2>" + (l.length ? '<div class="replist">' + l.map(evCard).join("") + "</div>" :
      '<p class="empty">Ningún evento próximo tiene repertorio. Se elige en la ficha del evento (Eventos › evento › Editar › Elegir canciones).</p>');
  }
  function renderRep() {
    var o = Agenda.find(repKey);
    if (!o) return '<p class="empty">Ese evento ya no está en la agenda.</p><p><button type="button" data-tab-go="sets">Ver repertorios</button></p>';
    var t = Agenda.TYPES[o.type] || Agenda.TYPES.otro, ids = o.songs.filter(function (id) { return BY[id]; });
    return '<div class="rephead" style="--tc:' + t.c + '"><span class="chip">' + esc(t.n) + "</span><h2>" + esc(o.title || t.n) + "</h2><p>" + esc(Agenda.longDate(o.date)) + (o.time ? " · " + o.time : "") + (o.place ? " · " + esc(o.place) : "") + "</p></div>" +
      '<p class="repacts">' + (ids.length ? '<button type="button" class="primary" id="repPlay">▶ Recorrer en orden</button> ' : "") + '<a class="btnlink" href="#/ev/' + o.key + '">Ver el evento ›</a> ' +
      (ids.length ? '<button type="button" id="repPrint">Imprimir</button>' : "") + "</p>" +
      "<h2>Repertorio <span class=\"count\">" + ids.length + "</span></h2>" +
      ids.map(function (id, k) { return songRow(BY[id], (k + 1) + "").replace('class="song"', 'class="song" data-ctx="ev:' + o.key + '"'); }).join("") +
      (o.songs.length > ids.length ? '<p class="count">' + (o.songs.length - ids.length) + " canción(es) del repertorio ya no están en el cancionero.</p>" : "");
  }
  function openRep(key) { repKey = key; tab = "rep"; if ($("home").hidden || location.hash !== "#/") location.hash = "#/"; renderHome(); window.scrollTo(0, 0); }
  function renderSets() {
    var h = "<h2>Mis repertorios</h2><p>Listas para ensayos y actuaciones. Añade canciones desde su ficha (Aa › + Repertorio).</p>" +
      '<label for="newSet">Nueva lista</label><input id="newSet" type="text" maxlength="60" placeholder="Ej.: Ronda del sábado"><p><button type="button" id="mkSet" class="primary">Crear lista</button></p>';
    if (!store.sets.length) return h + '<p class="empty">Todavía no hay listas.</p>';
    store.sets.forEach(function (s, si) {
      h += '<details class="setitem" open><summary><b>' + esc(s.name) + '</b> <span class="count">' + s.items.length + " canciones</span></summary>";
      s.items.forEach(function (id, k) {
        var x = BY[id];
        h += '<div class="setrow">' + songRow(x, (k + 1) + "").replace('class="song"', 'class="song" data-ctx="set:' + si + '"') +
          '<button type="button" class="mini" data-act="up" data-s="' + si + '" data-k="' + k + '" aria-label="Subir ' + esc(x.title) + '"' + (k ? "" : " disabled") + ">↑</button>" +
          '<button type="button" class="mini" data-act="down" data-s="' + si + '" data-k="' + k + '" aria-label="Bajar ' + esc(x.title) + '"' + (k < s.items.length - 1 ? "" : " disabled") + ">↓</button>" +
          '<button type="button" class="mini danger" data-act="rm" data-s="' + si + '" data-k="' + k + '" aria-label="Quitar ' + esc(x.title) + '">✕</button></div>';
      });
      if (!s.items.length) h += '<p class="empty">Lista vacía.</p>';
      h += '<p>' + (s.items.length ? '<button type="button" data-act="print" data-s="' + si + '">Imprimir la lista</button> ' : "") + '<button type="button" class="danger" data-act="del" data-s="' + si + '">Eliminar lista</button></p></details>';
    });
    return h;
  }
  function bindSets() {
    $("mkSet").onclick = function () {
      var n = $("newSet").value.trim().slice(0, 60);
      if (!n) { toast("Escribe un nombre"); return; }
      if (store.sets.some(function (s) { return s.name === n; })) { toast("Ya existe una lista con ese nombre"); return; }
      store.sets.push({ name: n, items: [] }); save(); renderHome(); toast("Lista creada");
    };
    qa("[data-act]", $("panel")).forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var s = store.sets[+b.dataset.s], k = +b.dataset.k, a = b.dataset.act;
        if (a === "up" && k > 0) s.items.splice(k - 1, 0, s.items.splice(k, 1)[0]);
        else if (a === "down" && k < s.items.length - 1) s.items.splice(k + 1, 0, s.items.splice(k, 1)[0]);
        else if (a === "rm") s.items.splice(k, 1);
        else if (a === "print") { printSongs(s.items, "Repertorio «" + esc(s.name) + "»: " + s.items.length + " canciones, cada una en su página."); return; }
        else if (a === "del") { if (!window.confirm("¿Eliminar la lista «" + s.name + "»? Las canciones no se borran.")) return; store.sets.splice(+b.dataset.s, 1); }
        save(); renderHome();
      };
    });
  }
  function addToSet(id) {
    var s = BY[id];
    overlay('<h2 id="ovTitle">Añadir a repertorio</h2><p>' + esc(s.title) + "</p>" +
      store.sets.map(function (x, i) { var inn = x.items.indexOf(id) >= 0; return '<p><button type="button" data-si="' + i + '"' + (inn ? " disabled" : "") + ">" + esc(x.name) + (inn ? " ✓" : "") + "</button></p>"; }).join("") +
      '<p><input id="ovNew" type="text" maxlength="60" placeholder="Nueva lista" style="width:100%;min-height:44px;border:1px solid #999;border-radius:8px;padding:8px"></p>' +
      '<p><button type="button" id="ovMk">Crear y añadir</button></p><p><button type="button" data-close>Cerrar</button></p>', function (o, close) {
      qa("[data-si]", o).forEach(function (b) { b.onclick = function () { store.sets[+b.dataset.si].items.push(id); save(); close(); toast("Añadida a " + store.sets[+b.dataset.si].name); }; });
      $("ovMk").onclick = function () {
        var n = $("ovNew").value.trim().slice(0, 60); if (!n) return;
        var ex = store.sets.filter(function (x) { return x.name === n; })[0];
        if (ex) { if (ex.items.indexOf(id) < 0) ex.items.push(id); } else store.sets.push({ name: n, items: [id] });
        save(); close(); toast("Añadida a " + n);
      };
    });
  }

  /* ------------------------------------------------------------ biblioteca */
  function renderLibrary() {
    var used = {};
    SONGS.forEach(function (s) { s.chordsIds.forEach(function (c) { (used[c] = used[c] || []).push(s.title); }); });
    var ids = Object.keys(DB.chords).sort(function (a, b) { return cmp(a, b); });
    var stl = { validada: "digitación validada", referencia: "digitación de referencia", estandar: "posición habitual, por confirmar", pendiente: "digitación por confirmar" };
    return "<h2>Biblioteca de acordes</h2><p>Toca un diagrama para ampliarlo. Las posiciones alternativas se añadirán cuando se validen.</p>" +
      '<div class="lib">' + ids.map(function (cid) {
        var ch = DB.chords[cid];
        return '<div class="libitem">' + Render.diagramCard(cid, ch, false) + '<p class="libmeta">' + esc(ch.name || cid) + " (" + esc(Render.english(cid)) + ") · " + (stl[ch.status] || "") +
          "<br><span>" + esc((used[cid] || []).join(", ")) + "</span></p></div>";
      }).join("") + "</div>";
  }
  function bindCard(c) {
    var open = function () {
      var id = c.dataset.chord, info = DB.chords[id] || {}, svg = c.querySelector("svg");
      overlay('<h2 id="ovTitle">' + esc(id) + " = " + esc(Render.english(id)) + "</h2><p>" + esc(info.name || "") + "</p>" + (svg ? svg.outerHTML : "<p>Digitación por confirmar</p>") +
        "<p>" + (info.status === "validada" ? "Digitación validada." : "Digitación pendiente de validar.") + (info.barre ? " Con cejilla." : "") + '</p><p><button type="button" data-close>Cerrar</button></p>');
    };
    c.onclick = open;
    c.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  }

  /* ------------------------------------------------------------ contactar con el administrador */
  var CATS = ["Corrección de acordes", "Corrección de letra", "Introducción", "Digitación", "Ritmo / acompañamiento", "Aportar grabación", "Nueva canción", "Grupo / orden", "Problema de la aplicación", "Otras sugerencias"];
  function waUrl(text) { return "https://wa.me/" + C.contact.wa + "?text=" + encodeURIComponent(text); }
  function suggestForm(box, songId) {
    var opts = '<option value="">Comentario general</option>' + SONGS.slice().sort(function (a, b) { return cmp(a.title, b.title); })
      .map(function (s) { return '<option value="' + s.id + '"' + (s.id === songId ? " selected" : "") + ">" + esc(s.title) + "</option>"; }).join("");
    box.innerHTML = "<h2>Contactar con el administrador</h2><p>Envía a " + esc(C.contact.name) + " una sugerencia o corrección. Se prepara el mensaje en WhatsApp; revísalo y envíalo allí. " +
      "Nada cambia en el cancionero hasta que el administrador lo revise y lo publique.</p>" +
      '<label for="sgT">Tipo</label><select id="sgT">' + CATS.map(function (c) { return "<option>" + c + "</option>"; }).join("") + "</select>" +
      '<label for="sgS">Canción</label><select id="sgS">' + opts + "</select>" +
      '<label for="sgN">Nombre o mote (opcional)</label><input id="sgN" type="text" maxlength="60" autocomplete="nickname">' +
      '<label for="sgC">Comentario</label><textarea id="sgC" rows="5" maxlength="1500" placeholder="Ej.: en el segundo verso el La7 va sobre «tie-»"></textarea>' +
      '<p><a id="sgGo" class="btn primary" style="display:inline-flex;align-items:center;text-decoration:none;color:#fff" target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a> ' +
      '<a id="sgVoice" class="btn" style="display:inline-flex;align-items:center;text-decoration:none;color:#fff" target="_blank" rel="noopener noreferrer">Nota de voz</a></p>' +
      '<p class="count">Requiere conexión y WhatsApp. Para audio se abre la conversación y grabas allí la nota de voz.</p>';
    var upd = function () {
      var s = BY[$("sgS").value], n = $("sgN").value.trim(), t = $("sgT").value, c = $("sgC").value.trim();
      var head = "CANCIONERO DERECHO MURCIA\nTipo: " + t + "\nCanción: " + (s ? s.title + " (" + code(s) + ")" : "General") + (n ? "\nDe: " + n : "");
      $("sgGo").href = waUrl(head + "\n\n" + (c || "(sin comentario)") + "\n\n[rev. " + VAULT.rev + "]");
      $("sgVoice").href = waUrl(head + "\n\nTe envío a continuación una nota de voz / grabación." + (c ? "\n" + c : "") + "\n\n[rev. " + VAULT.rev + "]");
    };
    qa("select,input,textarea", box).forEach(function (el) { el.addEventListener("input", upd); el.addEventListener("change", upd); });
    upd();
  }

  /* ------------------------------------------------------------ ajustes y copias */
  function renderSettings() {
    var sel = function (k, label, opts) {
      return '<label for="p-' + k + '">' + label + '</label><select id="p-' + k + '" data-p="' + k + '">' + opts.map(function (o) {
        return '<option value="' + o[0] + '"' + (String(prefs[k]) === String(o[0]) ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>";
    };
    var chk = function (k, label) { return '<label class="chk"><input type="checkbox" data-p="' + k + '"' + (prefs[k] ? " checked" : "") + ">" + label + "</label>"; };
    return Tunos.settingsHTML() + Avisos.settingsHTML() + Agenda.settingsHTML() + "<h2>Ajustes</h2><p>Se guardan automáticamente en este dispositivo.</p>" +
      sel("home", "Pantalla de inicio", [["az", "Todas A–Z"], ["groups", "Grupos"], ["fav", "Favoritas"]]) +
      sel("mode", "Modo de lectura", [["learn", "Aprendizaje"], ["perform", "Actuación"], ["sing", "Cantante"]]) +
      chk("fit", "Ajustar la letra a la pantalla (tamaño automático)") +
      '<label for="p-size">Tamaño de letra manual: <output id="o-size">' + prefs.size + ' px</output></label><div class="rng"><input id="p-size" data-p="size" type="range" min="' + LIM.size[0] + '" max="' + LIM.size[1] + '" step="1" value="' + prefs.size + '"></div>' +
      sel("weight", "Grosor de la letra", [[400, "Normal (400)"], [500, "Medium (500, recomendado)"], [700, "Negrita (700)"]]) +
      '<label for="p-lh">Interlineado: <output id="o-lh">' + prefs.lh.toFixed(2) + '</output></label><div class="rng"><input id="p-lh" data-p="lh" type="range" min="' + LIM.lh[0] + '" max="' + LIM.lh[1] + '" step="0.05" value="' + prefs.lh + '"></div>' +
      chk("diagrams", "Mostrar diagramas (aprendizaje)") + chk("fingers", "Numeración de dedos") + chk("fresh", "Destacar acordes nuevos") +
      chk("night", "Modo nocturno") + chk("awake", "Mantener la pantalla encendida (si el dispositivo lo permite)") +
      chk("cols2", "Dos columnas en horizontal") + (SESSION.role === "admin" ? chk("review", "Marcar anclajes pendientes de revisión") : "") +
      '<p><button type="button" id="resetPrefs">Restablecer ajustes</button></p><p class="count">Restablecer no borra favoritas, progreso ni repertorios.</p><p id="setMsg" class="status"></p>' +
      "<h2>Afinador</h2>" + '<label for="tuNamesSel">Nombres de las notas</label><select id="tuNamesSel">' +
      [["both", "Inglés y español (E · Mi)"], ["es", "Solo español (Mi)"], ["en", "Solo inglés (E)"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (Tuner.names() === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>" +
      '<h2>Mi código</h2><p>Tus notas en las partituras, favoritas, progreso y repertorios, iguales en el móvil, la tablet y el ordenador.</p><p><button type="button" id="syOpen" class="primary">' + (Sync.on() ? "Ver mi código" : "Crear o usar mi código") + "</button></p>" +
      "<h2>Copia de seguridad</h2><p>Guarda tus ajustes, favoritas, progreso, repertorios y última canción para pasarlos a otro dispositivo.</p>" +
      '<p><button type="button" id="bkExp" class="primary">Exportar archivo</button> <button type="button" id="bkImpBtn">Importar archivo</button><input id="bkFile" type="file" accept=".json,application/json,text/plain" hidden></p>' +
      '<label for="bkText">Alternativa: copiar y pegar el texto</label><textarea id="bkText" rows="5" spellcheck="false" placeholder="Pega aquí una copia para restaurarla"></textarea>' +
      '<p><button type="button" id="bkCopy">Preparar y copiar texto</button> <button type="button" id="bkPaste">Restaurar desde texto</button></p><p id="bkMsg" class="status" aria-live="polite"></p>' +
      Media.settingsHTML() +
      '<h2>Versión</h2><p>TunApp ' + APPVER + '. Se actualiza sola al abrirla con conexión.</p><p><button type="button" id="updCheck">Buscar actualización</button></p><p id="updMsg" class="status" aria-live="polite"></p>' +
      "<h2>Sesión</h2><p>Perfil actual: <b>" + profile() + "</b>.</p>" +
      '<p><button type="button" id="logout" class="danger">Cerrar sesión en este dispositivo</button></p>' +
      '<p class="count">Al cerrar sesión se borra la clave guardada' + (SESSION.role === "admin" ? " y el permiso de GitHub de este dispositivo (hazlo en ordenadores compartidos)" : "") + '; tus favoritas y ajustes se conservan.</p>';
  }
  function bindSettings() {
    qa("[data-p]", $("panel")).forEach(function (el) {
      el.addEventListener(el.type === "range" ? "input" : "change", function () {
        var k = el.dataset.p, v = el.type === "checkbox" ? el.checked : el.value;
        if (k === "size" || k === "lh" || k === "weight") v = +v;
        if (k === "size") { prefs.fit = false; var f = qa('[data-p="fit"]', $("panel"))[0]; if (f) f.checked = false; }
        prefs[k] = v; prefs = cleanPrefs(prefs); store.prefs = prefs; save(); applyGlobal();
        if ($("o-size")) $("o-size").textContent = prefs.size + " px";
        if ($("o-lh")) $("o-lh").textContent = prefs.lh.toFixed(2);
        $("setMsg").textContent = canPersist ? "Guardado." : "Aplicado (este navegador no permite guardar).";
      });
    });
    $("syOpen").onclick = Sync.panel; Tunos.bindSettings(); Avisos.bindSettings(); Agenda.bindSettings();
    $("updCheck").onclick = function () { checkUpdate(this, $("updMsg")); };
    $("tuNamesSel").onchange = function () { Tuner.setNames(this.value); $("setMsg").textContent = "Guardado."; };
    $("resetPrefs").onclick = function () { prefs = Object.assign({}, DEF); store.prefs = prefs; save(); applyGlobal(); renderHome(); $("setMsg").textContent = "Ajustes restablecidos. Favoritas, progreso y repertorios intactos."; };
    var msg = function (t, bad) { $("bkMsg").textContent = t; $("bkMsg").style.color = bad ? "#ff9aa0" : ""; };
    $("bkExp").onclick = function () { download("Derecho_Murcia_copia_" + new Date().toISOString().slice(0, 10) + ".json", backupText()); msg("Copia exportada. Si no ves la descarga, usa «Preparar y copiar texto»."); };
    $("bkImpBtn").onclick = function () { $("bkFile").click(); };
    $("bkFile").onchange = function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var r = new FileReader(); r.onload = function () { restore(String(r.result), msg); }; r.onerror = function () { msg("No se pudo leer el archivo.", true); }; r.readAsText(f);
      e.target.value = "";
    };
    $("bkCopy").onclick = function () {
      var t = $("bkText"); t.value = backupText(); t.focus(); t.select();
      try { navigator.clipboard.writeText(t.value).then(function () { msg("Texto preparado y copiado."); }, function () { msg("Texto preparado y seleccionado: cópialo manualmente."); }); }
      catch (e) { msg("Texto preparado y seleccionado: cópialo manualmente."); }
    };
    $("bkPaste").onclick = function () { restore($("bkText").value, msg); };
    $("logout").onclick = function () { if (!window.confirm("¿Cerrar sesión? Necesitarás la clave para volver a entrar.")) return; lsDel(SESS); lsDel(TOK); lsDel(DEVK); lsDel(DRAFT); lsDel("derechoMurcia.collab"); lsDel("derechoMurcia.adminc"); lock("Sesión cerrada."); };
  }
  function download(name, text, type) {
    var u = URL.createObjectURL(new Blob([text], { type: type || "application/json" })), a = document.createElement("a");
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }
  function backupText() {
    return JSON.stringify({ format: "derecho-murcia", version: 2, app: APPVER, exported: new Date().toISOString(),
      data: { prefs: prefs, fav: store.fav, status: store.status, sets: store.sets, last: store.last } }, null, 2);
  }
  function validateBackup(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { return { err: "El texto no es JSON válido." }; }
    if (!o || typeof o !== "object" || o.format !== "derecho-murcia") return { err: "No es una copia del cancionero." };
    if (typeof o.version !== "number" || o.version < 1) return { err: "Versión de copia no reconocida." };
    if (o.version > 2) return { err: "Copia creada con una versión más reciente: actualiza la aplicación." };
    if (!o.data || typeof o.data !== "object" || Array.isArray(o.data)) return { err: "La copia no contiene datos." };
    if (!["prefs", "fav", "status", "sets", "last", "night"].some(function (k) { return has(o.data, k); })) return { err: "La copia no contiene datos reconocibles." };
    return { data: cleanData(o.data, o.version === 1) };
  }
  function restore(text, msg) {
    var r = validateBackup(text);
    if (r.err) { msg("No se importó: " + r.err, true); return false; }
    var c = r.data, sum = c.fav.length + " favoritas, " + Object.keys(c.status).length + " estados, " + c.sets.length + " repertorios" + (c._rep.ignored ? " (" + c._rep.ignored + " elementos no válidos ignorados)" : "");
    if (!window.confirm("¿Sustituir tus datos actuales por esta copia?\n\n" + sum)) { msg("Importación cancelada."); return false; }
    delete c._rep; store = c; prefs = c.prefs; save(); applyGlobal(); renderHome(); msg("Copia restaurada: " + sum + ".");
    return true;
  }

  /* 2.5 · «Mi código»: favoritas, progreso y repertorios. Si otro dispositivo tiene canciones que este aún no conoce (cancionero
     sin actualizar), se conservan en lo que se envía para no borrarlas allí. */
  function userData(base) {
    var u = { fav: store.fav.slice(), status: {}, sets: store.sets.map(function (s) { return { name: s.name, items: s.items.slice() }; }) }, no = function (x) { return !BY[x]; };
    var st = Object.assign({}, store.status);
    if (base) {
      base.fav.forEach(function (x) { if (no(x) && u.fav.indexOf(x) < 0) u.fav.push(x); });
      Object.keys(base.status).forEach(function (k) { if (no(k)) st[k] = base.status[k]; });
      base.sets.forEach(function (b) { var s = u.sets.filter(function (x) { return x.name === b.name; })[0]; if (s) b.items.forEach(function (x, i) { if (no(x) && s.items.indexOf(x) < 0) s.items.splice(i, 0, x); }); });
      if (JSON.stringify(u.fav.slice().sort()) === JSON.stringify(base.fav.slice().sort()) && base.fav.some(no)) u.fav = base.fav.slice();
    }
    Object.keys(st).sort().forEach(function (k) { u.status[k] = st[k]; });
    return u;
  }
  function userApply(d) {
    var c = cleanData({ fav: d.fav, status: d.status, sets: d.sets }, false);
    store.fav = c.fav; store.status = c.status; store.sets = c.sets;
    save.quiet = true; save(); save.quiet = false;
    if (current) { var f = store.fav.indexOf(current) >= 0; $("fav").setAttribute("aria-pressed", f ? "true" : "false"); $("fav").firstChild.textContent = f ? "★" : "☆"; $("status").value = String(store.status[current] || 0); }
    else if (!$("home").hidden && ["settings", "help", "suggest"].indexOf(tab) < 0) { var a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) renderHome(); }
  }

  /* ------------------------------------------------------------ administración */
  function gh(method, url, token, body) {
    return fetch("https://api.github.com/repos/" + CFG.owner + "/" + CFG.repo + url, {
      method: method, headers: { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: body ? JSON.stringify(body) : undefined, cache: "no-store"
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && j.message) || ("HTTP " + r.status)); e.status = r.status; e.kind = "github"; throw e; }
        j.__exp = r.headers.get("github-authentication-token-expiration"); return j;
      });
    }, function () { var e = new Error("sin conexión"); e.kind = "red"; throw e; });
  }
  function explain(e) {
    if (e.kind === "clave") return "La clave de administrador no es correcta.";
    if (e.kind === "token" || e.kind === "token2") return "El token guardado en este dispositivo no se puede leer. Vuelve a pegarlo y pulsa «Guardar token».";
    if (e.kind === "cancel") return "Cancelado.";
    if (e.kind === "red") return "No hay conexión con GitHub. Comprueba Internet y vuelve a intentarlo.";
    if (e.kind === "github") {
      if (e.status === 401) return "GitHub no acepta el token: está mal copiado o ha caducado. Crea uno nuevo y guárdalo. (GitHub: «" + e.message + "»)";
      if (e.status === 403 || e.status === 404) return "El token no tiene permiso para escribir en el repositorio. En GitHub, edita el token: «Repository access» › Only select repositories › " + CFG.repo + ", y «Permissions › Contents» › Read and write. (GitHub: «" + e.message + "»)";
      if (e.status === 409 || e.status === 422) return "La versión publicada cambió mientras tanto. Pulsa «Publicar cambios» otra vez. (GitHub: «" + e.message + "»)";
      return "GitHub respondió con un error " + e.status + ": «" + e.message + "».";
    }
    return "Error inesperado: " + e.message;
  }
  var LAST = { msg: "", bad: false };
  var STATUS_AT = "admStatus";   // recuadro de estado más cercano al botón pulsado
  function setStatus(msg, bad) {
    LAST = { msg: msg, bad: !!bad };
    qa(".admstatus").forEach(function (el) { el.textContent = ""; el.className = "status admstatus"; });
    var el = $(STATUS_AT) || $("admStatus");
    if (el) { el.textContent = msg; el.className = "status admstatus" + (bad ? " bad" : ""); el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  }
  function openToken(pw) {
    var tb = lsGet(TOK);
    if (!tb) { var e0 = new Error("no token"); e0.kind = "notoken"; return Promise.reject(e0); }
    return Vault.unlock(VAULT, pw).then(function (u) { if (u.role !== "admin") throw 0; }, function () { throw 0; })
      .catch(function () { var e = new Error("clave"); e.kind = "clave"; throw e; })
      .then(function () { return Vault.openWithPassword(VAULT, pw, JSON.parse(tb)); })
      .catch(function (e) { if (e && e.kind) throw e; var e2 = new Error("token"); e2.kind = "token"; throw e2; });
  }
  /* El token de GitHub se cifra con una llave propia de este dispositivo (no con la clave de administrador):
     así el administrador escribe su clave solo al entrar. «Cerrar sesión» borra token y llave. */
  var DEVK = "derechoMurcia.devkey";
  function devKey() { var k = lsGet(DEVK); if (!k) { k = Vault.randomKey(); lsSet(DEVK, k); } return k; }
  function saveToken(t) { return Vault.sealRaw(devKey(), t, "token").then(function (b) { lsSet(TOK, JSON.stringify(Object.assign({ v: 2 }, b))); }); }
  function getToken() {
    var box; try { box = JSON.parse(lsGet(TOK) || "null"); } catch (e) { box = null; }
    if (!box) { var e0 = new Error("no token"); e0.kind = "notoken"; return Promise.reject(e0); }
    if (box.v === 2) return Vault.openRaw(devKey(), box, "token").catch(function () { var e = new Error("token"); e.kind = "token2"; throw e; });
    // formato anterior (cifrado con la clave de administrador): se convierte una sola vez
    return askPassword("Escribe tu CLAVE DE ADMINISTRADOR (no el token)", "El token de GitHub de este dispositivo está guardado con un formato antiguo. Escribe <b>tu clave de administrador</b> una última vez para convertirlo. Si prefieres, cancela, pulsa «Borrar token» y vuelve a pegarlo.").then(function (pw) {
      if (!pw) { var e1 = new Error("cancelado"); e1.kind = "cancel"; throw e1; }
      return Vault.openWithPassword(VAULT, pw, box).catch(function () { var e2 = new Error("clave"); e2.kind = "clave"; throw e2; })
        .then(function (t) { return saveToken(t).then(function () { return t; }); });
    });
  }
  function currentSha(token) {        // vía listado de la carpeta: funciona aunque el archivo pase de 1 MB
    return gh("GET", "/contents/data?ref=" + CFG.branch, token).then(function (list) {
      var f = (Array.isArray(list) ? list : []).filter(function (x) { return x.name === "vault.json"; })[0];
      return f ? f.sha : undefined;
    });
  }
  /* Borrador cifrado con la clave de contenido: sobrevive a recargas y actualizaciones. */
  var DRAFT = "derechoMurcia.draft";
  function saveDraft() {
    return Vault.update(VAULT, SESSION.key, C).then(function (v) { lsSet(DRAFT, JSON.stringify({ base: VAULT.rev, data: v.data, saved: new Date().toISOString() })); });
  }
  function restoreDraft() {
    var d = null; try { d = JSON.parse(lsGet(DRAFT) || "null"); } catch (e) { d = null; }
    if (!d || SESSION.role !== "admin") return Promise.resolve();
    if (d.base !== VAULT.rev) { lsDel(DRAFT); toast("Se descartó un borrador antiguo: se había publicado otra versión."); return Promise.resolve(); }
    return Vault.readData({ data: d.data }, SESSION.key).then(function (c) { C = c; DIRTY = true; buildIndex(); if (admOn()) adminPanel($("admBox")); gestRefresh(); toast("Tienes cambios sin publicar (Administrar › Cancionero)."); }, function () { lsDel(DRAFT); });
  }
  function b64utf8(s) { return Vault.b64(new TextEncoder().encode(s)); }
  function adminVerify(pw) {
    return Vault.unlock(VAULT, pw).then(function (u) { if (u.role !== "admin") throw new Error("rol"); return pw; });
  }
  function adminPanel(box) {
    var pend = DIRTY || PENDING_VAULT;
    var tok = lsGet(TOK);
    var opts = SONGS.slice().sort(function (a, b) { return cmp(a.title, b.title); }).map(function (s) { return '<option value="' + s.id + '">' + esc(s.title) + (s.has ? "" : " (sin ficha)") + "</option>"; }).join("");
    box.innerHTML =
      '<div class="box" id="admState" data-s="cancionero accesos mantenimiento"><b>Estado</b><p>Cancionero publicado: rev. ' + VAULT.rev + " del " + esc(VAULT.updated.slice(0, 10)) + ". " +
      (pend ? '<span class="pend">Hay cambios sin publicar en este dispositivo.</span>' : "Sin cambios pendientes.") + "</p>" +
      '<p><button type="button" id="admPublish" class="primary">Publicar cambios</button> <button type="button" id="admDiscard">Descartar cambios</button></p>' +
      '<p id="admStatus" class="status admstatus' + (LAST.bad ? " bad" : "") + '" aria-live="polite">' + esc(STATUS_AT === "admStatus" ? LAST.msg : "") + "</p>" +
      '<p class="count">Publicar sube el cancionero cifrado a GitHub; los móviles lo reciben al abrir la app con conexión.</p></div>' + 
      '<div class="box" id="admAvisos" data-s="accesos" hidden></div><div class="box" id="admTunos" data-s="tunos" hidden></div><div class="box" id="admLog" data-s="cambios"></div>' +
      '<div class="box" id="admCat" data-s="cancionero"><b>Importar canciones</b>' +
      '<p><button type="button" id="admNew" class="primary">Nueva canción</button></p>' +
      '<p class="count">Desde un PDF, un Word (.docx), un texto o una foto. Luego se revisa y se edita como las demás.</p>' +
      (Media.enabled() ? '<p><b>Añadidas por organizadores</b> (ya valen para toda la tuna; no hace falta que hagas nada)</p><div id="admXList"></div>' : "") +
      '<div id="admFixList"></div>' +
      '<p id="admCatMsg" class="status admstatus" aria-live="polite"></p></div>' +
      '<div class="box" data-s="cancionero"><b>Editar canción</b><p>Formato: la primera columna indica el tipo de línea — <code>|</code> acordes, espacio = letra, <code>!</code> indicación; línea vacía = nueva estrofa. Cada acorde va sobre la columna de su carácter. <code>**negrita**</code>, <code>__cursiva__</code>.</p>' +
      '<label for="admSong">Canción</label><select id="admSong">' + opts + "</select>" +
      '<div class="smeta2"><label for="admTitle">Título</label><input id="admTitle" type="text" maxlength="90">' +
      '<div class="row2"><span><label for="admGroup">Grupo</label><select id="admGroup">' + C.groups.map(function (g, i) { return '<option value="' + (i + 1) + '">' + (i + 1) + ". " + esc(g.name) + "</option>"; }).join("") + "</select></span>" +
      '<span><label for="admPos">Posición</label><input id="admPos" type="number" min="1" inputmode="numeric"></span>' +
      '<span><label for="admTempo">Tempo (bpm)</label><input id="admTempo" type="number" min="30" max="240" inputmode="numeric" placeholder="—"></span></div>' +
      '<p><button type="button" id="admMeta">Aplicar título, grupo, posición y tempo</button> <button type="button" id="admAuto">Grupo automático</button> <button type="button" id="admRetire" class="danger">Retirar canción</button></p>' +
      '<p id="admMetaMsg" class="status admstatus" aria-live="polite"></p></div>' +
      '<textarea id="admText" class="ed" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea>' +
      '<label class="chk"><input type="checkbox" id="admValid"> Marcar como revisada</label>' +
      '<p><button type="button" id="admPrev">Vista previa</button> <button type="button" id="admSave" class="primary">Guardar en borrador</button></p><p id="admMsg" class="status"></p><div id="admPreview" class="preview"></div></div>' +
      '<div class="box" id="admGrp" data-s="cancionero"><b>Grupos</b>' +
      '<div id="admGroups">' + C.groups.map(function (g, i) {
        var n = SONGS.filter(function (m) { return m.group === i + 1; }).length;
        return '<div class="grow"><input type="text" aria-label="Nombre del grupo ' + (i + 1) + '" data-gname="' + i + '" value="' + esc(g.name) + '"><span class="count">' + n + '</span>' +
          '<button type="button" class="ib" data-gup="' + i + '" aria-label="Subir grupo"' + (i ? "" : " disabled") + '>↑</button>' +
          '<button type="button" class="ib" data-gdown="' + i + '" aria-label="Bajar grupo"' + (i < C.groups.length - 1 ? "" : " disabled") + '>↓</button>' +
          (n ? "" : '<button type="button" class="ib" data-gdel="' + i + '" aria-label="Borrar grupo vacío">✕</button>') + "</div>";
      }).join("") + "</div>" +
      '<p><button type="button" id="admGName">Guardar nombres</button> <button type="button" id="admGAdd">Añadir grupo</button></p><p id="admGrpMsg" class="status admstatus" aria-live="polite"></p>' +
      (C.catalog.some(function (m) { return m.retired; }) ? '<p><b>Canciones retiradas</b></p>' + C.catalog.filter(function (m) { return m.retired; }).map(function (m) {
        return '<p>' + esc(m.title) + ' <button type="button" data-unretire="' + m.id + '">Recuperar</button></p>'; }).join("") : "") +
      '</div>' +
      (function () {
        var l = SONGS.filter(function (m) { return m.has && m.review; }).sort(function (a, b) { return b.review - a.review || cmp(a.title, b.title); }), tot = l.reduce(function (n, m) { return n + m.review; }, 0);
        return '<details class="box rvlist" data-s="cancionero"><summary><b>Anclajes por revisar</b> · ' + (l.length ? l.length + " canciones, " + tot + " acordes" : "ninguno") + "</summary>" +
          '<p class="count" style="text-align:left">Acordes que en el PDF original empiezan entre dos letras: la app los colocó en una y hay que confirmar cuál. Al abrir la canción salen subrayados con puntos.</p>' +
          (l.length ? '<ul class="rvl">' + l.map(function (m) { return '<li><a href="#/c/' + m.id + '" data-rv="1">' + esc(m.title) + "</a><small>" + m.review + "</small></li>"; }).join("") + "</ul>" : "") + "</details>";
      })() + Media.adminHTML() +
      '<div class="box" data-s="mantenimiento"><b>Importar desde un archivo de copia (.json)</b><p>Añade canciones desde un archivo preparado (.json). Por defecto solo se añaden las que aún no tienen ficha; las que ya tienes no se tocan.</p>' +
      '<label class="chk"><input type="checkbox" id="admImpOver"> Sustituir también las que ya tienen ficha</label>' +
      '<p><button type="button" id="admImpBtn">Elegir archivo…</button><input id="admImpFile" type="file" accept=".json,application/json" hidden></p>' +
      '<p id="admImpMsg" class="status admstatus"></p></div>' +
      '<div class="box" data-s="mantenimiento"><b>Contacto de sugerencias</b><label for="admCN">Nombre</label><input id="admCN" type="text" value="' + esc(C.contact.name) + '">' +
      '<label for="admCW">WhatsApp (con prefijo, sin +)</label><input id="admCW" type="text" inputmode="numeric" value="' + esc(C.contact.wa) + '"><p><button type="button" id="admContact">Guardar en borrador</button></p></div>' +
      '<div class="box" data-s="accesos"><b>Claves de acceso</b><p>Cambiar la clave de usuarios no expulsa a quien ya entró en su dispositivo. Para expulsar a todos, usa «Cambiar todo».</p>' +
      '<p><button type="button" id="admPwUser">Cambiar clave de usuarios</button> <button type="button" id="admPwAdmin">Cambiar clave de administrador</button></p>' +
      '<p><button type="button" id="admRotate" class="danger">Cambiar todo (expulsa a todos los dispositivos)</button></p>' +
      '<p class="count">Los cambios de clave quedan preparados y se aplican al pulsar «Publicar cambios».</p>' +
      '<label for="admCheckPw">Comprobar una clave</label>' + pwInput("admCheckPw") + '<p><button type="button" id="admCheck">Comprobar</button></p>' +
      '<p id="admCheckMsg" class="status admstatus"></p></div>' +
      '<div class="box" data-s="mantenimiento"><b>Conexión con GitHub</b><p>' + (tok ? "✅ Hay un token guardado en este dispositivo. Puedes publicar sin volver a escribir tu clave." :
        "⚠️ <b>No hay ningún token guardado en este dispositivo.</b> Pégalo abajo y pulsa «Guardar token». Ojo: en iPhone, la app instalada y Safari guardan sus datos por separado; guarda el token en la misma app desde la que vas a publicar.") + "</p>" +
      '<p class="count">Crea en GitHub un «fine-grained personal access token» con acceso solo al repositorio ' + CFG.owner + "/" + CFG.repo + ' y permiso <b>Contents: Read and write</b>.</p>' +
      '<label for="admTok">Token</label><input id="admTok" type="password" autocomplete="off" placeholder="github_pat_…">' +
      '<p><button type="button" id="admTokSave">Guardar token</button> <button type="button" id="admTokDel">Borrar token</button> <button type="button" id="admTest">Probar conexión</button></p>' +
      '<p id="admStatusGh" class="status admstatus' + (LAST.bad ? " bad" : "") + '" aria-live="polite">' + esc(STATUS_AT === "admStatusGh" ? LAST.msg : "") + "</p></div>" +
      '<div class="box" data-s="mantenimiento"><b>Copias</b><p><button type="button" id="admExport">Descargar contenido en claro (JSON)</button></p><p class="count">Guárdalo en un lugar privado: no está cifrado.</p></div>';
    var load = function () {
      var id = $("admSong").value, s = C.songs[id], fx0 = fixOf(id);
      if (fx0) s = Object.assign({}, s, { rows: mergeRows(s.rows, fx0.song.rows) });   // 2.9: se parte de lo que ve la tuna, con las correcciones
      $("admText").value = s ? Render.toText(s) : "";
      $("admValid").checked = !!(s && s.validated);
      $("admPreview").innerHTML = ""; $("admMsg").textContent = s ? "" : "Canción sin ficha: escribe la letra y los acordes para crearla.";
      var m = BY[id]; if (m) { $("admTitle").value = m.title; $("admGroup").value = String(m.group); $("admPos").value = String(m.pos); $("admTempo").value = m.tempo ? String(m.tempo) : ""; }
    };
    $("admSong").onchange = load;
    if (current) $("admSong").value = current;
    load();
    var parse = function () {
      var id = $("admSong").value, r = Render.fromText($("admText").value, id);
      return { id: id, rows: r.rows, warns: r.warns };
    };
    $("admPrev").onclick = function () {
      var p = parse(), m = BY[p.id];
      $("admPreview").innerHTML = Render.renderSong({ id: p.id, rows: p.rows, revision: 0, validated: $("admValid").checked }, m, DB, []);
      $("admMsg").textContent = p.warns.length ? "Avisos: " + p.warns.join(" · ") : "Vista previa correcta.";
      layoutIn($("admPreview").firstChild);
    };
    $("admSave").onclick = function () {
      var p = parse();
      if (!p.rows.some(function (r) { return r.k === "verse"; })) { $("admMsg").textContent = "No hay versos: no se guarda."; return; }
      var old = C.songs[p.id] || {}, fx1 = FIX[p.id];
      C.songs[p.id] = { id: p.id, title: BY[p.id].title, source: old.source || { pages: BY[p.id].pages }, revision: (old.revision || 0) + 1,
        status: "editada", validated: $("admValid").checked, notes: "Editada en la app por el administrador " + new Date().toISOString().slice(0, 10), rows: p.rows };
      if (fx1) { C.songs[p.id].fixFrom = fx1.item; C.songs[p.id].fixAt = verOf(fx1); }
      var extra = "", mm = BY[p.id];
      if (mm && mm.auto) { buildIndex(); var ag = autoGroup(p.id); placeSong(mm, ag.group, mm.group === ag.group ? mm.pos : 0);
        extra = "\nGrupo automático: " + groupName(ag.group) + (ag.fresh.length ? " (acordes que no salen en ninguna otra canción: " + ag.fresh.join(", ") + ")" : "") + "."; }
      DIRTY = true; buildIndex(); saveDraft(); adminPanel(box); $("admSong").value = p.id; load();
      setStatus("Guardado en borrador (se conserva aunque cierres la app). Pulsa «Publicar cambios» para que lo vean todos." + extra);
    };
    $("admContact").onclick = function () {
      var w = $("admCW").value.replace(/\D/g, ""), n = $("admCN").value.trim();
      if (w.length < 9 || !n) { toast("Revisa nombre y número"); return; }
      C.contact = { name: n, wa: w }; DIRTY = true; saveDraft(); adminPanel(box); setStatus("Contacto guardado en borrador.");
    };
    var newPw = function (who) {
      return new Promise(function (res) {
        overlay('<h2 id="ovTitle">Nueva clave de ' + esc(who) + "</h2><p>Mínimo 12 caracteres. Mejor 4 o 5 palabras separadas por guiones, p. ej. <i>luna-bandurria-ronda-capa</i>.</p>" +
          "<p>Nueva clave</p>" + pwInput("ovN1") + "<p>Repítela</p>" + pwInput("ovN2") + '<p id="ovNMsg" class="lockmsg"></p>' +
          '<p><button type="button" id="ovNOk">Preparar el cambio</button></p><p><button type="button" data-close>Cancelar</button></p>', function (o, close) {
          $("ovNOk").onclick = function () {
            var a = $("ovN1").value, b = $("ovN2").value;
            if (a.length < 12) { $("ovNMsg").textContent = "Demasiado corta: mínimo 12 caracteres."; return; }
            if (a !== b) { $("ovNMsg").textContent = "Las dos casillas no coinciden. Pulsa «Mostrar» para revisarlas."; return; }
            close(); res(a);
          };
          o.addEventListener("click", function (e) { if (e.target.closest("[data-close]")) res(null); });
        });
      });
    };
    var afterChange = function (what) {
      adminPanel(box);
      setStatus(what + " preparado, todavía SIN aplicar. Pulsa «Publicar cambios» (arriba) para aplicarlo; la nueva clave funcionará en cuanto se publique. " +
        "Tu sesión en este dispositivo sigue abierta. No cierres la app antes de publicar o se perderá este cambio.");
    };
    $("admPwUser").onclick = function () {
      STATUS_AT = "admStatus";
      newPw("usuarios").then(function (a) { if (!a) return;
        return Vault.rewrap(PENDING_VAULT || VAULT, (PENDING_VAULT && PENDING_VAULT._raw) || SESSION.raw, "user", a).then(function (v) { v._raw = PENDING_VAULT && PENDING_VAULT._raw; PENDING_VAULT = v; afterChange("Cambio de la clave de usuarios"); });
      });
    };
    $("admPwAdmin").onclick = function () {
      STATUS_AT = "admStatus";
      newPw("administrador").then(function (a) { if (!a) return;
        return Vault.rewrap(PENDING_VAULT || VAULT, (PENDING_VAULT && PENDING_VAULT._raw) || SESSION.raw, "admin", a).then(function (v) {
          v._raw = PENDING_VAULT && PENDING_VAULT._raw; PENDING_VAULT = v; PENDING_ADMIN_PW = a; afterChange("Cambio de la clave de administrador");
        });
      });
    };
    $("admRotate").onclick = function () {
      STATUS_AT = "admStatus";
      if (!window.confirm("Se creará una clave de contenido nueva: todos los dispositivos tendrán que volver a entrar con la clave nueva. ¿Continuar?")) return;
      var u;
      newPw("usuarios").then(function (x) { u = x; return u ? newPw("administrador") : null; }).then(function (a) {
        if (!u || !a) return;
        return Vault.create(C, u, a, (VAULT.rev || 0) + 1).then(function (r) { PENDING_VAULT = r.vault; PENDING_VAULT._raw = r.raw; PENDING_ADMIN_PW = a; afterChange("Cambio completo de claves"); });
      });
    };
    $("admCheck").onclick = function () {
      STATUS_AT = "admCheckMsg";
      var pw = $("admCheckPw").value; if (!pw) { setStatus("Escribe una clave para comprobarla.", true); return; }
      var name = function (u) { return u ? (u.role === "admin" ? "abre como ADMINISTRADOR" : "abre como USUARIO") : "NO es válida"; };
      setStatus("Comprobando…");
      var one = function (v) { return Vault.unlock(v, pw).then(function (u) { return u; }, function () { return null; }); };
      Promise.all([one(VAULT), PENDING_VAULT ? one(PENDING_VAULT) : Promise.resolve(undefined)]).then(function (r) {
        var t = "En la versión publicada: " + name(r[0]) + ".";
        if (r[1] !== undefined) t += "\nEn los cambios sin publicar: " + name(r[1]) + ".";
        setStatus(t, !r[0] && !r[1]);
      });
    };
    $("admTokSave").onclick = function () {
      var t = $("admTok").value.replace(/\s+/g, ""); if (!/^(github_pat_|ghp_)/.test(t)) { setStatus(t ? "Eso no parece un token de GitHub: debe empezar por «github_pat_». Cópialo de nuevo entero." : "Pega primero el token en la casilla «Token».", true); return; }
      saveToken(t).then(function () { adminPanel(box); STATUS_AT = "admStatusGh"; setStatus("Token guardado en este dispositivo. Pulsa «Probar conexión» para comprobarlo."); },
        function () { setStatus("No se pudo guardar el token en este navegador.", true); });
    };
    $("admTokDel").onclick = function () { if (!lsGet(TOK)) { setStatus("No había ningún token guardado.", true); return; } lsDel(TOK); lsDel(DEVK); adminPanel(box); STATUS_AT = "admStatusGh"; setStatus("Token borrado de este dispositivo."); };
    $("admExport").onclick = function () { download("cancionero_contenido_" + new Date().toISOString().slice(0, 10) + ".plain.json", JSON.stringify(fullContent(), null, 1)); };
    $("admDiscard").onclick = function () {
      if (!DIRTY && !PENDING_VAULT) { setStatus("No hay cambios que descartar."); return; }
      if (!window.confirm("¿Descartar los cambios sin publicar?")) return;
      DIRTY = false; PENDING_VAULT = null; PENDING_ADMIN_PW = null; lsDel(DRAFT);
      Vault.readData(VAULT, SESSION.key).then(function (c) { C = c; buildIndex(); adminPanel(box); toast("Cambios descartados"); });
    };
    var at = function (id) { return function () { STATUS_AT = id; }; };
    ["admTokSave", "admTokDel", "admTest"].forEach(function (id) { $(id).addEventListener("click", at("admStatusGh"), true); });
    ["admPublish", "admDiscard", "admSave", "admPrev", "admContact"].forEach(function (id) { $(id).addEventListener("click", at("admStatus"), true); });
    if (window.Avisos) Avisos.adminInfo($("admAvisos")); Tunos.adminInfo($("admTunos")); if (/^(cambios|todo)$/.test(box.dataset.sec)) Tunos.logInto($("admLog"));
    $("admPublish").onclick = function () {
      if (!DIRTY && !PENDING_VAULT) { setStatus("No hay cambios pendientes de publicar. Edita una canción y pulsa «Guardar en borrador» primero.", true); return; }
      publish().then(function () { adminPanel(box); });
    };
    $("admTest").onclick = function () { testConnection(); };
    Media.bindAdmin(box);
    bindCatalog(box);
    $("admImpBtn").onclick = function () { STATUS_AT = "admImpMsg"; $("admImpFile").click(); };
    $("admImpFile").onchange = function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return; e.target.value = "";
      STATUS_AT = "admImpMsg";
      var r = new FileReader();
      r.onerror = function () { setStatus("No se pudo leer el archivo.", true); };
      r.onload = function () {
        var res = importPack(String(r.result), $("admImpOver").checked);
        if (res.err) { setStatus("No se importó: " + res.err, true); return; }
        DIRTY = true; buildIndex(); saveDraft();
        adminPanel(box); STATUS_AT = "admImpMsg";
        setStatus("Importadas " + res.added + " canciones nuevas" + (res.replaced ? " y " + res.replaced + " sustituidas" : "") +
          (res.skipped ? " (" + res.skipped + " ya tenían ficha y no se han tocado)" : "") + "; " + res.chords + " acordes y " + res.aliases + " equivalencias nuevas." +
          "\nEstán en borrador: revisa alguna y pulsa «Publicar cambios» para que las vea toda la tuna.");
      };
      r.readAsText(f);
    };
  }
  /* ------------------------------------------------------------ canciones de organizadores */
  var extraLoaded = false;
  function loadExtra(force) {
    if (!Media.enabled()) return Promise.resolve();
    loadExtra.at = Date.now();
    return Media.loadSongs(force).then(function (list) { applyExtra(list, false); }, function () { /* sin conexión: valen las guardadas en el dispositivo */ });
  }
  var extraSig = null, noteSig = "";
  function applyExtra(list, cached) {
      var sig = Media.songsSig(list), same = sig === extraSig, ns = Media.notesSig(), nn = ns !== noteSig; extraSig = sig; noteSig = ns;
      FIX = {};
      list.filter(function (x) { return x.cat === "correccion" && x.fix; }).forEach(function (x) {
        var prev = FIX[x.fix]; if (!prev || verOf(x) > verOf(prev)) FIX[x.fix] = x;
      });
      EXTRA = list.filter(function (x) { return x.cat !== "correccion"; }).map(function (x) { return Object.assign({ id: "col-" + x.item }, x); });
      if (!cached) extraLoaded = true;
      if (same) { if (admOn()) { renderXList(); renderFixList(); } if (nn && !$("home").hidden && tab !== "settings") renderHome(); gestRefresh(); return; }   // nada nuevo: no se repinta (ni se pierde el sitio en la página)
      buildIndex();
      if (current && BY[current]) openSong(current, ctx);
      else if (/^#\/c\/col-/.test(location.hash)) route();
      else if (!$("home").hidden && tab !== "settings") renderHome();
      if (admOn()) { renderXList(); renderFixList(); }
      gestRefresh();
  }
  /* Copia completa: el cancionero tal como se ve, con lo corregido y lo añadido por los organizadores. */
  function fullContent() {
    var o = JSON.parse(JSON.stringify(C));
    Object.keys(FIX).forEach(function (id) { var f = fixOf(id); if (f && o.songs[id]) o.songs[id].rows = mergeRows(C.songs[id].rows, f.song.rows); });
    o.extra = EXTRA.map(function (x) { return { id: x.id, title: x.title, who: x.who, created: x.created, song: x.song }; });
    return o;
  }
  /* Editor de canción para organizadores (y administrador): archivo o texto, vista previa y envío. */
  function songForm(entry) {
    var e = entry || null;
    overlay('<div class="ovform"><h2 id="ovTitle">' + (e ? "Editar «" + esc(e.title) + "»" : "Nueva canción") + "</h2>" +
      '<label for="sfFile">Leer de un archivo (PDF, Word, texto o foto)</label><input id="sfFile" type="file" accept=".pdf,application/pdf,.docx,.txt,text/plain,image/*">' +
      '<label for="sfTitle">Título</label><input id="sfTitle" type="text" maxlength="90" value="' + esc(e ? e.title : "") + '">' +
      '<label for="sfText">Letra y acordes</label><p class="count" style="text-align:left">Primera columna: <code>|</code> acordes · espacio = letra · <code>!</code> indicación · línea vacía = estrofa. Cada acorde sobre su letra.</p>' +
      '<textarea id="sfText" class="ed" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" rows="14">' + esc(e ? Render.toText(e.song) : "") + "</textarea>" +
      '<label for="sfWho">Tu nombre</label><input id="sfWho" type="text" maxlength="40" value="' + esc(Media.who() || Tunos.name()) + '">' +
      '<p><button type="button" id="sfPrev">Vista previa</button> <button type="button" id="sfSend">' + (e ? "Guardar cambios" : "Enviar a la tuna") + "</button></p>" +
      '<p id="sfMsg" class="status" aria-live="polite"></p><div id="sfPreview" class="preview"></div>' +
      '<p class="count">' + (e ? "Los cambios los ve toda la tuna al momento. La versión anterior queda guardada." : "Entra en el cancionero al momento, para toda la tuna. Revisa bien la letra y los acordes antes de enviarla.") + '</p>' +
      '<p><button type="button" data-close>Cerrar sin enviar</button></p></div>', function (o, close) {
      var msg = function (t, bad) { $("sfMsg").className = "status" + (bad ? " bad" : ""); $("sfMsg").textContent = t; }, busy = false;
      $("sfFile").onchange = function () {
        var f = $("sfFile").files[0]; if (!f) return;
        msg("Leyendo…");
        SongImport.fromFile(f, function (t) { msg(t); }).then(function (r) {
          $("sfText").value = r.text; if (!$("sfTitle").value.trim()) $("sfTitle").value = r.title || "";
          msg("Revisa la letra y los acordes y pulsa «Vista previa»." + (r.warns.length ? "\nAvisos: " + r.warns.join(" · ") : ""), r.warns.length > 0);
        }, function (er) { msg((er && er.message) || "No se pudo leer el archivo.", true); });
      };
      var parse = function () { return Render.fromText($("sfText").value, "col-nueva"); };
      $("sfPrev").onclick = function () {
        var p = parse(), t = $("sfTitle").value.trim() || "Sin título";
        $("sfPreview").innerHTML = Render.renderSong({ id: "col-nueva", rows: p.rows, revision: 0, validated: false }, { id: "col-nueva", title: t, group: 0, pos: 0, pages: [] }, DB, []);
        layoutIn($("sfPreview").firstChild);
        msg(p.warns.length ? "Avisos: " + p.warns.join(" · ") : "Vista previa correcta.", p.warns.length > 0);
      };
      $("sfSend").onclick = function () {
        if (busy) return;
        var t = $("sfTitle").value.trim(), p = parse();
        if (!t) { msg("Falta el título.", true); return; }
        if (!p.rows.some(function (r) { return r.k === "verse"; })) { msg("No hay letra: no se envía.", true); return; }
        busy = true; $("sfSend").disabled = true; msg("Enviando…");
        var song = { title: t, rows: p.rows, revision: e ? (e.song.revision || 1) + 1 : 1, status: "enviada", validated: false,
          notes: (e ? "Editada" : "Enviada") + " por " + ($("sfWho").value.trim() || "un organizador") + " el " + new Date().toISOString().slice(0, 10) + "." };
        Media.sendSong(song, t, $("sfWho").value.trim(), e ? e.item : null, null, e ? verOf(e) : 0).then(function (r) {
          var item = r.id; Tunos.log((e ? "Corrigió «" : "Añadió la canción «") + t + "»", e ? (r.was ? { k: "vr", id: item, v: r.was } : null) : { k: "nw", id: item });
          return loadExtra(true).then(function () { close(); toast(e ? "Cambios guardados" : "Canción añadida: ya la ve toda la tuna"); location.hash = "#/c/col-" + item; if (current === "col-" + item) openSong(current, ctx); });
        }).catch(function (er) { busy = false; $("sfSend").disabled = false; msg(Media.explain(er), true); });
      };
    }, { wide: true, sticky: true });
  }
  function renderXList() {
    var merged = {}; C.catalog.forEach(function (m) { if (m.fromItem) merged[m.fromItem] = 1; });
    var l = EXTRA.filter(function (e) { return !merged[e.item]; }), box = $("admXList");
    if (!box) return;
    box.innerHTML = l.length ? l.map(function (e) {
      return '<div class="fitem" data-x="' + e.item + '"><b>' + esc(e.title) + "</b><small>" + (e.who ? "De " + esc(e.who) + " · " : "") + new Date(e.edited || e.created).toLocaleDateString("es-ES") + "</small>" +
        '<div class="facts"><button type="button" data-xa="view">Ver</button> <button type="button" data-xa="ver">Versiones</button> <button type="button" data-xa="inc">Fijar grupo y posición…</button> <button type="button" data-xa="rej" class="danger">Retirar</button></div></div>';
    }).join("") : '<p class="count">Ninguna.</p>';
    qa("[data-xa]", box).forEach(function (b) {
      b.onclick = function () {
        var item = b.closest("[data-x]").dataset.x, e = EXTRA.filter(function (x) { return x.item === item; })[0], a = b.dataset.xa;
        if (a === "view") { location.hash = "#/c/" + e.id; return; }
        if (a === "rej") {
          dropItem(item, "Retiró la canción «" + e.title + "»", "¿Retirar «" + e.title + "»? Desaparece para toda la tuna. Se puede recuperar durante 30 días.");
          return;
        }
        if (a === "ver") { versionsForm(item, e.title); return; }
        if (!window.confirm("La app coloca sola esta canción según sus acordes. Solo si quieres elegir tú el grupo, la posición o el tempo, pásala al cancionero fijo y publica los cambios. ¿Seguir?")) return;
        var id = slugify(e.title), m = { id: id, num: C.catalog.reduce(function (x, y) { return Math.max(x, y.num || 0); }, 0) + 1, title: e.title, group: C.groups.length, pos: 1e6, order: 1e6, pages: [],
          added: new Date().toISOString().slice(0, 10), auto: true, fromItem: item };
        C.catalog.push(m);
        C.songs[id] = Object.assign(JSON.parse(JSON.stringify(e.song)), { id: id, title: e.title, status: "incorporada", validated: false, source: { item: item, by: e.who || "" },
          notes: (e.song.notes || "") + " Incorporada al cancionero el " + m.added + "." });
        buildIndex(); var ag = autoGroup(id); placeSong(m, ag.group, 0);
        DIRTY = true; buildIndex(); saveDraft(); adminPanel($("admBox"));
        $("admSong").value = id; $("admSong").onchange();
        $("admMsg").className = "status"; $("admMsg").textContent = "«" + e.title + "» incorporada en borrador (" + groupName(ag.group) + "). Elige aquí el grupo, la posición o el tempo y pulsa «Publicar cambios».";
        $("admSong").scrollIntoView({ block: "start" });
      };
    });
  }
  /* 2.1 · Correcciones de acordes y anclajes de organizadores. Se guardan en el servidor (como las canciones de organizadores),
     valen al momento para toda la tuna (2.9) y el administrador puede deshacerlas o volver a una versión anterior. */
  /* Lo que cuenta de un verso: la letra y cada acorde con su posición (los datos de origen, el medio carácter o la marca «por revisar» no). */
  function chSig(r) { return (r.chords || []).map(function (c) { return c.c + "@" + c.i; }).join(" "); }
  /* Las líneas que la corrección no cambia se quedan exactamente como estaban en el cancionero. */
  function mergeRows(orig, fixed) {
    var vo = (orig || []).filter(function (r) { return r.k === "verse"; }), n = 0;
    return (fixed || []).map(function (r) {
      if (r.k !== "verse") return r;
      var o = vo[n++];
      return o && (o.text || "") === (r.text || "") && chSig(o) === chSig(r) ? o : r;
    });
  }
  function fixDiff(a, b) {
    var ra = (a && a.rows) || [], rb = (b && b.rows) || [], va = ra.filter(function (r) { return r.k === "verse"; }), vb = rb.filter(function (r) { return r.k === "verse"; });
    var ch = 0, ly = 0, n = Math.max(va.length, vb.length);
    for (var i = 0; i < n; i++) {
      var x = va[i] || {}, y = vb[i] || {};
      if ((x.text || "") !== (y.text || "")) ly++;
      if (chSig(x) !== chSig(y)) ch++;
    }
    var t = ch ? ch + (ch === 1 ? " línea con acordes cambiados" : " líneas con acordes cambiados") : (ly ? "" : "sin cambios de acordes");
    if (ly) t += (t ? " · " : "") + ly + (ly === 1 ? " línea de letra cambiada" : " líneas de letra cambiadas");
    return { chords: ch, lyrics: ly, text: t };
  }
  /* Antes de abrir el editor se trae lo último (como mucho 3 s de espera), para no corregir sobre un texto que otro ya cambió. */
  function editSong(id) {
    if (editSong.busy) return; editSong.busy = true; toast("Abriendo el editor…");
    Promise.race([loadExtra(true), new Promise(function (r) { setTimeout(r, 3000); })]).then(function () {
      editSong.busy = false;
      var x = EXTRA.filter(function (e) { return e.id === id; })[0]; if (x) songForm(x); else if (BY[id] && C.songs[id]) fixForm(id); else toast("Esa canción ya no está");
    });
  }
  function fixForm(id) {
    var base = C.songs[id], cur = songOf(id), m = BY[id], prev = fixOf(id);
    overlay('<div class="ovform fixform"><h2 id="ovTitle">Corregir · ' + esc(m.title) + "</h2>" +
      '<p class="count" style="text-align:left">Cada línea que empieza por <code>|</code> lleva los acordes; la línea de debajo es la letra. Mueve el acorde con espacios hasta que quede encima de la sílaba donde entra, o cambia su nombre. También puedes corregir la letra. <b>Lo que guardes lo ve toda la tuna al momento.</b></p>' +
      '<textarea id="fxText" class="ed" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea>' +
      '<label for="fxNote">Qué has cambiado (opcional)</label><input id="fxNote" type="text" maxlength="200" placeholder="Ej.: el Re de la 2ª estrofa entra en «ma-», como en el PDF">' +
      '<label for="fxWho">Tu nombre</label><input id="fxWho" type="text" maxlength="40" value="' + esc(Media.who() || Tunos.name()) + '">' +
      '<p><button type="button" id="fxPrev">Vista previa</button> <button type="button" id="fxOk" class="primary">Guardar para toda la tuna</button> <button type="button" id="fxOrig">Poner el texto original</button> <button type="button" data-close>Cancelar</button></p>' +
      '<p id="fxMsg" class="status" aria-live="polite"></p><div id="fxPreview" class="preview"></div></div>', function (o, close) {
      $("fxText").value = Render.toText(cur);
      var parse = function () { return Render.fromText($("fxText").value, id); };
      $("fxOrig").onclick = function () { if (window.confirm("¿Poner el texto del cancionero, sin ninguna corrección? No se guarda hasta que pulses «Guardar».")) { $("fxText").value = Render.toText(base); check(); } };
      var check = function () {
        var r = parse(), d = fixDiff(cur, r);
        $("fxMsg").className = "status";
        $("fxMsg").textContent = (d.chords || d.lyrics ? "Vas a cambiar: " + d.text + "." : "Todavía no hay cambios.") + (r.warns.length ? " Avisos: " + r.warns.join(" · ") : "");
        return { r: r, d: d };
      };
      $("fxPrev").onclick = function () { var c = check(); $("fxPreview").innerHTML = Render.renderSong(Object.assign({}, base, { rows: mergeRows(base.rows, c.r.rows) }), m, DB, m.fresh); };
      $("fxOk").onclick = function () {
        var c = check(); if (!c.d.chords && !c.d.lyrics) return;
        if (!c.r.rows.some(function (r) { return r.k === "verse"; })) { $("fxMsg").className = "status bad"; $("fxMsg").textContent = "No queda letra: no se guarda."; return; }
        var who = $("fxWho").value.trim(); if (who) lsSet("derechoMurcia.name", who);
        $("fxOk").disabled = true; $("fxMsg").textContent = "Guardando…";
        Media.sendSong({ id: id, rows: c.r.rows, base: base.revision || 0 }, m.title, who, prev ? prev.item : null, { cat: "correccion", fix: id, note: $("fxNote").value.trim() }, prev ? verOf(prev) : 0)
          .then(function (r) { Tunos.log("Corrigió «" + m.title + "» (" + c.d.text + ")" + ($("fxNote").value.trim() ? ": " + $("fxNote").value.trim() : ""), prev ? (r.was ? { k: "vr", id: r.id, v: r.was } : null) : { k: "nw", id: r.id }); return loadExtra(true); })
          .then(function () { close(); FIXVIEW[id] = false; toast("Guardado: ya lo ve toda la tuna"); if (current === id) openSong(id, ctx); },
            function (er) { $("fxOk").disabled = false; $("fxMsg").className = "status bad"; $("fxMsg").textContent = Media.explain(er); });
      };
    });
  }
  /* 2.9 · Deshacer un cambio del registro. Devuelve cómo deshacer lo deshecho. */
  function undoKeys(u) {
    if (!u) return [];
    return u.k === "ag" ? u.c.map(function (x) { return x[0] + ":" + x[1]; }) : u.ids ? u.ids.map(function (i) { return "i:" + i; }) : [(u.k === "av" || u.k === "ax" ? "a:" : u.k === "nt" ? "n:" : "i:") + u.id];
  }
  function undo(u) {
    var patch = function (id, b) { return Media.api("PATCH", "/item/" + id, "admin", b); };
    var gone = function (e) { if (e && e.status === 404) e.msg = "eso ya no está guardado (se borró del todo)."; throw e; };
    var fresh = function (back) { return loadExtra(true).then(function () { return back; }); };
    if (u.k === "ag") return Agenda.undo(u);
    if (u.k === "av" || u.k === "ax") return Avisos.undo(u);
    if (u.k === "nt") return Notas.restore(u.id, u.v).catch(gone);
    if (u.k === "up") return u.ids.reduce(function (p, i) { return p.then(function () { return patch(i, { deleted: true }); }); }, Promise.resolve()).then(function () { return fresh({ k: "dn", id: u.ids[0], ids: u.ids }); }).catch(gone);
    if (u.k === "dn") return u.ids.reduce(function (p, i) { return p.then(function () { return patch(i, { deleted: false }); }); }, Promise.resolve()).then(function () { return fresh({ k: "up", ids: u.ids }); }).catch(gone);
    if (u.k === "nw") return patch(u.id, { deleted: true }).then(function () { return fresh({ k: "tr", id: u.id }); }).catch(gone);
    if (u.k === "tr") return patch(u.id, { deleted: false }).then(function () { return fresh({ k: "nw", id: u.id }); }).catch(gone);
    if (u.k === "vr") return Media.api("POST", "/item/" + u.id + "/ver/" + u.v, "admin").then(function (r) { return r.json(); }).then(function (r) { return fresh({ k: "vr", id: u.id, v: r.was }); }).catch(gone);
    if (u.k === "mt") return Media.loadIndex(true).then(function (l) {
      var m = l.filter(function (x) { return x.id === u.id; })[0]; if (!m) throw { status: 404 };
      var now = { song: m.song, cat: m.cat, inst: m.inst, title: m.title, desc: m.desc, who: m.who, mime: m.mime, name: m.name, dur: m.dur };
      return Media.seal(u.p, "m:" + u.id).then(function (b) { return patch(u.id, { box: b }); }).then(function () { return Media.loadIndex(true); }).then(function () { return { k: "mt", id: u.id, p: now }; });
    }).catch(gone);
    return Promise.reject({ msg: "no se sabe cómo." });
  }
  /* 2.9 · Versiones guardadas de una canción o corrección: verlas y volver a una (administrador). */
  function versionsForm(item, title, base) {
    overlay('<h2 id="ovTitle">Versiones de «' + esc(title) + '»</h2><div id="vrL"><p>Cargando…</p></div><p id="vrMsg" class="status" aria-live="polite"></p><div id="vrP" class="preview"></div><p><button type="button" data-close>Cerrar</button></p>', function (o, close) {
      var fmt = function (v) { return new Date(v).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }, bad = function (e) { if ($("vrMsg")) { $("vrMsg").className = "status bad"; $("vrMsg").textContent = Media.explain(e); } };
      Media.versions(item).then(function (j) {
        if (!$("vrL")) return;
        $("vrL").innerHTML = '<p class="count">La que se ve ahora es del ' + fmt(j.now) + ". Se guardan las 15 anteriores.</p>" + (j.items.length ? j.items.map(function (v) {
          return '<div class="fitem"><b>' + fmt(v.v) + "</b><small>" + esc(v.who || "Sin nombre") + '</small><div class="facts"><button type="button" data-vs="' + v.v + '">Ver</button> <button type="button" data-vb="' + v.v + '">Volver a esta</button></div></div>'; }).join("") : "<p>No hay versiones anteriores.</p>");
        qa("[data-vs]", $("vrL")).forEach(function (b) { b.onclick = function () { Media.version(item, b.dataset.vs).then(function (s) {
          $("vrP").innerHTML = "<p><b>Versión del " + fmt(+b.dataset.vs) + "</b></p>" + Render.renderSong(Object.assign({}, base || {}, { id: "ver", revision: 0, validated: false, rows: base ? mergeRows(base.rows, s.rows) : s.rows }), { id: "ver", title: title, group: 0, pos: 0, pages: [] }, DB, []); layoutIn($("vrP").querySelector(".sheet")); $("vrP").scrollIntoView({ block: "start" }); }).catch(bad); }; });
        qa("[data-vb]", $("vrL")).forEach(function (b) { b.onclick = function () {
          if (!window.confirm("¿Volver a la versión del " + fmt(+b.dataset.vb) + "? La ve toda la tuna al momento. La de ahora queda guardada.")) return;
          undo({ k: "vr", id: item, v: +b.dataset.vb }).then(function (back) { Tunos.log("Volvió a una versión anterior de «" + title + "»", back); close(); toast("Hecho: ya se ve esa versión"); }, bad); }; });
      }, bad);
    }, { wide: true });
  }
  function dropItem(item, what, q) {
    if (!window.confirm(q)) return;
    undo({ k: "nw", id: item }).then(function (back) { Tunos.log(what, back); toast("Hecho. Se puede deshacer en «Últimos cambios»"); }, function (e) { toast(Media.explain(e)); });
  }
  function renderFixList() {
    var box = $("admFixList"); if (!box) return;
    var ids = Object.keys(FIX).filter(function (sid) { return fixOf(sid) && BY[sid]; });
    box.innerHTML = '<p><b>Canciones corregidas por organizadores</b> (ya valen; no hace falta que hagas nada)</p>' + (ids.length ? ids.map(function (sid) {
      var f = FIX[sid], d = fixDiff(C.songs[sid], f.song);
      return '<div class="xrow"><span><a href="#/c/' + sid + '">' + esc(BY[sid].title) + "</a><small>" + esc((f.who ? f.who + " · " : "") + new Date(verOf(f)).toLocaleDateString("es-ES") + " · " + d.text) + (f.note ? " · «" + esc(f.note) + "»" : "") + "</small></span>" +
        '<button type="button" data-fixv="' + sid + '">Versiones</button> <button type="button" class="danger" data-fixno="' + sid + '">Volver a la original</button></div>';
    }).join("") : '<p class="count" style="text-align:left">Ninguna.</p>');
    qa("[data-fixv]", box).forEach(function (b) { b.onclick = function () { var id = b.dataset.fixv; versionsForm(FIX[id].item, BY[id].title, C.songs[id]); }; });
    qa("[data-fixno]", box).forEach(function (b) { b.onclick = function () { var id = b.dataset.fixno; dropItem(FIX[id].item, "Quitó las correcciones de «" + BY[id].title + "»", "¿Quitar todas las correcciones de «" + BY[id].title + "» y volver a como está en el cancionero?"); }; });
  }
  /* Tras publicar: las canciones incorporadas dejan de estar en «enviadas». */
  function afterPublishExtra() {
    var done = C.catalog.filter(function (m) { return m.fromItem && EXTRA.some(function (e) { return e.item === m.fromItem; }); }).map(function (m) { return m.fromItem; });
    Object.keys(FIX).forEach(function (sid) { if (C.songs[sid] && C.songs[sid].fixFrom === FIX[sid].item && !fixOf(sid)) done.push(FIX[sid].item); });   // correcciones ya incorporadas
    return Promise.all(done.map(function (it) { return Media.trashItem(it).catch(function () {}); })).then(function () { return loadExtra(true); });
  }

  /* ------------------------------------------------------------ administración del catálogo */
  function bindCatalog(box) {
    var sel = function () { return $("admSong").value; };
    var redo = function (id, at, msg, bad) {
      DIRTY = true; buildIndex(); saveDraft(); adminPanel(box);
      if (id && BY[id]) { $("admSong").value = id; $("admSong").onchange(); }
      if (at && $(at)) { $(at).className = "status admstatus" + (bad ? " bad" : ""); $(at).textContent = msg; }
    };
    var remap = function (f) { C.catalog.forEach(function (m) { m.group = f(m.group); }); normalizeCatalog(); };
    $("admGName").onclick = function () {
      qa("[data-gname]", box).forEach(function (i) { var v = i.value.trim(); if (v) C.groups[+i.dataset.gname].name = v; });
      redo(sel(), "admGrpMsg", "Nombres guardados en borrador.");
    };
    $("admGAdd").onclick = function () {
      C.groups.push({ n: C.groups.length + 1, name: "Grupo nuevo", fixed: true }); normalizeCatalog();
      redo(sel(), "admGrpMsg", "Grupo añadido al final. Cámbiale el nombre y pulsa «Guardar nombres».");
    };
    qa("[data-gup],[data-gdown]", box).forEach(function (b) {
      b.onclick = function () {
        var i = +(b.dataset.gup !== undefined ? b.dataset.gup : b.dataset.gdown), j = b.dataset.gup !== undefined ? i - 1 : i + 1;
        var t = C.groups[i]; C.groups[i] = C.groups[j]; C.groups[j] = t;
        remap(function (g) { return g === i + 1 ? j + 1 : g === j + 1 ? i + 1 : g; });
        redo(sel(), "admGrpMsg", "Orden de grupos cambiado (en borrador).");
      };
    });
    qa("[data-gdel]", box).forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.gdel;
        if (C.catalog.some(function (m) { return m.group === i + 1 && !m.retired; })) return;
        if (!window.confirm("¿Borrar el grupo «" + C.groups[i].name + "»? Está vacío.")) return;
        C.groups.splice(i, 1);
        remap(function (g) { return g > i + 1 ? g - 1 : Math.min(g, C.groups.length); });
        redo(sel(), "admGrpMsg", "Grupo borrado (en borrador).");
      };
    });
    qa("[data-unretire]", box).forEach(function (b) {
      b.onclick = function () {
        var m = C.catalog.filter(function (x) { return x.id === b.dataset.unretire; })[0];
        m.retired = false; placeSong(m, Math.min(m.group, C.groups.length), 0);
        redo(m.id, "admMetaMsg", "«" + m.title + "» recuperada al final de su grupo (en borrador).");
      };
    });
    $("admMeta").onclick = function () {
      var id = sel(), m = BY[id], t = $("admTitle").value.trim(), g = +$("admGroup").value, pos = parseInt($("admPos").value, 10);
      if (!t) { $("admMetaMsg").textContent = "Falta el título."; return; }
      m.title = t; if (C.songs[id]) C.songs[id].title = t;
      var tp = parseInt($("admTempo").value, 10); if (tp >= 30 && tp <= 240) m.tempo = tp; else delete m.tempo;
      if (g !== m.group || pos !== m.pos) { m.auto = false; placeSong(m, g, pos || 0); }
      redo(id, "admMetaMsg", "Guardado en borrador: «" + t + "», " + groupName(m.group) + ", posición " + m.pos + (m.tempo ? ", tempo " + m.tempo + " bpm" : "") + ".");
    };
    $("admAuto").onclick = function () {
      var id = sel(), m = BY[id];
      if (!C.songs[id]) { $("admMetaMsg").textContent = "La canción aún no tiene ficha: no se pueden comparar sus acordes."; return; }
      var ag = autoGroup(id); m.auto = true; placeSong(m, ag.group, m.group === ag.group ? m.pos : 0);
      redo(id, "admMetaMsg", "Grupo automático: " + groupName(ag.group) + ", posición " + m.pos + "." + (ag.fresh.length ? " Acordes que no salen en ninguna otra canción: " + ag.fresh.join(", ") + "." : ""));
    };
    $("admRetire").onclick = function () {
      var id = sel(), m = BY[id];
      if (!window.confirm("¿Retirar «" + m.title + "»? Dejará de verse en la app, pero no se borra: se puede recuperar.")) return;
      m.retired = true; normalizeCatalog();
      redo("", "admCatMsg", "«" + m.title + "» retirada (en borrador). Puedes recuperarla aquí.");
    };
    $("admNew").onclick = function () { newSongForm(box, redo); };
    renderXList(); renderFixList();
    if (Media.enabled() && Date.now() - (adminPanel.at || 0) > 5000) { adminPanel.at = Date.now(); loadExtra(true); }   // 2.1: lo enviado por organizadores, al día
  }
  function newSongForm(box, redo) {
    overlay('<div class="ovform"><h2 id="ovTitle">Nueva canción</h2>' +
      '<label for="nsFile">Archivo con la letra y los acordes (opcional)</label><input id="nsFile" type="file" accept=".pdf,application/pdf,.docx,.txt,text/plain,image/*">' +
      '<p class="count">PDF, Word (.docx), texto o foto. Sin archivo, se crea en blanco para escribirla en el editor.</p>' +
      '<label for="nsTitle">Título</label><input id="nsTitle" type="text" maxlength="90" placeholder="Si lo dejas vacío, se toma del archivo">' +
      '<p><button type="button" id="nsOk">Crear</button></p><p><button type="button" data-close>Cancelar</button></p><p id="nsMsg" class="status" aria-live="polite"></p></div>', function (o, close) {
      var busy = false;
      $("nsOk").onclick = function () {
        if (busy) return;
        var f = $("nsFile").files[0], t = $("nsTitle").value.trim();
        if (!f && !t) { $("nsMsg").textContent = "Escribe el título o elige un archivo."; return; }
        busy = true; $("nsOk").disabled = true; $("nsMsg").className = "status";
        var go = f ? SongImport.fromFile(f, function (m) { $("nsMsg").textContent = m; }) : Promise.resolve({ text: "", warns: [], title: "", method: "blanco" });
        go.then(function (r) {
          var title = t || r.title || "Canción nueva", id = slugify(title);
          var m = { id: id, num: C.catalog.reduce(function (a, x) { return Math.max(a, x.num || 0); }, 0) + 1, title: title, group: C.groups.length, pos: 1e6, order: 1e6, pages: [], added: new Date().toISOString().slice(0, 10), auto: true };
          C.catalog.push(m); normalizeCatalog();
          var parsed = r.text ? Render.fromText(r.text, id) : { rows: [], warns: [] }, info = "";
          if (parsed.rows.some(function (x) { return x.k === "verse"; })) {
            C.songs[id] = { id: id, title: title, source: { file: f ? f.name : "", method: r.method }, revision: 1, status: "importada", validated: false,
              notes: "Importada " + (f ? "de «" + f.name + "» " : "") + "el " + m.added + ". Pendiente de revisar.", rows: parsed.rows };
            buildIndex(); var ag = autoGroup(id); placeSong(m, ag.group, 0);
            info = (ag.none ? "⚠️ No se ha reconocido ningún acorde: la canción queda en el último grupo; revisa la ficha y elige su grupo. " : "") + "Grupo automático: " + groupName(ag.group) + (ag.fresh.length ? " (acordes que no salen en ninguna otra canción: " + ag.fresh.join(", ") + ")" : "") + ". ";
          }
          close();
          redo(id, "admMsg", info + "Revisa la letra y los acordes con «Vista previa», corrige lo necesario y pulsa «Guardar en borrador»." +
            (r.warns.length ? "\nAvisos: " + r.warns.join(" · ") : ""), r.warns.length > 0);
          if (r.text && !C.songs[id]) $("admText").value = r.text;
          $("admSong").scrollIntoView({ block: "start" });
        }).catch(function (e) { busy = false; $("nsOk").disabled = false; $("nsMsg").className = "status bad"; $("nsMsg").textContent = (e && e.message) || "No se pudo leer el archivo."; });
      };
    });
  }

  /* Paquete de canciones {format:"dm-songs", songs:{id:canción}, chords:[...], aliases:{...}} */
  function importPack(text, overwrite) {
    var p; try { p = JSON.parse(text); } catch (e) { return { err: "el archivo no es JSON válido." }; }
    if (!p || p.format !== "dm-songs" || typeof p.songs !== "object") return { err: "no es un paquete de canciones del cancionero." };
    var out = { added: 0, replaced: 0, skipped: 0, chords: 0, aliases: 0 }, bad = [];
    Object.keys(p.songs).forEach(function (id) {
      var s = p.songs[id];
      if (!BY[id] || !s || !Array.isArray(s.rows) || !s.rows.some(function (r) { return r.k === "verse"; })) { bad.push(id); return; }
      if (C.songs[id] && !overwrite) { out.skipped++; return; }
      if (C.songs[id]) out.replaced++; else out.added++;
      s.id = id; s.title = BY[id].title; C.songs[id] = s;
    });
    (p.chords || []).forEach(function (c) { if (c && c.id && !C.chords[c.id]) { C.chords[c.id] = c; out.chords++; } });
    Object.keys(p.aliases || {}).forEach(function (k) { if (!C.aliases[k]) { C.aliases[k] = p.aliases[k]; out.aliases++; } });
    if (bad.length) out.skipped += bad.length;
    if (!out.added && !out.replaced && !out.chords && !out.aliases) return { err: "no había nada nuevo que añadir" + (bad.length ? " (" + bad.length + " canciones no válidas)" : "") + "." };
    return out;
  }
  function publish() {
    if (!lsGet(TOK)) { setStatus("Falta el token de GitHub: pégalo en «Conexión con GitHub» y pulsa «Guardar token».", true); return Promise.resolve(); }
    if (!window.confirm("¿Publicar los cambios? Los verá toda la tuna.")) { setStatus("Publicación cancelada."); return Promise.resolve(); }
    var token, base = PENDING_VAULT || VAULT, nextRaw = (PENDING_VAULT && PENDING_VAULT._raw) || SESSION.raw, nv;
    setStatus("Publicando… (no cierres la app)");
    return getToken().then(function (t) { token = t; return Vault.keyFromRaw(nextRaw); })
      .then(function (k) { return DIRTY ? Vault.update(base, k, C) : base; })
      .then(function (v) {
        nv = Object.assign({}, v, { rev: (VAULT.rev || 0) + 1, updated: new Date().toISOString() }); delete nv._raw;
        return currentSha(token);
      })
      .then(function (sha) {
        return gh("PUT", "/contents/" + CFG.path, token, { message: "Cancionero rev. " + nv.rev + " (publicado desde la app)", content: b64utf8(JSON.stringify(nv)), sha: sha, branch: CFG.branch });
      })
      .then(function () {
        var newAdm = PENDING_ADMIN_PW;
        VAULT = nv; DIRTY = false; PENDING_VAULT = null; PENDING_ADMIN_PW = null; lsDel(DRAFT);
        if (newAdm) Media.adminSet(newAdm);   // la edición de administrador sigue activa con la contraseña nueva
        return Vault.keyFromRaw(nextRaw).then(function (k) {
          SESSION.key = k; SESSION.raw = nextRaw;
          if (lsGet(SESS)) lsSet(SESS, JSON.stringify({ role: "admin", raw: nextRaw }));
          buildIndex();
          setStatus("Publicado: rev. " + nv.rev + ". GitHub lo actualiza en 1–2 minutos; los móviles lo reciben al abrir la app con conexión.");
          afterPublishExtra();
        });
      })
      .catch(function (e) { setStatus("No se ha publicado. " + explain(e), true); });
  }
  function testConnection() {
    if (!lsGet(TOK)) { setStatus("No hay ningún token guardado en este dispositivo: pégalo en la casilla «Token» y pulsa «Guardar token». Después vuelve a probar.", true); return Promise.resolve(); }
    setStatus("Comprobando…");
    var token;
    return getToken().then(function (t) { token = t; return gh("GET", "", token); })
      .then(function (repo) {
        var exp = repo.__exp ? " Caduca: " + repo.__exp.slice(0, 10) + "." : "";
        return currentSha(token).then(function (sha) {
          setStatus("Conexión correcta: el token abre " + repo.full_name + " y ve el cancionero publicado" + (sha ? "" : " (aún sin archivo)") + "." + exp +
            " El permiso de escritura se confirma al publicar; si falla, aquí verás el motivo.");
        });
      })
      .catch(function (e) { setStatus("Prueba fallida. " + explain(e), true); });
  }

  /* ------------------------------------------------------------ lector */
  var current = "", ctx = "", wlock = null;
  function seq() {
    var e = /^ev:([\w-]+)$/.exec(ctx), o = e && Agenda.find(e[1]);
    if (o && o.songs && o.songs.indexOf(current) >= 0) return { ids: o.songs.filter(function (id) { return BY[id]; }), label: "Repertorio · " + o.title };
    var m = /^set:(\d+)$/.exec(ctx), s = m && store.sets[+m[1]];
    return s && s.items.indexOf(current) >= 0 ? { ids: s.items, label: "Lista «" + s.name + "»" } : { ids: SONGS.map(function (x) { return x.id; }), label: "Itinerario" };
  }
  function go(id, c) { location.hash = "#/c/" + id + (c ? "?" + c : ""); }
  function pendingArticle(m) {
    return '<article class="sheet pending" data-song="' + m.id + '"><h2 class="stitle">' + esc(m.title) + '</h2><p class="smeta">Grupo ' + m.group + " · nº " + pad(m.pos) +
      " · itinerario " + pad(m.seq || m.order) + "/" + (m.total || 66) + "</p><p class=\"pendnote\">Ficha pendiente de publicar.</p><p class=\"pendnote small\">Acordes registrados provisionalmente: " +
      esc((m.v05_chords || []).join(", ") || "—") + "</p></article>";
  }
  function openSong(id, c) {
    var s = BY[id]; if (!s) { showHome(); return; }
    if (Media.enabled() && extraLoaded && Date.now() - (loadExtra.at || 0) > 60000) setTimeout(function () { loadExtra(true); }, 0);   // 2.1: correcciones recientes
    if (!current) homeY = window.scrollY;
    current = id; ctx = c || "";
    screen("reader");
    $("host").innerHTML = songOf(id) ? Render.renderSong(songOf(id), s, DB, s.fresh) : pendingArticle(s);
    qa(".card", $("host")).forEach(bindCard);
    $("rt").textContent = s.title;
    $("rpos").textContent = "Grupo " + s.group + " · nº " + pad(s.pos) + " · " + (SONGS.indexOf(s) + 1) + "/" + SONGS.length;
    var sq = seq(), i = sq.ids.indexOf(id);
    $("prev").disabled = i <= 0; $("next").disabled = i >= sq.ids.length - 1;
    $("ctx").textContent = sq.label + " · " + (i + 1) + "/" + sq.ids.length;
    var fv = store.fav.indexOf(id) >= 0;
    $("fav").setAttribute("aria-pressed", fv ? "true" : "false"); $("fav").firstChild.textContent = fv ? "★" : "☆";
    $("status").value = String(store.status[id] || 0);
    /* 2.0 · Sin etiquetas informativas arriba (más pantalla). Quedan: «Nueva» (30 días) y, para el administrador, los anclajes por revisar. */
    var info = (isFresh(s) ? '<span class="pill newc">Nueva' + (s.who ? " · añadida por " + esc(s.who) : "") + "</span>" : "") + (s.collab ?
      (Media.canUpload() ? '<button type="button" class="pill media edit" id="editCollab">Editar esta canción</button>' : "") : "");
    /* 2.9: una corrección no lleva marca para la tuna; quien puede corregir ve además cómo estaba. */
    if (s.has && !s.collab && Media.enabled() && Media.canUpload()) info += '<button type="button" class="pill media edit" id="fixEdit">Corregir letra y acordes</button>' +
      (fixOf(id) ? '<button type="button" class="pill media edit" id="fixView">' + (FIXVIEW[id] ? "Viendo la original · ver la corregida" : "Ver la original") + "</button>" : "");
    if (s.has && SESSION.role === "admin" && s.review)
      info += '<button type="button" class="pill rvpill" id="rvPill" aria-pressed="' + (prefs.review ? "true" : "false") + '">' + s.review + " anclajes por revisar · " + (prefs.review ? "ocultar marcas" : "marcarlos") + "</button>";
    $("rinfo").innerHTML = info;
    if ($("fixView")) $("fixView").onclick = function () { FIXVIEW[id] = !FIXVIEW[id]; openSong(id, ctx); };
    if ($("fixEdit")) $("fixEdit").onclick = function () { editSong(id); };
    if ($("rvPill")) $("rvPill").onclick = function () {
      prefs.review = !prefs.review; save(); applyReader(); openSong(current, ctx);
      if (prefs.review) toast("Los acordes subrayados con puntos están entre dos letras en el original: confirma sobre cuál va.");
    };
    if ($("editCollab")) $("editCollab").onclick = function () { editSong(id); };
    Media.song(id);
    Metro.song(id, s.tempo);
    store.last = id; save();
    applyReader(); window.scrollTo(0, 0); syncAwake();
  }
  /* Pantallas propias de TunApp: inicio (afinador) y agenda. */
  function screen(name) {
    $("start").hidden = name !== "start"; $("agenda").hidden = name !== "agenda";
    $("gest").hidden = name !== "gest"; $("home").hidden = name !== "home"; $("reader").hidden = name !== "reader";
    document.body.classList.toggle("home-on", name === "home");
    document.body.classList.toggle("start-on", name === "start" || name === "agenda");
    if (name !== "start") Tuner.leave();
  }
  function showStart(which) {
    Media.leave(); Metro.stop();
    if (Tuner.isOpen()) Tuner.close();
    current = ""; $("rmenu").hidden = true;
    screen(which);
    if (which === "start") { Tuner.embed($("tunerSlot")); Agenda.renderNext($("nextEv")); Agenda.load(); Avisos.show(); Tunos.show(); roleButtons(); }
    window.scrollTo(0, 0); syncAwake();
  }
  /* ------------------------------------------------------------ 2.8 · «Organizar» y «Administrar»
     Tres perfiles: tuno, organizador (lo nombra el administrador) y administrador. Cada uno ve solo sus botones; los permisos de verdad
     los comprueba el servidor. */
  function isAdm() { return !!SESSION && SESSION.role === "admin"; }
  function canOrg() { return mediaReady && Media.enabled() && (Media.canUpload() || isAdm()); }
  function profile() { return isAdm() ? "administrador" : mediaReady && Media.enabled() && Media.canUpload() ? "organizador" : "tuno"; }
  function admOn() { return !$("gest").hidden && !!$("admBox"); }
  function roleButtons() {
    var h = (canOrg() ? '<a id="goOrg" class="gobtn org" href="#/organizar"><span class="gbi" aria-hidden="true">📋</span> Organizar</a>' : "") + (isAdm() ? '<a id="goAdm" class="gobtn" href="#/administrar"><span class="gbi" aria-hidden="true">🔒</span> Administrar</a>' : "");
    $("goRole").innerHTML = h; $("goRole").hidden = !h;
  }
  var SECS = { tunos: "Tunos", cambios: "Últimos cambios", cancionero: "Cancionero", accesos: "Accesos", mantenimiento: "Mantenimiento", todo: "Administrar" };
  function showGest() {
    var org = location.hash === "#/organizar", sec = (/^#\/administrar\/(\w+)$/.exec(location.hash) || [])[1] || "";
    if ((org && !canOrg()) || (!org && !isAdm())) { location.replace("#/inicio"); return; }
    if (sec && !SECS[sec]) sec = "";
    if (sec === "cancionero" || sec === "todo") { var keep = current; }
    Media.leave(); Metro.stop(); if (Tuner.isOpen()) Tuner.close();
    screen("gest"); $("rmenu").hidden = true;
    $("gsTitle").textContent = org ? "Organizar" : SECS[sec] || "Administrar"; $("gsUp").hidden = !sec;
    if (org) { renderOrg(); Agenda.load(); }
    else if (!sec) renderAdm();
    else { $("gsBody").innerHTML = '<div id="admBox" class="panel adm"></div>'; $("admBox").dataset.sec = sec; current = keep || ""; adminPanel($("admBox")); }
    current = ""; window.scrollTo(0, 0); syncAwake();
  }
  function gestRefresh() { if ($("gest").hidden || !$("overlay").hidden) return; if ($("orgBox")) renderOrg(); else if ($("admHome")) renderAdm(); }
  function row(icon, t, sub, attr) { return "<" + (/^href/.test(attr) ? "a" : 'button type="button"') + ' class="gsrow" ' + attr + '><span class="gsi" aria-hidden="true">' + icon + "</span><span><b>" + t + "</b>" + (sub ? "<small>" + sub + "</small>" : "") + '</span><span class="gsgo" aria-hidden="true">›</span></' + (/^href/.test(attr) ? "a" : "button") + ">"; }
  function needEdit(host) {   // administrador en un dispositivo donde aún no ha confirmado su contraseña
    host.innerHTML = '<div class="gsnote"><p>Para trabajar desde este dispositivo, confirma tu contraseña de administrador. Solo hace falta una vez.</p><p><button type="button" id="gsOn" class="gobtn org">Activar la edición</button></p></div>';
    $("gsOn").onclick = function () { Media.adminPrompt().then(function (ok) { if (ok) roleChanged(); }, function (e) { toast(Media.explain(e)); }); };
  }
  function lastSongs() {
    var l = EXTRA.map(function (x) { return { id: x.id, t: x.title, at: verOf(x), w: (x.edited ? "Corregida" : "Nueva") + (x.who ? " · " + x.who : "") }; });
    Object.keys(FIX).forEach(function (id) { var f = fixOf(id); if (f && BY[id]) l.push({ id: id, t: BY[id].title, at: verOf(f), w: "Corregida" + (f.who ? " · " + f.who : "") }); });
    l.sort(function (a, b) { return b.at - a.at; });
    return l.length ? '<h3>Lo último añadido o corregido</h3><ul class="orlist">' + l.slice(0, 8).map(function (x) { return '<li><a href="#/c/' + x.id + '">' + esc(x.t) + "</a><small>" + esc(x.w + " · " + new Date(x.at).toLocaleDateString("es-ES", { day: "numeric", month: "short" })) + "</small></li>"; }).join("") + "</ul>" : "";
  }
  function renderOrg() {
    var b = $("gsBody"); if (!Media.canUpload()) { needEdit(b); return; }
    var next = Agenda.upcoming().filter(function (o) { return !o.cancel; }).slice(0, 3);
    b.innerHTML = '<div id="orgBox"><h2>Próximas citas</h2>' + (next.length ? next.map(function (o, i) {
        return '<div class="orcard' + (i ? "" : " first") + '" style="--tc:' + (Agenda.TYPES[o.type] || Agenda.TYPES.otro).c + '"><a class="orhead" href="#/ev/' + o.key + '"><b>' + esc(o.title || (Agenda.TYPES[o.type] || {}).n || "Cita") + "</b><small>" + esc([Agenda.longDate(o.date).replace(/ de \d{4}$/, ""), o.time, o.place].filter(Boolean).join(" · ")) + "</small></a>" +
          '<div class="asis asis-org" data-ev="' + o.key + '"></div>' + (i ? "" : '<p class="oracts"><a class="gsbtn" href="#/ev/' + o.key + '">Ver la ficha</a> <button type="button" class="gsbtn" data-oredit="' + o.key + '">Cambiar</button></p>') + "</div>"; }).join("") : '<p class="count">' + (Agenda._state().loaded ? "No hay citas previstas." : "Cargando la agenda…") + "</p>") +
      '<h2>Crear</h2><div class="orgrid"><button type="button" id="orAviso" class="gsbtn main">📢 Aviso</button><button type="button" id="orEns" class="gsbtn">🎸 Ensayo extra</button><button type="button" id="orEv" class="gsbtn">🌙 Evento</button><button type="button" id="orRule" class="gsbtn">🗓️ Horario fijo</button></div><p id="orAvisos" class="count"></p>' +
      "<h2>Canciones</h2>" + row("➕", "Añadir una canción", "Desde un PDF, un Word, un texto o una foto", 'id="orSong"') + row("✏️", "Corregir letra y acordes", "Elige la canción", 'id="orFix"') + row("🎧", "Subir audios y partituras", "Elige la canción", 'id="orUp"') + row("🗑️", "Papelera", "Recuperar audios y partituras borrados", 'id="orTrash"') +
lastSongs() + "</div>";
    Tunos.paint(); Avisos.orgInfo($("orAvisos"));
    qa("[data-oredit]", b).forEach(function (x) { x.onclick = function () { Agenda.edit(x.dataset.oredit); }; });
    $("orAviso").onclick = function () { Avisos.form(); };
    $("orEns").onclick = function () { Agenda.create("ensayo"); };
    $("orEv").onclick = function () { Agenda.create("actuacion"); };
    $("orRule").onclick = function () { Agenda.editRule(); };
    $("orTrash").onclick = function () { Media.trashForm(); };
    $("orSong").onclick = function () { songForm(null); };
    $("orFix").onclick = function () {
      pickSong("¿Qué canción quieres corregir?", SONGS.filter(function (m) { return m.has; }), function (id) {
        editSong(id);
      });
    };
    $("orUp").onclick = function () {
      pickSong("¿A qué canción quieres subirlos?", SONGS, function (id) {
        location.hash = "#/c/" + id; var n = 0, t = setInterval(function () { if (current === id) { clearInterval(t); Media.openUpload(); } else if (++n > 40) clearInterval(t); }, 50);
      });
    };
  }
  function pickSong(title, list, done) {
    list = list.slice().sort(function (a, b) { return cmp(a.title, b.title); });
    overlay('<h2 id="ovTitle">' + title + '</h2><input id="pkQ" type="search" placeholder="Buscar canción…" aria-label="Buscar canción" autocomplete="off"><div id="pkL" class="pkl"></div><p><button type="button" data-close>Cancelar</button></p>', function (o, close) {
      var fold = function (t) { return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };
      var draw = function () {
        var q = fold($("pkQ").value.trim()), l = list.filter(function (m) { return !q || fold(m.title).indexOf(q) >= 0; });
        $("pkL").innerHTML = l.length ? l.map(function (m) { return '<button type="button" data-pk="' + m.id + '">' + esc(m.title) + "</button>"; }).join("") : "<p>No hay ninguna con ese nombre.</p>";
        qa("[data-pk]", $("pkL")).forEach(function (b) { b.onclick = function () { close(); done(b.dataset.pk); }; });
      };
      $("pkQ").oninput = draw; draw();
    }, { wide: true });
  }
  /* Portada de «Administrar»: primero lo que pide atención; debajo, los apartados. */
  function renderAdm() {
    var b = $("gsBody"), st = Tunos.stats(), todo = [];
    if (!Media.canUpload() && Media.enabled()) todo.push(["Activa la edición en este dispositivo", "#/organizar"]);
    if (DIRTY || PENDING_VAULT) todo.push(["Tienes cambios del cancionero sin publicar", "#/administrar/cancionero"]);
    var nd = Media.delRequests(); if (nd) todo.push([nd + (nd === 1 ? " petición de borrado" : " peticiones de borrado"), "#/administrar/mantenimiento"]);
    if (st && st.key) todo.push(["La clave común de organizador sigue activa", "#/administrar/tunos"]);
    b.innerHTML = '<div id="admHome"><div class="gsnote' + (todo.length ? " warn" : "") + '"><b>' + (todo.length ? "Para revisar" : "✅ Todo al día") + "</b>" + todo.map(function (t) { return '<a href="' + t[1] + '">' + t[0] + " ›</a>"; }).join("") + "</div>" +
      row("👥", "Tunos", st ? st.n + (st.n === 1 ? " apuntado" : " apuntados") + (st.c === null ? "" : " · " + st.c + (st.c === 1 ? " organizador" : " organizadores")) : "Motes, organizadores y última entrada", 'href="#/administrar/tunos"') +
      row("🕘", "Últimos cambios", "Quién hizo qué, y deshacerlo", 'href="#/administrar/cambios"') +
      row("🎵", "Cancionero", "Editar, grupos, versiones y publicar", 'href="#/administrar/cancionero"') +
      row("🔑", "Accesos", "Contraseñas y enlace del calendario", 'href="#/administrar/accesos"') +
      row("🔧", "Mantenimiento", "GitHub, copias, papelera e importaciones", 'href="#/administrar/mantenimiento"') + "</div>";
    if (Media.enabled() && Date.now() - (renderAdm.at || 0) > 5000) { renderAdm.at = Date.now(); Promise.all([Tunos.refresh(), Media.loadIndex(), loadExtra(true)]).then(gestRefresh, gestRefresh); }
  }
  function showHome() {
    Media.leave(); Metro.stop();
    var was = current; current = "";
    screen("home");
    $("rmenu").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false");
    renderHome(); syncAwake();
    if (was) window.scrollTo(0, homeY);
  }
  function route() {
    if (!C) return;
    var m = /^#\/c\/([a-z0-9-]+)(?:\?(.*))?$/.exec(location.hash);
    if (m && BY[m[1]]) openSong(m[1], m[2]);
    else if (location.hash === "#/inicio") showStart("start");
    else if (/^#\/(organizar|administrar(\/\w+)?)$/.test(location.hash)) showGest();
    else if (/^#\/(ensayos|eventos|ev\/[\w-]+)$/.test(location.hash)) { showStart("agenda"); Agenda.route(location.hash); }
    else showHome();
  }
  function step(d) { var sq = seq(), i = sq.ids.indexOf(current) + d; if (i >= 0 && i < sq.ids.length) go(sq.ids[i], ctx); }
  $("back").onclick = function () { location.hash = "#/"; };
  $("prev").onclick = function () { step(-1); };
  $("next").onclick = function () { step(1); };
  $("fav").onclick = function () {
    var k = store.fav.indexOf(current);
    if (k >= 0) store.fav.splice(k, 1); else store.fav.push(current);
    save(); $("fav").setAttribute("aria-pressed", k < 0 ? "true" : "false"); $("fav").firstChild.textContent = k < 0 ? "★" : "☆";
    toast(k < 0 ? "Añadida a favoritas" : "Quitada de favoritas");
  };
  $("status").onchange = function () { var v = +$("status").value; if (v) store.status[current] = v; else delete store.status[current]; save(); toast("Estado: " + STATUS[v]); };
  $("menuBtn").onclick = function () { var o = $("rmenu").hidden; $("rmenu").hidden = !o; $("menuBtn").setAttribute("aria-expanded", o ? "true" : "false"); };
  qa("#rmenu [data-mode]").forEach(function (b) { b.onclick = function () { prefs.mode = b.dataset.mode; save(); applyReader(); }; });
  $("szDown").onclick = function () { prefs.size = Math.max(LIM.size[0], Math.round(curFs()) - 1); prefs.fit = false; save(); applyReader(); };
  $("szUp").onclick = function () { prefs.size = Math.min(LIM.size[1], Math.round(curFs()) + 1); prefs.fit = false; save(); applyReader(); };
  $("szAuto").onclick = function () { prefs.fit = !prefs.fit; save(); applyReader(); };
  $("tunerBtn").onclick = function () { location.hash = "#/inicio"; };
  $("tTuner").onclick = function () { Tuner.open(); };
  $("tPrint").onclick = function () { $("rmenu").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false"); if (current) printSongs([current], "Ficha de «" + esc(BY[current].title) + "» (letra y acordes)."); };
  $("tMetro").onclick = function () { $("rmenu").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false"); Metro.open(); };
  var perfDiag = false;
  $("tDiag").onclick = function () { if (prefs.mode === "perform") perfDiag = !perfDiag; else { prefs.diagrams = !prefs.diagrams; save(); } applyReader(); };
  $("tNight").onclick = function () { prefs.night = !prefs.night; save(); applyGlobal(); };
  $("tAwake").onclick = function () { prefs.awake = !prefs.awake; save(); applyReader(); syncAwake(true); };
  $("addSet").onclick = function () { addToSet(current); };
  $("suggestSong").onclick = function () {
    overlay('<div id="ovSug" style="text-align:left;color:#000"></div><p><button type="button" data-close>Cerrar</button></p>', function (o) {
      suggestForm($("ovSug"), current);
      qa("label,select,input,textarea", o).forEach(function (el) { el.style.display = "block"; el.style.width = "100%"; el.style.minHeight = "40px"; el.style.margin = "4px 0"; });
    });
  };
  $("editSong").onclick = function () { var id = current; location.hash = "#/administrar/cancionero"; setTimeout(function () { if ($("admSong")) { $("admSong").value = id; $("admSong").onchange(); } }, 0); };
  if (document.fullscreenEnabled) {
    $("tFull").hidden = false;
    $("tFull").onclick = function () { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(function () { toast("Pantalla completa no disponible"); }); };
  }
  function curFs() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs")) || prefs.size; }
  function applyGlobal() {
    var r = document.documentElement.style;
    document.body.classList.toggle("night", prefs.night);
    r.setProperty("--wt", prefs.weight); r.setProperty("--lh", prefs.lh);
    if (current) applyReader();
  }
  function applyReader() {
    var R = $("reader");
    ["learn", "perform", "sing"].forEach(function (m) { R.classList.toggle("m-" + m, prefs.mode === m); });
    qa("#rmenu [data-mode]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.mode === prefs.mode ? "true" : "false"); });
    R.classList.toggle("diag-off", !prefs.diagrams && prefs.mode === "learn");
    R.classList.toggle("diag-on", prefs.mode === "perform" && perfDiag);
    R.classList.toggle("no-fingers", !prefs.fingers);
    R.classList.toggle("no-fresh", !prefs.fresh);
    R.classList.toggle("cols2", prefs.cols2);
    R.classList.toggle("showrv", prefs.review && SESSION.role === "admin");
    $("tDiag").setAttribute("aria-pressed", (prefs.mode === "perform" ? perfDiag : prefs.diagrams) ? "true" : "false");
    $("tDiag").disabled = prefs.mode === "sing";
    $("tNight").setAttribute("aria-pressed", prefs.night ? "true" : "false");
    $("tAwake").setAttribute("aria-pressed", prefs.awake ? "true" : "false");
    $("szAuto").setAttribute("aria-pressed", prefs.fit ? "true" : "false");
    document.body.classList.toggle("night", prefs.night);
    layout();
  }
  function layout() { layoutIn($("host").firstChild, true); }
  function layoutIn(art, main) {
    if (!art) return;
    var root = document.documentElement.style;
    if (main) {
      if (prefs.fit) {
        var lyr = art.querySelector(".lyr");
        root.setProperty("--fs", "18px");
        if (lyr) {
          var cs = getComputedStyle(art), avail = art.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          if (prefs.cols2 && matchMedia("(orientation:landscape) and (min-width:700px)").matches) avail = (avail - 28) / 2;
          var max = 1;
          qa(".v", lyr).filter(function (v) { return v.offsetParent !== null; }).forEach(function (v) {
            v.style.whiteSpace = "pre"; v.style.width = "max-content";
            max = Math.max(max, v.getBoundingClientRect().width + extraRight(v));
            v.style.whiteSpace = ""; v.style.width = "";
          });
          var fs = Math.floor(18 * avail / max * 2) / 2;
          root.setProperty("--fs", Math.max(15, Math.min(window.innerWidth > window.innerHeight ? 30 : 24, fs)) + "px");
        }
      } else root.setProperty("--fs", prefs.size + "px");
      $("szOut").textContent = (Math.round(curFs() * 2) / 2) + " px";
    }
    resolveCollisions(art);
  }
  function extraRight(v) {
    var r = v.getBoundingClientRect(), x = 0;
    qa(".c", v).forEach(function (c) { var cr = c.getBoundingClientRect(); if (cr.width) x = Math.max(x, cr.right - r.right); });
    return x;
  }
  function resolveCollisions(art) {         // hasta 3 líneas de acordes; nunca se mueve un acorde de su carácter
    var gap = curFs() * 0.2;
    qa(".v.hc", art).forEach(function (v) {
      v.classList.remove("t2", "t3");
      var cs = qa(".c", v); cs.forEach(function (c) { c.classList.remove("up", "up2", "clash"); });
      if (!cs.length || cs[0].offsetParent === null) return;
      var rows = [];
      cs.forEach(function (c) {
        var r = c.getBoundingClientRect(), row = null;
        for (var i = 0; i < rows.length; i++) if (Math.abs(rows[i].y - r.bottom) < 4) { row = rows[i]; break; }
        if (!row) { row = { y: r.bottom, t: [-1e9, -1e9, -1e9] }; rows.push(row); }
        var tier = 0; while (tier < 3 && r.left < row.t[tier] + gap) tier++;
        if (tier === 3) { tier = 2; c.classList.add("clash"); }
        row.t[tier] = r.right;
        if (tier === 1) { c.classList.add("up"); v.classList.add("t2"); }
        if (tier === 2) { c.classList.add("up2"); v.classList.add("t3"); }
      });
    });
  }

  /* ------------------------------------------------------------ pantalla encendida */
  function syncAwake(user) {
    var m = $("awakeMsg"), want = !!current && prefs.awake && document.visibilityState === "visible";
    if (!want) { if (wlock) { wlock.release().catch(function () {}); wlock = null; } m.textContent = current && !prefs.awake ? "Pantalla encendida: desactivado." : ""; return; }
    if (!("wakeLock" in navigator)) { m.textContent = "Este dispositivo no permite mantener la pantalla encendida desde la app: ajusta el bloqueo automático."; if (user) toast(m.textContent); return; }
    if (wlock) return;
    navigator.wakeLock.request("screen").then(function (l) {
      if (!current || !prefs.awake) { l.release(); return; }
      wlock = l; m.textContent = "La pantalla se mantiene encendida mientras lees.";
      l.addEventListener("release", function () { if (wlock === l) wlock = null; });
    }).catch(function () { m.textContent = "No se pudo mantener la pantalla encendida."; });
  }
  document.addEventListener("visibilitychange", function () { syncAwake(); });

  document.addEventListener("keydown", function (e) {
    if (!$("overlay").hidden || !C) return;
    var t = e.target.tagName;
    if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT") return;
    if (current && Media.key(e)) return;
    if (current) {
      if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1); else if (e.key === "Escape") location.hash = "#/";
    } else if (e.key === "/") { e.preventDefault(); $("q").focus(); }
  });
  var rT;
  window.addEventListener("resize", function () { clearTimeout(rT); rT = setTimeout(function () { if (current) layout(); }, 120); });
  window.addEventListener("hashchange", route);
  window.addEventListener("beforeunload", function (e) { if (DIRTY || PENDING_VAULT) { e.preventDefault(); e.returnValue = ""; } });

  window.__cancionero = { store: function () { return store; }, prefs: function () { return prefs; }, role: function () { return SESSION && SESSION.role; },
    layout: layout, validateBackup: validateBackup, version: APPVER };
  boot();
})();
