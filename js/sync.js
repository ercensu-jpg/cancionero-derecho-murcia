/* 2.5 · «Mi código»: las notas de las partituras, las favoritas, el progreso y los repertorios propios, iguales en todos los dispositivos.
 * Sin cuentas ni nombres. El código (75 bits al azar + una letra de control) lo crea este dispositivo; de él salen, con PBKDF2:
 *   - el identificador con el que se guarda en el servidor, y
 *   - la clave con la que se cifra TODO antes de enviarlo (el servidor no puede leerlo ni recuperarlo).
 * Cada cosa va en un objeto: «u» (favoritas, progreso, repertorios) y «n-<documento>» (notas de una partitura).
 * Unión a tres bandas: se guarda la última versión acordada con el servidor (base); lo que difiere de ella en cada lado es lo
 * que cambió en ese lado. Lo borrado en un sitio se borra en el otro salvo que allí se haya cambiado: ante la duda no se pierde nada. */
(function () {
  "use strict";
  var CODE = "derechoMurcia.codigo", LAST = "derechoMurcia.codigoVisto", AB = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  var X = null, keys = null, keysFor = "", timer = 0, running = null, again = false, lastRun = 0, state = { ok: 0, err: "", pending: false };
  var te = new TextEncoder(), td = new TextDecoder(), mem = {};
  var $ = function (id) { return document.getElementById(id); };
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function hex(b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }

  /* ---------------------------------------------------------------- código */
  function control(s) { var t = 0; for (var i = 0; i < 15; i++) t += (2 * i + 1) * AB.indexOf(s[i]); return AB[t % 32]; }
  function create() { var r = crypto.getRandomValues(new Uint8Array(15)), s = ""; for (var i = 0; i < 15; i++) s += AB[r[i] & 31]; return s + control(s); }
  function parse(t) {   // admite minúsculas, espacios, guiones y las confusiones típicas (O/0, I/L/1, U/V)
    var s = String(t || "").toUpperCase().replace(/^\s*TUNAPP:/, "").replace(/[\s\-–—·.]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1").replace(/U/g, "V");
    return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(s) && control(s) === s[15] ? s : null;
  }
  function pretty(s) { return s.match(/.{4}/g).join("-"); }
  function code() { return parse(get(CODE)); }
  function derive(c) {
    if (keys && keysFor === c) return Promise.resolve(keys);
    return crypto.subtle.importKey("raw", te.encode(c), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: te.encode("tunapp-mi-codigo-v1"), iterations: 200000 }, k, 512);
    }).then(function (b) {
      return crypto.subtle.importKey("raw", b.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]).then(function (k) { keys = { id: hex(b.slice(0, 32)), key: k }; keysFor = c; return keys; });
    });
  }
  function seal(k, name, obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: te.encode(name) }, k.key, te.encode(JSON.stringify(obj))).then(function (ct) { var o = new Uint8Array(12 + ct.byteLength); o.set(iv); o.set(new Uint8Array(ct), 12); return o; });
  }
  function unseal(k, name, buf) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(buf, 0, 12), additionalData: te.encode(name) }, k.key, new Uint8Array(buf, 12)).then(function (b) { return JSON.parse(td.decode(b)); });
  }

  /* ---------------------------------------------------------------- última versión acordada (IndexedDB; si no hay, en memoria) */
  var dbp = null;
  function tx(mode, f) {
    if (!dbp) dbp = new Promise(function (res, rej) { var q = indexedDB.open("tunapp-sync", 1); q.onupgradeneeded = function () { q.result.createObjectStore("base", { keyPath: "k" }); }; q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; });
    return dbp.then(function (d) { return new Promise(function (res, rej) { var t = d.transaction("base", mode), q = f(t.objectStore("base")); t.oncomplete = function () { res(q && q.result); }; t.onerror = t.onabort = function () { rej(t.error); }; }); });
  }
  function bases() { return tx("readonly", function (s) { return s.getAll(); }).then(function (l) { mem = {}; l.forEach(function (r) { mem[r.k] = r; }); return mem; }, function () { return mem; }); }
  function setBase(r) { mem[r.k] = r; return tx("readwrite", function (s) { return s.put(r); }).catch(function () { /* queda en memoria */ }); }
  function clearBases() { mem = {}; return tx("readwrite", function (s) { return s.clear(); }).catch(function () { /* nada */ }); }

  /* ---------------------------------------------------------------- unir */
  function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function list(B, L, R, key, both) {
    var m = function (l) { var o = Object.create(null); l.forEach(function (x) { o[key(x)] = x; }); return o; }, b = m(B), l = m(L), r = m(R), ks = function (a) { return a.map(key); };
    var order = eq(ks(L), ks(B)) ? ks(R).concat(ks(L)) : ks(L).concat(ks(R)), seen = Object.create(null), out = [];
    order.forEach(function (k) {
      if (seen[k]) return; seen[k] = 1;
      var inB = k in b, v;
      if (k in l && k in r) v = eq(l[k], r[k]) ? l[k] : inB && eq(l[k], b[k]) ? r[k] : inB && eq(r[k], b[k]) ? l[k] : both ? both(inB ? b[k] : null, l[k], r[k]) : l[k];
      else if (k in l) { if (inB && eq(l[k], b[k])) return; v = l[k]; }      // el otro lo borró y aquí no se ha tocado
      else { if (inB && eq(r[k], b[k])) return; v = r[k]; }                  // se borró aquí y el otro no lo ha tocado
      out.push(v);
    });
    return out;
  }
  function self(x) { return x; }
  function mergeUser(B, L, R) {
    B = B || { fav: [], status: {}, sets: [] };
    var ent = function (o) { return Object.keys(o).sort().map(function (k) { return [k, o[k]]; }); }, st = {};
    list(ent(B.status), ent(L.status), ent(R.status), function (e) { return e[0]; }).sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }).forEach(function (e) { st[e[0]] = e[1]; });
    return { fav: list(B.fav, L.fav, R.fav, self), status: st,
      sets: list(B.sets, L.sets, R.sets, function (s) { return s.name; }, function (b, l, r) { return { name: l.name, items: list(b ? b.items : [], l.items, r.items, self) }; }) };
  }
  function mergeNotes(B, L, R) {
    var pg = {}, ns = {}, p = function (d, n) { return (d && d.pages[n]) || []; }; [B, L, R].forEach(function (d) { if (d) Object.keys(d.pages).forEach(function (n) { ns[n] = 1; }); });
    Object.keys(ns).sort(function (a, b) { return a - b; }).forEach(function (n) {
      var l = list(p(B, n), p(L, n), p(R, n), function (it) { return it.i; }).sort(function (a, b) { return a.i < b.i ? -1 : a.i > b.i ? 1 : 0; });   // el identificador empieza por la hora: orden de creación
      if (l.length) pg[n] = l;
    });
    return { song: L.song || R.song, title: L.title || R.title, pages: pg };
  }
  function same(k, a, b) { if (!a || !b) return false; if (k === "u") return eq(a, b); return eq(norm(a), norm(b)); }
  function norm(d) { return Object.keys(d.pages).sort().map(function (n) { return [n, d.pages[n].slice().sort(function (a, b) { return a.i < b.i ? -1 : 1; })]; }); }

  /* ---------------------------------------------------------------- lo de este dispositivo */
  function local(k, base) { return k === "u" ? X.user.get(base) : Notas.data(k.slice(2)); }
  function apply(k, d) { if (k === "u") X.user.set(d); else Notas.apply(k.slice(2), d); }
  function cleanRemote(k, d) {
    if (k === "u") return { fav: Array.isArray(d.fav) ? d.fav.filter(isStr) : [], status: d.status && typeof d.status === "object" ? d.status : {}, sets: Array.isArray(d.sets) ? d.sets.filter(function (s) { return s && isStr(s.name) && Array.isArray(s.items); }).map(function (s) { return { name: s.name, items: s.items.filter(isStr) }; }) : [] };
    if (!d || !d.pages || typeof d.pages !== "object") throw fail("Hay notas guardadas que esta versión no entiende: actualiza la app.");   // nunca tomarlo por «vacío»
    return Notas.cleanOne(Object.assign({}, d, { id: k.slice(2) }));
  }
  function isStr(x) { return typeof x === "string" && x.length < 200; }

  /* ---------------------------------------------------------------- sincronizar */
  function fail(m) { var e = new Error(m); e.said = true; return e; }
  function one(k, ks, remoteV, tries) {
    var rec = mem[k] || { k: k, v: "", d: null }, url = "/sync/" + ks.id + "/" + k;
    var L = local(k, rec.d); if (!L) return Promise.resolve();                       // se está escribiendo en ella: a la próxima
    var changedR = (remoteV || "") !== rec.v, changedL = !same(k, L, rec.d) && !(rec.d === null && k !== "u" && !Object.keys(L.pages).length);   // «u» se crea siempre: así el código existe
    if (!changedR && !changedL) return Promise.resolve();
    var read = changedR && remoteV ? X.media.api("GET", url).then(function (r) { var v = r.headers.get("X-V"); return r.arrayBuffer().then(function (b) { return unseal(ks, k, b); }).then(function (d) { return { v: v || remoteV, d: cleanRemote(k, d) }; }); }) : Promise.resolve(null);
    return read.then(function (rem) {
      var now = local(k, rec.d), m; if (!now) return;
      if (rem) { m = k === "u" ? mergeUser(rec.d, now, rem.d) : mergeNotes(rec.d, now, rem.d); if (!same(k, m, now)) { apply(k, m); state.got = true; } }
      else m = JSON.parse(JSON.stringify(now));
      if (rem && same(k, m, rem.d)) return setBase({ k: k, v: rem.v, d: m });
      return seal(ks, k, m).then(function (body) {
        if (body.length > 2e6) throw fail(k === "u" ? "Hay demasiados datos para guardarlos." : "Una partitura tiene demasiadas notas para guardarlas fuera del dispositivo.");
        return X.media.api("PUT", url + "?base=" + encodeURIComponent(rem ? rem.v : changedR ? "" : rec.v), null, new Blob([body]));
      }).then(function (r) { return r.json(); }).then(function (j) { return setBase({ k: k, v: j.v, d: m }); }, function (e) {
        if (e.status !== 409 || tries >= 4) throw e;                                 // otro dispositivo ha guardado entretanto: se vuelve a leer y unir
        return remote(ks).then(function (r2) { return one(k, ks, r2[k], tries + 1); });
      });
    });
  }
  function remote(ks) { return X.media.api("GET", "/sync/" + ks.id).then(function (r) { return r.json(); }).then(function (j) { return j.keys; }); }
  function run(force) {
    var c = code(); if (!c || !X || !X.ready() || !X.media.enabled()) return Promise.resolve(false);
    if (running) { again = true; return running; }
    if (!force && Date.now() - lastRun < 15000) { later(15000); return Promise.resolve(false); }
    lastRun = Date.now(); clearTimeout(timer); timer = 0;
    var go = function () {
      return derive(c).then(function (ks) { return X.media.registerRead().then(function () { return Promise.all([remote(ks), bases(), Notas.ready()]); }).then(function (a) {
        var rem = a[0], ks2 = {}, had = Object.keys(mem).length;
        if (had && !Object.keys(rem).length) { return forget().then(function () { X.toast("La copia de tu código se borró desde otro dispositivo. Lo de este dispositivo sigue aquí."); }); }
        Object.keys(rem).concat(Object.keys(mem), Notas.ids().map(function (i) { return "n-" + i; }), ["u"]).forEach(function (k) { ks2[k] = 1; });
        return Object.keys(ks2).reduce(function (p, k) { return p.then(function () { if (code() === c) return one(k, ks, rem[k], 0); }); }, Promise.resolve());
      }); });
    };
    running = (navigator.locks ? navigator.locks.request("tunapp-sync", go) : go()).then(function () {
      state.ok = Date.now(); state.err = ""; state.pending = false; put(LAST, code() ? String(state.ok) : null); return true;
    }, function (e) {
      state.pending = true; state.err = e && e.said ? e.message : e && e.kind === "red" ? "Sin conexión: se enviará al recuperarla." : e && e.status === 507 ? "No queda sitio para más datos con este código." : e && e.name === "OperationError" ? "Hay datos que no se pueden leer con este código." : "No se pudo sincronizar (" + ((e && (e.status || e.kind || e.name)) || "error") + ").";
      return false;
    }).then(function (ok) { running = null; paint(); if (again) { again = false; later(1500); } return ok; });
    paint(); return running;
  }
  function later(ms) { if (timer || !code()) return; timer = setTimeout(function () { timer = 0; run(true); }, ms); }
  /* La llaman las notas y las favoritas al cambiar: se envía a los pocos segundos. */
  function changed() { if (!code()) return; state.pending = true; clearTimeout(timer); timer = 0; later(5000); }
  function forget() { if (window.Tunos) Tunos.forget(); put(CODE, null); put(LAST, null); keys = null; keysFor = ""; state = { ok: 0, err: "", pending: false }; clearTimeout(timer); timer = 0; return clearBases(); }
  /* 2.6 · Llave de usuario: sale del código; el servidor la reconoce, y no se puede volver de ella al código. */
  function token(c) { return derive(c).then(function (ks) { return crypto.subtle.digest("SHA-256", te.encode("tunapp-usuario:" + ks.id)); }).then(hex); }
  function link(c) { return clearBases().then(function () { if (!put(CODE, c)) throw fail("Este navegador no deja guardar el código"); state.err = ""; return run(true); }); }

  /* ---------------------------------------------------------------- ventana «Mi código» */
  function script(u) { return script[u] || (script[u] = new Promise(function (res, rej) { var s = document.createElement("script"); s.src = u; s.onload = res; s.onerror = function () { delete script[u]; rej(new Error("carga")); }; document.head.appendChild(s); })); }
  function qr(host, c) {
    script("vendor/qr/qrcode.js").then(function () { var q = window.qrcode(0, "M"); q.addData("TUNAPP:" + c); q.make(); if (host.isConnected) { host.innerHTML = q.createSvgTag({ cellSize: 6, margin: 24, scalable: true }); host.setAttribute("role", "img"); host.setAttribute("aria-label", "Código QR"); } }, function () { /* sin conexión la primera vez: queda el código escrito */ });
  }
  function when() { var t = state.ok || +get(LAST) || 0; if (!t) return "Todavía no se ha sincronizado."; var m = Math.round((Date.now() - t) / 60000); return "Sincronizado " + (m < 1 ? "ahora mismo" : m < 60 ? "hace " + m + " min" : "el " + new Date(t).toLocaleString("es-ES", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })) + "."; }
  function paint() { var s = $("syState"); if (s) { s.textContent = running ? "Sincronizando…" : state.err || when() + (state.pending ? " Hay cambios por enviar." : ""); s.className = "status" + (state.err && !running ? " bad" : ""); } }
  function panel() { if (code()) mine(false); else intro(); }
  function intro() {
    X.overlay('<h2 id="ovTitle">Lo mismo en todos tus dispositivos</h2><p>Con <b>tu código</b>, tus notas en las partituras, favoritas, progreso y repertorios aparecen igual en el móvil, la tablet y el ordenador.</p>' +
      '<p><button type="button" id="syNew" class="primary">Crear mi código</button></p><p class="count">Hazlo solo en el primer dispositivo.</p>' +
      '<h3>¿Ya lo tienes en otro dispositivo?</h3><label for="syIn">Escribe tu código</label><input id="syIn" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX">' +
      '<p><button type="button" id="syUse">Usar este código</button> <button type="button" id="syScan">Escanear el QR</button></p><p id="syMsg" class="status" aria-live="polite"></p>' +
      '<p class="count">Lo que tengas en este dispositivo no se pierde: se junta con lo del código.</p><p><button type="button" data-close>Cerrar</button></p>', function (o, close) {
      var msg = function (t) { $("syMsg").textContent = t; $("syMsg").className = "status bad"; };
      $("syNew").onclick = function () { this.disabled = true; link(create()).then(function () { mine(true); }, function (e) { msg(e.message); }); };
      var use = function (t) {
        var c = parse(t); if (!c) { msg("El código no está bien escrito. Son 16 letras y números, en grupos de 4."); return; }
        $("syUse").disabled = true;
        derive(c).then(function (ks) { return X.media.registerRead().then(function () { return remote(ks); }); }).then(function (r) {
          if (!Object.keys(r).length) { $("syUse").disabled = false; msg("No hay nada guardado con ese código. Compruébalo en el otro dispositivo y que allí ponga «Sincronizado»."); return; }
          return link(c).then(function (ok) { close(); X.toast(ok ? "Listo: ya tienes aquí tus notas, favoritas y repertorios" : "Código guardado. " + state.err); if (window.Tunos) return Tunos.linked(); });
        }).catch(function (e) { if ($("syUse")) { $("syUse").disabled = false; msg(e.kind === "red" ? "Hace falta conexión para usar un código." : "No se pudo comprobar el código. Prueba otra vez."); } });
      };
      $("syUse").onclick = function () { use($("syIn").value); };
      $("syIn").onkeydown = function (e) { if (e.key === "Enter") use(this.value); };
      $("syScan").onclick = function () { scan(use); };
    }, { wide: true });
  }
  function mine(fresh) {
    var c = code(); if (!c) return intro();
    X.overlay('<h2 id="ovTitle">Mi código</h2>' + (fresh ? "<p><b>Guárdalo ahora</b>: haz una captura o apúntalo.</p>" : "") + '<p class="sycode">' + pretty(c) + '</p><div id="syQR" class="syqr"></div>' +
      '<p><button type="button" id="syCopy">Copiar el código</button></p><p>En tu otro dispositivo: ⋯ › Ajustes › «Mi código» y escanea este QR o escribe el código.</p><p id="syState" class="status" aria-live="polite"></p>' +
      '<p><button type="button" id="syNow">Sincronizar ahora</button></p>' +
      '<p class="count">Quien tenga tu código puede ver y cambiar tus notas: no lo compartas. Va todo cifrado con él, así que si lo pierdes en todos tus dispositivos nadie puede recuperarlo.</p>' +
      '<p><button type="button" id="syOff">Quitar de este dispositivo</button> <button type="button" id="syDel">Borrar mi copia de internet</button></p><p><button type="button" data-close>Cerrar</button></p>', function (o, close) {
      qr($("syQR"), c); paint();
      $("syCopy").onclick = function () { navigator.clipboard.writeText(pretty(c)).then(function () { X.toast("Código copiado"); }, function () { window.prompt("Copia tu código:", pretty(c)); }); };
      $("syNow").onclick = function () { run(true); };
      $("syOff").onclick = function () { if (!window.confirm("¿Quitar tu código de este dispositivo? Tus notas y favoritas se quedan aquí, pero dejan de sincronizarse. Asegúrate de tener el código apuntado.")) return;
        var m = window.Tunos && Tunos.me(), bye = m && window.confirm("¿El mote «" + m.name + "» se creó por error?\n\nAceptar: borrarlo de la lista de la tuna.\nCancelar: dejarlo (lo normal, si lo usas en otro dispositivo).");
        (bye ? Tunos.leave().catch(function () { X.toast("No se pudo borrar el mote: pídeselo al administrador"); }) : Promise.resolve()).then(forget).then(function () { close(); X.toast("Código quitado de este dispositivo"); }); };
      $("syDel").onclick = function () {
        if (!window.confirm("¿Borrar tu copia de internet? Tu código dejará de funcionar en todos tus dispositivos. Lo que hay en cada uno se queda en él." + (window.Tunos && Tunos.me() ? " También se borra tu mote de la lista de la tuna." : ""))) return;
        derive(c).then(function (ks) { return (window.Tunos && Tunos.me() ? Tunos.leave() : Promise.resolve()).then(function () { return X.media.api("DELETE", "/sync/" + ks.id); }); }).then(forget).then(function () { close(); X.toast("Copia de internet borrada"); }, function () { X.toast("No se pudo borrar: comprueba la conexión"); });
      };
    }, { wide: true });
  }
  /* Lector de QR dentro de la app (en el iPhone, la cámara normal abriría Safari, que no comparte datos con la app instalada). */
  function scan(done) {
    var stream = null, stop = function () { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { X.toast("Este navegador no deja usar la cámara: escribe el código"); return; }
    var box = document.createElement("div"); box.className = "syscan"; box.innerHTML = '<video playsinline muted></video><p>Apunta al QR de tu otro dispositivo</p><button type="button">Cancelar</button>'; document.body.appendChild(box);
    var v = box.querySelector("video"), end = function () { stop(); box.remove(); }; box.querySelector("button").onclick = end;
    Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(function (s) { stream = s; if (!box.isConnected) stop(); return s; }), script("vendor/qr/jsqr.js")]).then(function () {
      if (!stream) return; v.srcObject = stream;
      return v.play().then(function () {
        var cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
        var tick = function () {
          if (!stream) return;
          if (v.videoWidth) {
            var k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)); cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k); g.drawImage(v, 0, 0, cv.width, cv.height);
            var d = g.getImageData(0, 0, cv.width, cv.height), r = window.jsQR(d.data, cv.width, cv.height), c = r && /^TUNAPP:/.test(r.data) && parse(r.data);
            if (c) { end(); if ($("syIn")) $("syIn").value = pretty(c); done(c); return; }
          }
          setTimeout(tick, 150);
        };
        tick();
      });
    }).catch(function (e) { end(); X.toast(e && e.name === "NotAllowedError" ? "No hay permiso para la cámara: escribe el código" : "No se pudo abrir la cámara: escribe el código"); });
  }

  window.Sync = {
    init: function (ctx) {
      X = ctx;
      document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") run(false); else if (state.pending) run(true); });
      window.addEventListener("online", function () { run(true); });
    },
    code: code, create: create, pretty: pretty, token: token, link: link, join: intro,
    run: run, changed: changed, panel: panel, on: function () { return !!code(); },
    _parse: parse, _create: create, _pretty: pretty, _mergeUser: mergeUser, _mergeNotes: mergeNotes, _state: function () { return { ok: state.ok, err: state.err, pending: state.pending, running: !!running, code: code() }; }
  };
})();
