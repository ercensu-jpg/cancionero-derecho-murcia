/* Service worker: la aplicación funciona sin conexión.
 * - Interfaz (HTML, CSS, JS, fuentes, iconos): caché versionada, se actualiza al publicar nueva versión.
 * - data/vault.json (cancionero cifrado): primero red, si no hay conexión, la última copia guardada.
 * - Nada de terceros: las llamadas a api.github.com y al almacenamiento de audios (Cloudflare) no se interceptan.
 */
var VERSION = "app-1.8.0";
var SHELL = [
  "./", "index.html", "app.css", "manifest.webmanifest",
  "js/vault.js", "js/render.js", "js/media.js", "js/songimport.js", "js/metro.js", "js/tuner.js", "js/help.js", "js/app.js",
  "vendor/pdfjs/pdf.min.mjs", "vendor/pdfjs/pdf.worker.min.mjs",
  "icons/logo-256.webp", "img/capa.webp", "img/ronda.webp", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png",
  "fonts/roboto-condensed-latin-400-normal.woff2", "fonts/roboto-condensed-latin-500-normal.woff2",
  "fonts/roboto-condensed-latin-500-italic.woff2", "fonts/roboto-condensed-latin-700-normal.woff2",
  "fonts/montserrat-latin-600-normal.woff2", "fonts/montserrat-latin-800-normal.woff2"
];
var DATA = "data-v1";

self.addEventListener("install", function (e) {
  e.waitUntil(Promise.all([
    caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }),
    caches.open(DATA).then(function (c) { return c.add(new Request("data/vault.json", { cache: "no-cache" })); })   // cancionero cifrado, para la 1.ª vez sin conexión
  ]));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return /^(app|data)-/.test(k) && k !== VERSION && k !== DATA; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("message", function (e) { if (e.data === "skipWaiting") self.skipWaiting(); });
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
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
