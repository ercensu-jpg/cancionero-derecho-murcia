/* 2.6 · Cada tuno con su mote, y asistencia a ensayos y eventos.
 * Identidad: la contraseña común deja entrar; el mote dice quién eres. Cada mote va unido a «Mi código» (sync.js): del código sale una
 * llave que solo tienen los dispositivos de ese tuno, así que nadie puede contestar por otro. El servidor guarda el mote cifrado con la
 * clave del cancionero y, para que no haya dos iguales, una huella.
 *  Asistencia: una respuesta por tuno y evento: s (voy), n (no voy), q (no lo sé). En los ensayos (2.7) solo la ven organizadores y
 * administrador: a los demás el servidor les manda únicamente la suya. En el resto de eventos la ve toda la tuna.
 * Organizadores (2.7): los nombra el administrador por su mote; entran con la llave de su código, sin clave común. */
(function () {
  "use strict";
  var ME = "derechoMurcia.mote", NO = "derechoMurcia.moteLuego", LIST = "derechoMurcia.tunos", ASIS = "derechoMurcia.asistencia2";
  var PRIV = {}, KEYON = true, ROLES = false, X = null, L = null, AS = null, at = {}, lastL = 0, busyL = null, waitT = 0, want = null, saving = {};
  var $ = function (id) { return document.getElementById(id); };
  var OPT = [["s", "Voy", "✓"], ["n", "No voy", "✕"], ["q", "No lo sé", "?"]];
  function get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function put(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } }
  function hex(s) { return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }); }
  function me() { var m = get(ME); return m && m.u && m.name && Sync.on() ? m : null; }
  function collab() { var m = me(); return !!(m && m.c); }
  function demoted() { var m = me(); if (m && m.c) { m.c = false; put(ME, m); } at = {}; }
  function setMe(m) { put(ME, m); if (m) { try { localStorage.setItem("derechoMurcia.name", m.name); } catch (e) { /* nada */ } } }   // el mote firma también archivos y correcciones
  function tidy(t) { return String(t || "").normalize("NFC").replace(/\s+/g, " ").trim(); }
  function valid(t) { return t.length >= 2 && t.length <= 24 && /^[\p{L}\p{N}][\p{L}\p{N} .'’ºª-]*$/u.test(t); }
  function print(t) { return hex(X.raw() + "|mote|" + t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f.'’ -]/g, "")); }
  function head(c) { return Sync.token(c).then(function (t) { return { "X-User": t }; }); }

  /* ---------------------------------------------------------------- lista de tunos */
  function decode(items) {
    return Promise.all(items.map(function (i) { return X.media.unseal(i.box, "mote:" + i.u).then(function (d) { return { u: i.u, name: String(d.mote || "").slice(0, 24), at: i.at, c: !!i.c, seen: i.seen || "" }; }, function () { return null; }); }))
      .then(function (l) { return l.filter(Boolean).sort(function (a, b) { return a.name.localeCompare(b.name, "es"); }); });
  }
  function load(force) {
    if (!X.media.enabled() || !X.ready()) return Promise.resolve(false);
    if (busyL) return busyL;
    if (!force && L && Date.now() - lastL < 60000) return Promise.resolve(true);
    var c = Sync.code();
    busyL = X.media.registerRead().then(function () { return c ? head(c) : null; }).then(function (h) { return X.media.api("GET", "/users", "read", null, h || undefined); }).then(function (r) { return r.json(); }).then(function (j) {
      return decode(j.items).then(function (l) {
        L = l; lastL = Date.now(); KEYON = j.key !== false; ROLES = !!(l.length && j.items[0].c !== undefined); put(LIST, l.map(function (x) { return { u: x.u, name: x.name }; }));
        if (c !== Sync.code()) return true;
        var mine = j.me && l.filter(function (x) { return x.u === j.me; })[0], had = me();
        if (mine) {
          var was = !!(had && had.c); if (!had || had.u !== mine.u || had.name !== mine.name || was !== !!j.c) setMe({ u: mine.u, name: mine.name, c: !!j.c });
          if (was !== !!j.c) { at = {}; setTimeout(function () { X.roleChanged(); if (!X.isAdmin()) X.toast(j.c ? mine.name + ", el administrador te ha nombrado organizador" : "Ya no eres organizador"); }, 0); }
        }
        else if (had) setMe(null);                              // el administrador borró el mote: se vuelve a pedir
        return true;
      });
    }).catch(function () { return false; }).then(function (ok) { busyL = null; hello(); paint(); return ok; });
    return busyL;
  }
  function nameOf(u) { var x = (L || []).filter(function (i) { return i.u === u; })[0]; return x ? x.name : ""; }

  /* ---------------------------------------------------------------- pedir el mote */
  /* Al entrar: si aún no hay mote en este dispositivo y hay conexión, se pide una vez (con «Ahora no» se vuelve a pedir otro día). */
  function start() {
    L = get(LIST); hello();
    load(true).then(function (ok) {
      if (!ok || me() || Date.now() < +(get(NO) || 0)) return;
      clearInterval(waitT); waitT = setInterval(function () { if (!X.ready() || me()) return clearInterval(waitT); if (!$("overlay").hidden || document.querySelector(".syscan,.booting") || document.documentElement.classList.contains("booting")) return; clearInterval(waitT); ask(); }, 700);
    });
  }
  function ask(then) {
    want = then || null;
    X.overlay('<h2 id="ovTitle">¿Cuál es tu mote?</h2><p>Para saber quién eres: podrás decir si vienes a cada ensayo o actuación, y lo que publiques irá con tu mote.</p>' +
      '<input id="moIn" type="text" maxlength="24" autocomplete="off" autocapitalize="words" spellcheck="false" aria-label="Tu mote" placeholder="Tu mote en la tuna"><p id="moMsg" class="status" aria-live="polite"></p>' +
      '<p><button type="button" id="moOk" class="primary">Entrar</button></p><p><button type="button" id="moOther" class="ovlink">Ya uso mi mote en otro dispositivo</button></p><p><button type="button" id="moNo" class="ovlink">Ahora no</button></p>', function (o, close) {
      var msg = function (t) { if ($("moMsg")) { $("moMsg").textContent = t; $("moMsg").className = "status bad"; $("moOk").disabled = false; } };
      var go = function () {
        var t = tidy($("moIn").value); if (!valid(t)) return msg("Escribe tu mote: de 2 a 24 letras o números.");
        $("moOk").disabled = true; $("moMsg").textContent = "";
        register(t).then(function (fresh) { welcome(fresh); }, function (e) {
          msg(e.status === 409 ? "«" + t + "» ya está cogido. Si eres tú, pulsa «Ya uso mi mote en otro dispositivo». Si no, elige otro." : e.kind === "red" ? "Hace falta conexión para guardar tu mote." : e.said ? e.message : "No se pudo guardar el mote. Prueba otra vez.");
        });
      };
      $("moOk").onclick = go; $("moIn").onkeydown = function (e) { if (e.key === "Enter") go(); };
      $("moOther").onclick = function () { Sync.join(); };
      $("moNo").onclick = function () { put(NO, Date.now() + 3 * 86400000); want = null; close(); hello(); };
    }, { sticky: true });
  }
  /* Da de alta el mote o lo cambia. Si este dispositivo no tiene código, se crea (solo se guarda si el mote queda libre). */
  function register(t) {
    var c = Sync.code(), fresh = !c, u; c = c || Sync.create();
    return head(c).then(function (h) {
      return hex("u" + h["X-User"]).then(function (x) { u = x.slice(0, 16); return Promise.all([X.media.seal({ mote: t }, "mote:" + u), print(t)]); })
        .then(function (a) { return X.media.registerRead().then(function () { return X.media.api("PUT", "/users/me", null, { box: a[0], k: a[1] }, h); }); });
    }).then(function () { if (fresh) return Sync.link(c); }).then(function () { setMe({ u: u, name: t, c: collab() }); put(NO, null); return load(true); }).then(function () { return fresh; });
  }
  function welcome(fresh) {
    var m = me(), w = want; want = null; if (!m) return;
    X.overlay('<h2 id="ovTitle">¡Hola, ' + X.esc(m.name) + "!</h2>" + (fresh ? '<p>Este es <b>tu código</b>. Te hará falta para usar tu mote en otro dispositivo (tablet, ordenador, otro móvil). Haz una captura o apúntalo.</p><p class="sycode">' + X.esc(Sync.pretty(Sync.code())) + '</p><p class="count">No lo compartas: quien lo tenga puede contestar por ti. Lo verás siempre en ⋯ Más › Ajustes › «Mi código».</p>'
      : "<p>Ya sabemos quién eres también en este dispositivo.</p>") + '<p><button type="button" data-close class="primary">Empezar</button></p>', null, { wide: false });
    hello(); paint(); if (w) w();
  }
  /* Lo llama sync.js al poner un código que ya se usaba en otro dispositivo. */
  function linked() { return load(true).then(function () { if (me()) { welcome(false); return true; } if ($("overlay").hidden && (want || Date.now() >= +(get(NO) || 0))) ask(want); return false; }); }
  function leave() { return head(Sync.code()).then(function (h) { return X.media.api("DELETE", "/users/me", null, null, h); }); }

  /* ---------------------------------------------------------------- saludo en el inicio */
  function hello() {
    var h = $("hola"); if (!h || !X) return; var m = X.ready() && me();
    if (!m) { h.innerHTML = X.ready() && L && X.media.enabled() ? '<button type="button" class="holabtn">👋 Dinos tu mote</button>' : ""; if (h.firstChild) h.firstChild.onclick = function () { ask(); }; return; }
    var pend = next().filter(function (o) { return AS && AS[o.key] && !AS[o.key][m.u]; }).length;
    h.innerHTML = "<p>¡Hola, <b>" + X.esc(m.name) + "</b>!" + (pend ? " <span>Te falta decir si vienes a " + (pend === 1 ? "1 cita" : pend + " citas") + ".</span>" : "") + "</p>";
  }
  function next() { return window.Agenda && Agenda._state().loaded ? Agenda.upcoming().slice(0, 4).filter(function (o) { return !o.cancel; }) : []; }

  /* ---------------------------------------------------------------- asistencia */
  function hush(o) { return o.type === "ensayo" && !X.media.canUpload(); }   // en los ensayos, quién va es solo para quien organiza
  function slot(o, kind) { return X && X.media.enabled() && !(o.cancel && kind !== "row") ? '<div class="asis asis-' + kind + '" data-priv="' + (hush(o) ? 1 : "") + '" data-ev="' + o.key + '" data-past="' + (kind === "past" ? 1 : "") + '"></div>' : ""; }
  function mark(o) { return X && X.media.enabled() && !o.cancel ? '<small class="asisn" data-priv="' + (hush(o) ? 1 : "") + '" data-evn="' + o.key + '"></small>' : ""; }
  function split(k) {
    var r = (AS && AS[k]) || {}, g = { s: [], n: [], q: [], no: [] };
    (L || []).forEach(function (x) { var a = r[x.u]; (a && g[a.a] ? g[a.a] : g.no).push(x.name); }); return g;
  }
  function paint() {
    var m = me(), miss = [];
    Array.prototype.forEach.call(document.querySelectorAll("[data-evn]"), function (e) {
      var k = e.dataset.evn, r = AS && AS[k]; if (!fresh(k)) miss.push(k); if (!r) return;
      var g = split(k), mine = m && r[m.u]; if (e.dataset.priv || PRIV[k]) g.s = []; e.textContent = (g.s.length ? g.s.length + (g.s.length === 1 ? " va" : " van") : "") + (mine ? (g.s.length ? " · " : "") + "Tú: " + OPT.filter(function (x) { return x[0] === mine.a; })[0][1].toLowerCase() : "");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".asis[data-ev]"), function (e) {
      var k = e.dataset.ev, r = AS && AS[k], full = e.classList.contains("asis-full") || e.classList.contains("asis-past"), g = split(k), mine = m && r && r[m.u]; if (!fresh(k)) miss.push(k);
      var priv = !!e.dataset.priv || !!PRIV[k], said = mine ? OPT.filter(function (x) { return x[0] === mine.a; })[0][1] : "";
      var btns = e.dataset.past ? "" : '<div class="asisb" role="group" aria-label="¿Vienes?">' + OPT.map(function (x) { return '<button type="button" data-a="' + x[0] + '" aria-pressed="' + (!!mine && mine.a === x[0]) + '"' + (saving[k] ? " disabled" : "") + '><span aria-hidden="true">' + x[2] + "</span> " + x[1] + "</button>"; }).join("") + "</div>";
      if (e.classList.contains("asis-org")) {
        var part = function (t, l, c) { return l.length ? '<p class="asisl ' + c + '"><b>' + t + " (" + l.length + ")</b> " + l.map(X.esc).join(", ") + "</p>" : ""; };
        e.innerHTML = !r ? '<p class="count">Cargando quién va…</p>' : '<p class="orsum"><b>Van ' + g.s.length + "</b> · no van " + g.n.length + " · dudan " + g.q.length + (g.no.length ? " · <b>faltan por contestar " + g.no.length + "</b>" : "") + '</p><details><summary>Ver nombres</summary>' + part("Van", g.s, "s") + part("No van", g.n, "n") + part("No lo saben", g.q, "q") + part("Sin contestar", g.no, "no") + "</details>";
        return;
      }
      if (priv) {
        e.innerHTML = full ? "<h3>" + (e.dataset.past ? "Tu respuesta" : m ? X.esc(m.name) + ", ¿vienes?" : "¿Vienes?") + "</h3>" + (e.dataset.past ? "<p>" + (said || "No contestaste.") + "</p>" : btns) + '<p class="count">Tu respuesta solo la ven los organizadores, que organizan los ensayos.</p>' : btns;
      } else if (full) {
        var line = function (t, l, c) { return l.length ? '<p class="asisl ' + c + '"><b>' + t + " (" + l.length + ")</b> " + l.map(X.esc).join(", ") + "</p>" : ""; };
        e.innerHTML = "<h3>" + (e.dataset.past ? "Quién dijo que iba" : m ? X.esc(m.name) + ", ¿vienes?" : "¿Vienes?") + "</h3>" + btns + (r ? line("Van", g.s, "s") + line("No van", g.n, "n") + line("No lo saben", g.q, "q") + (e.dataset.past ? "" : line("Sin contestar", g.no, "no")) + (L && !L.length ? '<p class="count">Todavía no se ha apuntado nadie con su mote.</p>' : "") : '<p class="count">Cargando quién va…</p>');
      } else e.innerHTML = btns + '<span class="asisc">' + (r ? [g.s.length ? g.s.length + (g.s.length === 1 ? " va" : " van") : "", g.n.length ? g.n.length + " no" : "", g.q.length ? g.q.length + (g.q.length === 1 ? " duda" : " dudan") : ""].filter(Boolean).join(" · ") : "") + "</span>";
      Array.prototype.forEach.call(e.querySelectorAll("[data-a]"), function (b) { b.onclick = function () { answer(k, b.dataset.a); }; });
    });
    if (miss.length) pull(miss);
  }
  function fresh(k) { return at[k] && Date.now() - at[k] < 30000; }
  function pull(keys) {
    if (!X.ready()) return; var ks = keys.filter(function (k, i) { return keys.indexOf(k) === i; }).slice(0, 12); ks.forEach(function (k) { at[k] = Date.now(); });
    X.media.registerRead().then(function () { return Sync.code() ? head(Sync.code()) : null; }).then(function (h) { return X.media.api("GET", "/asis?k=" + ks.join(","), null, null, h || undefined); }).then(function (r) { return r.json(); }).then(function (j) {
      AS = AS || {}; ks.forEach(function (k) { PRIV[k] = (j._priv || []).indexOf(k) >= 0; if (!saving[k]) AS[k] = j[k] || {}; });
      var unknown = ks.some(function (k) { return Object.keys(AS[k]).some(function (u) { return L && !nameOf(u); }); }) && Date.now() - lastL > 20000;   // alguien nuevo: refrescar la lista
      store(); hello(); paint(); if (unknown || Date.now() - lastL > 300000) load(true);
    }, function () { AS = AS || {}; hello(); });
  }
  function store() { var o = {}; Object.keys(AS).slice(-40).forEach(function (k) { o[k] = AS[k]; }); put(ASIS, o); }
  function answer(k, a) {
    var m = me(); if (!m) return ask(function () { answer(k, a); });
    if (saving[k]) return; AS = AS || {}; AS[k] = AS[k] || {}; var old = AS[k][m.u]; if (old && old.a === a) return;
    AS[k][m.u] = { a: a, at: Date.now() }; saving[k] = 1; paint();
    head(Sync.code()).then(function (h) { return X.media.api("PUT", "/asis/" + k, null, { a: a }, h); }).then(function () {
      delete saving[k]; store(); hello(); paint(); X.toast(a === "s" ? "¡Allí nos vemos, " + m.name + "!" : a === "n" ? "Apuntado que no vienes, " + m.name : "Apuntado, " + m.name + ". Cambia la respuesta cuando lo sepas");
    }, function (e) {
      delete saving[k]; if (old) AS[k][m.u] = old; else delete AS[k][m.u]; paint();
      if (e.status === 404) { X.toast("Tu mote ya no está en la lista: vuelve a ponerlo"); load(true).then(function () { if (!me()) ask(function () { answer(k, a); }); }); }
      else X.toast(e.kind === "red" ? "Sin conexión: tu respuesta no se ha guardado" : "No se pudo guardar tu respuesta. Prueba otra vez");
    });
  }

  /* ---------------------------------------------------------------- Ajustes y Administración */
  function settingsHTML() { var m = me(); return X && X.media.enabled() ? "<h2>Mi mote</h2><p>" + (m ? "Eres <b>" + X.esc(m.name) + "</b>." + (m.c ? " Además eres <b>organizador</b>: tienes «Organizar» en el inicio." : "") : "Todavía no has dicho tu mote en este dispositivo.") + '</p><p><button type="button" id="moEdit">' + (m ? "Cambiar mi mote" : "Decir mi mote") + "</button></p>" : ""; }
  function bindSettings() { if ($("moEdit")) $("moEdit").onclick = function () { if (me()) rename(me(), false); else ask(); }; }
  function rename(x, admin) {
    X.overlay('<h2 id="ovTitle">' + (admin ? "Corregir el mote" : "Cambiar mi mote") + '</h2><input id="moIn" type="text" maxlength="24" autocomplete="off" spellcheck="false" aria-label="Mote" value="' + X.esc(x.name) + '"><p id="moMsg" class="status" aria-live="polite"></p><p><button type="button" id="moOk" class="primary">Guardar</button> <button type="button" data-close>Cancelar</button></p>', function (o, close) {
      $("moOk").onclick = function () {
        var t = tidy($("moIn").value); if (!valid(t)) { $("moMsg").textContent = "De 2 a 24 letras o números."; return; }
        var p = admin ? Promise.all([X.media.seal({ mote: t }, "mote:" + x.u), print(t)]).then(function (a) { return X.media.api("PUT", "/users/" + x.u, "admin", { box: a[0], k: a[1] }); }).then(function () { return load(true); }) : register(t);
        p.then(function () { close(); X.toast("Mote guardado: " + t); adminInfo($("admTunos")); var s = $("moEdit"); if (s && me()) s.parentNode.previousElementSibling.innerHTML = "Eres <b>" + X.esc(me().name) + "</b>."; }, function (e) { $("moMsg").className = "status bad"; $("moMsg").textContent = e.status === 409 ? "Ese mote ya lo tiene otro." : "No se pudo guardar: " + X.media.explain(e); });
      };
    }, { sticky: true });
  }
  function dayTxt(d) {   // «2026-12-30» → hoy, ayer, 30 dic
    if (!d) return "sin datos"; var p = d.split("-"), t = new Date(+p[0], p[1] - 1, +p[2]), n = new Date(); n.setHours(0, 0, 0, 0); var k = Math.round((n - t) / 86400000);
    return k <= 0 ? "hoy" : k === 1 ? "ayer" : t.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: t.getFullYear() === n.getFullYear() ? undefined : "numeric" });
  }
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function adminInfo(host) {
    if (!host || !X.media.canUpload()) return;
    load(true).then(function (ok) {
      if (!ok) return; host.hidden = false;
      var cs = L.filter(function (x) { return x.c; }).length, wk = ymd(Date.now() - 6 * 86400000), act = L.filter(function (x) { return x.seen && x.seen >= wk; }).length;
      host.innerHTML = "<b>Tunos (" + L.length + ")</b><p>" + cs + (cs === 1 ? " organizador" : " organizadores") + " · " + act + (act === 1 ? " ha entrado" : " han entrado") + " en los últimos 7 días.</p>" +
        '<p class="count">Los organizadores organizan ensayos y eventos, ven quién va a los ensayos, publican avisos, suben archivos y corrigen acordes. De la última entrada se guarda solo el día, y solo la ves tú.</p>' + L.map(function (x) {
          return '<div class="xrow"><span><b>' + X.esc(x.name) + "</b>" + (x.c ? ' <span class="tcol">Organizador</span>' : "") + "<small>Última entrada: " + dayTxt(x.seen) + " · se apuntó: " + dayTxt(ymd(x.at)) + "</small></span>" +
            '<span class="tacts"><button type="button" data-rol="' + x.u + '">' + (x.c ? "Quitar organizador" : "Hacer organizador") + '</button> <button type="button" data-ren="' + x.u + '">Corregir</button> <button type="button" data-rm="' + x.u + '">Borrar</button></span></div>'; }).join("") +
        (KEYON ? '<p class="count">⚠️ La <b>clave común</b> de organizador sigue activa: quien la tenga también es organizador. Cuando hayas nombrado a los tuyos, retírala.</p><p><button type="button" id="tuKey">Retirar la clave común</button></p>' : "") +
        '<p class="count">Si alguien pierde su código en todos sus dispositivos, borra su mote y que se vuelva a apuntar.</p>';
      var by = function (u) { return L.filter(function (x) { return x.u === u; })[0]; }, bad = function (e) { X.toast("No se pudo: " + X.media.explain(e)); }, each = function (s, f) { Array.prototype.forEach.call(host.querySelectorAll(s), f); };
      each("[data-ren]", function (b) { b.onclick = function () { rename(by(b.dataset.ren), true); }; });
      each("[data-rol]", function (b) { b.onclick = function () {
        var x = by(b.dataset.rol); if (!window.confirm(x.c ? "¿Quitar a «" + x.name + "» como organizador? Deja de ver quién va a los ensayos y de poder cambiar cosas." : "¿Hacer organizador a «" + x.name + "»? Podrá cambiar la agenda, ver quién va a los ensayos, publicar avisos y subir archivos.")) return;
        b.disabled = true; X.media.api("PUT", "/users/" + x.u + "/rol", "admin", { c: !x.c }).then(function () { log((x.c ? "Quitó como organizador a " : "Nombró organizador a ") + x.name); X.toast(x.name + (x.c ? " ya no es organizador" : " ya es organizador")); adminInfo(host); }, function (e) { b.disabled = false; bad(e); });
      }; });
      each("[data-rm]", function (b) { b.onclick = function () {
        var x = by(b.dataset.rm); if (!window.confirm("¿Borrar a «" + x.name + "» de la lista? Desaparecen sus respuestas de asistencia. Podrá volver a apuntarse.")) return;
        X.media.api("DELETE", "/users/" + x.u, "admin").then(function () { log("Borró el mote " + x.name); X.toast("Borrado: " + x.name); adminInfo(host); }, bad);
      }; });
      if ($("tuKey")) $("tuKey").onclick = function () {
        if (!window.confirm("¿Retirar la clave común de organizador?\n\nDejan de serlo quienes solo tengan la clave. Siguen siéndolo los " + cs + " que has nombrado.")) return;
        X.media.api("PUT", "/auth", "admin", { collab: null }).then(function () { log("Retiró la clave común de organizador"); X.toast("Clave común retirada"); adminInfo(host); }, bad);
      };
    });
  }
  /* 2.7 · Registro de cambios: qué hizo cada organizador (texto cifrado; lo lee solo el administrador). Si falla, no estorba. */
  function log(t, un, ref) {
    if (!X || !X.media.canUpload()) return Promise.resolve();
    var e = { t: String(t).slice(0, 220) };
    if (un && JSON.stringify(un).length < 8000) e.un = un;   // 2.9: cómo deshacerlo
    if (ref) e.ref = ref;                                     // 2.9: este apunte deshace otro
    return X.media.seal(e, "log").then(function (box) { return (Sync.code() ? head(Sync.code()) : Promise.resolve(undefined)).then(function (h) { return X.media.api("POST", "/log", "collab", { box: box }, h); }); }).catch(function () { /* nada */ });
  }
  function logInto(host) {
    if (!host) return; host.innerHTML = "<p>Cargando…</p>";
    X.media.api("GET", "/log", "admin").then(function (r) { return r.json(); }).then(function (j) {
      return Promise.all(j.items.map(function (i) { return X.media.unseal(i.box, "log").then(function (d) { return { at: i.at, who: nameOf(i.u) || (i.r === "a" ? "Administrador" : "Organizador sin mote"), t: d.t || "", un: d.un, ref: d.ref }; }, function () { return null; }); }));
    }).then(function (l) {
      l = l.filter(Boolean);
      var undone = {}; l.forEach(function (x) { if (x.ref) undone[x.ref] = 1; });
      host.innerHTML = '<p class="count">Si algo no te convence, pulsa «Deshacer». Lo deshecho también queda apuntado y se puede volver a deshacer.</p><p id="tuUnMsg" class="status admstatus" aria-live="polite"></p><div class="tulog">' + (l.length ? l.map(function (x, i) { return "<p><small>" + X.esc(new Date(x.at).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + "</small><b>" + X.esc(x.who) + "</b> · " + X.esc(x.t) + (undone[x.at] ? ' <span class="tuund">↩ Deshecho</span>' : x.un ? '<button type="button" class="tuun" data-un="' + i + '">Deshacer</button>' : "") + "</p>"; }).join("") : "<p>Todavía no hay nada apuntado.</p>") + '</div><p class="count">Se guardan los últimos 200. «Deshacer» sale en los cambios hechos desde la versión 2.9.</p>';
      Array.prototype.forEach.call(host.querySelectorAll("[data-un]"), function (b) { b.onclick = function () {
        var i = +b.dataset.un, x = l[i], mine = X.undoKeys(x.un), later = l.slice(0, i).filter(function (y) { return y.un && !undone[y.at] && X.undoKeys(y.un).some(function (k) { return mine.indexOf(k) >= 0; }); });
        if (!window.confirm("¿Deshacer este cambio?\n\n" + x.who + " · " + x.t + (later.length ? "\n\nOJO: después hay " + (later.length === 1 ? "otro cambio" : "otros " + later.length + " cambios") + " en lo mismo, que también se " + (later.length === 1 ? "pierde" : "pierden") + ":\n" + later.slice(0, 4).map(function (y) { return "· " + y.who + ": " + y.t; }).join("\n") : ""))) return;
        b.disabled = true; $("tuUnMsg").className = "status admstatus"; $("tuUnMsg").textContent = "Deshaciendo…";
        X.undo(x.un).then(function (back) { return log((/^Deshizo: /.test(x.t) ? x.t.replace("Deshizo", "Rehizo") : /^Rehizo: /.test(x.t) ? x.t.replace("Rehizo", "Deshizo") : "Deshizo: " + x.t).slice(0, 220), back, x.at); }).then(function () { X.toast("Hecho: cambio deshecho"); logInto(host); },
          function (e) { b.disabled = false; $("tuUnMsg").className = "status admstatus bad"; $("tuUnMsg").textContent = "No se pudo deshacer: " + (e && e.msg ? e.msg : X.media.explain(e)); });
      }; });
    }).catch(function (e) { host.innerHTML = '<p class="status bad">No se pudo cargar: ' + X.esc(X.media.explain(e)) + "</p>"; });
  }

  window.Tunos = {
    init: function (ctx) { X = ctx; AS = get(ASIS); try { localStorage.removeItem("derechoMurcia.asistencia"); } catch (e) { /* nada */ } document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && X.ready()) paint(); }); },
    start: start, show: function () { hello(); load(false); }, paint: paint, hello: hello, slot: slot, mark: mark, ask: ask, linked: linked, leave: leave, me: me, names: function () { return (L || []).map(function (x) { return x.name; }); },
    refresh: function () { return load(true); }, logInto: logInto, stats: function () { return L ? { n: L.length, c: ROLES ? L.filter(function (x) { return x.c; }).length : null, key: KEYON && ROLES } : null; },
    name: function () { var m = me(); return m ? m.name : ""; }, collab: collab, demoted: demoted, keyOn: function () { return KEYON; }, log: log,
    sign: function () { var m = me(); return m ? " — " + m.name : ""; }, forget: function () { setMe(null); hello(); }, reset: function () { clearInterval(waitT); L = null; at = {}; PRIV = {}; lastL = 0; want = null; },
    settingsHTML: settingsHTML, bindSettings: bindSettings, adminInfo: adminInfo, _valid: function (t) { return valid(tidy(t)); }, _split: split
  };
})();
