#!/usr/bin/env python3
"""Versión 1.9.2: actualización automática.
   1) Un móvil con una versión antigua (1.5.1) abierta pasa solo a la nueva, sin tocar nada.
   2) Con la 1.9.2 abierta y sin hacer nada, una versión nueva se pone sola.
   3) Si se está haciendo algo (metrónomo sonando, ventana abierta), no se recarga: deja el aviso.
   4) La primera instalación no recarga."""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPW = os.environ["DM_USER_PW"]
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
SITE = tempfile.mkdtemp(prefix="v192_site_")
NEW = tempfile.mkdtemp(prefix="v192_new_"); OLD = tempfile.mkdtemp(prefix="v192_old_")
shutil.copytree(ROOT, NEW, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(NEW, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos"): os.remove(os.path.join(NEW, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=NEW, check=True, capture_output=True, env=dict(os.environ))
subprocess.run("git archive 2908fe1 | tar -x -C " + OLD, shell=True, cwd=ROOT, check=True)
shutil.copy(os.path.join(NEW, "data", "vault.json"), os.path.join(OLD, "data", "vault.json"))
def put(src):
    for f in os.listdir(SITE):
        p = os.path.join(SITE, f); shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    shutil.copytree(src, SITE, dirs_exist_ok=True)
def bump(n):
    p = os.path.join(SITE, "sw.js"); s = open(p).read()
    open(p, "w").write(re.sub(r'var VERSION = "[^"]*"', 'var VERSION = "app-prueba-%d"' % n, s))
put(OLD)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"
def ev(pg, js, tries=6):
    for i in range(tries):
        try: return pg.evaluate(js)
        except Exception as e:
            if "destroyed" not in str(e) and "navigat" not in str(e): raise
            pg.wait_for_timeout(1500)
    return pg.evaluate(js)
def isnew(pg): return ev(pg, "typeof window.Agenda !== 'undefined' && !!document.getElementById('updateStart')")
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: (print("DIÁLOGO:", d.message, flush=True), d.accept()))
    pg.on("console", lambda m: print("  consola:", m.type, m.text[:150], flush=True) if m.type in ("error","warning") else None)
    # ---------------------------------------------- 1) versión antigua 1.5.1 abierta
    pg.goto(URL); pg.wait_for_timeout(2500); pg.fill("#pw", UPW); pg.click("#unlockBtn"); pg.wait_for_timeout(3000)
    check("arranca la versión antigua 1.5.1", not isnew(pg) and ev(pg, "!!navigator.serviceWorker.controller"))
    ev(pg, "localStorage.setItem('derechoMurcia.favs', JSON.stringify(['adelita']))")
    pg.screenshot(path=OUT + "/v192_antigua.png")
    put(NEW)
    ev(pg, "navigator.serviceWorker.getRegistration().then(r=>r.update())")
    pg.wait_for_timeout(9000)
    check("la versión antigua pasa sola a la nueva, sin tocar nada", isnew(pg))
    check("sigue con la sesión abierta (no pide contraseña)", pg.is_hidden("#lock"))
    check("conserva lo guardado en el móvil", ev(pg, "localStorage.getItem('derechoMurcia.favs')") is not None)
    CUR = re.search(r'var VERSION = "([^"]+)"', open(os.path.join(ROOT, "sw.js")).read()).group(1)
    check("funciona con la caché de la versión nueva (la antigua borrada)", sorted(k for k in ev(pg, "caches.keys()") if k != "tunapp-songs") == sorted([CUR, "data-v1"]), ev(pg, "caches.keys()"))
    pg.screenshot(path=OUT + "/v192_nueva.png")
    # ---------------------------------------------- 2) nueva y sin hacer nada → se actualiza sola
    pg.goto(URL); pg.wait_for_timeout(3000)
    ev(pg, "window.__marca = 1")
    bump(1); ev(pg, "navigator.serviceWorker.getRegistration().then(r=>r.update())"); pg.wait_for_timeout(6000)
    check("1.9.2 sin hacer nada: se recarga sola con la versión nueva", ev(pg, "window.__marca") is None and ev(pg, "navigator.serviceWorker.controller.scriptURL").endswith("sw.js"))
    check("…y no queda el aviso (ya está al día)", not pg.is_visible("#updateStart"))
    cache = ev(pg, "caches.keys()")
    check("solo queda la caché de la versión nueva", "app-prueba-1" in cache and not any(k.startswith("app-1.") for k in cache), cache)
    # ---------------------------------------------- 3) haciendo algo → no se interrumpe
    ev(pg, "window.__marca = 2")
    ev(pg, "window.__ov = true"); pg.click("#helpBtn") if pg.is_visible("#helpBtn") else ev(pg, "document.getElementById('overlay').hidden=false")
    bump(2); ev(pg, "navigator.serviceWorker.getRegistration().then(r=>r.update())"); pg.wait_for_timeout(6000)
    check("con una ventana abierta no se recarga", ev(pg, "window.__marca") == 2)
    check("…y deja el aviso arriba", pg.is_visible("#updateStart") or ev(pg, "!document.getElementById('updateStart').hidden"))
    ev(pg, "document.getElementById('overlay').hidden=true")
    ev(pg, "document.getElementById('updateStart').click()"); pg.wait_for_timeout(3000)
    check("al tocar el aviso se recarga", ev(pg, "window.__marca") is None)
    check("sin errores de JavaScript", not errs, errs[:3])
    # ---------------------------------------------- 4) primera instalación: no recarga
    c2 = b.new_context(viewport={"width": 390, "height": 844}); p2 = c2.new_page()
    p2.goto(URL); p2.evaluate("window.__marca = 3"); p2.wait_for_timeout(5000)
    check("primera vez: no se recarga sola", p2.evaluate("window.__marca") == 3 and p2.evaluate("!!navigator.serviceWorker.controller"))
    c2.close(); b.close()
srv.shutdown()
ok = sum(1 for _, x in RES if x); print("\n1.9.2: %d de %d correctas" % (ok, len(RES)))
