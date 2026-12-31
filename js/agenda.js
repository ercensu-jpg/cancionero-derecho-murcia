/* Agenda informativa: ensayos y eventos (actuaciones, certámenes, rondas, embarques, contratos…).
 * Un solo documento cifrado con la clave del cancionero, guardado en el servidor de audios (Cloudflare): lo leen todos y lo
 * cambian organizadores y administradores. Se guarda una copia (cifrada) en el dispositivo para verla sin conexión.
 *
 * Ensayos semanales: no se crean uno a uno; hay una regla (p. ej. jueves 21:15 en el Centro Cultural de El Palmar) y la app
 * muestra los de las próximas 5 semanas. Lo que se cambie de un ensayo concreto (hora, sitio, canciones, comentarios,
 * cancelado) se guarda como excepción de esa fecha. Los ensayos extra y el resto de eventos son eventos sueltos.
 *
 * Datos: { rule: {dow, time, place, map, on}, exc: {"AAAA-MM-DD": {...}}, events: [{id, type, title, date, time, end, place,
 *          map, desc, notes, songs: [ids], cancel}] } */
(function () {
  "use strict";
  var KEY = "derechoMurcia.agenda", AD = "agenda", WEEKS = 5;
  var TYPES = {
    ensayo: { n: "Ensayo", c: "#3aa0ff" }, actuacion: { n: "Actuación", c: "#ED3038" }, certamen: { n: "Certamen", c: "#f2c14e" },
    ronda: { n: "Ronda", c: "#b07cff" }, embarque: { n: "Embarque", c: "#3ddc97" }, contrato: { n: "Contrato", c: "#ff8a3d" }, otro: { n: "Otro", c: "#9a9a9a" }
  };
  // grupos del filtro de Eventos: actuaciones y certámenes van juntos
  var GROUPS = [["", "Todos"], ["actuacion certamen", "Actuaciones y certámenes"], ["ronda", "Rondas"], ["embarque", "Embarques"], ["contrato", "Contratos"], ["otro", "Otros"]];
  var DEF_RULE = { dow: 4, time: "21:15", place: "Centro Cultural de El Palmar", map: "", on: true };
  var DOW = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var X = null, D = null, V = 0, loaded = false, loading = null, lastFetch = 0, view = { list: "", key: "", filter: "" };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
  function empty() { return { rule: null, exc: {}, events: [] }; }
  function clean(d) {
    d = d && typeof d === "object" ? d : {};
    return { rule: d.rule || null, exc: d.exc && typeof d.exc === "object" ? d.exc : {}, events: Array.isArray(d.events) ? d.events : [] };
  }
  function rule() { return D && D.rule ? D.rule : DEF_RULE; }

  /* ---------------------------------------------------------------- fechas */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(date, time) { var p = (date || "").split("-"), t = (time || "00:00").split(":"); return new Date(+p[0], +p[1] - 1, +p[2], +t[0] || 0, +t[1] || 0); }
  function longDate(date) { var d = parse(date); return DOW[d.getDay()] + ", " + d.getDate() + " de " + MES[d.getMonth()] + " de " + d.getFullYear(); }
  function shortDate(date) { var d = parse(date); return { dow: DOW[d.getDay()].slice(0, 3), day: d.getDate(), mon: MES[d.getMonth()].slice(0, 3) }; }
  function isPast(o) { var end = parse(o.date, o.end || o.time || "23:59"); if (!o.end && o.time) end = new Date(end.getTime() + 3 * 3600000); return end.getTime() < Date.now(); }

  /* ---------------------------------------------------------------- lista de ocurrencias (ensayos de la regla + eventos) */
  function occurrences(weeks) {
    var out = [], R = rule(), today = new Date(); today.setHours(0, 0, 0, 0);
    if (R.on !== false) {
      var d = new Date(today); while (d.getDay() !== +R.dow) d.setDate(d.getDate() + 1);
      for (var i = 0; i < (weeks || WEEKS); i++) {
        var k = ymd(d), x = (D && D.exc[k]) || {};
        if (x.del) { d.setDate(d.getDate() + 7); continue; }   // 2.1: ensayo borrado de la agenda
        out.push({ key: "r-" + k, rule: true, type: "ensayo", title: x.title || "Ensayo", date: k, time: x.time || R.time, end: x.end || "", place: x.place != null && x.place !== "" ? x.place : R.place,
          map: x.map || (x.place ? "" : R.map), desc: x.desc || "", notes: x.notes || "", songs: x.songs || [], cancel: !!x.cancel, edited: !!D && !!D.exc[k] });
        d.setDate(d.getDate() + 7);
      }
    }
    // ensayos de la regla que ya pasaron pero tenían algo propio (canciones, comentarios): quedan en el historial
    Object.keys((D && D.exc) || {}).forEach(function (k) {
      if (out.some(function (o) { return o.key === "r-" + k; })) return;
      var x = D.exc[k]; if (parse(k) >= today || x.del) return;
      out.push({ key: "r-" + k, rule: true, type: "ensayo", title: x.title || "Ensayo", date: k, time: x.time || R.time, end: x.end || "", place: x.place || R.place, map: x.map || "",
        desc: x.desc || "", notes: x.notes || "", songs: x.songs || [], cancel: !!x.cancel, edited: true });
    });
    ((D && D.events) || []).forEach(function (e) { out.push(Object.assign({ key: "e-" + e.id, rule: false }, e)); });
    return out.sort(function (a, b) { return parse(a.date, a.time) - parse(b.date, b.time); });
  }
  function find(key) { return occurrences().filter(function (o) { return o.key === key; })[0] || null; }

  /* ---------------------------------------------------------------- servidor */
  function decode(j) {
    if (!j || !j.v || !j.box) return Promise.resolve(empty());
    return X.media.unseal(j.box, AD).then(clean);
  }
  function load(force) {
    if (!X.media.enabled()) { D = D || empty(); loaded = true; return Promise.resolve(); }
    if (!loaded) {
      var c = null; try { c = JSON.parse(lsGet(KEY) || "null"); } catch (e) { c = null; }
      if (c) return decode(c).then(function (d) { D = d; V = c.v || 0; loaded = true; refresh(); return fetchNow(); }, function () { return fetchNow(); });
    }
    if (!force && Date.now() - lastFetch < 120000) return Promise.resolve();
    return fetchNow();
  }
  function fetchNow() {
    if (loading) return loading;
    // el administrador registra antes la credencial de lectura de la tuna (como al abrir los audios)
    loading = X.media.registerRead().then(function () { return X.media.api("GET", "/agenda"); }).then(function (r) { return r.json(); }).then(function (j) {
      return decode(j).then(function (d) { D = d; V = j.v || 0; loaded = true; lastFetch = Date.now(); lsSet(KEY, JSON.stringify(j)); });
    }).catch(function () { if (!loaded) { D = D || empty(); loaded = true; } }).then(function () { loading = null; refresh(); });
    return loading;
  }
  /* Guardar un cambio: se parte siempre de la última versión del servidor; si otro guardó entre medias, se repite sobre la suya. */
  function save(change, okMsg, about) {
    var tries = 0, un = null;
    var attempt = function () {
      return X.media.api("GET", "/agenda").then(function (r) { return r.json(); }).then(function (j) {
        return decode(j).then(function (d) { var nd = JSON.parse(JSON.stringify(d)); change(nd); return X.media.seal(nd, AD).then(function (box) { return { base: j.v || 0, box: box, data: nd, un: diff(d, nd) }; }); });
      }).then(function (p) {
        return X.media.api("PUT", "/agenda", "collab", { base: p.base, box: p.box }).then(function (r) { return r.json(); }).then(function (res) {
          un = p.un; D = p.data; V = res.v; lastFetch = Date.now(); lsSet(KEY, JSON.stringify({ v: res.v, updated: res.updated, box: p.box }));
        });
      }).catch(function (e) { if (e && e.status === 409 && ++tries < 3) return attempt(); throw e; });
    };
    return attempt().then(function () { if (okMsg !== null) { X.toast(okMsg || "Guardado"); Tunos.log((okMsg || "Agenda") + (about ? ": " + about : ""), un && un.c.length ? un : null); } refresh(); return un; }, function (e) { X.toast("No se pudo guardar: " + X.media.explain(e)); throw e; });
  }
  /* 2.9 · Para poder deshacer: cómo estaba antes cada cita que cambia. [qué, clave, valor anterior (null = no existía)] */
  function diff(a, b) {
    var c = [], J = JSON.stringify, by = function (d) { var o = {}; (d.events || []).forEach(function (e) { o[e.id] = e; }); return o; };
    var cmpAll = function (t, x, y) { Object.keys(Object.assign({}, x, y)).forEach(function (k) { if (J(x[k]) !== J(y[k])) c.push([t, k, x[k] === undefined ? null : x[k]]); }); };
    if (J(a.rule) !== J(b.rule)) c.push(["rule", "", a.rule === undefined ? null : a.rule]);
    cmpAll("exc", a.exc || {}, b.exc || {}); cmpAll("ev", by(a), by(b));
    return { k: "ag", c: c };
  }
  function undo(un) {
    return save(function (d) {
      un.c.forEach(function (x) {
        if (x[0] === "rule") { if (x[2] === null) delete d.rule; else d.rule = x[2]; }
        else if (x[0] === "exc") { if (x[2] === null) delete d.exc[x[1]]; else d.exc[x[1]] = x[2]; }
        else { d.events = d.events.filter(function (e) { return e.id !== x[1]; }); if (x[2]) d.events.push(x[2]); }
      });
    }, null);
  }
  function canEdit() { return X.media.enabled() && X.media.canUpload(); }
  /* Administrador en un dispositivo donde aún no ha confirmado su contraseña (sesión recordada): botón para activar la edición. */
  function admHint() { return X.media.enabled() && X.isAdmin() && !canEdit() ? '<p class="agacts"><button type="button" id="agAdm">Activar la edición (administrador)</button></p>' : ""; }
  function bindAdm() { var b = $("agAdm"); if (b) b.onclick = function () { X.media.adminPrompt().then(function (ok) { if (ok) refresh(); }, function (e) { X.toast(X.media.explain(e)); }); }; }

  /* ---------------------------------------------------------------- pintar */
  function chip(type) { var T = TYPES[type] || TYPES.otro; return '<span class="evtype" style="--tc:' + T.c + '">' + esc(T.n) + "</span>"; }
  function mapURL(o) { return o.map || (o.place ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(o.place) : ""); }
  /* 2.0 · Compartir: mensaje para el grupo de WhatsApp con lo esencial en texto y el enlace directo a la ficha. */
  var EMO = { ensayo: "🎸", actuacion: "🎤", certamen: "🏆", ronda: "🌙", embarque: "🚌", contrato: "📝", otro: "📌" };
  function linkOf(o) { return location.origin + location.pathname + "#/ev/" + o.key; }
  function shareText(o) {
    var d = parse(o.date), t = TYPES[o.type] || TYPES.otro, head = (o.cancel ? "❌ CANCELADO · " : "") + t.n + " · " + DOW[d.getDay()] + " " + d.getDate() + " de " + MES[d.getMonth()] + (o.time ? ", " + o.time : "");
    var lines = [(EMO[o.type] || EMO.otro) + " *" + head + "*"];
    if (o.title && o.title !== t.n) lines.push(o.title);
    if (o.place) lines.push("📍 " + o.place);
    lines.push((o.songs && o.songs.length ? "Detalles y canciones: " : "Detalles: ") + linkOf(o));
    return lines.join("\n");
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta);
      ta.select(); try { document.execCommand("copy") ? res() : rej(); } catch (e) { rej(e); } document.body.removeChild(ta);
    });
  }
  function titleOf(o) { return o.title || (TYPES[o.type] || TYPES.otro).n; }
  function card(o) {
    var s = shortDate(o.date);
    return '<a class="evcard' + (o.cancel ? " cancel" : "") + '" href="#/ev/' + o.key + '" style="--tc:' + (TYPES[o.type] || TYPES.otro).c + '">' +
      '<span class="evdate"><small>' + s.dow + "</small><b>" + s.day + "</b><small>" + s.mon + "</small></span>" +
      '<span class="evtxt">' + chip(o.type) + (o.cancel ? ' <span class="evcan">Cancelado</span>' : "") + "<b>" + esc(titleOf(o)) + "</b><small>" +
      esc([o.time, o.place].filter(Boolean).join(" · ")) + "</small></span></a>";
  }
  function withAsis(o) { return '<div class="evwrap">' + card(o) + Tunos.slot(o, "card") + "</div>"; }   // 2.6
  function renderNext(host) {
    if (!host) return;
    if (!loaded) { host.innerHTML = ""; return; }
    var next = occurrences().filter(function (o) { return !isPast(o); }).slice(0, 4);
    host.innerHTML = (next.length ? '<h2 class="nexth">Próximos</h2>' + next.map(withAsis).join("") : "") + calBtn();
    bindCal(host); Tunos.hello(); Tunos.paint();
  }
  function row(o) {
    return '<a class="evrow' + (o.cancel ? " cancel" : "") + '" href="#/ev/' + o.key + '" style="--tc:' + (TYPES[o.type] || TYPES.otro).c + '">' +
      '<span class="c1"><b>' + esc(shortDate(o.date).dow + " " + shortDate(o.date).day + " " + shortDate(o.date).mon) + "</b><small>" + esc(o.time || "") + "</small></span>" +
      '<span class="c2">' + (view.list === "eventos" ? chip(o.type) + " " : "") + (o.cancel ? '<span class="evcan">Cancelado</span> ' : "") + "<b>" + esc(titleOf(o)) + "</b>" +
      "<small>" + esc(view.list === "ensayos" ? [o.place, o.songs.length ? o.songs.length + (o.songs.length === 1 ? " canción" : " canciones") : ""].filter(Boolean).join(" · ") : [o.place, (o.desc || "").slice(0, 80)].filter(Boolean).join(" · ")) + "</small>" + Tunos.mark(o) + "</span></a>";
  }
  function list(which) {
    view.list = which; view.key = "";
    $("agTitle").textContent = which === "ensayos" ? "Ensayos" : "Eventos";
    var all = occurrences().filter(function (o) { return which === "ensayos" ? o.type === "ensayo" : o.type !== "ensayo"; });
    if (which === "eventos" && view.filter) all = all.filter(function (o) { return view.filter.split(" ").indexOf(o.type) >= 0; });
    var up = all.filter(function (o) { return !isPast(o); }), past = all.filter(isPast).reverse(), R = rule(), h = "";
    if (which === "ensayos") {
      h += '<p class="agrule">Horario habitual: <b>' + (R.on === false ? "sin ensayos fijos" : "cada " + DOW[R.dow] + " a las " + esc(R.time) + "</b> · " + esc(R.place)) + "</p>";
      if (canEdit()) h += '<p class="agacts"><button type="button" id="agRule">Cambiar el horario habitual</button> <button type="button" id="agNew" class="primary">+ Ensayo extra</button></p>';
      if (canEdit()) {
        var today0 = new Date(); today0.setHours(0, 0, 0, 0);
        var dels = Object.keys((D && D.exc) || {}).filter(function (k) { return D.exc[k].del && parse(k) >= today0; }).sort();
        if (dels.length) h += '<p class="agdels">Ensayos borrados: ' + dels.map(function (k) { return '<button type="button" class="agundel" data-undel="' + k + '">↩ ' + esc(longDate(k).replace(/ de \d{4}$/, "")) + "</button>"; }).join(" ") + "</p>";
      }
      else h += admHint();
    } else {
      h += '<div class="agfilt" role="group" aria-label="Filtrar por tipo">' +
        GROUPS.map(function (g) { return '<button type="button" data-f="' + g[0] + '"' + (view.filter === g[0] ? ' aria-pressed="true"' : "") + ">" + g[1] + "</button>"; }).join("") + "</div>";
      if (canEdit()) h += '<p class="agacts"><button type="button" id="agNew" class="primary">+ Nuevo evento</button></p>';
      else h += admHint();
    }
    h += calBtn();
    h += up.length ? '<div class="evlist">' + up.map(row).join("") + "</div>" : '<p class="empty">' + (which === "ensayos" ? "No hay ensayos previstos." : "No hay eventos previstos.") + "</p>";
    if (past.length) h += '<details class="agpast"><summary>Ver pasados (' + past.length + ")</summary>" + '<div class="evlist">' + past.map(row).join("") + "</div></details>";
    if (!X.media.enabled()) h += '<p class="count">La agenda necesita el servidor de audios activado.</p>';
    $("agBody").innerHTML = h; bindAdm(); bindCal($("agBody")); Tunos.paint();
    Array.prototype.forEach.call(document.querySelectorAll("[data-undel]"), function (b) { b.onclick = function () { var k = b.dataset.undel; save(function (d) { delete d.exc[k]; }, "Ensayo recuperado", longDate(k)); }; });
    Array.prototype.forEach.call(document.querySelectorAll("#agBody [data-f]"), function (b) { b.onclick = function () { view.filter = b.dataset.f; list("eventos"); }; });
    if ($("agRule")) $("agRule").onclick = editRule;
    if ($("agNew")) $("agNew").onclick = function () { editEvent(null, which === "ensayos" ? "ensayo" : "actuacion"); };
  }
  function detail(key) {
    view.key = key;
    var o = find(key);
    if (!o) { $("agTitle").textContent = "Evento"; $("agBody").innerHTML = '<p class="empty">' + (loaded ? "Este evento ya no está en la agenda." : "Cargando…") + '</p><p><a class="btnlink" href="#/eventos">Ver los eventos</a></p>'; return; }
    view.list = o.type === "ensayo" ? "ensayos" : "eventos";
    $("agTitle").textContent = titleOf(o);
    var sv = function (f, m) { return save(f, m, (o.type === "ensayo" ? "" : titleOf(o) + ", ") + longDate(o.date)); };
    var mu = mapURL(o), h = '<div class="evdet">' + chip(o.type) + (o.cancel ? ' <span class="evcan big">Cancelado</span>' : "") +
      '<p class="evwhen"><b>' + esc(longDate(o.date)) + "</b>" + (o.time ? "<br>" + esc(o.time) + (o.end ? " – " + esc(o.end) : "") + " h" : "") + "</p>" +
      (o.place ? '<p class="evwhere">' + esc(o.place) + (mu ? ' <a class="btnlink" href="' + esc(mu) + '" target="_blank" rel="noopener noreferrer">Abrir en Mapas</a>' : "") + "</p>" : "") +
      Tunos.slot(o, isPast(o) ? "past" : "full") +
      (o.desc ? '<h3>Descripción</h3><p class="evtext">' + esc(o.desc) + "</p>" : "") +
      (o.songs && o.songs.length ? "<h3>" + (o.type === "ensayo" ? "Canciones del ensayo" : o.type === "actuacion" || o.type === "certamen" ? "Repertorio" : "Canciones") + '</h3><div class="evsongs">' + o.songs.map(function (id, i) {
        var t = X.songTitle(id); return t ? '<a class="evsong" href="#/c/' + esc(id) + '"><span>' + (i + 1) + "</span><b>" + esc(t) + "</b><small>Ficha y audios ›</small></a>" : "";
      }).join("") + "</div>" : "") +
      (o.notes ? '<h3>Comentarios</h3><p class="evtext">' + esc(o.notes) + "</p>" : "") +
      '<p class="agshare"><a id="evWa" class="btnlink wa" href="https://wa.me/?text=' + encodeURIComponent(shareText(o)) + '" target="_blank" rel="noopener noreferrer">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2z"/></svg> Compartir por WhatsApp</a> ' +
        '<button type="button" id="evCopy">Copiar enlace</button></p>' +
      (X.media.enabled() && !isPast(o) && !o.cancel ? '<p class="agcal"><button type="button" id="evCal" class="linkbtn">📅 Guardar en mi calendario</button></p>' : "") +
      (canEdit() ? '<p class="agacts"><button type="button" id="evEdit" class="primary">Editar</button> ' +
        (o.rule ? '<button type="button" id="evCancel">' + (o.cancel ? "Recuperar este ensayo" : "Cancelar este ensayo") + "</button>" + (o.edited ? ' <button type="button" id="evReset">Volver al horario habitual</button>' : "") + ' <button type="button" id="evDelR" class="danger">Borrar</button>'
          : '<button type="button" id="evCancelE">' + (o.cancel ? "Recuperar este evento" : "Cancelar este evento") + '</button> <button type="button" id="evDel" class="danger">Borrar</button>') + "</p>" : "") +
      '<p><a class="btnlink" href="#/' + view.list + '">‹ ' + (view.list === "ensayos" ? "Todos los ensayos" : "Todos los eventos") + "</a></p></div>";
    $("agBody").innerHTML = h; Tunos.paint();
    if ($("evEdit")) $("evEdit").onclick = function () { editEvent(o); };
    if ($("evCal")) $("evCal").onclick = function () { calendarOf(o); };
    $("evCopy").onclick = function () { copy(linkOf(o)).then(function () { X.toast("Enlace copiado: pégalo en WhatsApp"); }, function () { window.prompt("Copia el enlace:", linkOf(o)); }); };
    if ($("evCancel")) $("evCancel").onclick = function () { var k = o.date; sv(function (d) { d.exc[k] = Object.assign({}, d.exc[k] || {}, { cancel: !o.cancel }); }, o.cancel ? "Ensayo recuperado" : "Ensayo cancelado").then(function () { askNotify(o, Object.assign({}, o, { cancel: !o.cancel })); }, nada); };
    if ($("evCancelE")) $("evCancelE").onclick = function () {
      var id = o.id; sv(function (d) { d.events = d.events.map(function (e) { return e.id === id ? Object.assign({}, e, { cancel: !o.cancel }) : e; }); }, o.cancel ? "Evento recuperado" : "Evento cancelado")
        .then(function () { askNotify(o, Object.assign({}, o, { cancel: !o.cancel })); }, nada);
    };
    if ($("evReset")) $("evReset").onclick = function () { if (!window.confirm("¿Quitar los cambios de este ensayo (canciones, comentarios, hora…) y dejarlo como el horario habitual?")) return; var k = o.date; sv(function (d) { delete d.exc[k]; }, "Ensayo restablecido").then(function () { askNotify(o, find(o.key)); }, nada); };
    if ($("evDelR")) $("evDelR").onclick = function () {
      if (!window.confirm("¿Borrar el ensayo del " + longDate(o.date) + " de la agenda? No saldrá en la lista. Si solo no hay ensayo ese día, mejor «Cancelar este ensayo», que avisa a la tuna.")) return;
      var k = o.date; sv(function (d) { d.exc[k] = { del: true }; }, "Ensayo borrado").then(function () { location.hash = "#/ensayos"; askNotify(o, null); }, nada);
    };
    if ($("evDel")) $("evDel").onclick = function () {
      if (!window.confirm("¿Borrar «" + titleOf(o) + "» de la agenda?")) return;
      var id = o.id; sv(function (d) { d.events = d.events.filter(function (e) { return e.id !== id; }); }, "Borrado").then(function () { location.hash = "#/" + view.list; askNotify(o, null); }, nada);
    };
  }
  /* 2.1 · Repertorios de los próximos eventos (actuaciones, certámenes, rondas…) con canciones elegidas. */
  function reps(all) {
    if (!D) return [];
    return occurrences().filter(function (o) { return o.type !== "ensayo" && !o.cancel && o.songs && o.songs.length && (all || !isPast(o)); });
  }
  function refresh() {
    renderNext($("nextEv"));
    if (X.onData) X.onData();
    if (!$("agenda") || $("agenda").hidden) return;
    if (view.key) detail(view.key); else if (view.list) list(view.list);
  }

  /* ---------------------------------------------------------------- formularios (organizadores y administradores) */
  function field(id, label, v, type, extra) {
    return '<label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + (type || "text") + '" value="' + esc(v || "") + '"' + (extra || "") + ">";
  }
  /* 2.0 · Lugar como lista: los habituales + «Otro…», que deja escribirlo. */
  var PLACES = ["Centro Cultural de El Palmar", "Plaza de la Universidad"];
  function placeField(id, v, label) {
    var known = PLACES.indexOf(v) >= 0, other = !known && !!v;
    return '<label for="' + id + 'S">' + (label || "Lugar") + '</label><select id="' + id + 'S">' + PLACES.map(function (p) { return '<option' + (p === v ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") +
      '<option value="*"' + (known ? "" : " selected") + ">Otro…</option></select>" +
      '<input id="' + id + '" type="text" maxlength="120" placeholder="Escribe el lugar" aria-label="Otro lugar" value="' + esc(other ? v : "") + '"' + (known ? " hidden" : "") + ">";
  }
  function bindPlace(id) {
    var s = $(id + "S"), t = $(id); if (!s) return;
    var sync = function () { var w = t.parentNode.classList.contains("dictwrap") ? t.parentNode : null; if (w) w.hidden = t.hidden; };
    s.onchange = function () { t.hidden = s.value !== "*"; sync(); if (!t.hidden) t.focus(); };
    bindPlace.sync = sync;
  }
  function placeVal(id) { var s = $(id + "S"); return !s ? "" : s.value === "*" ? $(id).value.trim() : s.value; }
  function area(id, label, v, ph) { return '<label for="' + id + '">' + label + '</label><textarea id="' + id + '" rows="3" placeholder="' + esc(ph || "") + '">' + esc(v || "") + "</textarea>"; }
  function editRule() {
    var R = rule();
    X.overlay('<h2 id="ovTitle">Horario habitual de ensayo</h2><div class="evform">' +
      '<label class="chk"><input id="rOn" type="checkbox"' + (R.on === false ? "" : " checked") + "> Hay ensayo fijo cada semana</label>" +
      '<label for="rDow">Día</label><select id="rDow">' + DOW.map(function (n, i) { return '<option value="' + i + '"' + (+R.dow === i ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select>" +
      field("rTime", "Hora", R.time, "time") + placeField("rPlace", R.place) + field("rMap", "Enlace de Google Maps (opcional)", R.map, "url", ' placeholder="https://maps.app.goo.gl/…"') +
      '<p class="count">Se muestran los ensayos de las próximas ' + WEEKS + " semanas; cada semana aparece sola la siguiente. Los cambios de un ensayo concreto se mantienen.</p>" +
      '<p><button type="button" id="rOk" class="primary">Guardar</button> <button type="button" data-close>Cancelar</button></p></div>', function (o, close) {
      bindPlace("rPlace");
      $("rOk").onclick = function () {
        var nr = { dow: +$("rDow").value, time: $("rTime").value || "21:15", place: placeVal("rPlace") || DEF_RULE.place, map: $("rMap").value.trim(), on: $("rOn").checked };
        $("rOk").disabled = true;
        save(function (d) { d.rule = nr; }, "Horario guardado", nr.on === false ? "sin ensayo fijo" : DOW[nr.dow] + " " + nr.time + ", " + nr.place).then(function () { close(); askRule(R, nr); }, function () { $("rOk").disabled = false; });
      };
    }, { wide: true, sticky: true });
  }
  function editEvent(o, newType) {
    var isNew = !o, x = o || { type: newType || "actuacion", title: "", date: ymd(new Date()), time: "", end: "", place: "", map: "", desc: "", notes: "", songs: [] };
    var songs = (x.songs || []).slice();
    var typeSel = o && o.rule ? "" : '<label for="eType">Tipo</label><select id="eType">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '"' + (x.type === k ? " selected" : "") + ">" + TYPES[k].n + "</option>"; }).join("") + "</select>";
    X.overlay('<h2 id="ovTitle">' + (isNew ? "Nuevo evento" : o.rule ? "Ensayo del " + esc(longDate(o.date)) : "Editar «" + esc(titleOf(o)) + "»") + '</h2><div class="evform">' + typeSel +
      field("eTitle", "Nombre" + (x.type === "ensayo" ? " (opcional)" : ""), o && o.rule && x.title === "Ensayo" ? "" : x.title, "text", ' maxlength="80" placeholder="' + (x.type === "ensayo" ? "Ensayo" : "Ej.: Ronda en la Plaza de las Flores") + '"') +
      (o && o.rule ? "" : field("eDate", "Fecha", x.date, "date")) +
      '<div class="evtimes">' + field("eTime", "Hora", x.time, "time") + field("eEnd", "Fin (opcional)", x.end, "time") + "</div>" +
      placeField("ePlace", x.place || (x.type === "ensayo" ? (isNew ? DEF_RULE.place : rule().place) : "")) + field("eMap", "Enlace de Google Maps (opcional)", o && o.rule && !(D && D.exc[o.date] && D.exc[o.date].map) ? "" : x.map, "url", ' placeholder="https://maps.app.goo.gl/…"') +
      area("eDesc", "Descripción", x.desc, "Qué es, vestimenta, quedada…") +
      '<label>Canciones</label><div id="eSongs" class="evpick"></div><p><button type="button" id="eSongsBtn">Elegir canciones</button></p>' + copyFrom(o) +
      area("eNotes", "Comentarios", x.notes, "Avisos para la tuna") +
      '<p><button type="button" id="eOk" class="primary">' + (isNew ? "Crear" : "Guardar") + '</button> <button type="button" data-close>Cancelar</button></p></div>', function (ov, close) {
      var showSongs = function () {
        $("eSongs").innerHTML = songs.length ? songs.map(function (id, i) {
          return '<div class="evsrow"><span>' + (i + 1) + ". " + esc(X.songTitle(id) || id) + "</span>" +
            '<button type="button" data-mv="-1" data-i="' + i + '" aria-label="Subir"' + (i ? "" : " disabled") + ">↑</button>" +
            '<button type="button" data-mv="1" data-i="' + i + '" aria-label="Bajar"' + (i < songs.length - 1 ? "" : " disabled") + ">↓</button>" +
            '<button type="button" data-rm="' + i + '" aria-label="Quitar">✕</button></div>';
        }).join("") : '<span class="count">Ninguna</span>';
      };
      $("eSongs").onclick = function (e) {   // 2.1: ordenar y quitar canciones del repertorio
        var b = e.target.closest("button"); if (!b) return;
        if (b.dataset.rm != null) songs.splice(+b.dataset.rm, 1);
        else { var i = +b.dataset.i, j = i + +b.dataset.mv, t = songs[i]; songs[i] = songs[j]; songs[j] = t; }
        showSongs();
      };
      showSongs(); bindPlace("ePlace");
      if (window.Dictado) ["eTitle", "ePlace", "eDesc", "eNotes"].forEach(function (id) { Dictado.attach($(id), { toast: X.toast }); });
      if ($("ePlace").parentNode.classList.contains("dictwrap")) $("ePlace").parentNode.hidden = $("ePlace").hidden;
      if ($("eType")) $("eType").addEventListener("change", function () {
        if ($("eType").value === "ensayo" && $("ePlaceS").value === "*" && !$("ePlace").value.trim()) { $("ePlaceS").value = PLACES[0]; $("ePlace").hidden = true; if ($("ePlace").parentNode.classList.contains("dictwrap")) $("ePlace").parentNode.hidden = true; }
      });
      $("eSongsBtn").onclick = function () { pickSongs(songs, function (sel) { songs = sel; showSongs(); }); };
      if ($("eCopy")) $("eCopy").onchange = function () {
        var src = find(this.value); this.value = ""; if (!src) return;
        if (songs.length && !window.confirm("¿Sustituir las " + songs.length + " canciones elegidas por las " + src.songs.length + " de «" + titleOf(src) + "»?")) return;
        songs = src.songs.slice(); showSongs(); X.toast("Copiado el repertorio de «" + titleOf(src) + "»: ahora puedes quitar, añadir o reordenar");
      };
      $("eOk").onclick = function () {
        var val = function (id) { return $(id) ? $(id).value.trim() : ""; };
        var date = o && o.rule ? o.date : val("eDate");
        if (!date) { X.toast("Falta la fecha"); return; }
        var type = o && o.rule ? "ensayo" : val("eType");
        var title = val("eTitle");
        if (!title && type !== "ensayo") { X.toast("Falta el nombre"); return; }
        var ne = { type: type, title: title, date: date, time: val("eTime"), end: val("eEnd"), place: placeVal("ePlace"), map: val("eMap"), desc: val("eDesc"), notes: val("eNotes"), songs: songs };
        $("eOk").disabled = true;
        var p;
        if (o && o.rule) {
          var R = rule(), ex = { title: title, time: ne.time !== R.time ? ne.time : "", end: ne.end, place: ne.place !== R.place ? ne.place : "", map: ne.map, desc: ne.desc, notes: ne.notes, songs: songs, cancel: o.cancel };
          Object.keys(ex).forEach(function (k) { if (ex[k] === "" || ex[k] === false || (Array.isArray(ex[k]) && !ex[k].length)) delete ex[k]; });
          p = save(function (d) { if (Object.keys(ex).length) d.exc[date] = ex; else delete d.exc[date]; }, "Ensayo guardado", longDate(date));
        } else if (isNew) {
          ne.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          p = save(function (d) { d.events.push(ne); }, "Evento creado", ne.title + ", " + longDate(ne.date)).then(function () { location.hash = "#/ev/e-" + ne.id; });
        } else {
          p = save(function (d) { d.events = d.events.map(function (e) { return e.id === o.id ? Object.assign({}, e, ne, { id: e.id, cancel: e.cancel }) : e; }); }, "Evento guardado", ne.title + ", " + longDate(ne.date));
        }
        p.then(function () { close(); if (!isNew) askNotify(o, find(o.key)); }, function () { $("eOk").disabled = false; });
      };
    }, { wide: true, sticky: true });
  }
  /* ---------------------------------------------------------------- 2.3 · avisar de un cambio
     Tras guardar, si ha cambiado algo que afecta a la asistencia (fecha, hora, lugar o cancelación), se pregunta si se avisa. */
  function nada() { /* save() ya ha mostrado el error */ }
  function dayName(date) { var d = parse(date); return DOW[d.getDay()] + " " + d.getDate() + " de " + MES[d.getMonth()]; }
  function whatOf(o) { return o.type === "ensayo" && (!o.title || o.title === "Ensayo") ? "ensayo" : "«" + titleOf(o) + "»"; }
  function changeText(a, b) {
    var ens = whatOf(a) === "ensayo", what = (ens ? "el ensayo del " + dayName(a.date) : whatOf(a) + " (" + dayName(a.date) + ")"), cap = what.charAt(0).toUpperCase() + what.slice(1);
    var own = " Si lo guardaste a mano en tu calendario, cámbialo.";
    if (!b || (b.cancel && !a.cancel)) return a.cancel && !b ? "" : "❌ Cancelado: " + (ens ? "ensayo del " + dayName(a.date) : what) + (a.time ? ", " + a.time : "") + "." + own.replace("cámbialo", "bórralo");
    if (b.cancel) return "";
    if (a.cancel) return "✅ Se mantiene: " + what + (b.time ? " a las " + b.time : "") + (b.place ? ", en " + b.place : "") + ".";
    var c = [];
    if (a.date !== b.date) c.push("pasa al " + dayName(b.date) + (b.time ? " a las " + b.time : ""));
    else if ((a.time || "") !== (b.time || "")) c.push(b.time ? "pasa a las " + b.time : "queda sin hora por ahora");
    if ((a.end || "") !== (b.end || "") && b.end) c.push("acaba a las " + b.end);
    if ((a.place || "") !== (b.place || "")) c.push(b.place ? "será en " + b.place : "queda sin lugar por ahora");
    return c.length ? "⚠️ Cambio: " + (ens ? what : cap) + " " + c.join(" y ") + "." + own : "";
  }
  function askNotify(a, b) {
    var gone = isPast(a) && (!b || isPast(b)), text = gone ? "" : changeText(a, b);
    if (text) ask(text, b ? "#/ev/" + a.key : "#/" + (a.type === "ensayo" ? "ensayos" : "eventos"));
  }
  function askRule(a, b) {
    var same = +a.dow === +b.dow && a.time === b.time && a.place === b.place && (a.on !== false) === (b.on !== false); if (same) return;
    ask(b.on === false ? "⚠️ Cambio: por ahora no hay ensayo fijo cada semana." : "⚠️ Cambio: los ensayos pasan a ser los " + DOW[b.dow] + (/s$/.test(DOW[b.dow]) ? "" : "s") + " a las " + b.time + ", en " + b.place + ".", "#/ensayos");
  }
  function ask(text, url) {
    text += Tunos.sign();   // 2.6: firmado con el mote
    X.overlay('<h2 id="ovTitle">¿Avisar a la tuna de este cambio?</h2><p class="chgtext">' + esc(text) + "</p>" +
      '<p class="count">Llega como notificación a los móviles con los avisos activados. El cambio ya está guardado en la agenda.</p>' +
      '<p><button type="button" id="chYes" class="primary">Sí, avisar</button> <button type="button" id="chNo" data-close>No avisar</button></p>', function (o, close) {
      $("chYes").onclick = function () {
        $("chYes").disabled = true;
        X.media.api("POST", "/push/change", "collab", { body: text, url: url }).then(function (r) { return r.json(); }).then(function (j) {
          Tunos.log("Avisó de un cambio a " + (j.ok || 0) + (j.ok === 1 ? " móvil" : " móviles") + ": " + text.slice(0, 120));
          close(); X.toast(j.ok ? "Aviso enviado a " + j.ok + (j.ok === 1 ? " móvil" : " móviles") : j.n ? "No se ha podido entregar el aviso a ningún móvil" : "Nadie tiene todavía los avisos activados");
        }, function (e) { $("chYes").disabled = false; X.toast("No se pudo avisar: " + X.media.explain(e)); });
      };
    }, { sticky: true });
  }

  /* ---------------------------------------------------------------- 2.3 · calendario del móvil */
  /* 2.6.1 · El botón de suscribirse sale hasta que se usa (o se dice que ya está); después queda solo en Ajustes. */
  var CALOK = "derechoMurcia.calendario";
  function calDone(v) { try { if (v === undefined) return localStorage.getItem(CALOK) === "1"; localStorage.setItem(CALOK, "1"); } catch (e) { return false; } refresh(); return true; }
  function calBtn() { return X.media.enabled() && !calDone() ? '<p class="agcal"><button type="button" class="linkbtn" data-cal="1">📅 Suscribirme al calendario de la tuna</button></p>' : ""; }
  function bindCal(host) { var b = host.querySelector("[data-cal]"); if (b) b.onclick = subscribe; }
  /* Lo que va al calendario suscrito (lo sube avisos.js): fecha, hora, lugar y nombre; ni descripción, ni comentarios, ni canciones. */
  function calendar(weeks) {
    var from = new Date(); from.setFullYear(from.getFullYear() - 1);
    var hm = function (t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t || "") ? t : ""; };
    return occurrences(weeks).filter(function (o) { return /^\d{4}-\d\d-\d\d$/.test(o.date || "") && parse(o.date) >= from; }).map(function (o) {
      return { id: o.key, date: o.date, time: hm(o.time), end: hm(o.end), title: calTitle(o).slice(0, 120), place: (o.place || "").slice(0, 200), cancel: !!o.cancel, ens: o.type === "ensayo" };
    });
  }
  function calTitle(o) { return whatOf(o) === "ensayo" ? "Ensayo de la tuna" : titleOf(o); }
  function calURL() { return X.media.registerRead().then(function () { return X.media.api("GET", "/cal/link"); }).then(function (r) { return r.json(); }).then(function (j) { return X.media.base() + j.path; }); }
  function calErr(e) { X.toast("No se pudo abrir el calendario: " + X.media.explain(e)); }
  function subscribe() {
    calURL().then(function (u) {
      var web = u.replace(/^https?:/, "webcal:");
      X.overlay('<h2 id="ovTitle">Calendario de la tuna</h2><p>Te suscribes <b>una sola vez</b> y los ensayos y eventos salen en tu calendario. Los cambios y cancelaciones se actualizan solos.</p>' +
        '<h3>iPhone, iPad y Mac</h3><p><a id="calApple" class="btnlink" href="' + esc(web) + '">Suscribirme</a></p><p class="count">Se abre el Calendario: toca «Suscribirse» y luego «Añadir».</p>' +
        '<h3>Google Calendar (Android)</h3><p class="count">Google solo deja suscribirse desde su web, mejor en un ordenador; después sale también en el móvil. Entra en Google Calendar › «Otros calendarios» › + › «Desde URL» y pega el enlace.</p>' +
        '<p class="agshare"><button type="button" id="calCopy">Copiar el enlace</button> <a id="calGoogle" class="btnlink" href="https://calendar.google.com/calendar/r/settings/addbyurl" target="_blank" rel="noopener noreferrer">Abrir Google Calendar</a></p>' +
        '<p class="count">Los calendarios se actualizan a su ritmo: el de Apple suele tardar horas y el de Google, un día o más. Para los cambios de última hora, activa los avisos en el inicio.</p>' +
        '<p class="count">El enlace es solo para la tuna: quien lo tenga ve fechas, horas, lugares y nombres de los eventos.</p>' +
        (calDone() ? "" : '<p><button type="button" id="calYa">Ya estoy suscrito: no mostrarlo más</button></p>') + '<p><button type="button" data-close>Cerrar</button></p>', function (o, close) {
        $("calApple").addEventListener("click", function () { calDone(true); });
        if ($("calYa")) $("calYa").onclick = function () { calDone(true); close(); X.toast("Hecho. Lo tienes siempre en ⋯ Más › Ajustes"); };
        $("calCopy").onclick = function () { copy(u).then(function () { X.toast("Enlace copiado"); }, function () { window.prompt("Copia el enlace:", u); }); };
      }, { wide: true });
    }).catch(calErr);
  }
  /* Un evento suelto: la copia no se actualiza sola (se dice en la ventana). */
  function googleURL(o) {
    var z = function (d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); }, hms = function (d) { return z(d) + "T" + pad(d.getHours()) + pad(d.getMinutes()) + "00"; };
    var a = parse(o.date, o.time), b, dates;
    if (o.time) {
      b = o.end ? parse(o.date, o.end) : new Date(a.getFullYear(), a.getMonth(), a.getDate(), a.getHours() + 2, a.getMinutes());
      if (o.end && b <= a) b.setDate(b.getDate() + 1);
      dates = hms(a) + "/" + hms(b);
    } else { b = parse(o.date); b.setDate(b.getDate() + 1); dates = z(a) + "/" + z(b); }
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(calTitle(o)) + "&dates=" + dates + "&ctz=Europe/Madrid" +
      (o.place ? "&location=" + encodeURIComponent(o.place) : "") + "&details=" + encodeURIComponent("Detalles en TunApp: " + linkOf(o));
  }
  function calendarOf(o) {
    calURL().then(function (u) {
      X.overlay('<h2 id="ovTitle">Guardar en mi calendario</h2><p><b>' + esc(calTitle(o)) + "</b><br>" + esc(longDate(o.date)) + (o.time ? ", " + esc(o.time) : "") + "</p>" +
        '<p class="agshare"><a id="calOne" class="btnlink" href="' + esc(u.replace(/\.ics$/, "/" + o.key + ".ics")) + '" target="_blank" rel="noopener noreferrer">Calendario de Apple u Outlook</a> ' +
        '<a id="calOneG" class="btnlink" href="' + esc(googleURL(o)) + '" target="_blank" rel="noopener noreferrer">Google Calendar</a></p>' +
        '<p class="chgtext">Esta copia <b>no se actualiza sola</b> si cambia la hora o se cancela.</p>' +
        '<p><button type="button" id="calAll" class="linkbtn">📅 Mejor suscribirme a todo el calendario</button></p><p><button type="button" data-close>Cerrar</button></p>', function () {
        $("calAll").onclick = subscribe;
      }, { wide: true });
    }).catch(calErr);
  }
  /* Selector de canciones: todas por orden alfabético, con buscador; se marcan las del ensayo o del evento. */
  /* 2.1 · Copiar el repertorio de otro evento (próximos y pasados), para no elegir las canciones dos veces. */
  function copyFrom(o) {
    var me = o && o.key, l = occurrences().filter(function (x) { return x.key !== me && x.songs && x.songs.length; }).reverse();
    if (!l.length) return "";
    return '<div class="evcopy"><label for="eCopy">Copiar el repertorio de otro evento</label><select id="eCopy"><option value="">Elegir…</option>' +
      l.map(function (x) { return '<option value="' + x.key + '">' + esc(titleOf(x)) + " (" + esc(longDate(x.date).replace(/^\S+, /, "").replace(/ de (\d{4})$/, " $1")) + ")" + (isPast(x) ? " · pasado" : "") + " · " + x.songs.length + "</option>"; }).join("") +
      "</select><small>Copia la lista; luego puedes quitar, añadir o reordenar.</small></div>";
  }
  function pickSongs(sel, done) {
    sel = sel.slice();
    var all = X.songs().slice().sort(function (a, b) { return a.title.localeCompare(b.title, "es"); });
    var norm = function (s) { return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); };
    var box = document.createElement("div"); box.className = "pickov";
    box.innerHTML = '<div class="pickbox" role="dialog" aria-modal="true" aria-labelledby="pkT"><h2 id="pkT">Canciones</h2><input id="pkQ" type="search" placeholder="Buscar canción…" autocomplete="off">' +
      '<p id="pkN" class="count"></p><div id="pkL" class="picklist"></div><p><button type="button" id="pkOk" class="primary">Listo</button> <button type="button" id="pkClr">Quitar todas</button></p></div>';
    document.body.appendChild(box);
    var draw = function () {
      var q = norm($("pkQ").value.trim());
      $("pkN").textContent = sel.length + (sel.length === 1 ? " canción marcada" : " canciones marcadas");
      $("pkL").innerHTML = all.filter(function (s) { return !q || norm(s.title).indexOf(q) >= 0; }).map(function (s) {
        var i = sel.indexOf(s.id);
        return '<label class="pickrow"><input type="checkbox" data-id="' + esc(s.id) + '"' + (i >= 0 ? " checked" : "") + "><span>" + esc(s.title) + "</span>" + (i >= 0 ? "<b>" + (i + 1) + "</b>" : "") + "</label>";
      }).join("") || '<p class="empty">No hay canciones con ese nombre.</p>';
      Array.prototype.forEach.call($("pkL").querySelectorAll("input"), function (c) {
        c.onchange = function () { var id = c.dataset.id, i = sel.indexOf(id); if (c.checked && i < 0) sel.push(id); if (!c.checked && i >= 0) sel.splice(i, 1); draw(); };
      });
    };
    draw();
    $("pkQ").oninput = draw; $("pkQ").focus();
    $("pkClr").onclick = function () { sel = []; draw(); };
    $("pkOk").onclick = function () { box.remove(); done(sel); };
  }

  window.Agenda = {
    init: function (ctx) { X = ctx; },
    settingsHTML: function () { return X && X.media.enabled() ? '<h2>Calendario de la tuna</h2><p>Los ensayos y eventos en el calendario de tu móvil, con sus cambios.</p><p><button type="button" id="calSet">' + (calDone() ? "Ver la suscripción" : "Suscribirme al calendario") + "</button></p>" : ""; },
    bindSettings: function () { if ($("calSet")) $("calSet").onclick = subscribe; },
    undo: undo, edit: function (k) { var o = find(k); if (o) editEvent(o); }, create: function (t) { editEvent(null, t); }, editRule: function () { editRule(); },
    load: load, refresh: refresh, renderNext: renderNext,
    route: function (hash) {
      var m = /^#\/ev\/([\w-]+)$/.exec(hash);
      if (m) detail(m[1]); else list(hash === "#/ensayos" ? "ensayos" : "eventos");
      load();
    },
    reset: function () { D = null; V = 0; loaded = false; lastFetch = 0; view = { list: "", key: "", filter: "" }; },
    reps: reps, find: find, upcoming: function (w) { return occurrences(w).filter(function (o) { return !isPast(o); }); }, longDate: longDate, calendar: calendar, _change: changeText, _google: googleURL, _state: function () { return { v: V, data: D, loaded: loaded }; }, _share: function (k) { var o = find(k); return o ? shareText(o) : null; }, _occ: occurrences, TYPES: TYPES
  };
})();
