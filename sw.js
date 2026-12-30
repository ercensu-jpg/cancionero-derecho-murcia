/* Service worker: la aplicación funciona sin conexión.
 * - Interfaz (HTML, CSS, JS, fuentes, iconos): caché versionada, se actualiza al publicar nueva versión.
 * - data/vault.json (cancionero cifrado): primero red, si no hay conexión, la última copia guardada.
 * - Nada de terceros: las llamadas a api.github.com y al almacenamiento de audios (Cloudflare) no se interceptan.
 */
var VERSION = "app-2.6.1";
var SHELL = [
  "./", "index.html", "app.css", "manifest.webmanifest",
  "js/vault.js", "js/render.js", "js/media.js", "js/notas.js", "js/sync.js", "js/tunos.js", "js/songimport.js", "js/metro.js", "js/tuner.js", "js/help.js", "js/agenda.js", "js/avisos.js", "js/dictado.js", "js/app.js",
  "vendor/qr/qrcode.js", "vendor/qr/jsqr.js",
  "vendor/pdfjs/pdf.min.mjs", "vendor/pdfjs/pdf.worker.min.mjs",
  "icons/logo-256.webp", "img/capa.webp", "img/ronda.webp", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png",
  "fonts/roboto-condensed-latin-400-normal.woff2", "fonts/roboto-condensed-latin-500-normal.woff2",
  "fonts/roboto-condensed-latin-500-italic.woff2", "fonts/roboto-condensed-latin-700-normal.woff2",
  "fonts/montserrat-latin-600-normal.woff2", "fonts/montserrat-latin-800-normal.woff2"
];
var DATA = "data-v1";

/* 1.9.2 · Actualización automática: la versión nueva se pone en marcha en cuanto termina de descargarse, sin esperar
   a que nadie toque el aviso. Así también se rescata a quien se quedó en una versión antigua (las anteriores a la 1.9.1
   no avisaban si la actualización ya estaba descargada).
   Al activarse avisa a las pantallas abiertas: las de 1.9.2 o posteriores contestan y deciden ellas (recargan si no se
   está haciendo nada; si no, muestran el aviso). Las antiguas no contestan: se recargan para pasar a la versión nueva. */
self.addEventListener("install", function (e) {
  e.waitUntil(Promise.all([
    // 2.6.1: siempre de la red; con la caché normal del navegador (GitHub Pages: 10 min) podían colarse archivos de la versión anterior
    caches.open(VERSION).then(function (c) { return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: "reload" }); })); }),
    caches.open(DATA).then(function (c) { return c.add(new Request("data/vault.json", { cache: "no-cache" })); })   // cancionero cifrado, para la 1.ª vez sin conexión
  ]).then(function () { return self.skipWaiting(); }));
});
var acks = {};
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return /^(app|data)-/.test(k) && k !== VERSION && k !== DATA; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
  // Fuera de waitUntil: la recarga de las pantallas pasa por este service worker, que tiene que estar ya activo.
  wait(300).then(function () { return self.clients.matchAll({ type: "window" }); }).then(function (cs) {
    if (!cs.length) return;
    cs.forEach(function (c) { c.postMessage({ type: "sw-updated", version: VERSION }); });
    return wait(3000).then(function () {
      return Promise.all(cs.map(function (c) {
        if (acks[c.id] || !c.navigate) return null;
        return c.navigate(c.url).catch(function () { /* no se pudo: se verá al volver a abrir */ });
      }));
    });
  });
});
self.addEventListener("message", function (e) {
  if (e.data === "skipWaiting") self.skipWaiting();
  else if (e.data === "sw-ack" && e.source) acks[e.source.id] = true;
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // audio del modo estudio servido como dirección normal (modo compatible): lo deja la app en «tunapp-media»; admite saltos (Range)
  if (url.pathname.indexOf("/_audio/") >= 0) {
    e.respondWith(caches.open("tunapp-media").then(function (c) { return c.match(url.origin + url.pathname); }).then(function (hit) {
      if (!hit) return new Response("", { status: 404 });
      var range = e.request.headers.get("Range");
      return hit.blob().then(function (b) {
        var type = hit.headers.get("Content-Type") || b.type;
        var m = range && /bytes=(\d*)-(\d*)/.exec(range);
        if (!m) return new Response(b, { status: 200, headers: { "Content-Type": type, "Content-Length": String(b.size), "Accept-Ranges": "bytes" } });
        var start = m[1] ? +m[1] : Math.max(0, b.size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], b.size - 1) : b.size - 1;
        if (start >= b.size || start > end) return new Response("", { status: 416, headers: { "Content-Range": "bytes */" + b.size } });
        return new Response(b.slice(start, end + 1), { status: 206, headers: { "Content-Type": type, "Content-Length": String(end - start + 1),
          "Content-Range": "bytes " + start + "-" + end + "/" + b.size, "Accept-Ranges": "bytes" } });
      });
    }));
    return;
  }
  if (url.pathname.endsWith("/data/vault.json")) {
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then(function (r) {
      if (r.ok) { var cp = r.clone(); caches.open(DATA).then(function (c) { c.put("data/vault.json", cp); }); }
      return r;
    }).catch(function () { return caches.open(DATA).then(function (c) { return c.match("data/vault.json"); }); }));
    return;
  }
  if (url.pathname.indexOf("/vendor/pdfjs/") >= 0) {          // tablas de caracteres del visor de PDF: se guardan al usarse
    e.respondWith(caches.open(VERSION).then(function (c) {
      return c.match(e.request).then(function (hit) {
        return hit || fetch(e.request).then(function (r) { if (r.ok) c.put(e.request, r.clone()); return r; });
      });
    }));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
    return hit || fetch(e.request).catch(function () { return caches.match("index.html"); });
  }));
});

/* 2.2 · Notificaciones: avisos de la tuna y recordatorios de la víspera. El mensaje llega cifrado para este móvil;
   el navegador lo descifra y aquí solo se muestra. Al tocarlo se abre TunApp en el evento o en el inicio. */
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "TunApp", {
    body: d.body || "", tag: d.tag || undefined, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: d.url || "" }
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || "";
  if (!/^#\/[\w\/-]*$/.test(url)) url = "#/inicio";
  var base = self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) {
    var c = cs.filter(function (x) { return x.url.indexOf(base) === 0; })[0];
    if (c) { c.postMessage({ type: "open", url: url }); return c.focus ? c.focus() : null; }
    return self.clients.openWindow(base + url);
  }));
});
