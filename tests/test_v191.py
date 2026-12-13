#!/usr/bin/env python3
"""Versión 1.9.1: el administrador edita con su contraseña (sin token de GitHub ni clave de colaborador) y
   el aviso de versión nueva aparece lo primero (inicio y pantalla de acceso). Requiere el Worker local (run_t.sh)."""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; UPW = os.environ["DM_USER_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
SITE = tempfile.mkdtemp(prefix="v191_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
ix = re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="%s">' % API, ix)
ix = re.sub(r"https://api\.github\.com[^;]*;", "https://api.github.com %s;" % API, ix, count=1)
open(os.path.join(SITE, "index.html"), "w").write(ix)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"
import json
check("el cofre lleva la huella de administrador (adm)", re.fullmatch(r"[0-9a-f]{64}", json.load(open(os.path.join(SITE, "data", "vault.json"))).get("adm", "")))
def login(pg, pw):
    pg.goto(URL); pg.wait_for_timeout(2800); pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(3500)
def go(pg, h, ms=1200): pg.evaluate("location.hash=%r" % h); pg.wait_for_timeout(ms)
def bump_sw(n):
    p = os.path.join(SITE, "sw.js"); s = open(p).read()
    open(p, "w").write(re.sub(r'var VERSION = "[^"]*"', 'var VERSION = "app-prueba-%d"' % n, s))
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())

    # ------------------------------------------------------------ administrador solo con su contraseña
    login(pg, APW)
    check("admin: sin token de GitHub en este dispositivo", pg.evaluate("localStorage.getItem('derechoMurcia.ghtoken')") is None)
    check("admin: al entrar con la contraseña queda activada la edición", pg.evaluate("Media.adminReady()") and pg.evaluate("Media.canUpload()"))
    check("admin: sin clave de colaborador", not pg.evaluate("Media.isCollab()"))
    go(pg, "#/eventos")
    check("Eventos: el administrador ve «+ Nuevo evento»", pg.is_visible("#agNew") and not pg.is_visible("#agAdm"))
    pg.click("#agNew"); pg.wait_for_timeout(400)
    day = pg.evaluate("(()=>{const d=new Date();d.setDate(d.getDate()+9);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    pg.select_option("#eType", "actuacion"); pg.fill("#eTitle", "Actuación de prueba admin"); pg.fill("#eDate", day); pg.fill("#eTime", "20:00")
    pg.click("#eOk"); pg.wait_for_timeout(2500)
    check("admin crea un evento y se guarda en el servidor", "Actuación de prueba admin" in pg.inner_text("#agenda"), pg.inner_text("#agenda")[:160])
    srvTok = pg.evaluate("fetch(%r+'/agenda',{headers:{Authorization:'Bearer a:'+localStorage.getItem('derechoMurcia.adminc')}}).then(r=>r.json()).then(j=>j.by+'/'+j.v)" % API)
    check("el servidor registra el cambio como administrador", srvTok.startswith("a/"), srvTok)
    go(pg, "#/"); pg.click('#tabs [data-tab="settings"]'); pg.wait_for_timeout(500)
    t = pg.inner_text("#panel")
    check("Ajustes: «Edición de administrador activa»", "Edición de administrador activa" in t)
    check("Ajustes: el administrador no ve la sección de clave de colaborador", not pg.is_visible("#coKey"))
    pg.click('#tabs [data-tab="admin"]'); pg.wait_for_timeout(2000)
    check("Administración: gestiona audios y clave de colaborador sin token", pg.is_visible("#amK1") and "guarda primero el token" not in pg.inner_text("#admMedia"), pg.inner_text("#amState")[:120])

    # ------------------------------------------------------------ sesión recordada sin la credencial: «Activar la edición»
    pg.evaluate("localStorage.removeItem('derechoMurcia.adminc')"); pg.goto(URL + "#/inicio"); pg.wait_for_timeout(3500)
    go(pg, "#/eventos")
    check("sesión recordada: no puede editar todavía", not pg.is_visible("#agNew"))
    check("sesión recordada: botón «Activar la edición (administrador)»", pg.is_visible("#agAdm"))
    pg.screenshot(path=OUT + "/v191_activar.png")
    pg.click("#agAdm"); pg.wait_for_timeout(300); pg.fill("#ovPw", "contraseña-equivocada"); pg.click("#ovOk"); pg.wait_for_timeout(2500)
    check("contraseña equivocada: no se activa", not pg.evaluate("Media.adminReady()") and not pg.is_visible("#agNew"))
    pg.click("#agAdm"); pg.wait_for_timeout(300); pg.fill("#ovPw", APW); pg.click("#ovOk"); pg.wait_for_timeout(3500)
    check("contraseña correcta: aparece «+ Nuevo evento»", pg.is_visible("#agNew") and pg.evaluate("Media.adminReady()"))
    pg.evaluate("localStorage.removeItem('derechoMurcia.adminc')"); go(pg, "#/"); pg.click('#tabs [data-tab="settings"]'); pg.wait_for_timeout(500)
    check("Ajustes: botón «Activar la edición» si falta", pg.is_visible("#admOn"))
    pg.click("#admOn"); pg.wait_for_timeout(300); pg.fill("#ovPw", APW); pg.click("#ovOk"); pg.wait_for_timeout(3500)
    check("Ajustes: activada desde ahí", "Edición de administrador activa" in pg.inner_text("#panel"))
    pg.click("#logout"); pg.wait_for_timeout(800)
    check("cerrar sesión borra la credencial de administrador", pg.evaluate("localStorage.getItem('derechoMurcia.adminc')") is None)
    check("sin errores de JavaScript (admin)", not errs, errs[:3])

    # ------------------------------------------------------------ un usuario no ve nada de esto
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pu = ctx2.new_page(); login(pu, UPW)
    pu.evaluate("localStorage.setItem('derechoMurcia.adminc','" + "x" * 43 + "')")
    go(pu, "#/eventos")
    check("usuario: ni «Nuevo evento» ni «Activar la edición»", not pu.is_visible("#agNew") and not pu.is_visible("#agAdm"))
    r = pu.evaluate("fetch(%r+'/me',{headers:{Authorization:'Bearer a:'+'x'.repeat(43)}}).then(r=>r.status)" % API)
    check("el servidor rechaza una credencial de administrador inventada", r == 401, r)
    ctx2.close()

    # ------------------------------------------------------------ aviso de versión nueva
    ctx3 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pv = ctx3.new_page(); login(pv, UPW)
    pv.wait_for_timeout(1500)
    check("inicio sin versión nueva: sin aviso", not pv.is_visible("#updateStart"))
    bump_sw(1); pv.goto(URL); pv.wait_for_timeout(5000)
    check("versión nueva: aviso arriba del todo en el inicio, sin entrar al cancionero", pv.is_visible("#updateStart") and pv.evaluate("location.hash") == "#/inicio")
    box = pv.locator("#updateStart").bounding_box(); tuner = pv.locator("#tunerSlot").bounding_box()
    check("el aviso está por encima del afinador", box and tuner and box["y"] < tuner["y"], (box, tuner))
    pv.screenshot(path=OUT + "/v191_aviso_inicio.png")
    pv.click("#updateStart"); pv.wait_for_timeout(4000)
    check("al tocarlo se actualiza y el aviso desaparece", not pv.is_visible("#updateStart"))
    # Descargada con la app cerrada (sin abrir de nuevo hasta después): al abrir ya sale el aviso
    bump_sw(2); pv.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())"); pv.wait_for_timeout(3000)
    pv.goto(URL); pv.wait_for_timeout(3500)
    check("actualización ya descargada: el aviso sale nada más abrir", pv.is_visible("#updateStart"))
    pv.click("#updateStart"); pv.wait_for_timeout(4000)
    # Pantalla de acceso (sin sesión)
    pv.evaluate("localStorage.removeItem('derechoMurcia.session')"); bump_sw(3); pv.goto(URL); pv.wait_for_timeout(5000)
    check("pantalla de contraseña: también avisa de la versión nueva", pv.is_visible("#lock") and pv.is_visible("#updateLock"), pv.is_visible("#lock"))
    pv.screenshot(path=OUT + "/v191_aviso_acceso.png")
    ctx3.close()
    b.close()
srv.shutdown()
ok = sum(1 for _, x in RES if x); print("\n1.9.1: %d de %d correctas" % (ok, len(RES)))
