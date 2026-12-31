/* 2.2 · Avisos de la tuna.
 * - Tablón en el inicio: lo leen todos; publican y borran organizadores y administradores. El texto va cifrado con la
 *   clave del cancionero (como la agenda); solo pasa en claro por el servidor cuando se manda también como notificación.
 * - Notificaciones al móvil (Web Push): cada tuno las activa una vez en su móvil con «🔔 Activar avisos». En el iPhone hace
 *   falta tener TunApp instalada en la pantalla de inicio y abrirla desde allí.
 * - Recordatorios automáticos: a las 19:00 (hora de Murcia) del día anterior a cada ensayo o evento. La lista la prepara
 *   el móvil de un organizador o administrador al cargar o cambiar la agenda (el servidor no puede leer la agenda cifrada)
 *   y la guarda el servidor, que los envía a su hora. */
(function () {
  "use strict";
  var KEY = "derechoMurcia.avisos", SEEN = "derechoMurcia.avisosVistos", PKEY = "derechoMurcia.pushKey", PSUB = "derechoMurcia.pushSub", AD = "aviso";
  var BNO = "derechoMurcia.avisosNo";
  var X = null, A = null, loading = null, lastFetch = 0, remBusy = false, remAgain = false, remDone = "", HORIZON_W = 16;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* nada */ } }
  var MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function fecha(ms) { var d = new Date(ms); return d.getDate() + " " + MES[d.getMonth()]; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function canEdit() { return X.media.enabled() && X.media.canUpload(); }

  /* ---------------------------------------------------------------- tablón */
  function decode(j) {
    if (!j || !Array.isArray(j.items)) return Promise.resolve([]);
    return Promise.all(j.items.map(function (a) {
      return X.media.unseal(a.box, AD + ":" + a.id).then(function (d) { return { id: a.id, at: a.at, exp: a.exp, pushed: a.pushed, text: d.text || "", who: d.who || "" }; }, function () { return null; });
    })).then(function (l) { return l.filter(Boolean).filter(function (a) { return a.exp > Date.now(); }).sort(function (a, b) { return b.at - a.at; }); });
  }
  function load(force) {
    if (!X.media.enabled()) { A = A || []; return Promise.resolve(); }
    if (A === null) {
      var c = null; try { c = JSON.parse(lsGet(KEY) || "null"); } catch (e) { c = null; }
      if (c) return decode(c).then(function (l) { A = l; draw(); return fetchNow(); }, fetchNow);
    }
    if (!force && Date.now() - lastFetch < 60000) return Promise.resolve();
    return fetchNow();
  }
  function fetchNow() {
    if (loading) return loading;
    loading = X.media.registerRead().then(function () { return X.media.api("GET", "/avisos"); }).then(function (r) { return r.json(); }).then(function (j) {
      return decode(j).then(function (l) { A = l; lastFetch = Date.now(); lsSet(KEY, JSON.stringify(j)); });
    }).catch(function () { A = A || []; }).then(function () { loading = null; draw(); });
    return loading;
  }
  function linkify(s) {
    return esc(s).replace(/(https?:\/\/[^\s<]+)/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + "</a>"; }).replace(/\n/g, "<br>");
  }
  function draw() {
    var host = $("avisos"); if (!host || !X) return;
    if (!X.media.enabled()) { host.innerHTML = ""; return; }
    var seen = {}; try { seen = JSON.parse(lsGet(SEEN) || "{}"); } catch (e) { seen = {}; }
    var l = A || [], ed = canEdit(), h = "";
    if (l.length || ed) {
      h += '<h2 class="nexth avh">Avisos' + (ed ? ' <button type="button" id="avNew" class="avnew">+ Nuevo aviso</button>' : "") + "</h2>";
      h += l.length ? l.map(function (a) {
        return '<div class="avcard' + (seen[a.id] ? "" : " avfresh") + '" data-id="' + a.id + '"><p class="avtext">' + (seen[a.id] ? "" : '<span class="avnewtag">Nuevo</span> ') + linkify(a.text) + "</p>" +
          '<p class="avmeta">' + fecha(a.at) + (a.who ? " · " + esc(a.who) : "") + (a.pushed ? " · 🔔 enviado al móvil" : "") + " · hasta el " + fecha(a.exp - 1) +
          (ed ? ' <button type="button" class="avdel" data-del="' + a.id + '" aria-label="Borrar este aviso">Borrar</button>' : "") + "</p></div>";
      }).join("") : '<p class="avnone">No hay avisos.</p>';
    }
    h += '<div id="avBell" class="avbell"></div>';
    host.innerHTML = h;
    l.forEach(function (a) { seen[a.id] = 1; });
    Object.keys(seen).forEach(function (k) { if (!l.some(function (a) { return a.id === k; })) delete seen[k]; });
    lsSet(SEEN, JSON.stringify(seen));
    if ($("avNew")) $("avNew").onclick = form;
    Array.prototype.forEach.call(host.querySelectorAll("[data-del]"), function (b) {
      b.onclick = function () {
        if (!window.confirm("¿Borrar este aviso del tablón?")) return;
        b.disabled = true;
        X.media.api("DELETE", "/avisos/" + b.dataset.del, "collab").then(function () { var a0 = (A || []).filter(function (a) { return a.id === b.dataset.del; })[0]; Tunos.log("Aviso borrado" + (a0 ? ": " + a0.text.slice(0, 100) : ""), a0 ? { k: "ax", id: a0.id, text: a0.text, exp: a0.exp, who: a0.who || "" } : null); X.toast("Aviso borrado"); return fetchNow(); }, function (e) { b.disabled = false; X.toast("No se pudo borrar: " + X.media.explain(e)); });
      };
    });
    bell();
  }
  function form() {
    var d = new Date(); d.setDate(d.getDate() + 7);
    var max = new Date(); max.setDate(max.getDate() + 180);
    X.overlay('<h2 id="ovTitle">Nuevo aviso</h2><div class="evform">' +
      '<label for="avText">Aviso para la tuna</label><textarea id="avText" rows="4" maxlength="400" placeholder="Ej.: El jueves el ensayo empieza a las 21:00. Traed la capa."></textarea>' +
      '<p class="count"><span id="avLeft">400</span> caracteres como máximo.</p>' +
      '<label for="avExp">Se ve en el inicio hasta el</label><input id="avExp" type="date" value="' + ymd(d) + '" min="' + ymd(new Date()) + '" max="' + ymd(max) + '">' +
      '<label class="chk"><input id="avPush" type="checkbox"> Enviar también como notificación al móvil</label>' +
      '<p class="count">La notificación llega a todos los que tienen los avisos activados. Úsala para lo importante; el resto, solo en el tablón.</p>' +
      '<p><button type="button" id="avOk" class="primary">Publicar</button> <button type="button" data-close>Cancelar</button></p></div>', function (o, close) {
      var t = $("avText");
      if (window.Dictado) Dictado.attach(t, { toast: X.toast });
      t.oninput = function () { $("avLeft").textContent = 400 - t.value.length; };
      $("avOk").onclick = function () {
        var text = t.value.trim(), exp = $("avExp").value, push = $("avPush").checked;
        if (!text) { X.toast("Escribe el aviso"); return; }
        if (!exp) { X.toast("Falta la fecha"); return; }
        var p = exp.split("-"), expMs = new Date(+p[0], +p[1] - 1, +p[2] + 1).getTime();   // visible todo ese día
        if (push && !window.confirm("¿Enviar este aviso como notificación a los móviles de la tuna?")) return;
        $("avOk").disabled = true;
        publish(text, expMs, push).then(function (res) {
          Tunos.log("Aviso publicado" + (push ? " y notificado" : "") + ": " + text.slice(0, 100), res && res.id ? { k: "av", id: res.id, text: text, exp: expMs, who: X.media.who() || "" } : null);
          X.toast(push ? (res && res.push ? "Aviso publicado y enviado a " + res.push.ok + (res.push.ok === 1 ? " móvil" : " móviles") : "Aviso publicado") : "Aviso publicado en el tablón");
          close(); fetchNow();
        }, function (e) { $("avOk").disabled = false; X.toast("No se pudo publicar: " + X.media.explain(e)); });
      };
    }, { wide: true, sticky: true });
  }
  /* El aviso se cifra ligado a su identificador (no se puede cambiar de sitio); el identificador lo propone el móvil. */
  function publish(text, expMs, push, who) {
    var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    return X.media.seal({ text: text, who: who === undefined ? X.media.who() || "" : who }, AD + ":" + id).then(function (box) {
      return X.media.api("POST", "/avisos", "collab", { id: id, box: box, exp: expMs, push: push ? { body: text.slice(0, 400 - Tunos.sign().length) + Tunos.sign() } : null });
    }).then(function (r) { return r.json(); });
  }

  /* ---------------------------------------------------------------- notificaciones en este móvil */
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function standalone() { return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
  function supported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function reg() { return navigator.serviceWorker.getRegistration().then(function (r) { return r || navigator.serviceWorker.ready; }); }
  function unb64u(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var b = atob(s), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
  function serverKey() {
    var k = lsGet(PKEY); if (k) return Promise.resolve(k);
    return X.media.api("GET", "/push/key").then(function (r) { return r.json(); }).then(function (j) { if (j.key) lsSet(PKEY, j.key); return j.key; });
  }
  function current() {
    if (!supported()) return Promise.resolve(null);
    return reg().then(function (r) { return r && r.pushManager ? r.pushManager.getSubscription() : null; }).catch(function () { return null; });
  }
  function sendSub(s) { return X.media.api("PUT", "/push/sub", null, { sub: s.toJSON ? s.toJSON() : s }).then(function () { lsSet(PSUB, String(Date.now())); }); }
  /* 2.6.1 · En el inicio solo se ofrece activarlos; una vez activados (o con «Ahora no»), todo queda en Ajustes. */
  function bell() { bellIn($("avBell"), true); bellIn($("avBellSet"), false); }
  function later(b) { var x = document.createElement("button"); x.type = "button"; x.className = "linkbtn avlater"; x.textContent = "Ahora no"; x.onclick = function () { lsSet(BNO, "1"); b.innerHTML = ""; X.toast("Puedes activarlos cuando quieras en ⋯ Más › Ajustes"); }; b.appendChild(x); }
  function bellIn(b, home) {
    if (!b) return;
    if (home && lsGet(BNO)) { b.innerHTML = ""; }
    if (!supported()) {
      b.innerHTML = isIOS() && !standalone() ? '<p class="avhint">🔔 Para recibir los avisos en el iPhone, instala TunApp en la pantalla de inicio (Compartir › «Añadir a pantalla de inicio») y ábrela desde allí.</p>' : home ? "" : '<p class="avhint">Este navegador no admite avisos.</p>';
      if (home && b.firstChild) { if (lsGet(BNO)) b.innerHTML = ""; else later(b); }
      return;
    }
    if (Notification.permission === "denied") { b.innerHTML = '<p class="avhint">🔕 Los avisos están bloqueados en este ' + (isIOS() ? "iPhone. Para activarlos: Ajustes › Notificaciones › TunApp." : "navegador. Para activarlos, permite las notificaciones de esta web en los ajustes del navegador.") + "</p>"; if (home) { if (lsGet(BNO)) b.innerHTML = ""; else later(b); } return; }
    current().then(function (s) {
      if (!b.isConnected) return;   // el tablón se volvió a pintar mientras tanto
      var $ = function (id) { return b.querySelector("#" + id); };
      if (s && Notification.permission === "granted") {
        var last = +(lsGet(PSUB) || 0); if (home && Date.now() - last > 3 * 86400000) sendSub(s).catch(function () { /* luego */ });   // se vuelve a registrar de vez en cuando (por si el servidor la borró o el navegador la renovó)
        if (home) { b.innerHTML = ""; return; }
        b.innerHTML = '<p class="avon">🔔 Avisos activados en este móvil</p><p><button type="button" id="avTest">Probar</button> <button type="button" id="avOff">Desactivar</button></p>';
        $("avTest").onclick = function () {
          this.disabled = true;
          X.media.api("POST", "/push/test", null, { endpoint: s.endpoint }).then(function () { X.toast("Enviada una notificación de prueba: debería llegar en unos segundos"); }, function (e) {
            if (e && e.status === 404) { sendSub(s).then(function () { X.toast("Avisos registrados de nuevo: vuelve a tocar «Probar»"); }); }
            else X.toast("No se pudo enviar la prueba: " + X.media.explain(e));
          }).then(function () { var t = b.querySelector("#avTest"); if (t) t.disabled = false; });
        };
        $("avOff").onclick = function () {
          if (!window.confirm("¿Dejar de recibir los avisos en este móvil?")) return;
          X.media.api("DELETE", "/push/sub", null, { endpoint: s.endpoint }).catch(function () { /* da igual */ }).then(function () { return s.unsubscribe(); }).then(function () { lsSet(PSUB, null); lsSet(BNO, "1"); X.toast("Avisos desactivados en este móvil"); bell(); });
        };
        return;
      }
      if (home && lsGet(BNO)) { b.innerHTML = ""; return; }
      serverKey().catch(function () { return null; }).then(function (k) {
        if (!b.isConnected) return;
        if (!k) { b.innerHTML = ""; return; }
        b.innerHTML = '<button type="button" id="avOn" class="avonbtn">🔔 Activar avisos en este móvil</button><p class="avhint">Te llegarán los avisos importantes y el recordatorio de cada ensayo o evento la víspera a las 19:00.</p>';
        $("avOn").onclick = function () { activate(this); };
        if (home) later(b);
      });
    });
  }
  /* Tiene que pedirse el permiso dentro del toque (el iPhone no lo deja de otra forma): primero el permiso, luego la suscripción. */
  function activate(btn) {
    if (btn) btn.disabled = true;
    var k = lsGet(PKEY);
    var ask = Notification.requestPermission();
    Promise.resolve(ask).then(function (perm) {
      if (perm !== "granted") throw Object.assign(new Error("perm"), { kind: "perm" });
      return reg();
    }).then(function (r) {
      return r.pushManager.getSubscription().then(function (old) { return old || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(k) }); });
    }).then(sendSub).then(function () {
      X.toast("🔔 Avisos activados. Para probarlos o quitarlos: ⋯ Más › Ajustes"); lsSet(BNO, null); bell();
    }, function (e) {
      if (btn) btn.disabled = false;
      if (e && e.kind === "perm") { X.toast("No se han activado: hace falta permitir las notificaciones"); bell(); }
      else X.toast("No se pudieron activar los avisos: " + (e && e.status ? X.media.explain(e) : (e && e.message) || "error"));
    });
  }

  /* ---------------------------------------------------------------- recordatorios (la víspera a las 19:00, hora de Murcia) */
  function madridOffset(ms) {
    var p = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms));
    var g = function (t) { return +p.filter(function (x) { return x.type === t; })[0].value; };
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - ms;
  }
  function madridMs(y, m, d, h) { var guess = Date.UTC(y, m - 1, d, h); var at = guess - madridOffset(guess); return guess - madridOffset(at); }
  var EMO = { ensayo: "🎸", actuacion: "🎤", certamen: "🏆", ronda: "🌙", embarque: "🚌", contrato: "📝", otro: "📌" };
  function remText(o) {
    var t = (A_TYPES()[o.type] || { n: "" }).n, title = o.title || t;
    var what = o.type === "ensayo" && (!o.title || o.title === "Ensayo") ? "ensayo" : "«" + title + "»";
    return (EMO[o.type] || EMO.otro) + " Mañana " + what + (o.time ? " a las " + o.time : "") + (o.place ? " en " + o.place : "");
  }
  function A_TYPES() { return (window.Agenda && Agenda.TYPES) || {}; }
  function remList() {
    var now = Date.now(), occ = Agenda.upcoming(HORIZON_W), items = [];
    occ.forEach(function (o) {
      if (o.cancel) return;
      var p = o.date.split("-"), at = madridMs(+p[0], +p[1], +p[2] - 1, 19);
      if (at <= now - 3600000) return;
      items.push({ id: o.key + "@" + o.date, at: at, title: "Recordatorio · TunApp", body: remText(o).slice(0, 290), url: "#/ev/" + o.key });
    });
    /* 2.3 · Calendario suscrito: fecha, hora, lugar y nombre (nada más) de los ensayos y eventos, también los cancelados. */
    var cal = Agenda.calendar(HORIZON_W).slice(0, 590);
    var until = new Date(); until.setDate(until.getDate() + HORIZON_W * 7);
    return { items: items.slice(0, 380), until: until.getTime(), cal: cal };
  }
  /* Lo llama la agenda al cargar o cambiar: si este móvil puede (organizador o administrador) y la lista del servidor es de
     otra versión de la agenda o se está quedando corta, la rehace. */
  function agendaChanged() {
    if (!X || !canEdit() || !window.Agenda) return;
    if (remBusy) { remAgain = true; return; }   // cambió otra vez mientras se enviaba: se repite al acabar
    var st = Agenda._state(); if (!st.loaded || !st.v) return;
    var tag = st.v + "|" + ymd(new Date()); if (remDone === tag) return;
    remBusy = true;
    X.media.api("GET", "/push/rem", "collab").then(function (r) { return r.json(); }).then(function (j) {
      if (j.av === st.v && j.cv === st.v && j.cf === 2 && j.until > Date.now() + 60 * 86400000) return null;
      var l = remList();
      return X.media.api("PUT", "/push/rem", "collab", { av: st.v, until: l.until, items: l.items, cal: l.cal });
    }).then(function () { remDone = tag; }, function () { /* se reintenta en la próxima carga */ }).then(function () { remBusy = false; if (remAgain) { remAgain = false; agendaChanged(); } });
  }

  /* ---------------------------------------------------------------- administración: cuántos móviles y próximo recordatorio */
  function adminInfo(host) {
    if (!host || !canEdit()) return;
    X.media.api("GET", "/push/count", "collab").then(function (r) { return r.json(); }).then(function (j) {
      var n = j.rem && j.rem.next;
      host.innerHTML = "<b>Avisos y calendario</b><p>Móviles con los avisos activados: <b>" + j.n + "</b>.</p>" +
        "<p>" + (n ? "Próximo recordatorio: " + esc(new Date(n.at).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })) + " · «" + esc(n.body) + "»" : "No hay recordatorios programados.") +
        (j.rem && j.rem.n ? " (" + j.rem.n + " en total)" : "") + "</p>" +
        '<p class="count">Si el enlace del calendario de la tuna ha llegado a quien no debía, puedes cambiarlo. El anterior deja de funcionar y todos tienen que volver a suscribirse.</p><p><button type="button" id="calRenew">Cambiar el enlace del calendario</button></p>';
      $("calRenew").onclick = function () {
        if (!window.confirm("¿Cambiar el enlace del calendario? Todos los que ya estén suscritos tendrán que volver a suscribirse.")) return;
        X.media.api("POST", "/cal/link", "admin").then(function () { X.toast("Enlace del calendario cambiado"); }, function (e) { X.toast("No se pudo cambiar: " + X.media.explain(e)); });
      };
      host.hidden = false;
    }, function () { /* sin conexión */ });
  }

  window.Avisos = {
    init: function (ctx) { X = ctx; },
    settingsHTML: function () { return X && X.media.enabled() ? '<h2>Avisos en este móvil</h2><p>Los avisos importantes, los cambios de última hora y el recordatorio de cada ensayo o evento la víspera a las 19:00.</p><div id="avBellSet" class="avbell"></div>' : ""; },
    bindSettings: function () { bellIn($("avBellSet"), false); },
    show: function () { draw(); load(); },
    form: form,
    undo: function (un) {
      if (un.k === "av") return X.media.api("DELETE", "/avisos/" + un.id, "collab").then(function () { fetchNow(); return { k: "ax", id: un.id, text: un.text, exp: un.exp, who: un.who }; }, function (e) { if (e && e.status === 404) e.msg = "ese aviso ya no está."; throw e; });
      if (un.exp <= Date.now()) return Promise.reject({ msg: "ese aviso ya había caducado." });
      return publish(un.text, un.exp, false, un.who || "").then(function (r) { fetchNow(); return { k: "av", id: r.id, text: un.text, exp: un.exp, who: un.who }; });
    },
    orgInfo: function (el) { if (!el) return; X.media.api("GET", "/push/count", "collab").then(function (r) { return r.json(); }).then(function (j) { if (el.isConnected) el.textContent = "Avisos activados en " + j.n + (j.n === 1 ? " móvil" : " móviles") + (j.rem && j.rem.next ? ". Próximo recordatorio: " + new Date(j.rem.next.at).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "") + "."; }, function () { /* sin conexión */ }); },
    load: load, agendaChanged: agendaChanged, adminInfo: adminInfo,
    reset: function () { A = null; lastFetch = 0; remDone = ""; },
    _remList: remList, _remText: remText, _madridMs: madridMs, _state: function () { return A; }
  };
})();
