#!/usr/bin/env python3
"""2.6.1: actualización. Servidor con la caché de GitHub Pages (max-age=600). Con otra versión publicada a los pocos segundos:
   1) la app abierta y traída de nuevo al frente la encuentra sola; 2) no mezcla archivos viejos de la caché del navegador.
   Uso: python3 tests/test_v261_act.py [commit de partida]"""
import http.server, socketserver, threading, functools, tempfile, shutil, subprocess, os, sys, re
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = tempfile.mkdtemp()
if len(sys.argv) > 1: subprocess.run("git archive %s | tar x -C %s" % (sys.argv[1], D), shell=True, cwd=ROOT, check=True)
else: shutil.copytree(ROOT, D, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker", "private"))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "max-age=600"); super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
s = socketserver.ThreadingTCPServer(("127.0.0.1", 8767), functools.partial(H, directory=D)); threading.Thread(target=s.serve_forever, daemon=True).start()
def publish(v):
    for f, r in (("sw.js", r'var VERSION = "app-[^"]*"'), ("js/app.js", r'var APPVER = "[^"]*"')):
        p = os.path.join(D, f); t = open(p).read(); t, n = re.subn(r, ('var VERSION = "app-%s"' if f == "sw.js" else 'var APPVER = "%s"') % v, t); assert n == 1; open(p, "w").write(t)
R = []
def check(n, ok, d=""): R.append(bool(ok)); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
ver = lambda pg: pg.evaluate("__cancionero.version")
sw = lambda pg: pg.evaluate("caches.keys().then(k=>k.filter(x=>/^app-/.test(x)).join())")
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(); pg = c.new_page(); pg.goto("http://127.0.0.1:8767/"); pg.wait_for_timeout(11000); v0 = ver(pg)
    publish("9.1"); pg.evaluate("window.__t=1"); pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(9000)
    check("app abierta que vuelve al frente: encuentra la versión nueva sola", sw(pg) == "app-9.1", (v0, sw(pg)))
    if sw(pg) != "app-9.1": pg.reload(); pg.wait_for_timeout(9000)
    pg.reload(); pg.wait_for_timeout(2500)
    check("y es la nueva de verdad (sin archivos viejos de la caché)", ver(pg) == "9.1", "service worker %s, app %s" % (sw(pg), ver(pg)))
    b.close()
s.shutdown(); print("Actualización: %d de %d correctas" % (sum(R), len(R)))
