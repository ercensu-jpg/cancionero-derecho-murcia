#!/usr/bin/env python3
"""Versión 2.8: «Organizar» y «Administrar», y lo que ve cada perfil. Requiere el Worker local y DM_MOTE=1."""
import os, re, json, time, base64, shutil, tempfile, threading, functools, subprocess, http.server, socketserver, datetime
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; UPW = os.environ["DM_USER_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d)[:220] if d != "" else ""), flush=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
SITE = tempfile.mkdtemp(prefix="v28_site_")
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


import datetime
P26 = "#/inicio"
errs = []
def dev(b, name, pw, **kw):
    k = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True); k.update(kw)
    c = b.new_context(**k); c.set_default_timeout(12000); pg = c.new_page()
    pg.on("pageerror", lambda e: errs.append(name + ": " + str(e))); pg._dlg = []
    pg.on("dialog", lambda d: (pg._dlg.append(d.message), d.accept()))
    pg.goto("http://127.0.0.1:8765/"); pg.wait_for_timeout(2500); pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(2500)
    return c, pg
def go(pg, h, ms=1300): pg.evaluate("location.hash=%r" % h); pg.wait_for_timeout(ms)
def more(pg, t):
    if t == "admin": pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(700); return
    go(pg, "#/", 500); pg.click("#tabMore"); pg.wait_for_timeout(150); pg.click('#tabMenu [data-tab="%s"]' % t); pg.wait_for_timeout(700)
def mote(pg, m):
    try: pg.wait_for_selector("#moIn")
    except Exception: pg.screenshot(path=OUT + "/v28_fallo.png"); print("lock:", pg.is_visible("#lock"), pg.inner_text("#lockMsg"), errs, pg.evaluate("Date.now()")); raise
    pg.fill("#moIn", m); pg.click("#moOk"); pg.wait_for_timeout(2500)
def refresh(pg, h): pg.reload(); pg.wait_for_timeout(3500); go(pg, h, 2000)
def det(pg): return pg.inner_text(".asis-full")


def crear(b, n, pw=UPW, **k): c, pg = dev(b, n, pw, **k); mote(pg, n); pg.click("[data-close]"); pg.wait_for_timeout(300); return c, pg
def cerrar(pg):
    for _ in range(3):
        if pg.is_hidden("#overlay"): return
        x = pg.locator("#overlay [data-close]"); (x.last.click() if x.count() else pg.keyboard.press("Escape")); pg.wait_for_timeout(250)
def botones(pg): go(pg, "#/inicio", 900); return (pg.locator("#goOrg").count(), pg.locator("#goAdm").count())
def ancho(pg): return pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0
def foto(pg, n): pg.screenshot(path=OUT + "/v28_%s.png" % n, full_page=not n.startswith("horiz"))
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")
    ca, pa = dev(b, "admin", APW); pa.wait_for_timeout(2000); pa.evaluate("localStorage.removeItem('derechoMurcia.moteLuego')"); pa.is_visible("#moIn") or pa.reload(); mote(pa, "Censu"); pa.click("[data-close]"); pa.wait_for_timeout(500)
    check("administrador: «Organizar» y «Administrar» en el inicio", botones(pa) == (1, 1)); foto(pa, "inicio_admin")
    cp, pp = crear(b, "Pelusa"); cc, pc = crear(b, "Corcho")
    check("tuno: ninguno de los dos botones", botones(pp) == (0, 0)); foto(pp, "inicio_tuno")
    for h in ("#/organizar", "#/administrar", "#/administrar/tunos", "#/administrar/todo"):
        go(pp, h, 700); check("tuno: %s le devuelve al inicio" % h, pp.is_visible("#start") and pp.is_hidden("#gest") and pp.locator("#admBox").count() == 0, pp.evaluate("location.hash"))
    pp.evaluate("location.hash='#/'"); pp.wait_for_timeout(300); pp.click("#tabMore"); check("«⋯ Más» sin Administración para nadie", "Administra" not in pp.inner_text("#tabMenu")); pp.click('#tabMenu [data-tab="settings"]'); pp.wait_for_timeout(500)
    check("Ajustes del tuno: nada de colaborador", "olaborador" not in pp.inner_text("#panel")); foto(pp, "ajustes_tuno")

    # ------------------------------------------------ Administrar
    go(pa, "#/administrar", 2500); foto(pa, "administrar"); t = pa.inner_text("#gsBody")
    check("Administrar: los 5 apartados", all(x in t for x in ("Tunos", "Últimos cambios", "Cancionero", "Accesos", "Mantenimiento")) and pa.locator("#admHome .gsrow").count() == 5, t)
    check("Administrar: cuántos tunos y organizadores", "3 apuntados · 0 organizadores" in t, t); check("sin desbordar de lado", ancho(pa))
    vis = "[...document.querySelectorAll('#admBox > *')].filter(e=>e.offsetHeight).map(e=>e.id||(e.querySelector('b')||{}).textContent)"
    for sec, si, no in (("tunos", ["#admTunos"], ["#admSong", "#admTok", "#amK1"]), ("cambios", ["#admLog"], ["#admSong", "#admTok", "#admTunos"]), ("cancionero", ["#admSong", "#admPublish", "#admGrp", "#admNew"], ["#admTok", "#amK1", "#admTunos"]),
                        ("accesos", ["#admPwUser", "#amK1", "#admAvisos"], ["#admSong", "#admTok", "#admTunos"]), ("mantenimiento", ["#admTok", "#admExport", "#admMedia", "#admPublish"], ["#admSong", "#amK1", "#admTunos"])):
        go(pa, "#/administrar", 500); pa.click('#admHome [href="#/administrar/%s"]' % sec); pa.wait_for_timeout(2200); foto(pa, "adm_" + sec)
        check("Administrar › %s: solo lo suyo" % sec, all(pa.is_visible(x) for x in si) and not any(pa.is_visible(x) for x in no), pa.evaluate(vis)); check("  … sin desbordar de lado", ancho(pa))
    pa.click("#gsUp"); pa.wait_for_timeout(500); check("«‹ Administrar» vuelve a la portada", pa.is_visible("#admHome"))
    pa.click("#gest [data-help]"); pa.wait_for_timeout(300); check("ayuda de Administrar", "Administrar" in pa.inner_text("#ovTitle")); pa.click("[data-close]")
    go(pa, "#/c/clavelitos", 900); pa.evaluate("document.getElementById('editSong').click()"); pa.wait_for_timeout(900)
    check("«Editar» de una canción abre Cancionero con ella", pa.evaluate("location.hash") == "#/administrar/cancionero" and pa.input_value("#admSong") == "clavelitos")
    go(pa, "#/administrar/tunos", 2500); pa.locator("#admTunos .xrow", has_text="Corcho").locator("[data-rol]").click(); pa.wait_for_timeout(2200)
    check("nombrar organizador desde Administrar › Tunos", "Corcho Organizador" in pa.inner_text("#admTunos").replace("\n", " ")); go(pa, "#/administrar", 1500); check("la portada lo cuenta", "1 organizador" in pa.inner_text("#admHome"))

    # ------------------------------------------------ Organizar
    pc.reload(); pc.wait_for_timeout(4500)
    if pc.locator("#overlay [data-close]").count() and pc.is_visible("#overlay"): pc.click("#overlay [data-close]")
    check("organizador: solo «Organizar»", botones(pc) == (1, 0)); foto(pc, "inicio_org")
    go(pc, "#/administrar", 600); check("organizador: Administrar le devuelve al inicio", pc.is_visible("#start"))
    pc.click("#goOrg"); pc.wait_for_timeout(2500); foto(pc, "organizar"); t = pc.inner_text("#orgBox")
    check("Organizar: próximas citas con recuento", pc.locator(".orcard").count() >= 1 and "faltan por contestar 3" in t, t[:400]); check("  … sin desbordar de lado", ancho(pc))
    pc.evaluate("window.__n=0; new MutationObserver(()=>window.__n++).observe(document.getElementById('gsBody'),{childList:true})"); pc.wait_for_timeout(2500); check("no se repinta sola en bucle", pc.evaluate("window.__n") <= 2, pc.evaluate("window.__n"))
    cc.set_offline(True); go(pc, "#/inicio", 400); go(pc, "#/organizar", 500); pc.evaluate("window.__n=0"); pc.wait_for_timeout(2500); check("ni sin conexión", pc.evaluate("window.__n") <= 2, pc.evaluate("window.__n")); cc.set_offline(False)
    pc.click("#orAviso"); pc.wait_for_timeout(400); check("Aviso: abre el formulario", pc.is_visible("#overlay") and "viso" in pc.inner_text("#ovTitle")); cerrar(pc); pc.wait_for_timeout(200)
    d2 = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()
    pc.click("#orEv"); pc.wait_for_timeout(400); pc.fill("#eTitle", "Ronda de Reyes"); pc.fill("#eDate", d2); pc.fill("#eTime", "21:00"); pc.click("#eOk"); pc.wait_for_timeout(3000)
    go(pc, "#/organizar", 1500); check("Evento: creado desde Organizar y sale en Próximas citas", "Ronda de Reyes" in pc.inner_text("#orgBox"))
    pc.locator("[data-oredit]").first.click(); pc.wait_for_timeout(400); check("«Cambiar» abre la edición", pc.is_visible("#eOk")); cerrar(pc); pc.wait_for_timeout(200)
    pc.click("#orEns"); pc.wait_for_timeout(400); check("Ensayo extra: abre el formulario", pc.is_visible("#eOk")); cerrar(pc); pc.wait_for_timeout(200)
    pc.click("#orRule"); pc.wait_for_timeout(400); check("Horario fijo: abre el formulario", pc.is_visible("#overlay")); cerrar(pc); pc.wait_for_timeout(200)
    pc.click("#orSong"); pc.wait_for_timeout(400); check("Añadir canción: abre el formulario", pc.is_visible("#sfTitle")); cerrar(pc); pc.wait_for_timeout(200)
    pc.click("#orFix"); pc.wait_for_timeout(300); pc.fill("#pkQ", "clavel"); pc.wait_for_timeout(200); foto(pc, "elegir"); n = pc.locator("[data-pk]").count(); pc.click('[data-pk="clavelitos"]'); pc.wait_for_selector("#fxText")
    check("Corregir: buscador de canciones y editor", n >= 1 and pc.is_visible("#overlay") and "Clavelitos" in pc.inner_text("#overlay"), n); foto(pc, "corregir"); cerrar(pc); pc.wait_for_timeout(300)
    go(pc, "#/organizar", 800); pc.click("#orUp"); pc.wait_for_timeout(300); pc.fill("#pkQ", "adelita"); pc.wait_for_timeout(200); pc.click('[data-pk="adelita"]'); pc.wait_for_timeout(2000)
    check("Subir: va a la canción y abre el formulario de subida", pc.evaluate("location.hash") == "#/c/adelita" and pc.is_visible("#overlay") and pc.locator('#overlay input[type="file"]').count() >= 1); cerrar(pc)
    go(pc, "#/organizar", 800); pc.click("#gest [data-help]"); pc.wait_for_timeout(300); check("ayuda de Organizar", "Organizar" in pc.inner_text("#ovTitle")); pc.click("[data-close]")
    go(pp, "#/ensayos", 800); check("los botones de siempre siguen: tuno sin «+», organizador con «+»", pp.locator("#agNew").count() == 0); go(pc, "#/ensayos", 800); check("  … organizador", pc.is_visible("#agNew"))
    # el administrador también organiza, y le quitan el permiso al organizador
    go(pa, "#/organizar", 1500); check("administrador: también usa Organizar", pa.locator("#orgBox").count() == 1)
    pa.click("#orFix"); pa.wait_for_timeout(300); pa.click('[data-pk="clavelitos"]'); pa.wait_for_selector("#fxText"); check("administrador: Corregir abre el mismo editor que a los organizadores", pa.is_visible("#fxText")); pa.click("#overlay [data-close]")
    # tablet y horizontal
    for n, w, h in (("tablet", 820, 1180), ("horiz", 844, 390), ("mini", 320, 568), ("mac", 1440, 900)):
        pa.set_viewport_size({"width": w, "height": h})
        for hs, k in (("#/inicio", "inicio"), ("#/organizar", "org"), ("#/administrar", "adm")): go(pa, hs, 900); check("%s · %s: sin desbordar de lado" % (n, k), ancho(pa)); foto(pa, n + "_" + k)
    check("sin errores de JavaScript", not errs, errs[:4])
    b.close()
srv.shutdown(); print("\n2.8: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
