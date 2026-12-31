/* Audios y documentos del cancionero: modo estudio, reproductor, visor y subida.
 *
 * Los archivos se cifran en el móvil con la clave del cancionero (AES-GCM) antes de subirlos a Cloudflare
 * y se descifran al abrirlos: el servidor nunca ve ni el contenido ni los títulos.
 * Credenciales ante el servidor (worker/src/index.js):
 *   usuario       r:<HMAC(clave del cancionero, "dm-r2-read")>
 *   organizador   c:<PBKDF2(clave de organizador)>        (guardada solo en este dispositivo)
 *   administrador g:<token de GitHub>                      (el mismo con el que publica)
 */
(function () {
  "use strict";
  var API = (document.querySelector('meta[name="dm-api"]') || {}).content || "";
  var ADMINC = "derechoMurcia.adminc";   // credencial de administrador derivada de su contraseña (permite editar sin token de GitHub)
  var COLLAB = "derechoMurcia.collab", NAME = "derechoMurcia.name", STUDY = "derechoMurcia.study";
  /* 2.0 · Canción incorporada → su identificador provisional de organizador («col-<item>»): sus audios y documentos siguen viéndose. */
  var ALIAS = {};
  var MB = 1024 * 1024, MAX = { a: 20 * MB, d: 10 * MB };
  var CAT = {
    a: [["ensayo", "Ensayo completo"], ["instrumento", "Instrumento solo"], ["voces", "Voces"], ["explicacion", "Explicación de un pasaje"], ["actuacion", "Actuación"], ["otro", "Otro audio"]],
    d: [["partitura", "Partitura"], ["instrucciones", "Instrucciones / comentarios"], ["letra", "Letra o versión alternativa"], ["historia", "Historia de la canción"], ["otro", "Otro documento"]]
  };
  var INST = ["", "Guitarra", "Bandurria", "Laúd", "Contrabajo", "Flauta", "Voz", "Todos", "Otros"];
  var RATES = [0.5, 0.6, 0.75, 0.9, 1];
  var X = null;                       // contexto que pasa app.js
  var $ = function (id) { return document.getElementById(id); };
  var qa = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var te = new TextEncoder(), td = new TextDecoder();
  var catName = function (k, c) { if (k === "s") return "Canción enviada"; var r = CAT[k].filter(function (x) { return x[0] === c; })[0]; return r ? r[1] : c; };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function b64url(buf) { return Vault.b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function rid() { var u = crypto.getRandomValues(new Uint8Array(10)); return Array.prototype.map.call(u, function (b) { return ("0" + b.toString(36)).slice(-2); }).join("").slice(0, 16); }
  function fmtT(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  function fmtMB(n) { return n >= MB ? (n / MB).toFixed(1).replace(".", ",") + " MB" : (n ? Math.max(1, Math.round(n / 1024)) : 0) + " KB"; }
  function fmtD(ms) { var d = new Date(ms); return d.getDate() + "/" + (d.getMonth() + 1) + "/" + d.getFullYear(); }

  /* ---------------------------------------------------------------- credenciales y cifrado */
  var readTok = null, readTokRaw = null, registered = null;
  function readToken() {
    var raw = X.session().raw;
    if (readTok && readTokRaw === raw) return Promise.resolve(readTok);
    return crypto.subtle.importKey("raw", unb64(raw), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
      .then(function (k) { return crypto.subtle.sign("HMAC", k, te.encode("dm-r2-read")); })
      .then(function (s) { readTokRaw = raw; readTok = b64url(s); return readTok; });
  }
  function collabCred(key) {
    return crypto.subtle.importKey("raw", te.encode(key.normalize("NFC")), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", iterations: 200000, salt: te.encode("dm-r2-collab-v1") }, k, 256);
    }).then(b64url);
  }
  function sha256hex(s) { return crypto.subtle.digest("SHA-256", te.encode(s)).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }); }
  function isAdmin() { return X.session().role === "admin"; }
  function named() { return !!(window.Tunos && Tunos.collab()); }   // 2.7: organizador nombrado por el administrador (por su mote)
  function isCollab() { return named() || !!lsGet(COLLAB); }
  function hasAdmC() { return isAdmin() && !!lsGet(ADMINC); }
  /* El administrador puede todo lo del organizador y más: le basta el token de GitHub o haber entrado con su contraseña. */
  function adminW() { return isAdmin() && (X.hasToken() || hasAdmC()); }
  function canUpload() { return adminW() || isCollab(); }
  /* Credencial con más permisos disponible en este dispositivo. */
  function cred(need) {
    if (isAdmin() && X.hasToken()) return X.getToken().then(function (t) { return "g:" + t; });
    if (hasAdmC()) return Promise.resolve("a:" + lsGet(ADMINC));
    if (need === "admin") return Promise.reject(err("admin"));
    if (need !== "read" && named()) return Sync.token(Sync.code()).then(function (t) { return "u:" + t; });
    if (need !== "read" && lsGet(COLLAB)) return Promise.resolve("c:" + lsGet(COLLAB));
    if (need === "collab") return Promise.reject(err("collab"));
    return readToken().then(function (t) { return "r:" + t; });
  }
  function err(kind, status) { var e = new Error(kind); e.kind = kind; e.status = status; return e; }
  function explain(e) {
    var k = e && e.kind, s = e && e.status;
    if (k === "noapi") return "Los audios y documentos aún no están activados en esta versión.";
    if (k === "red") return "Sin conexión. Los audios y partituras necesitan internet.";
    if (k === "admin") return isAdmin() ? "Activa la edición con tu contraseña de administrador (Ajustes › Administrador)." : "Esto solo lo puede hacer un administrador.";
    if (k === "admnot") return "El servidor aún no reconoce la contraseña de administrador (si la acabas de cambiar, espera unos minutos tras publicar).";
    if (k === "collab") return "Esto solo lo pueden hacer los organizadores. Los nombra el administrador.";
    if (s === 401) return isCollab() && !isAdmin() ? "La clave de organizador ya no es válida: pide la nueva al administrador." : (isAdmin() ? (X.hasToken() ? "GitHub no reconoce el token guardado." : "La contraseña de administrador ha cambiado: vuelve a activar la edición en Ajustes › Administrador.") : "El acceso a los audios aún no está activado: avisa al administrador.");
    if (s === 403) return "No tienes permiso para esto.";
    if (s === 409) return "Otra persona ha cambiado esta canción mientras la editabas. Copia tu texto, cierra y vuelve a abrirla para no pisar lo suyo.";
    if (s === 413) return "El archivo es demasiado grande.";
    if (s === 429) return "Se han subido muchos archivos en la última hora. Prueba más tarde.";
    if (s === 507) return "El almacenamiento está casi lleno. Avisa al administrador.";
    if (k === "clave" || k === "cancel" || k === "token2" || k === "notoken") return "No se pudo usar el token de GitHub de este dispositivo. Ve a Administrar › Mantenimiento › Conexión con GitHub, pulsa «Borrar token», pega el token otra vez y pulsa «Guardar token».";
    if (k === "descifrar") return "No se pudo descifrar el archivo (¿ha cambiado la clave del cancionero?).";
    return "No se pudo completar (" + (s || k || "error") + ").";
  }
  function api(method, path, need, body, headers) {
    if (!API) return Promise.reject(err("noapi"));
    var used = "";
    return cred(need).then(function (c) {
      used = c.slice(0, 2);
      var h = Object.assign({ Authorization: "Bearer " + c }, headers || {});
      if (body && !(body instanceof Blob) && !(body instanceof Uint8Array)) { body = JSON.stringify(body); h["Content-Type"] = "application/json"; }
      return fetch(API + path, { method: method, headers: h, body: body, cache: "no-store" }).catch(function () { throw err("red"); });
    }).then(function (r) {
      if (r.status === 401 && (used === "u:" || used === "c:")) {   // 2.7: ya no es organizador (o la clave común se retiró): se sigue como tuno
        if (used === "u:") Tunos.demoted(); else lsDel(COLLAB);
        IDX = null; if (X.roleChanged) X.roleChanged();
        if (need === "collab") throw err("collab");
        return api(method, path, need, body, headers);
      }
      if (!r.ok) throw err("http", r.status);
      return r;
    });
  }
  function seal(obj, ad) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: te.encode(ad) }, X.session().key, te.encode(JSON.stringify(obj)))
      .then(function (ct) { return { iv: Vault.b64(iv), ct: Vault.b64(ct) }; });
  }
  function open(box, ad) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv), additionalData: te.encode(ad) }, X.session().key, unb64(box.ct))
      .then(function (b) { return JSON.parse(td.decode(b)); });
  }

  /* ---------------------------------------------------------------- índice */
  var NT = {}, resumed = false, IDX = null, IDXAT = 0, loading = null, used = 0, quota = 0;
  function loadIndex(force) {
    if (!API) return Promise.resolve([]);
    if (IDX && !force && Date.now() - IDXAT < 60000) return Promise.resolve(IDX);
    if (loading) return loading;
    loading = registerRead().then(function () { return api("GET", "/index"); }).then(function (r) { return r.json(); }).then(function (j) {
      used = j.used; quota = j.quota; NT = j.nt || {};
      return Promise.all(j.items.map(function (m) {
        return open(m.box, "m:" + m.id).then(function (d) {
          var it = Object.assign({}, m, d);
          return m.delreq ? open(m.delreq.box, "d:" + m.id).then(function (q) { it.reason = q.reason; it.reqBy = q.by; return it; }, function () { return it; }) : it;
        }, function () { return null; });
      }));
    }).then(function (list) {
      IDX = list.filter(Boolean); IDXAT = Date.now(); loading = null; if (!resumed && canUpload()) { resumed = true; setTimeout(Notas.resume, 800); } return IDX;
    }, function (e) { loading = null; throw e; });
    return loading;
  }
  /* El administrador registra (sin mostrar nada) el token de lectura de la clave actual del cancionero. */
  function registerRead() {
    if (!adminW() || registered === X.session().raw) return Promise.resolve();
    return readToken().then(sha256hex).then(function (h) { return api("PUT", "/auth", "admin", { read: h }); })
      .then(function () { registered = X.session().raw; }, function () { /* se reintenta en la próxima carga */ });
  }
  function itemsOf(song, all) {
    return (IDX || []).filter(function (m) { return (m.song === song || (ALIAS[song] && m.song === ALIAS[song])) && (all || !m.deleted); }).sort(function (a, b) {
      return (b.ref - a.ref) || (CAT[a.kind].map(function (x) { return x[0]; }).indexOf(a.cat) - CAT[b.kind].map(function (x) { return x[0]; }).indexOf(b.cat)) || a.created - b.created;
    });
  }
  function isNew(m) { return Date.now() - m.created < 14 * 86400000; }
  function label(m) { return (m.ref ? "★ " : "") + m.title + (m.inst ? " · " + m.inst : ""); }

  /* ---------------------------------------------------------------- descarga y descifrado */
  var urls = {}, order = [], blobs = {};
  /* Tipo real del archivo según sus primeros bytes (algunos navegadores no abren un audio si el tipo declarado es raro, p. ej. «audio/x-m4a»). */
  function sniff(u8, fallback) {
    var t = function (o, s) { for (var i = 0; i < s.length; i++) if (u8[o + i] !== s.charCodeAt(i)) return false; return true; };
    if (u8.length < 12) return fallback;
    if (t(4, "ftyp")) return /^video\//.test(fallback || "") ? fallback : "audio/mp4";
    if (t(0, "ID3") || (u8[0] === 0xFF && (u8[1] & 0xE0) === 0xE0 && (u8[1] & 0x06) !== 0)) return "audio/mpeg";
    if (t(0, "OggS")) return "audio/ogg";
    if (t(0, "RIFF") && t(8, "WAVE")) return "audio/wav";
    if (t(0, "fLaC")) return "audio/flac";
    if (u8[0] === 0xFF && (u8[1] & 0xF6) === 0xF0) return "audio/aac";
    if (t(0, "%PDF")) return "application/pdf";
    return fallback;
  }
  function fileURL(m, onProgress) {
    if (urls[m.id]) return Promise.resolve(urls[m.id]);
    return api("GET", "/f/" + m.id).then(function (r) {
      var total = +r.headers.get("Content-Length") || m.size, got = 0, parts = [];
      if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { return new Uint8Array(b); });
      var rd = r.body.getReader();
      var pump = function () {
        return rd.read().then(function (x) {
          if (x.done) { var out = new Uint8Array(got), o = 0; parts.forEach(function (p) { out.set(p, o); o += p.length; }); return out; }
          parts.push(x.value); got += x.value.length; if (onProgress) onProgress(got / total); return pump();
        });
      };
      return pump();
    }).then(function (u8) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12), additionalData: te.encode("f:" + m.id) }, X.session().key, u8.subarray(12))
        .catch(function () { throw err("descifrar"); });
    }).then(function (plain) {
      var bl = new Blob([plain], { type: sniff(new Uint8Array(plain, 0, Math.min(16, plain.byteLength)), m.mime || "application/octet-stream") });
      var u = URL.createObjectURL(bl);
      urls[m.id] = u; blobs[m.id] = bl; order.push(m.id);
      var keep = order.filter(function (k) { return k === curAudio || k === curDoc || k === m.id; });
      var rest = order.filter(function (k) { return keep.indexOf(k) < 0; });
      while (rest.length + keep.length > 8) { var o = rest.shift(); URL.revokeObjectURL(urls[o]); delete urls[o]; delete blobs[o]; delete pdfDocs[o]; }
      order = rest.concat(keep);
      return u;
    });
  }

  /* ---------------------------------------------------------------- estado por canción (solo este dispositivo) */
  function st() { try { return JSON.parse(lsGet(STUDY) || "{}"); } catch (e) { return {}; } }
  function stSet(song, patch) { var s = st(); s[song] = Object.assign(s[song] || {}, patch); if (patch.doc && patch.inst !== undefined) s._inst = patch.inst; lsSet(STUDY, JSON.stringify(s)); }

  /* ---------------------------------------------------------------- modo estudio */
  var song = "", on = false, curAudio = "", curDoc = "guitar", zoom = 1, A = null, B = null, loop = false, raf = 0, saveT = 0;
  var audio = null;
  function el(id) { return $(id); }

  function setSong(id) {
    if (song && song !== id) leave();
    song = id;
    if (!API) { el("studyBtn").hidden = true; return; }
    el("studyBtn").hidden = false;
    loadIndex().then(function () { if (song === id) { badge(); if (on) render(); } }, function (e) { if (song === id && on) msg(explain(e), true); });
    if (on) render();
  }
  function badge() {
    var l = itemsOf(song), na = l.filter(function (m) { return m.kind === "a"; }).length, nd = l.length - na;
    var b = el("studyBtn"); b.querySelector(".n").textContent = l.length ? String(l.length) : "";
    b.setAttribute("aria-label", "Modo estudio: " + na + " audios, " + nd + " documentos");
    /* 2.0 · Botón grande «Audios y partituras» en la ficha (abre el modo estudio). */
    var p = el("rinfo").querySelector(".studybig");
    if ((l.length || canUpload()) && !p) { p = document.createElement("button"); p.type = "button"; p.className = "studybig"; p.onclick = function () { toggle(true); }; el("rinfo").insertBefore(p, el("rinfo").firstChild); }
    if (p) {
      if (!l.length && !canUpload()) p.remove();
      else p.innerHTML = '<span class="sbi" aria-hidden="true">🎧</span><span><b>Audios y partituras</b><small>' +
        (l.length ? na + " audio" + (na === 1 ? "" : "s") + " · " + nd + (nd === 1 ? " partitura o documento" : " partituras y documentos") + (l.some(function (m) { return Notas.isNew(m.id); }) ? " · ✏️ anotaciones nuevas" : l.some(isNew) ? " · hay novedades" : "") : "Aún no hay: toca para añadir") + "</small></span>";
    }
  }
  function toggle(v) {
    on = v === undefined ? !on : v;
    el("reader").classList.toggle("studying", on);
    el("studyBtn").setAttribute("aria-pressed", on ? "true" : "false");
    el("study").hidden = !on; el("player").hidden = !on; el("pgNav").hidden = !on;
    menu(false); if (!on) { full(false); setMini(false); } bars(true);
    sideMode(); playerOpen(); dockLayout();
    if (on) { render(); if (!IDX) { msg("Cargando audios y partituras…"); el("stEmpty").hidden = true;
      loadIndex().then(function () { msg(""); badge(); render(); }, function (e) { msg(explain(e), true); el("stEmpty").hidden = true; }); } }
    else { pause(); showDoc("guitar", true); }
  }
  function leave() {
    pause(); A = B = null; loop = false; curAudio = ""; curDoc = "guitar";
    if (audio) { aTry++; clearTimeout(aTimer); audio.removeAttribute("src"); audio.load(); }
    dropMedia();
    el("host").hidden = false; el("stDocHost").innerHTML = ""; el("stDocHost").hidden = true;
  }
  function msg(t, bad) { var m = el("stMsg"); m.textContent = t || ""; m.className = "status" + (bad ? " bad" : ""); }

  function render() {
    var l = itemsOf(song), auds = l.filter(function (m) { return m.kind === "a"; }), docs = l.filter(function (m) { return m.kind === "d"; });
    var mem = st()[song] || {}, inst = st()._inst;
    // documentos
    if (curDoc !== "guitar" && !docs.some(function (m) { return m.id === curDoc; })) curDoc = "guitar";
    if (!el("stDoc").dataset.song || el("stDoc").dataset.song !== song) {
      el("stDoc").dataset.song = song;
      var want = mem.doc || (inst && (docs.filter(function (m) { return m.inst === inst; })[0] || {}).id) || "guitar";
      curDoc = want === "guitar" || docs.some(function (m) { return m.id === want; }) ? want : "guitar";
      zoom = mem.zoom || 1;
    }
    el("stDoc").innerHTML = '<option value="guitar">Guitarra y letra (ficha)</option>' + docs.map(function (m) {
      return '<option value="' + m.id + '">' + X.esc(label(m)) + (Notas.isNew(m.id) ? " · ✏️ anotaciones nuevas" : isNew(m) ? " · nuevo" : "") + "</option>";
    }).join("");
    el("stDoc").value = curDoc;
    // audios
    el("plAudio").innerHTML = auds.length ? auds.map(function (m) {
      return '<option value="' + m.id + '">' + X.esc(label(m) + " · " + catName("a", m.cat)) + (isNew(m) ? " · nuevo" : "") + "</option>";
    }).join("") : '<option value="">Sin audios todavía</option>';
    el("plAudio").disabled = !auds.length;
    qa("#player .ctrls button, #player .speeds button, #plSeek").forEach(function (b) { b.disabled = !auds.length; });
    if (!auds.some(function (m) { return m.id === curAudio; })) {
      var a0 = auds.filter(function (m) { return m.id === mem.audio; })[0] || auds[0];
      if (a0) selectAudio(a0.id, mem.audio === a0.id ? mem.t : 0); else { curAudio = ""; updTime(); }
    } else el("plAudio").value = curAudio;
    el("stUpload").hidden = !canUpload();
    el("stFav").setAttribute("aria-pressed", el("fav").getAttribute("aria-pressed"));
    el("stEmpty").hidden = !!l.length;
    el("stEmpty").textContent = "Aún no hay audios ni partituras para esta canción." + (canUpload() ? " Pulsa ⋯ › «Subir» para añadir el primero." : "");
    setRate(mem.rate || 1, true);
    showDoc(curDoc);
    if (!el("stFiles").hidden) renderFiles();
  }

  function showDoc(id, quiet) {
    curDoc = id;
    if (id !== "guitar" && !quiet && window.Sync) Sync.run(false);   // 2.5: al abrir una partitura, traer mis notas
    var host = el("stDocHost"), nd = (IDX || []).filter(function (x) { return x.id === id; })[0], can = !!nd && (/pdf/.test(nd.mime) || /^image\//.test(nd.mime));
    if (Notas.doc() !== id) Notas.stop();   // 2.4: al cambiar de partitura se deja de anotar
    el("ntBtn").hidden = !can; el("stNotes").hidden = !can;
    staves = []; el("ntInfo").hidden = true;
    if (id === "guitar") { el("host").hidden = false; host.hidden = true; host.innerHTML = ""; zoomButtons(); if (!quiet) { stSet(song, { doc: "guitar", inst: "Guitarra" }); X.layout(); } return; }
    var m = (IDX || []).filter(function (x) { return x.id === id; })[0]; if (!m) return showDoc("guitar");
    stSet(song, { doc: id, inst: m.inst || "" });
    el("host").hidden = true; host.hidden = false; zoomButtons();
    host.innerHTML = '<p class="stload">Abriendo «' + X.esc(m.title) + '»…</p>';
    fileURL(m, function (p) { if (curDoc === id) host.firstChild.textContent = "Descargando… " + Math.round(p * 100) + " %"; }).then(function (u) {
      if (curDoc !== id) return;
      if (/pdf/.test(m.mime)) return renderPDF(u, host, id);
      if (/^image\//.test(m.mime)) {
        host.innerHTML = '<div class="stpage"><img alt="' + X.esc(m.title) + '" src="' + u + '"></div>';
        var im = host.querySelector("img"); im.onload = function () { applyZoom(true); findStaves(im); Notas.page(im, id, 1); };
        return;
      }
      host.innerHTML = '<div class="stother"><p><b>' + X.esc(m.title) + "</b></p><p>" + X.esc(m.desc || "") + '</p><p>Este formato no se puede ver dentro de la app.</p><p><a class="btnlink" download="' + X.esc(m.name || m.title) + '" href="' + u + '">Descargar «' + X.esc(m.name || m.title) + "»</a></p></div>";
    }).catch(function (e) { if (curDoc === id) host.innerHTML = '<p class="status bad">' + X.esc(explain(e)) + "</p>"; });
  }
  /* Imprimir lo que se está viendo: la ficha, o la partitura (PDF o imagen) página a página, en A4. */
  function printDoc() {
    if (curDoc === "guitar") { X.printSong(); return; }
    var m = (IDX || []).filter(function (x) { return x.id === curDoc; })[0]; if (!m) return;
    if (!/pdf/.test(m.mime) && !/^image\//.test(m.mime)) { X.toast("Este archivo no se puede imprimir desde la app"); return; }
    X.toast("Preparando la partitura para imprimir…");
    fileURL(m).then(function (u) {
      if (/^image\//.test(m.mime)) return Notas.has(m.id).then(function (h) {
        if (!h) return ['<div class="ppage"><img alt="" src="' + u + '"></div>'];
        return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = u; }).then(function (im) {
          var k = Math.min(1, 2400 / im.naturalWidth), cv = document.createElement("canvas"); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
          var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
          return Notas.paint(cx, m.id, 1, cv.width).then(function () { return ['<div class="ppage"><img alt="" src="' + cv.toDataURL("image/jpeg", 0.92) + '"></div>']; });
        });
      });
      var base = new URL("vendor/pdfjs/", document.baseURI).href;
      return pdfjs().then(function (lib) {
        if (!pdfDocs[m.id]) pdfDocs[m.id] = fetch(u).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
          return lib.getDocument({ data: new Uint8Array(b), cMapUrl: base + "cmaps/", cMapPacked: true, standardFontDataUrl: base + "standard_fonts/", isEvalSupported: false }).promise;
        });
        return pdfDocs[m.id];
      }).then(function (doc) {
        var out = [], n = 1;
        var next = function () {
          if (n > doc.numPages) return out;
          return doc.getPage(n).then(function (pg) {
            var vp0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(2.5, 1800 / vp0.width) });
            var cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
            var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
            return pg.render({ canvasContext: cx, viewport: vp }).promise.then(function () { return Notas.paint(cx, m.id, n, cv.width); }).then(function () {
              out.push('<div class="ppage"><img alt="Página ' + n + '" src="' + cv.toDataURL("image/jpeg", 0.92) + '"></div>'); n++; return next();
            });
          });
        };
        return next();
      });
    }).then(function (pages) {
      X.printNow(pages.join(""), "Partitura «" + X.esc(m.title) + "»: " + pages.length + (pages.length === 1 ? " página." : " páginas."));
    }).catch(function () { X.toast("No se pudo preparar la partitura para imprimir"); });
  }
  var pdfLib = null, pdfDocs = {};
  function pdfjs() {
    if (pdfLib) return pdfLib;
    var base = new URL("vendor/pdfjs/", document.baseURI).href;
    pdfLib = import(base + "pdf.min.mjs").then(function (lib) { lib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs"; return lib; });
    pdfLib.catch(function () { pdfLib = null; });
    return pdfLib;
  }
  function renderPDF(u, host, id) {
    var base = new URL("vendor/pdfjs/", document.baseURI).href;
    return pdfjs().then(function (lib) {
      if (!pdfDocs[id]) pdfDocs[id] = fetch(u).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
        return lib.getDocument({ data: new Uint8Array(b), cMapUrl: base + "cmaps/", cMapPacked: true, standardFontDataUrl: base + "standard_fonts/", isEvalSupported: false }).promise;
      });
      return pdfDocs[id];
    }).then(function (doc) {
      if (curDoc !== id) return;
      host.innerHTML = ""; host.classList.toggle("multi", zoom < 1);
      var width = Math.round(baseW() * zoom), dpr = Math.min(window.devicePixelRatio || 1, 3);
      var n = 1, next = function () {
        if (n > doc.numPages || curDoc !== id) return;
        return doc.getPage(n).then(function (pg) {
          var vp0 = pg.getViewport({ scale: 1 }), scale = width / vp0.width;
          var px = Math.min(dpr, 4096 / width, 16e6 / (width * width * vp0.height / vp0.width));   // límite de memoria de iOS
          var vp = pg.getViewport({ scale: scale * px });
          var cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
          cv.style.width = Math.floor(width) + "px"; cv.setAttribute("aria-label", "Página " + n + " de " + doc.numPages);
          var wrap = document.createElement("div"); wrap.className = "stpage"; wrap.appendChild(cv); host.appendChild(wrap); Notas.page(cv, id, n);
          n++;
          if (n === 2) pageAspect = vp0.height / vp0.width;
          return pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise.then(function () { findStaves(cv); return next(); });
        });
      };
      return next();
    }).catch(function () { if (curDoc === id) host.innerHTML = '<p class="status bad">No se pudo mostrar el PDF en este dispositivo.</p><p><a class="btnlink" download href="' + u + '">Descargar el PDF</a></p>'; });
  }
  /* ---------------------------------------------------------------- zoom (0,4× a 3×; por debajo de 1× caben varias páginas a lo ancho) */
  var ZS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5, 1.75, 2, 2.5, 3], pageAspect = 1.414;
  function baseW() { var h = el("stDocHost"); return Math.min(h.clientWidth || window.innerWidth, 1400); }
  function clampZ(z) { return Math.max(0.4, Math.min(3, Math.round(z * 100) / 100)); }
  function zoomButtons() {
    var g = curDoc === "guitar";
    el("stZoomOut").disabled = !g && zoom <= 0.4; el("stZoomIn").disabled = !g && zoom >= 3;
    el("stZoomOut").setAttribute("aria-label", g ? "Letra más pequeña" : "Reducir partitura");
    el("stZoomIn").setAttribute("aria-label", g ? "Letra más grande" : "Ampliar partitura");
  }
  function stepZoom(d) {
    if (curDoc === "guitar") { X.fontStep(d); return; }
    var i = 0; while (i < ZS.length - 1 && ZS[i] < zoom - 0.001) i++;
    var cur = Math.abs(ZS[i] - zoom) < 0.001 ? i : (d > 0 ? i - 1 : i);
    zoom = ZS[Math.max(0, Math.min(ZS.length - 1, cur + d))]; applyZoom();
  }
  function applyZoom(quiet) {
    var host = el("stDocHost"), img = host.querySelector("img");
    if (img) { img.style.width = Math.round(baseW() * zoom) + "px"; host.classList.toggle("multi", zoom < 1); }
    else if (curDoc !== "guitar" && !quiet) showDoc(curDoc, true);
    zoomButtons();
    if (!quiet) stSet(song, { zoom: zoom });
  }
  function visArea() {
    var top = Notas.active() ? el("ntBar").getBoundingClientRect().bottom : full.on ? 0 : el("reader").querySelector(".rbar").getBoundingClientRect().bottom, bot = window.innerHeight;
    var dk = el("dock").getBoundingClientRect(); if (dk.height && !el("reader").classList.contains("pside")) bot = Math.min(bot, dk.top);
    return { top: Math.max(0, top), bot: bot };
  }
  /* Página entera: que una página quepa a lo alto en lo que se ve. */
  function fitPage() {
    if (curDoc === "guitar") { X.fontFit(); return; }
    var v = visArea(), img = el("stDocHost").querySelector("img"), asp = img && img.naturalWidth ? img.naturalHeight / img.naturalWidth : pageAspect;
    zoom = clampZ((v.bot - v.top - 16) / asp / baseW()); applyZoom();
    setTimeout(function () { var p = el("stDocHost").querySelector(".stpage"); if (p) window.scrollTo(0, window.scrollY + p.getBoundingClientRect().top - v.top - 6); }, 400);
  }
  function fitWidth() { if (curDoc === "guitar") { X.fontFit(); return; } zoom = 1; applyZoom(); }
  /* Pellizco (móvil), ⌘/Ctrl + rueda y gesto del trackpad (Mac): vista previa al momento y redibujo al soltar. */
  function bindPinch() {
    var host = el("stDocHost"), d0 = 0, z0 = 1, live = 1, t = 0;
    var preview = function (f) { live = f; host.style.transformOrigin = "50% 0"; host.style.transform = "scale(" + f + ")"; };
    var commit = function () { host.style.transform = ""; var z = clampZ(z0 * live); live = 1; if (Math.abs(z - zoom) > 0.01) { zoom = z; applyZoom(); } };
    var dist = function (e) { var a = e.touches[0], b = e.touches[1]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
    host.addEventListener("touchstart", function (e) { if (e.touches.length === 2) { d0 = dist(e); z0 = zoom; } }, { passive: true });
    host.addEventListener("touchmove", function (e) { if (e.touches.length === 2 && d0) { e.preventDefault(); preview(clampZ(z0 * dist(e) / d0) / z0); } }, { passive: false });
    host.addEventListener("touchend", function (e) { if (d0 && e.touches.length < 2) { d0 = 0; commit(); } });
    host.addEventListener("wheel", function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); if (!t) z0 = zoom;
      preview(clampZ(z0 * live * Math.exp(-e.deltaY / 200)) / z0);
      clearTimeout(t); t = setTimeout(function () { t = 0; commit(); }, 250);
    }, { passive: false });
    host.addEventListener("gesturestart", function (e) { e.preventDefault(); z0 = zoom; });
    host.addEventListener("gesturechange", function (e) { e.preventDefault(); preview(clampZ(z0 * e.scale) / z0); });
    host.addEventListener("gestureend", function (e) { e.preventDefault(); commit(); });
  }

  /* ---------------------------------------------------------------- pasar página */
  /* Localiza los pentagramas (5–6 rayas horizontales seguidas) de cada página para que ▼ deje arriba el último que se veía. */
  var staves = [];
  function findStaves(src) {
    try {
      var sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, k = Math.min(1, 1600 / sw), W = Math.round(sw * k), H = Math.round(sh * k);
      if (!W || !H) return;
      var c = document.createElement("canvas"); c.width = W; c.height = H; var g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(src, 0, 0, W, H);
      var d = g.getImageData(0, 0, W, H).data, rows = [], lines = [], step = 3;
      for (var y = 0; y < H; y++) { var n = 0, t = 0; for (var x = 0; x < W; x += step) { var i = (y * W + x) * 4; t++; if (d[i] + d[i + 1] + d[i + 2] < 420) n++; } rows.push(n / t); }
      for (y = 0; y < H; y++) if (rows[y] > 0.4) { var y1 = y; while (y1 + 1 < H && rows[y1 + 1] > 0.4) y1++; lines.push((y + y1) / 2); y = y1; }
      var out = [], grp = [];
      var flush = function () { if (grp.length >= 4) { var sp = (grp[grp.length - 1] - grp[0]) / (grp.length - 1); out.push([Math.max(0, grp[0] - sp * 2.2) / H, Math.min(H, grp[grp.length - 1] + sp * 2.2) / H]); } grp = []; };
      lines.forEach(function (l) { if (grp.length && l - grp[grp.length - 1] > H * 0.025) flush(); grp.push(l); }); flush();
      src.dataset.staves = JSON.stringify(out);
    } catch (e) { /* imagen protegida o sin memoria: se pasa por pantallas */ }
  }
  function units() {
    var list = [];
    if (curDoc === "guitar") {
      qa("#host .stitle, #host .dgrow, #host .st").forEach(function (n) { var r = n.getBoundingClientRect(); list.push([r.top, r.bottom]); });
      return list;
    }
    qa("#stDocHost canvas, #stDocHost img").forEach(function (n) {
      var r = n.getBoundingClientRect(), sv = n.dataset.staves ? JSON.parse(n.dataset.staves) : [];
      sv.forEach(function (s) { list.push([r.top + s[0] * r.height, r.top + s[1] * r.height]); });
    });
    return list.sort(function (a, b) { return a[0] - b[0]; });
  }
  function turn(dir) {
    var v = visArea(), h = v.bot - v.top, u = units(), side = el("stDocHost").classList.contains("multi") && qa("#stDocHost .stpage").length > 1;
    var fully = side ? [] : u.filter(function (x) { return x[0] >= v.top - 2 && x[1] <= v.bot + 2 && x[1] - x[0] < h; });
    var dy;
    if (dir > 0) { var L = fully[fully.length - 1]; dy = L && L[0] > v.top + 20 ? L[0] - v.top - 6 : h * 0.85; }
    else { var F = fully[0]; dy = F && F[1] < v.bot - 20 ? F[1] - v.bot + 6 : -h * 0.85; }
    window.scrollBy({ top: dy, behavior: "smooth" });
  }
  function tapTurnOn() { return lsGet("derechoMurcia.tapturn") === "1"; }
  function bindTurn() {
    el("pgDown").onclick = function () { turn(1); };
    el("pgUp").onclick = function () { turn(-1); };
    var sx = 0, sy = 0, moved = false;
    ["stDocHost", "host"].forEach(function (id) {
      el(id).addEventListener("pointerdown", function (e) { sx = e.clientX; sy = e.clientY; moved = false; });
      el(id).addEventListener("pointermove", function (e) { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 12) moved = true; });
      el(id).addEventListener("click", function (e) {
        if (!on || !tapTurnOn() || moved || Notas.blocks(e) || e.target.closest("a,button,select,input")) return;
        var v = visArea(), f = (e.clientY - v.top) / (v.bot - v.top);
        if (f > 0.66) turn(1); else if (f < 0.33) turn(-1);
      });
    });
  }

  /* ---------------------------------------------------------------- menú ⋯, pantalla completa, reproductor al lado */
  function menu(v) { var m = el("stMenu"); v = v === undefined ? m.hidden : v; m.hidden = !v; el("stMenuBtn").setAttribute("aria-expanded", v ? "true" : "false"); }
  function full(v) {
    full.on = v === undefined ? !full.on : !!v;
    document.body.classList.toggle("stfull", full.on); el("fsExit").hidden = !full.on;
    var de = document.documentElement;
    try {
      if (full.on && de.requestFullscreen && !document.fullscreenElement) de.requestFullscreen().catch(function () {});
      if (!full.on && document.fullscreenElement) document.exitFullscreen().catch(function () {});
    } catch (e) { /* iPhone: solo el modo de la app */ }
    setTimeout(function () { dockLayout(); if (curDoc !== "guitar" && el("stDocHost").querySelector("canvas")) showDoc(curDoc, true); else X.layout(); }, 300);
  }
  full.on = false;
  function sideMode() {
    var want = lsGet("derechoMurcia.pside") === "1", can = window.innerWidth >= 760 && window.innerWidth > window.innerHeight;
    el("reader").classList.toggle("pside", on && want && can);
    el("stSide").setAttribute("aria-pressed", want ? "true" : "false"); el("stSide").hidden = !can;
  }
  function wide() { return window.innerWidth >= 900 || (window.innerWidth > window.innerHeight && window.innerHeight <= 520); }
  /* Móvil en horizontal: lo desplegado del reproductor flota encima, no se recuerda y se cierra al tocar fuera. */
  function phoneLand() { return window.innerWidth > window.innerHeight && window.innerHeight <= 520; }
  function playerOpen(v) {
    if (phoneLand()) {
      var o2 = v === undefined ? el("player").classList.contains("open") : !!v;
      el("player").classList.toggle("open", o2); el("plMore").setAttribute("aria-expanded", o2 ? "true" : "false");
      if (!o2 || v !== undefined) bars(true);
      dockLayout(); return;
    }
    var k = "derechoMurcia.popen." + (window.innerWidth >= 900 ? "w" : "n");
    if (v !== undefined) lsSet(k, v ? "1" : "0");
    var o = lsGet(k); o = o === null ? window.innerWidth >= 900 : o === "1";
    el("player").classList.toggle("open", o); el("plMore").setAttribute("aria-expanded", o ? "true" : "false");
    dockLayout();
  }
  /* Alto del reproductor/metrónomo para que la partitura no quede debajo. */
  /* Reproductor escondido en un botón flotante (▶) para dejar toda la pantalla a la partitura. */
  var mini = false;
  function setMini(v) {
    mini = !!v && on;
    el("dock").classList.toggle("mini", mini); el("plMini").hidden = !mini;
    if (mini) playerOpen(false);
    updTime(); dockLayout();
  }
  /* En horizontal, la cabecera y el reproductor se esconden al bajar por la partitura y vuelven al subir. */
  var lastY = 0;
  function bars(show) { document.body.classList.toggle("lshide", !show); }
  function onScroll() {
    var y = window.scrollY || 0, dy = y - lastY; lastY = y;
    if (!on || !phoneLand() || el("reader").hidden || Notas.active()) { bars(true); return; }
    if (y < 40 || dy < -10) bars(true);
    else if (dy > 10 && !el("player").classList.contains("open") && el("stMenu").hidden && el("rmenu").hidden) bars(false);
  }
  function dockLayout() {
    requestAnimationFrame(function () {
      var h = el("reader").classList.contains("pside") || mini ? 0 : el("dock").getBoundingClientRect().height || 0;
      document.documentElement.style.setProperty("--dockh", Math.ceil(h) + "px");
      var rb = el("reader").querySelector(".rbar"); if (rb) document.documentElement.style.setProperty("--rbarh", Math.ceil(rb.getBoundingClientRect().height) + "px");
    });
  }

  /* ---------------------------------------------------------------- reproductor */
  /* Abrir un audio. Primero tal cual (enlace interno «blob:»); si el navegador no lo abre en unos segundos (le pasa a Edge en
     Android), se sirve el mismo audio desde una dirección normal de la app a través del service worker, con soporte de
     saltos (Range). Si tampoco, se explica y se ofrece descargarlo. La copia temporal se borra al cambiar de audio o salir. */
  var aMode = "", aTimer = 0, aTry = 0;
  var MEDIA_CACHE = "tunapp-media";
  function mediaURL(id) { return new URL("_audio/" + id, document.baseURI).href; }
  function dropMedia() { if (window.caches) caches.delete(MEDIA_CACHE).catch(function () {}); }
  function viaSW(m) {
    if (!window.caches || !navigator.serviceWorker || !navigator.serviceWorker.controller || !blobs[m.id]) return Promise.reject(new Error("sin service worker"));
    var bl = blobs[m.id];
    return caches.delete(MEDIA_CACHE).then(function () { return caches.open(MEDIA_CACHE); }).then(function (c) {
      return c.put(mediaURL(m.id), new Response(bl, { headers: { "Content-Type": bl.type, "Content-Length": String(bl.size) } }));
    }).then(function () { return mediaURL(m.id) + "?t=" + Date.now(); });
  }
  function audioFailed(m, why) {
    clearTimeout(aTimer);
    el("plTime").textContent = "No se pudo abrir";
    var u = urls[m.id], name = (m.name || m.title || "audio").replace(/[\\/:*?"<>|]/g, "");
    var box = el("stMsg"); box.className = "status bad";
    var edge = /\bEdgA?\//.test(navigator.userAgent);
    box.innerHTML = (edge ? "<b>Edge no reproduce estos archivos. Instala la aplicación utilizando Chrome.</b>" :
      "Este navegador no ha podido abrir el audio (" + X.esc(why) + "). En Android, usa la app desde <b>Chrome</b>; en el iPhone, desde <b>Safari</b>.") +
      (u ? ' <a class="btnlink" download="' + X.esc(name) + '" href="' + u + '">Descargar el audio</a>' : "");
  }
  function selectAudio(id, t) {
    pause(); curAudio = id; A = B = null; loop = false; updAB(); clearTimeout(aTimer);
    el("plAudio").value = id;
    var m = (IDX || []).filter(function (x) { return x.id === id; })[0]; if (!m) return;
    stSet(song, { audio: id });
    el("plTime").textContent = "Cargando…";
    fileURL(m, function (p) { if (curAudio === id) el("plTime").textContent = "Descargando " + Math.round(p * 100) + " %"; }).then(function (u) {
      if (curAudio !== id) return;
      var tryN = ++aTry, forced = lsGet("derechoMurcia.audioMode") === "sw";
      var done = false;
      var ok = function () {
        if (done || tryN !== aTry) return; done = true; clearTimeout(aTimer);
        audio.removeEventListener("loadedmetadata", ok); audio.removeEventListener("error", bad);
        if (t && t < audio.duration - 1) audio.currentTime = t; setRate(currentRate(), true); updTime();
        if (aMode === "sw" && !forced) msg("Audio abierto en modo compatible.");
      };
      var bad = function () {
        if (done || tryN !== aTry) return;
        if (aMode === "blob") { fallback(); return; }
        done = true; audio.removeEventListener("loadedmetadata", ok); audio.removeEventListener("error", bad);
        audioFailed(m, "código " + ((audio.error && audio.error.code) || (aMode === "sw" ? "SW" : "?")));
      };
      var fallback = function () {
        if (tryN !== aTry) return;
        clearTimeout(aTimer); aMode = "sw";
        viaSW(m).then(function (su) {
          if (tryN !== aTry) return;
          audio.src = su; audio.load(); aTimer = setTimeout(bad, 8000);
        }).catch(function () { if (tryN === aTry) { done = true; audioFailed(m, "sin modo compatible"); } });
      };
      audio.addEventListener("loadedmetadata", ok); audio.addEventListener("error", bad);
      mediaSession(m);
      if (forced) { aMode = "blob"; fallback(); return; }
      aMode = "blob"; audio.src = u; audio.load(); aTimer = setTimeout(bad, 6000);
    }).catch(function (e) { if (curAudio === id) { el("plTime").textContent = ""; msg(explain(e), true); } });
  }
  function currentRate() { return audio ? audio.playbackRate || 1 : 1; }
  function setRate(r, quiet) {
    r = Math.max(0.5, Math.min(1.25, Math.round(r * 100) / 100));
    if (audio) { audio.playbackRate = r; audio.defaultPlaybackRate = r; audio.preservesPitch = true; audio.webkitPreservesPitch = true; audio.mozPreservesPitch = true; }
    el("plRate").value = String(Math.round(r * 100)); el("plRateOut").textContent = String(r).replace(".", ",") + "×";
    qa("#player [data-rate]").forEach(function (b) { b.setAttribute("aria-pressed", +b.dataset.rate === r ? "true" : "false"); });
    if (!quiet && song) stSet(song, { rate: r });
  }
  function play() {
    if (!audio || !audio.src) return;
    var go = function () {
      var p = audio.play();
      if (p && p.catch) p.catch(function (e) {
        if (e && e.name === "NotAllowedError") msg("Toca ▶ de nuevo para reproducir.", true);
        else if (!audio.readyState) msg("El audio aún no está listo o este navegador no puede abrirlo. Espera un momento y vuelve a tocar ▶.", true);
      });
    };
    if (window.Metro) window.Metro.countIn(go); else go();
  }
  /* 2.1.1 · Safari a veces dice que el audio está en pausa aunque esté sonando (tras saltos o cambios de velocidad):
     la app lleva su propia cuenta y la pausa siempre para, sin preguntar antes al navegador. */
  var playing = false;
  function isOn() { return !!audio && (playing || !audio.paused); }
  function pause() { if (!audio) return; try { audio.pause(); } catch (e) { /* nada */ } playing = false; if (window.Metro && Metro.cancelCountIn) Metro.cancelCountIn(); updTime(); }
  function seek(d) { if (!audio || !audio.duration) return; audio.currentTime = Math.max(0, Math.min(audio.duration - 0.05, audio.currentTime + d)); updTime(); }
  function updTime() {
    if (!audio) return;
    var d = audio.duration || 0, t = audio.currentTime || 0;
    if (curAudio && d) el("plTime").textContent = fmtT(t) + " / " + fmtT(d);
    else if (!curAudio) el("plTime").textContent = "";
    if (!dragging) el("plSeek").value = d ? String(Math.round(t / d * 1000)) : "0";
    var on = isOn();
    el("plPlay").textContent = el("plMiniPlay").textContent = on ? "❚❚" : "▶";
    el("plPlay").setAttribute("aria-label", on ? "Pausa" : "Reproducir"); el("plMiniPlay").setAttribute("aria-label", on ? "Pausa" : "Reproducir");
    if ("mediaSession" in navigator && navigator.mediaSession.setPositionState && d && isFinite(d)) {
      try { navigator.mediaSession.setPositionState({ duration: d, playbackRate: audio.playbackRate, position: Math.min(t, d) }); } catch (e) { /* nada */ }
    }
  }
  function tick() {
    if (loop && A !== null && B !== null && audio.currentTime >= B) audio.currentTime = A;
    updTime();
    raf = isOn() ? requestAnimationFrame(tick) : 0;
  }
  function updAB() {
    el("plA").textContent = A === null ? "A" : "A " + fmtT(A);
    el("plB").textContent = B === null ? "B" : "B " + fmtT(B);
    el("plA").setAttribute("aria-pressed", A !== null ? "true" : "false");
    el("plB").setAttribute("aria-pressed", B !== null ? "true" : "false");
    el("plLoop").setAttribute("aria-pressed", loop ? "true" : "false");
    el("plLoop").textContent = loop ? "Repetir A–B ✓" : "Repetir A–B";
  }
  function mediaSession(m) {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: m.title, artist: X.songTitle(song), album: "Tuna Derecho Murcia",
        artwork: [{ src: new URL("icons/icon-512.png", document.baseURI).href, sizes: "512x512", type: "image/png" }] });
      var h = { play: play, pause: pause, seekbackward: function () { seek(-10); }, seekforward: function () { seek(10); },
        seekto: function (d) { if (d && d.seekTime !== undefined) { audio.currentTime = d.seekTime; updTime(); } } };
      Object.keys(h).forEach(function (k) { try { navigator.mediaSession.setActionHandler(k, h[k]); } catch (e) { /* no admitido */ } });
    } catch (e) { /* nada */ }
  }
  var dragging = false;
  function bindPlayer() {
    audio = el("plEl");
    audio.addEventListener("play", function () { playing = true; if (!raf) raf = requestAnimationFrame(tick); updTime(); });
    audio.addEventListener("playing", function () { playing = true; if (!raf) raf = requestAnimationFrame(tick); updTime(); });
    audio.addEventListener("pause", function () { playing = false; updTime(); remember(); });
    ["ended", "emptied", "error"].forEach(function (ev) { audio.addEventListener(ev, function () { playing = false; }); });
    audio.addEventListener("ended", function () { if (loop && A !== null) { audio.currentTime = A; play(); } updTime(); });
    audio.addEventListener("timeupdate", function () { if (loop && A !== null && B !== null && audio.currentTime >= B) audio.currentTime = A; if (!isOn()) updTime(); clearTimeout(saveT); saveT = setTimeout(remember, 2000); });
    audio.addEventListener("error", function () { if (audio.getAttribute("src")) msg("Este dispositivo no puede reproducir este audio.", true); });
    el("plPlay").onclick = function () { if (isOn()) pause(); else play(); };
    el("plBack").onclick = function () { seek(-10); };
    el("plFwd").onclick = function () { seek(10); };
    el("plAudio").onchange = function () { selectAudio(el("plAudio").value, 0); };
    el("plSeek").addEventListener("input", function () { dragging = true; var d = audio.duration || 0; el("plTime").textContent = fmtT(d * el("plSeek").value / 1000) + " / " + fmtT(d); });
    el("plSeek").addEventListener("change", function () { dragging = false; if (audio.duration) audio.currentTime = audio.duration * el("plSeek").value / 1000; updTime(); });
    el("plRate").addEventListener("input", function () { setRate(el("plRate").value / 100); });
    qa("#player [data-rate]").forEach(function (b) { b.onclick = function () { setRate(+b.dataset.rate); }; });
    el("plA").onclick = function () { if (!audio.duration) return; A = A === null ? audio.currentTime : null; if (A !== null && B !== null && B <= A) B = null; if (A === null) loop = false; updAB(); };
    el("plB").onclick = function () {
      if (!audio.duration) return;
      if (B !== null) { B = null; loop = false; } else if (A !== null && audio.currentTime > A + 0.5) { B = audio.currentTime; loop = true; audio.currentTime = A; }
      else { msg("Marca primero A (inicio) y después B (final), más adelante.", true); return; }
      msg(""); updAB();
    };
    el("plLoop").onclick = function () {
      if (A === null || B === null) { msg("Marca A al inicio del pasaje y B al final para repetirlo.", true); return; }
      loop = !loop; msg(""); updAB(); if (loop && (audio.currentTime < A || audio.currentTime > B)) audio.currentTime = A;
    };
    el("studyBtn").onclick = function () { toggle(); };
    el("stDoc").onchange = function () { showDoc(el("stDoc").value); };
    el("stZoomIn").onclick = function () { stepZoom(1); };
    el("stZoomOut").onclick = function () { stepZoom(-1); };
    el("stMenuBtn").onclick = function () { menu(); };
    el("stUpload").onclick = function () { menu(false); uploadForm(); };
    el("stFilesBtn").onclick = function () { menu(false); var h = el("stFiles").hidden; el("stFiles").hidden = !h; el("stFilesBtn").setAttribute("aria-expanded", h ? "true" : "false"); if (h) { renderFiles(); window.scrollTo(0, 0); } };
    el("stReload").onclick = function () { menu(false); msg("Actualizando…"); loadIndex(true).then(function () { msg(""); badge(); render(); }, function (e) { msg(explain(e), true); }); };
    el("stMetro").onclick = function () { menu(false); window.Metro.open(); };
    el("stTuner").onclick = function () { menu(false); window.Tuner.open(); };
    el("stPrint").onclick = function () { menu(false); printDoc(); };
    Notas.init({ media: window.Media, isAdmin: isAdmin, songTitle: function (id) { return X.songTitle(id); }, log: function (t, u) { Tunos.log(t, u); }, who: function () { return Tunos.name() || lsGet(NAME) || ""; }, onSeen: function () { badge(); }, toast: X.toast, overlay: X.overlay, esc: X.esc, download: X.download, onStop: function () { el("ntBtn").setAttribute("aria-pressed", "false"); } });
    var docMeta = function () { var m = (IDX || []).filter(function (x) { return x.id === curDoc; })[0]; return m ? { id: m.id, title: m.title, song: song } : null; };
    el("ntBtn").onclick = function () {
      if (Notas.active()) { Notas.stop(); return; }
      var m = docMeta(); if (!m) return;
      menu(false); bars(true); playerOpen(false); Notas.start(m); el("ntBtn").setAttribute("aria-pressed", "true");
    };
    el("stNotes").onclick = function () { menu(false); Notas.panel(docMeta()); };
    el("stFitPage").onclick = function () { menu(false); fitPage(); };
    el("stFitWidth").onclick = function () { menu(false); fitWidth(); };
    el("stFull").onclick = function () { menu(false); full(true); };
    el("fsExit").onclick = function () { full(false); };
    el("stSide").onclick = function () { menu(false); lsSet("derechoMurcia.pside", lsGet("derechoMurcia.pside") === "1" ? "0" : "1"); sideMode(); dockLayout(); if (curDoc !== "guitar") showDoc(curDoc, true); else X.layout(); };
    el("stFav").onclick = function () { el("fav").click(); el("stFav").setAttribute("aria-pressed", el("fav").getAttribute("aria-pressed")); };
    el("stReading").onclick = function () { menu(false); el("menuBtn").click(); };
    el("stExit").onclick = function () { menu(false); toggle(false); };
    el("plMore").onclick = function () { playerOpen(!el("player").classList.contains("open")); };
    el("plHide").onclick = function () { setMini(true); };
    el("plMiniOpen").onclick = function () { setMini(false); };
    el("plMiniPlay").onclick = function () { if (isOn()) pause(); else play(); };
    document.addEventListener("click", function (e) {
      if (phoneLand() && el("player").classList.contains("open") && !el("player").contains(e.target)) playerOpen(false);
    }, true);
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("fullscreenchange", function () { if (!document.fullscreenElement && full.on) full(false); });
    bindPinch(); bindTurn();
    if (window.ResizeObserver) new ResizeObserver(dockLayout).observe(el("dock"));
    var rz; window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { sideMode(); playerOpen(); if (on && curDoc !== "guitar" && el("stDocHost").querySelector("canvas")) showDoc(curDoc, true); }, 300); });
    updAB(); setRate(1, true);
  }
  function remember() { if (song && curAudio && audio && audio.duration) stSet(song, { audio: curAudio, t: Math.round(audio.currentTime) }); }
  /* Teclado (ordenador): espacio = reproducir/pausa, ← → = 10 s, A / B / L = pasaje. */
  function key(e) {
    if (on && Notas.key(e)) return true;
    if (on && (e.key === "PageDown" || e.key === "ArrowDown")) { e.preventDefault(); turn(1); return true; }
    if (on && (e.key === "PageUp" || e.key === "ArrowUp")) { e.preventDefault(); turn(-1); return true; }
    if (on && e.key === "Escape" && full.on) { full(false); return true; }
    if (!on || !curAudio) return false;
    if (e.key === " " || e.key === "k") { e.preventDefault(); if (isOn()) pause(); else play(); return true; }
    if (e.key === "ArrowLeft") { seek(-10); return true; }
    if (e.key === "ArrowRight") { seek(10); return true; }
    if (e.key === "a" || e.key === "A") { el("plA").click(); return true; }
    if (e.key === "b" || e.key === "B") { el("plB").click(); return true; }
    if (e.key === "l" || e.key === "L") { el("plLoop").click(); return true; }
    return false;
  }

  /* ---------------------------------------------------------------- lista de archivos y acciones */
  function renderFiles() {
    var l = itemsOf(song, canUpload()), box = el("stFiles");
    if (!l.length) { box.innerHTML = '<p class="count">No hay archivos en esta canción.</p>'; return; }
    box.innerHTML = l.map(function (m) {
      var acts = [];
      acts.push('<button type="button" data-f="open">' + (m.kind === "a" ? "Escuchar" : "Ver") + "</button>");
      if (canUpload()) {   // 2.9: los organizadores, con todos los archivos
        acts.push('<button type="button" data-f="edit">Editar</button>');
        acts.push('<button type="button" data-f="ref">' + (m.ref ? "Quitar «de referencia»" : "Marcar «de referencia»") + "</button>");
        acts.push(m.deleted ? '<button type="button" data-f="restore">Recuperar</button>' : '<button type="button" data-f="trash" class="danger">A la papelera</button>');
        if (m.delreq) acts.push('<button type="button" data-f="keep">Descartar petición</button>');
      }
      return '<div class="fitem' + (m.deleted ? " del" : "") + '" data-id="' + m.id + '"><b>' + X.esc(label(m)) + "</b>" + (isNew(m) ? ' <span class="nuevo">nuevo</span>' : "") +
        '<small>' + X.esc(catName(m.kind, m.cat)) + " · " + fmtMB(m.size) + (m.dur ? " · " + fmtT(m.dur) : "") + " · " + (m.by === "a" ? "admin." : "organiz.") + (m.who ? " " + X.esc(m.who) : "") + " · " + fmtD(m.created) + "</small>" +
        (m.desc ? "<p>" + X.esc(m.desc) + "</p>" : "") +
        (m.deleted ? '<p class="pend">En la papelera desde el ' + fmtD(m.deleted) + " (se borra a los 30 días).</p>" : "") +
        (m.delreq ? '<p class="pend">Borrado pedido' + (m.reqBy ? " por " + X.esc(m.reqBy) : "") + (m.reason ? ": «" + X.esc(m.reason) + "»" : "") + "</p>" : "") +
        '<div class="facts">' + acts.join(" ") + "</div></div>";
    }).join("");
    qa("[data-f]", box).forEach(function (b) {
      b.onclick = function () {
        var id = b.closest("[data-id]").dataset.id, m = (IDX || []).filter(function (x) { return x.id === id; })[0], f = b.dataset.f;
        if (f === "open") { if (m.kind === "a") { selectAudio(id, 0); } else { el("stDoc").value = id; showDoc(id); } window.scrollTo(0, 0); return; }
        if (f === "edit") return editForm(m);
        var body = f === "ref" ? { ref: !m.ref } : f === "trash" ? { deleted: true } : f === "restore" ? { deleted: false } : { delreq: null };
        if (f === "trash" && !window.confirm("¿Mover «" + m.title + "» a la papelera? Deja de verse para toda la tuna. Se puede recuperar durante 30 días en Organizar › Papelera.")) return;
        patch(m, body, "collab").then(function () { logDel(m, f); }, function () { /* ya avisado */ });
      };
    });
  }
  function patch(m, body, need) {
    msg("Guardando…");
    return api("PATCH", "/item/" + m.id, need, body).then(function () { return loadIndex(true); })
      .then(function () { msg("Hecho."); badge(); render(); if (X.refreshAdmin) X.refreshAdmin(); }, function (e) { msg(explain(e), true); throw e; });
  }
  function fields(k, m) {
    m = m || {};
    if (m.inst && INST.indexOf(m.inst) < 0) m = Object.assign({}, m, { inst: "Otros" });   // 2.0.2: «Pandereta» ya no existe
    return '<label for="upCat">Tipo</label><select id="upCat">' + CAT[k].map(function (c) { return '<option value="' + c[0] + '"' + (m.cat === c[0] ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select>" +
      '<label for="upInst">Instrumento o voz</label><select id="upInst">' + INST.map(function (i) { return '<option value="' + i + '"' + (m.inst === i ? " selected" : "") + ">" + (i || "—") + "</option>"; }).join("") + "</select>" +
      '<label for="upTitle">Título</label><input id="upTitle" type="text" maxlength="80" value="' + X.esc(m.title || "") + '">' +
      '<label for="upDesc">Descripción (opcional)</label><textarea id="upDesc" rows="3" maxlength="600">' + X.esc(m.desc || "") + "</textarea>";
  }
  function editForm(m) {
    X.overlay('<div class="ovform"><h2 id="ovTitle">Editar «' + X.esc(m.title) + '»</h2>' + fields(m.kind, m) +
      '<p><button type="button" id="upOk">Guardar</button></p><p><button type="button" data-close>Cancelar</button></p><p id="upMsg" class="status"></p></div>', function (o, close) {
      $("upOk").onclick = function () {
        var t = $("upTitle").value.trim(); if (!t) { $("upMsg").textContent = "Falta el título."; return; }
        var d = { song: m.song, cat: $("upCat").value, inst: $("upInst").value, title: t, desc: $("upDesc").value.trim(), who: m.who, mime: m.mime, name: m.name, dur: m.dur };
        $("upOk").disabled = true;
        seal(d, "m:" + m.id).then(function (box) { return patch(m, { box: box }, "collab"); }).then(function () {
          Tunos.log("Cambió los datos de «" + t + "» (" + X.songTitle(m.song) + ")", { k: "mt", id: m.id, p: { song: m.song, cat: m.cat, inst: m.inst, title: m.title, desc: m.desc, who: m.who, mime: m.mime, name: m.name, dur: m.dur } }); close(); }, function (e) { $("upMsg").textContent = explain(e); $("upOk").disabled = false; });
      };
    });
  }

  /* ---------------------------------------------------------------- subida */
  function kindOf(f) { return /^audio\//.test(f.type) || /\.(m4a|mp3|aac|wav|ogg|opus|caf)$/i.test(f.name) ? "a" : "d"; }
  function mimeOf(f) {
    if (f.type) return f.type;
    var e = (f.name.split(".").pop() || "").toLowerCase();
    return { m4a: "audio/mp4", mp3: "audio/mpeg", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
      doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }[e] || "application/octet-stream";
  }
  /* Fotos: se reducen (lado mayor 2200 px) y se guardan como JPG. Si el navegador no sabe abrirlas (p. ej. HEIC fuera del iPhone), se avisa. */
  function prepareImage(f) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) return Promise.resolve({ blob: f, mime: mimeOf(f), name: f.name });
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        var s = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob(function (b) {
          if (!b) return rej(err("imagen"));
          if (f.type === "image/png" && f.size <= b.size && s === 1) return res({ blob: f, mime: "image/png", name: f.name });   // PNG pequeño: se deja igual
          res({ blob: b, mime: "image/jpeg", name: f.name.replace(/\.[^.]+$/, "") + ".jpg" });
        }, "image/jpeg", 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(u); rej(err("imagen")); };
      img.src = u;
    });
  }
  function duration(blob) {
    return new Promise(function (res) {
      var a = new Audio(), u = URL.createObjectURL(blob), done = function (d) { URL.revokeObjectURL(u); res(d && isFinite(d) ? Math.round(d) : 0); };
      a.preload = "metadata"; a.onloadedmetadata = function () { done(a.duration); }; a.onerror = function () { done(0); };
      setTimeout(function () { done(0); }, 6000); a.src = u;
    });
  }
  /* 2.0 · Subida de varios archivos a la vez: se eligen o se arrastran, se revisan en una lista (tipo, instrumento, título)
     y se suben uno detrás de otro. Si alguno falla queda marcado para reintentarlo; los demás ya están publicados. */
  function guessInst(n) {
    n = n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (/bandurr/.test(n)) return "Bandurria"; if (/laud/.test(n)) return "Laúd"; if (/guitar/.test(n)) return "Guitarra";
    if (/contrabaj|bajo\b/.test(n)) return "Contrabajo"; if (/flaut/.test(n) && !/bandurr|laud|guitar/.test(n)) return "Flauta"; if (/\bvoz|voces|canto|solista|bariton|tenor|soprano|contralto|segunda voz|coro/.test(n)) return "Voz";
    if (/\btodos|tutti|completo|general/.test(n)) return "Todos"; return "";
  }
  function guessCat(k, n) {
    n = n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (k === "a") return /voz|voces/.test(n) ? "voces" : /explica/.test(n) ? "explicacion" : /actuac|directo|en vivo/.test(n) ? "actuacion" : /solo\b|bandurr|laud|guitar|contrabaj/.test(n) ? "instrumento" : "ensayo";
    return /letra/.test(n) ? "letra" : /instruc|coment|nota/.test(n) ? "instrucciones" : /histor/.test(n) ? "historia" : "partitura";
  }
  function uploadForm() {
    if (!canUpload()) { X.toast(explain(err(isAdmin() ? "admin" : "collab"))); return; }
    var files = [], busy = false;
    var opts = function (arr, v, lbl) { return arr.map(function (c) { var val = lbl ? c[0] : c; return '<option value="' + val + '"' + (v === val ? " selected" : "") + ">" + (lbl ? c[1] : (c || "—")) + "</option>"; }).join(""); };
    X.overlay('<div class="ovform upmulti"><h2 id="ovTitle">Subir a «' + X.esc(X.songTitle(song)) + '»</h2>' +
      '<div id="upDrop" class="updrop"><p><b>Elige uno o varios archivos</b><br>o arrástralos aquí desde la carpeta</p>' +
      '<label class="upbtn" for="upFile">Elegir archivos</label><input id="upFile" type="file" multiple accept="audio/*,.m4a,.mp3,.aac,.wav,application/pdf,.pdf,image/*,.doc,.docx,.odt,.txt"></div>' +
      '<div id="upAll" class="upall" hidden><b>Aplicar a todos</b><span><select id="upAllInst" aria-label="Instrumento para todos"><option value="-">Instrumento…</option>' + opts(INST, "-") + '</select>' +
      '<select id="upAllCat" aria-label="Tipo para todos"><option value="-">Tipo…</option><optgroup label="Audios">' + opts(CAT.a, "-", 1) + '</optgroup><optgroup label="Documentos">' + opts(CAT.d, "-", 1) + "</optgroup></select></span></div>" +
      '<ol id="upList" class="uplist"></ol>' +
      '<label for="upWho">Tu nombre</label><input id="upWho" type="text" maxlength="40" value="' + X.esc(lsGet(NAME) || "") + '">' +
      '<p class="count">Audio: hasta 20 MB (M4A o MP3). Documentos: hasta 10 MB (PDF, JPG o PNG; Word solo para descargar). Lo que subas se publica al momento.</p>' +
      '<div class="upfoot"><p id="upMsg" class="status" aria-live="polite"></p><p><button type="button" id="upOk" class="primary" disabled>Subir</button> <button type="button" data-close>Cerrar</button></p></div></div>', function (o, close) {
      var list = $("upList"), uploaded = 0, lastId = null, lastKind = null;
      function label() { var n = files.filter(function (f) { return !f.done; }).length; $("upOk").textContent = n > 1 ? "Subir los " + n : "Subir"; $("upOk").disabled = !n || busy; $("upAll").hidden = files.length < 2; }
      function row(f, i) {
        return '<li class="uprow' + (f.done ? " done" : f.error ? " bad" : "") + '" data-i="' + i + '"><div class="uphead"><span class="upk">' + (f.kind === "a" ? "🎧" : "📄") + '</span>' +
          '<input class="upt" type="text" maxlength="80" aria-label="Título" value="' + X.esc(f.title) + '"' + (f.done ? " disabled" : "") + '>' +
          (f.done ? "" : '<button type="button" class="upx" aria-label="Quitar de la lista">✕</button>') + "</div>" +
          '<div class="upsel"><select class="upc" aria-label="Tipo"' + (f.done ? " disabled" : "") + ">" + opts(CAT[f.kind], f.cat, 1) + '</select>' +
          '<select class="upi" aria-label="Instrumento o voz"' + (f.done ? " disabled" : "") + ">" + opts(INST, f.inst) + "</select></div>" +
          '<small class="upst">' + X.esc(f.name) + " · " + fmtMB(f.file.size) + (f.done ? " · ✅ subido" : f.error ? " · ⚠️ " + X.esc(f.error) : f.prog ? " · " + f.prog : "") + "</small></li>";
      }
      function draw() { list.innerHTML = files.map(row).join(""); label(); }
      function add(fl) {
        Array.prototype.forEach.call(fl, function (file) {
          if (files.some(function (x) { return x.name === file.name && x.file.size === file.size; })) return;
          var k = kindOf(file), base = file.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
          files.push({ file: file, name: file.name, kind: k, title: base, cat: guessCat(k, file.name), inst: guessInst(file.name) });
        });
        draw();
      }
      list.addEventListener("input", function (e) { var li = e.target.closest(".uprow"); if (!li) return; var f = files[+li.dataset.i]; if (e.target.classList.contains("upt")) f.title = e.target.value; });
      list.addEventListener("change", function (e) { var li = e.target.closest(".uprow"); if (!li) return; var f = files[+li.dataset.i];
        if (e.target.classList.contains("upc")) f.cat = e.target.value; if (e.target.classList.contains("upi")) f.inst = e.target.value; });
      list.addEventListener("click", function (e) { if (!e.target.classList.contains("upx") || busy) return; files.splice(+e.target.closest(".uprow").dataset.i, 1); draw(); });
      $("upFile").onchange = function () { add($("upFile").files); $("upFile").value = ""; };
      var drop = $("upDrop");
      ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
      ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
      drop.addEventListener("drop", function (e) { if (e.dataTransfer && e.dataTransfer.files) add(e.dataTransfer.files); });
      $("upAllInst").onchange = function () { var v = this.value; if (v === "-") return; files.forEach(function (f) { if (!f.done) f.inst = v; }); this.value = "-"; draw(); };
      $("upAllCat").onchange = function () { var v = this.value; if (v === "-") return; var k = CAT.a.some(function (c) { return c[0] === v; }) ? "a" : "d";
        files.forEach(function (f) { if (!f.done && f.kind === k) f.cat = v; }); this.value = "-"; draw(); };
      function one(f, who) {
        var id = rid(), kind = f.kind, meta = { song: song, cat: f.cat, inst: f.inst, title: f.title.trim(), desc: "", who: who };
        var prog = function (t) { f.prog = t; var li = list.querySelector('[data-i="' + files.indexOf(f) + '"] .upst'); if (li) li.textContent = f.name + " · " + fmtMB(f.file.size) + " · " + t; };
        prog("preparando…");
        return (kind === "a" ? Promise.resolve({ blob: f.file, mime: mimeOf(f.file), name: f.file.name }) : prepareImage(f.file)).then(function (p) {
          if (p.blob.size > MAX[kind]) throw err("http", 413);
          meta.mime = p.mime; meta.name = p.name;
          return (kind === "a" ? duration(p.blob) : Promise.resolve(0)).then(function (d) { meta.dur = d; return p.blob.arrayBuffer(); });
        }).then(function (buf) {
          prog("cifrando…");
          var iv = crypto.getRandomValues(new Uint8Array(12));
          return Promise.all([crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: te.encode("f:" + id) }, X.session().key, buf), seal(meta, "m:" + id)])
            .then(function (r) { var out = new Uint8Array(12 + r[0].byteLength); out.set(iv, 0); out.set(new Uint8Array(r[0]), 12); return { body: out, box: r[1] }; });
        }).then(function (enc) {
          return cred(adminW() ? "admin" : "collab").then(function (c) { return send(id, enc.body, { kind: kind, box: enc.box }, c, function (p) { prog("subiendo " + Math.round(p * 100) + " %"); }); });
        }).then(function () { f.done = true; f.id = id; f.error = null; uploaded++; lastId = id; lastKind = kind; },
          function (e) { f.error = e && e.kind === "imagen" ? "no se pudo abrir la foto; guárdala como JPG o PDF" : e && e.status === 413 ? "demasiado grande" : explain(e); });
      }
      $("upOk").onclick = function () {
        if (busy) return;
        var todo = files.filter(function (f) { return !f.done; });
        if (todo.some(function (f) { return !f.title.trim(); })) { $("upMsg").className = "status bad"; $("upMsg").textContent = "Falta el título de algún archivo."; return; }
        var who = $("upWho").value.trim(); if (who) lsSet(NAME, who);
        busy = true; label(); $("upMsg").className = "status";
        var n = 0, chain = Promise.resolve();
        todo.forEach(function (f) { chain = chain.then(function () { n++; $("upMsg").textContent = "Subiendo " + n + " de " + todo.length + "…"; return one(f, who); }); });
        chain.then(function () { return uploaded ? loadIndex(true) : null; }).then(function () {
          busy = false; draw(); badge(); render();
          var bad = files.filter(function (f) { return f.error && !f.done; }).length;
          if (!bad) {
            Tunos.log("Subió " + (todo.length > 1 ? todo.length + " archivos" : "«" + todo[0].title.trim() + "»") + " a " + X.songTitle(song), { k: "up", ids: files.filter(function (f) { return f.id; }).map(function (f) { return f.id; }) });
            close(); X.toast(todo.length > 1 ? "Subidos " + todo.length + " archivos" : "Subido: " + todo[0].title.trim());
            if (todo.length === 1 && lastId) { if (lastKind === "a") selectAudio(lastId, 0); else { el("stDoc").value = lastId; showDoc(lastId); } }
          } else { $("upMsg").className = "status bad"; $("upMsg").textContent = (todo.length - bad) + " subidos. " + bad + " con problemas (en rojo): corrígelos y pulsa «Subir» para reintentar, o quítalos de la lista."; }
        });
      };
      label();
    });
  }
  /* PUT con progreso (XMLHttpRequest: fetch no informa del avance de subida). */
  function send(id, body, meta, c, onp) {
    return new Promise(function (res, rej) {
      var x = new XMLHttpRequest();
      x.open("PUT", API + "/item/" + id);
      x.setRequestHeader("Authorization", "Bearer " + c);
      x.setRequestHeader("X-Meta", btoa(JSON.stringify(meta)));
      x.upload.onprogress = function (e) { if (e.lengthComputable) onp(e.loaded / e.total); };
      x.onload = function () { if (x.status >= 200 && x.status < 300) res(); else rej(err("http", x.status)); };
      x.onerror = function () { rej(err("red")); };
      x.send(new Blob([body], { type: "application/octet-stream" }));
    });
  }

  /* ---------------------------------------------------------------- canciones subidas por organizadores (kind "s") */
  function fetchJSON(m) {
    return api("GET", "/f/" + m.id).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
      var u8 = new Uint8Array(b);
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12), additionalData: te.encode("f:" + m.id) }, X.session().key, u8.subarray(12));
    }).then(function (p) { return JSON.parse(td.decode(p)); });
  }
  var SCACHE = {};
  /* Lista de canciones enviadas (sin papelera), con su contenido. */
  function loadSongs(force) {
    if (!API) return Promise.resolve([]);
    return Promise.all([loadIndex(force), cachedSongs()]).then(function (r0) {
      var list = r0[0], ss = list.filter(function (m) { return m.kind === "s" && !m.deleted; });
      return Promise.all(ss.map(function (m) {
        var key = m.id + ":" + (m.edited || m.created);
        if (SCACHE[key]) return Promise.resolve(SCACHE[key]);
        return fetchJSON(m).then(function (song) { var x = { item: m.id, title: m.title, who: m.who || "", by: m.by, created: m.created, edited: m.edited, song: song, cat: m.cat || "cancion", fix: m.fix || "", note: m.note || "" }; SCACHE[key] = x; return x; }, function () { return null; });
      }));
    }).then(function (l) { l = l.filter(Boolean); keepSongs(l); return l; });
  }
  /* 2.9: lo que añaden o corrigen los organizadores vale como el cancionero, así que también tiene que verse sin conexión y nada más
     abrir. Se guarda una copia en el dispositivo, cifrada con la clave del cancionero. */
  var SONGS_CACHE = "tunapp-songs", kept = "", cachedP = null;
  function cachedSongs() {
    if (cachedP) return cachedP;
    if (!window.caches) return (cachedP = Promise.resolve([]));
    return (cachedP = caches.open(SONGS_CACHE).then(function (c) { return c.match("songs.json"); }).then(function (r) { return r ? r.json() : null; })
      .then(function (b) { return b ? open(b, "songs") : []; }).then(function (l) { l.forEach(function (x) { SCACHE[x.item + ":" + (x.edited || x.created)] = x; }); return l; })
      .catch(function () { return []; }));
  }
  function keepSongs(l) {
    var k = songsSig(l); if (!window.caches || k === kept) return; kept = k;
    seal(l, "songs").then(function (b) { return caches.open(SONGS_CACHE).then(function (c) { return c.put("songs.json", new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } })); }); }).catch(function () { kept = ""; });
  }
  function songsSig(l) { return l.map(function (x) { return x.item + ":" + (x.edited || x.created); }).sort().join("|"); }
  /* Enviar (o sustituir, con item) una canción. */
  function sendSong(song, title, who, item, extra, base) {
    if (!canUpload()) return Promise.reject(err(isAdmin() ? "admin" : "collab"));
    var id = item || rid(), iv = crypto.getRandomValues(new Uint8Array(12)), meta = Object.assign({ title: title, who: who, cat: "cancion", mime: "application/json" }, extra || {});
    if (who) lsSet(NAME, who);
    return Promise.all([crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: te.encode("f:" + id) }, X.session().key, te.encode(JSON.stringify(song))), seal(meta, "m:" + id)])
      .then(function (r) {
        var out = new Uint8Array(12 + r[0].byteLength); out.set(iv, 0); out.set(new Uint8Array(r[0]), 12);
        return cred(adminW() ? "admin" : "collab").then(function (c) {
          return new Promise(function (res, rej) {
            var x = new XMLHttpRequest();
            x.open("PUT", API + "/item/" + id);
            x.setRequestHeader("Authorization", "Bearer " + c);
            x.setRequestHeader("X-Meta", btoa(JSON.stringify({ kind: "s", box: r[1], base: base || undefined })));
            if (item) x.setRequestHeader("X-Replace", "1");
            x.onload = function () { if (x.status >= 200 && x.status < 300) { var was = 0; try { was = JSON.parse(x.responseText).was || 0; } catch (e) { /* servidor anterior */ } res({ id: id, was: was }); } else rej(err("http", x.status)); };
            x.onerror = function () { rej(err("red")); };
            x.send(new Blob([out], { type: "application/octet-stream" }));
          });
        });
      }).then(function (id2) { return loadIndex(true).then(function () { return id2; }); });
  }
  /* 2.9 · Versiones de una canción (solo el administrador) */
  function versions(item) {
    return api("GET", "/item/" + item + "/ver", "admin").then(function (r) { return r.json(); }).then(function (j) {
      return Promise.all(j.items.map(function (v) { return open(v.box, "m:" + item).then(function (d) { return { v: v.v, who: d.who || "", title: d.title || "" }; }, function () { return null; }); })).then(function (l) { return { now: j.now, items: l.filter(Boolean) }; });
    });
  }
  function version(item, v) {
    return api("GET", "/item/" + item + "/ver/" + v, "admin").then(function (r) { return r.arrayBuffer(); }).then(function (b) { var u8 = new Uint8Array(b);
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12), additionalData: te.encode("f:" + item) }, X.session().key, u8.subarray(12)); }).then(function (p) { return JSON.parse(td.decode(p)); });
  }
  function logDel(m, f) {
    var n = "«" + m.title + "»" + (m.kind === "s" ? "" : " de " + X.songTitle(m.song));
    if (f === "trash") Tunos.log("Mandó a la papelera " + n, { k: "tr", id: m.id }); else if (f === "restore") Tunos.log("Recuperó de la papelera " + n, { k: "nw", id: m.id });
  }
  /* 2.9 · Papelera de archivos: la ven organizadores y administrador. */
  function trash() { return (IDX || []).filter(function (m) { return m.deleted && m.kind !== "s"; }).sort(function (a, b) { return b.deleted - a.deleted; }); }
  function trashForm() {
    X.overlay('<h2 id="ovTitle">Papelera</h2><p>Audios y partituras borrados. Desaparecen del todo a los 30 días.</p><div id="tpL"></div><p id="tpMsg" class="status" aria-live="polite"></p><p><button type="button" data-close>Cerrar</button></p>', function () {
      var draw = function () {
        var l = trash(); if (!$("tpL")) return;
        $("tpL").innerHTML = l.length ? l.map(function (m) { return '<div class="fitem"><b>' + X.esc(label(m)) + "</b><small>" + X.esc(X.songTitle(m.song)) + " · " + X.esc(catName(m.kind, m.cat)) + " · borrado el " + fmtD(m.deleted) + '</small><div class="facts"><button type="button" data-tp="' + m.id + '">Recuperar</button></div></div>'; }).join("") : "<p><b>Está vacía.</b></p>";
        qa("[data-tp]", $("tpL")).forEach(function (b) { b.onclick = function () {
          var m = l.filter(function (x) { return x.id === b.dataset.tp; })[0]; b.disabled = true;
          api("PATCH", "/item/" + m.id, "collab", { deleted: false }).then(function () { logDel(m, "restore"); return loadIndex(true); }).then(function () { X.toast("«" + m.title + "» recuperado"); draw(); }, function (e) { b.disabled = false; $("tpMsg").textContent = explain(e); });
        }; });
      };
      draw(); loadIndex(true).then(draw, function (e) { if ($("tpMsg")) $("tpMsg").textContent = explain(e); });
    }, { wide: true });
  }
  function trashItem(item) { return api("PATCH", "/item/" + item, "admin", { deleted: true }).then(function () { return loadIndex(true); }); }

  /* ---------------------------------------------------------------- Administrador: edición con su contraseña */
  /* Comprueba con el servidor la credencial derivada de la contraseña de administrador y la guarda en este dispositivo. */
  function adminOn(pw) {
    if (!API || !isAdmin() || !pw) return Promise.resolve(false);
    return Vault.adminCred(pw).then(function (c) {
      return fetch(API + "/me", { headers: { Authorization: "Bearer a:" + c }, cache: "no-store" }).catch(function () { throw err("red"); }).then(function (r) {
        if (r.status === 401) throw err("admnot");
        if (!r.ok) throw err("http", r.status);
        lsSet(ADMINC, c); IDX = null; registered = null; return true;
      });
    });
  }
  /* Pide la contraseña de administrador (sesiones recordadas, que no la guardan) y activa la edición. */
  function adminPrompt() {
    return X.askPassword("Activar la edición", "Escribe la contraseña de administrador. Solo se pide una vez en este dispositivo.").then(function (pw) {
      if (!pw) return false;
      return X.checkAdmin(pw).then(function (ok) {
        if (!ok) { X.toast("Esa no es la contraseña de administrador."); return false; }
        return adminOn(pw).then(function () { X.toast("Edición de administrador activada"); return true; });
      });
    });
  }

  /* ---------------------------------------------------------------- Ajustes: modo organizador */
  function settingsHTML() {
    if (!API) return "";
    return '<h2>Modo estudio</h2><p><label class="inl"><input type="checkbox" id="stTap"' + (lsGet("derechoMurcia.tapturn") === "1" ? " checked" : "") +
      '> Pasar página tocando la partitura: tocar abajo baja y tocar arriba sube.</label></p>' +
      '<p class="count">También con los botones ▲ ▼, las flechas ↑ ↓ o Av Pág / Re Pág del teclado, o un pedal pasapáginas Bluetooth configurado en esas teclas.</p>' +
      (isAdmin() ? (adminW() ? "" : "<h2>Administrador</h2>" +
        '<p>Para crear eventos, subir audios o editar en este dispositivo, confirma tu contraseña de administrador (solo esta vez).</p><p><button type="button" id="admOn" class="primary">Activar la edición</button></p>') + '<p id="admMsg" class="status" aria-live="polite"></p>' :
      /* 2.8: solo mientras exista la clave común (quien es organizador por su mote lo ve en «Mi mote») */
      (named() || (!lsGet(COLLAB) && !Tunos.keyOn()) ? "" : "<h2>Organizador</h2>" + (isCollab() ? '<p>✅ <b>Modo organizador activo en este dispositivo</b>, con la clave común. Tienes «Organizar» en el inicio.</p>' +
      '<p><button type="button" id="coOff">Desactivar en este dispositivo</button></p>' :
      '<p>Si el administrador te dio la <b>clave de organizador</b>, escríbela aquí.</p>' +
      '<label for="coKey">Clave de organizador</label><div class="pwrow"><input id="coKey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="eye" data-for="coKey" aria-pressed="false" aria-label="Mostrar la clave">Mostrar</button></div>' +
      '<p><button type="button" id="coOn">Activar</button></p>')) + '<p id="coMsg" class="status" aria-live="polite"></p>');
  }
  function bindSettings(rerender) {
    if (!API) return;
    if ($("stTap")) $("stTap").onchange = function () { lsSet("derechoMurcia.tapturn", $("stTap").checked ? "1" : "0"); };
    if ($("admOn")) $("admOn").onclick = function () {
      adminPrompt().then(function (ok) { if (ok) rerender(); }, function (e) { $("admMsg").className = "status bad"; $("admMsg").textContent = explain(e); });
    };
    if ($("coOff")) $("coOff").onclick = function () { lsDel(COLLAB); IDX = null; rerender(); X.roleChanged(); };
    if ($("coOn")) $("coOn").onclick = function () {
      var k = $("coKey").value; if (!k) return;
      $("coMsg").className = "status"; $("coMsg").textContent = "Comprobando…";
      collabCred(k).then(function (c) {
        return fetch(API + "/me", { headers: { Authorization: "Bearer c:" + c }, cache: "no-store" }).catch(function () { throw err("red"); }).then(function (r) {
          if (r.status === 401) { var e = new Error("x"); e.bad = true; throw e; }
          if (!r.ok) throw err("http", r.status);
          lsSet(COLLAB, c); IDX = null; rerender(); X.toast("Modo organizador activado: tienes «Organizar» en el inicio"); X.roleChanged();
        });
      }).catch(function (e) { $("coMsg").className = "status bad"; $("coMsg").textContent = e.bad ? "Esa clave de organizador no es válida." : explain(e); });
    };
  }

  /* ---------------------------------------------------------------- Administración */
  function adminHTML() {
    if (!API) return "";
    return '<div class="box" id="admMedia" data-s="mantenimiento"><b>Audios y documentos</b><p id="amState">Cargando…</p><p id="amMsg2" class="status admstatus" aria-live="polite"></p><div id="amLists"></div></div>' +
      '<div class="box" id="admKey" data-s="accesos"><b>Clave común de organizador</b><p>Forma antigua de dar permiso. Lo normal es nombrar a cada organizador en <a href="#/administrar/tunos">Tunos</a>: así puedes quitar a uno sin cambiar nada a los demás.</p>' +
      '<label for="amK1">Nueva clave de organizador</label><div class="pwrow"><input id="amK1" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false"><button type="button" class="eye" data-for="amK1" aria-pressed="false" aria-label="Mostrar la clave">Mostrar</button></div>' +
      '<label for="amK2">Repítela</label><input id="amK2" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false">' +
      '<p><button type="button" id="amSet">Guardar clave de organizador</button> <button type="button" id="amOff" class="danger">Retirar la clave común</button></p>' +
      '<p id="amMsg" class="status admstatus" aria-live="polite"></p></div>';
  }
  function bindAdmin(box) {
    if (!API || !$("admMedia")) return;
    var out = function (t, bad) { ["amMsg", "amMsg2"].forEach(function (i) { var e = $(i); if (e) { e.className = "status admstatus" + (bad ? " bad" : ""); e.textContent = t; } }); };
    if (!adminW()) { $("amState").innerHTML = X.oldToken && X.oldToken() ? "⚠️ El token de GitHub de este dispositivo está guardado con un formato antiguo. Más abajo, en «Conexión con GitHub», pulsa <b>«Borrar token»</b>, pégalo de nuevo y pulsa <b>«Guardar token»</b>." :
      "⚠️ Para gestionar audios, documentos y la clave de organizador activa la edición con tu contraseña de administrador (Ajustes › Administrador)."; return; }
    var refresh = function () {
      return loadIndex(true).then(function () { return api("GET", "/auth", "admin"); }).then(function (x) { return x.json(); }).then(function (a0) { return [a0]; }).then(function (r) {
        var a = r[0], l = IDX || [], live = l.filter(function (m) { return !m.deleted; });
        $("amState").innerHTML = "✅ Conectado. " + live.length + " archivos · " + fmtMB(used) + " usados de " + fmtMB(quota) + " (" + Math.round(used / quota * 100) + " %).<br>" +
          (a.read ? "Acceso de la tuna activado." : "⚠️ El acceso de la tuna aún no está activado.") + " " + (a.collab ? "Hay clave de organizador." : "No hay clave de organizador: nadie más puede subir.");
        var reqs = l.filter(function (m) { return m.delreq && !m.deleted; }), trash = l.filter(function (m) { return m.deleted; });
        var row = function (m, btns) {
          return '<div class="fitem" data-id="' + m.id + '"><b>' + X.esc(m.title) + "</b><small>" + X.esc(m.kind === "s" ? (m.cat === "correccion" ? "Corrección" : "Canción añadida") : X.songTitle(m.song)) + " · " + X.esc(catName(m.kind, m.cat)) + " · " + fmtMB(m.size) + "</small>" +
            (m.delreq ? '<p class="pend">' + (m.reqBy ? X.esc(m.reqBy) + ": " : "") + "«" + X.esc(m.reason || "") + "»</p>" : "") + '<div class="facts">' + btns + "</div></div>";
        };
        $("amLists").innerHTML = (reqs.length ? "<p><b>Peticiones de borrado</b> (" + reqs.length + ")</p>" : "") + (reqs.map(function (m) { return row(m, '<button type="button" data-a="trash" class="danger">A la papelera</button> <button type="button" data-a="keep">Descartar petición</button>'); }).join("")) +
          "<p><b>Papelera</b> (" + trash.length + ") — se vacía sola a los 30 días.</p>" + (trash.map(function (m) { return row(m, '<button type="button" data-a="restore">Recuperar</button> <button type="button" data-a="purge" class="danger">Borrar ya</button>'); }).join("") || '<p class="count">Vacía.</p>');
        qa("[data-a]", $("amLists")).forEach(function (b) {
          b.onclick = function () {
            var id = b.closest("[data-id]").dataset.id, m = l.filter(function (x) { return x.id === id; })[0], a2 = b.dataset.a;
            if (a2 === "purge") {
              if (!window.confirm("¿Borrar definitivamente «" + m.title + "»? No se puede deshacer.")) return;
              return api("DELETE", "/item/" + id, "admin").then(refresh).then(function () { out("Borrado definitivamente."); }, function (e) { out(explain(e), true); });
            }
            var body = a2 === "trash" ? { deleted: true } : a2 === "restore" ? { deleted: false } : { delreq: null };
            api("PATCH", "/item/" + id, "admin", body).then(refresh).then(function () { out("Hecho."); logDel(m, a2); if (m.kind === "s" && X.songsChanged) X.songsChanged(); if (song) { badge(); if (on) render(); } }, function (e) { out(explain(e), true); });
          };
        });
      }).catch(function (e) { $("amState").textContent = explain(e); });
    };
    X.refreshAdmin = function () { if ($("admMedia")) refresh(); };
    $("amSet").onclick = function () {
      var k = $("amK1").value;
      if (k.length < 8) { out("La clave de organizador debe tener al menos 8 caracteres.", true); return; }
      if (k !== $("amK2").value) { out("Las dos claves no coinciden.", true); return; }
      out("Guardando…");
      collabCred(k).then(sha256hex).then(function (h) { return api("PUT", "/auth", "admin", { collab: h }); })
        .then(function () { $("amK1").value = $("amK2").value = ""; out("Clave de organizador guardada. Las anteriores dejan de valer. Comunícala a los organizadores: la escriben en Ajustes › Organizador."); refresh(); }, function (e) { out(explain(e), true); });
    };
    $("amOff").onclick = function () {
      if (!window.confirm("¿Retirar la clave común de organizador? Los que has nombrado en «Tunos» siguen siéndolo.")) return;
      api("PUT", "/auth", "admin", { collab: null }).then(function () { out("Clave común retirada. Siguen siendo organizadores los que has nombrado en «Tunos»."); refresh(); }, function (e) { out(explain(e), true); });
    };
    refresh();
  }

  /* 2.10 · Versión de las anotaciones de la tuna que tiene el servidor (y canciones con anotaciones sin ver). */
  function noteV(id, v) { if (v) NT[id] = v; return NT[id] || 0; }
  function newNotes(sid) { return itemsOf(sid).some(function (m) { return m.kind === "d" && Notas.isNew(m.id); }); }
  function notesSig() { return Object.keys(NT).filter(function (i) { return Notas.isNew(i); }).sort().map(function (i) { return i + NT[i]; }).join("|"); }
  window.Media = { noteV: noteV, newNotes: newNotes, notesSig: notesSig, printDoc: printDoc, loadIndex: loadIndex, delRequests: function () { return isAdmin() ? (IDX || []).filter(function (m) { return m.delreq && !m.deleted; }).length : 0; },
    openUpload: function () { if (!on) toggle(true); uploadForm(); },
    cachedSongs: cachedSongs, songsSig: songsSig, versions: versions, version: version, trash: trash, trashForm: trashForm, catName: catName,
    enabled: function () { return !!API; }, base: function () { return API; },
    loadSongs: loadSongs, sendSong: sendSong, trashItem: trashItem, canUpload: canUpload, isCollab: isCollab, explain: explain,
    adminOn: adminOn, adminPrompt: adminPrompt, adminReady: adminW, setAliases: function (a) { ALIAS = a || {}; },
    adminSet: function (pw) { return Vault.adminCred(pw).then(function (c) { lsSet(ADMINC, c); IDX = null; }); },
    api: api, seal: seal, unseal: open, registerRead: registerRead,
    who: function () { return lsGet(NAME) || ""; },
    init: function (ctx) { X = ctx; bindPlayer(); },
    song: setSong,
    leave: function () { if (on) toggle(false); leave(); song = ""; },
    key: key,
    relayout: function () { if (on && curDoc === "guitar") X.layout(); },
    dockLayout: function () { dockLayout(); },
    studying: function () { return on; },
    settingsHTML: settingsHTML, bindSettings: bindSettings,
    adminHTML: adminHTML, bindAdmin: bindAdmin,
    reset: function () { NT = {}; resumed = false; IDX = null; cachedP = null; kept = ""; registered = null; readTok = null; Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); }); urls = {}; order = []; pdfDocs = {}; },
    _state: function () { return { on: on, song: song, audio: curAudio, doc: curDoc, A: A, B: B, loop: loop, rate: currentRate(), t: audio && audio.currentTime, items: (IDX || []).length, zoom: zoom, staves: units().length, full: full.on }; }
  };
})();
