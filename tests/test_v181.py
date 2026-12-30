#!/usr/bin/env python3
"""1.8.1: audios del modo estudio cuando el navegador no abre el enlace interno «blob:» (Edge en Android).
   Se simula el fallo en Chromium y se comprueba el modo compatible (audio servido por el service worker, con saltos)
   y el aviso con «Descargar el audio» cuando nada funciona. Requiere el Worker local, como tests/test_v16.py."""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787"); F = os.environ["DM_FILES"]
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def guess_type(self, path): return "text/javascript" if path.endswith(".mjs") else super().guess_type(path)
SITE = tempfile.mkdtemp(prefix="v181_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "bolero-a-murcia"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
ix = re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="%s">' % API, ix)
ix = re.sub(r"https://api\.github\.com[^;]*;", "https://api.github.com %s;" % API, ix, count=1)
open(os.path.join(SITE, "index.html"), "w").write(ix)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"; GHTOK = "github_pat_admin_" + "w" * 24
# Simulación de navegadores: «blob» = no abre audios blob:; «todo» = tampoco el modo compatible
BREAK = """
(function(){var mode=localStorage.getItem('__break')||'';var d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');
Object.defineProperty(HTMLMediaElement.prototype,'src',{configurable:true,get:d.get,set:function(v){
  if(mode&&String(v).indexOf('blob:')===0&&this.id==='plEl') v='blob:'+location.origin+'/no-existe';
  if(mode==='todo'&&String(v).indexOf('/_audio/')>=0) v=location.origin+'/no-existe.m4a';
  d.set.call(this,v);}});})();
"""
st = lambda pg: pg.evaluate("({src:document.getElementById('plEl').src,dur:document.getElementById('plEl').duration,time:document.getElementById('plTime').textContent,msg:document.getElementById('stMsg').textContent})")
def open_audio(pg):
    pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(1200)
    if pg.is_hidden("#study"): pg.click("#studyBtn")
    pg.wait_for_timeout(1500)
def wait_dur(pg, ms=16000):
    try: pg.wait_for_function("isFinite(document.getElementById('plEl').duration) && document.getElementById('plEl').duration > 1", timeout=ms); return True
    except Exception: return False

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ctx.add_init_script(BREAK)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.goto(URL); pg.wait_for_timeout(2800); pg.fill("#pw", APW); pg.click("#unlockBtn"); pg.wait_for_timeout(2500)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300); pg.fill("#admTok", GHTOK); pg.click("#admTokSave"); pg.wait_for_timeout(2500)
    open_audio(pg)
    pg.click("#stMenuBtn"); pg.click("#stUpload"); pg.wait_for_timeout(200)
    pg.set_input_files("#upFile", F + "/prueba_ensayo.mp3"); pg.wait_for_timeout(150)
    pg.fill("#upList .upt", "Ensayo"); pg.select_option("#upList .upc", "ensayo"); pg.select_option("#upList .upi", "Todos"); pg.click("#upOk")
    pg.wait_for_selector("#overlay", state="hidden", timeout=30000); pg.wait_for_timeout(500)
    pg.reload(); pg.wait_for_timeout(3000)
    check("la app está controlada por el service worker", pg.evaluate("!!navigator.serviceWorker.controller"))

    # 1. navegador normal
    open_audio(pg); ok = wait_dur(pg); s = st(pg)
    check("normal: el audio se abre como siempre (blob)", ok and s["src"].startswith("blob:") and "/" in s["time"], s)
    check("normal: tipo detectado por su contenido (audio/mpeg)", pg.evaluate("fetch(document.getElementById('plEl').src).then(r=>r.blob()).then(b=>b.type)") == "audio/mpeg")
    pg.click("#plPlay"); pg.wait_for_timeout(1200)
    check("normal: suena", pg.evaluate("!document.getElementById('plEl').paused && document.getElementById('plEl').currentTime > 0.3"))
    pg.click("#plPlay")

    # 2. navegador que no abre blob: (como Edge en Android)
    pg.evaluate("localStorage.setItem('__break','blob')"); pg.reload(); pg.wait_for_timeout(3000)
    open_audio(pg); ok = wait_dur(pg); s = st(pg)
    check("sin blob: pasa solo al modo compatible y se abre", ok and "/_audio/" in s["src"], s)
    check("sin blob: lo dice («modo compatible»)", "modo compatible" in s["msg"], s["msg"])
    pg.click("#plPlay"); pg.wait_for_timeout(1500)
    check("sin blob: suena", pg.evaluate("!document.getElementById('plEl').paused && document.getElementById('plEl').currentTime > 0.3"))
    pg.evaluate("document.getElementById('plEl').currentTime = 120"); pg.wait_for_timeout(1500)
    t = pg.evaluate("document.getElementById('plEl').currentTime")
    check("sin blob: se puede saltar a otro punto (Range)", 120 <= t < 125, t)
    pg.click("#plPlay")
    check("sin blob: la copia temporal existe mientras se usa", pg.evaluate("caches.has('tunapp-media')"))
    pg.click("#back"); pg.wait_for_timeout(800)
    check("al salir del modo estudio se borra la copia temporal", not pg.evaluate("caches.has('tunapp-media')"))

    # 3. nada funciona
    pg.evaluate("localStorage.setItem('__break','todo')"); pg.reload(); pg.wait_for_timeout(3000)
    open_audio(pg); pg.wait_for_timeout(16000); s = st(pg)
    check("si nada funciona: «No se pudo abrir» en vez de «Descargando 100 %»", s["time"] == "No se pudo abrir", s["time"])
    check("si nada funciona: explica y recomienda Chrome / Safari", "no ha podido abrir el audio" in s["msg"] and "Chrome" in s["msg"], s["msg"])
    check("si nada funciona: ofrece «Descargar el audio»", pg.locator("#stMsg a[download]").count() == 1)
    pg.click("#plPlay"); pg.wait_for_timeout(500)
    check("si nada funciona: ▶ no dice «Toca ▶ de nuevo»", "Toca ▶ de nuevo" not in st(pg)["msg"])
    pg.evaluate("localStorage.removeItem('__break')")
    check("sin errores en la consola", not errs, errs[:5])
    b.close()
fails = [n for n, ok in RES if not ok]
print("\n%d/%d comprobaciones correctas" % (len(RES) - len(fails), len(RES)))
if fails: print("Fallos:", fails)
