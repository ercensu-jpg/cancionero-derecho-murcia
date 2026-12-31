#!/usr/bin/env python3
"""Versión 2.10: anotaciones para toda la tuna en las partituras. Requiere el Worker local y DM_MOTE=1."""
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
SITE = tempfile.mkdtemp(prefix="v210_site_")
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
    except Exception: pg.screenshot(path=OUT + "/v210_fallo.png"); print("lock:", pg.is_visible("#lock"), pg.inner_text("#lockMsg"), errs, pg.evaluate("Date.now()")); raise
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
def foto(pg, n): pg.screenshot(path=OUT + "/v210_%s.png" % n, full_page=not n.startswith("horiz"))
class Hand:
    def __init__(s, pg): s.pg, s.c = pg, pg.context.new_cdp_session(pg)
    def m(s, t, x, y, force=0.5, buttons=1, pt="pen", button="left"): s.c.send("Input.dispatchMouseEvent", {"type": t, "x": x, "y": y, "button": button if t != "mouseMoved" or buttons else "none", "buttons": buttons, "pointerType": pt, "force": force, "clickCount": 1})
    def pen(s, pts, f=lambda i: 0.5, buttons=1, button="left", pt="pen"):
        s.m("mousePressed", *pts[0], f(0), buttons, pt, button)
        for i, p in enumerate(pts[1:], 1): s.m("mouseMoved", *p, f(i), buttons, pt, button)
        s.m("mouseReleased", *pts[-1], 0, 0, pt, button); s.pg.wait_for_timeout(120)
    def t(s, t, pts): s.c.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
    def finger(s, *paths):
        s.t("touchStart", [p[0] for p in paths])
        for k in range(1, len(paths[0])): s.t("touchMove", [p[k] for p in paths]); s.pg.wait_for_timeout(16)
        s.t("touchEnd", []); s.pg.wait_for_timeout(250)
def line(x0, y0, x1, y1, n=20): return [(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n) for i in range(n + 1)]
def its(pg, n="1"): return pg.evaluate("n=>((Notas._state().data||{pages:{}}).pages[n]||[])", n)
def box(pg, k=0): return pg.evaluate("k=>{const r=document.querySelectorAll('#stDocHost .ntsvg')[k].getBoundingClientRect();return [r.left,r.top,r.width,r.height]}", k)
def tool(pg, t): pg.click('#ntBar [data-t="%s"]' % t)
def menu_click(pg, sel):
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(100)
    pg.click(sel); pg.wait_for_timeout(300)
F = os.environ["DM_FILES"]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")
    ca, pa = dev(b, "admin", APW); pa.wait_for_timeout(2000); pa.evaluate("localStorage.removeItem('derechoMurcia.moteLuego')"); pa.is_visible("#moIn") or pa.reload(); mote(pa, "Censu"); pa.click("[data-close]"); pa.wait_for_timeout(500)
    cp, pp = crear(b, "Pelusa"); cc, pc = crear(b, "Corcho"); cm, pm = crear(b, "Mochuelo")
    go(pa, "#/administrar/tunos", 2500)
    for n in ("Corcho", "Mochuelo"): pa.locator("#admTunos .xrow", has_text=n).locator("[data-rol]").click(); pa.wait_for_timeout(2200)
    for q in (pc, pm):
        q.reload(); q.wait_for_timeout(4500)
        if q.is_visible("#overlay"): q.click("#overlay [data-close]")
    go(pc, "#/organizar", 1200); pc.click("#orUp"); pc.wait_for_timeout(300); pc.click('[data-pk="adelita"]'); pc.wait_for_timeout(2000)
    pc.set_input_files("#upFile", F + "/Bolero_a_Murcia_-_Bandurria_1.pdf"); pc.wait_for_timeout(300); pc.fill("#upList .upt", "Bandurria 1"); pc.click("#upOk"); pc.wait_for_selector("#overlay", state="hidden", timeout=30000); pc.wait_for_selector("#stDocHost .ntsvg"); pc.wait_for_timeout(1500)
    pdf = pc.evaluate("Media._state().doc")
    def abre(q):
        q.evaluate("location.hash='#/'"); q.wait_for_timeout(300); q.evaluate("Media.loadIndex(true).then(()=>0)"); go(q, "#/c/adelita", 1200)
        if q.is_hidden("#study"): q.click(".studybig"); q.wait_for_timeout(800)
        q.select_option("#stDoc", pdf); q.wait_for_selector("#stDocHost .ntsvg"); q.wait_for_timeout(1800)
    def recarga(q): q.reload(); q.wait_for_timeout(3500); abre(q)
    tuna = lambda q: q.locator("#stDocHost .nttuna g").count(); mias = lambda q: q.locator("#stDocHost .ntsvg g").count()
    capa = lambda q, l: (q.click('#ntBar [data-l="%s"]' % l), q.wait_for_timeout(900))
    def raya(q, dy, x0=60, x1=200):   # debajo de la barra, con el dedo
        x, y, w, h = box(q); yy = q.evaluate("document.getElementById('ntBar').getBoundingClientRect().bottom") + dy; Hand(q).finger([(x + x0 + (x1 - x0) * i / 12, yy) for i in range(13)]); q.wait_for_timeout(250)
    # tuno: sin elección
    abre(pp); check("tuno: sin anotaciones de la tuna, sin franja", pp.is_hidden("#ntInfo") and tuna(pp) == 0)
    pp.click("#ntBtn"); pp.wait_for_timeout(400); check("tuno: al anotar no se le ofrece «Para toda la tuna»", pp.is_hidden(".ntwho")); raya(pp, 200); check("tuno: su nota, en su capa", mias(pp) == 1 and tuna(pp) == 0); pp.click("#ntBar .ntok"); pp.wait_for_timeout(500)
    # organizador
    pc.click("#ntBtn"); pc.wait_for_timeout(400); check("organizador: elige, y empieza en «Solo para mí»", pc.is_visible(".ntwho") and pc.get_attribute('[data-l="m"]', "aria-pressed") == "true" and pc.evaluate("Notas._state().layer") == "m"); foto(pc, "horiz_solo")
    raya(pc, 120); check("«Solo para mí»: va a la suya", mias(pc) == 1 and tuna(pc) == 0)
    capa(pc, "t"); check("«Para toda la tuna»: avisa", "toda la tuna" in pc.inner_text("#toast") and pc.evaluate("document.getElementById('ntBar').classList.contains('tuna')"))
    raya(pc, 180); raya(pc, 230); tool(pc, "s"); pc.click('#ntBar [data-s="mf"]'); x, y, w, h = box(pc); yy = pc.evaluate("document.getElementById('ntBar').getBoundingClientRect().bottom") + 280; Hand(pc).finger([(x + 120, yy), (x + 120, yy)]); pc.wait_for_timeout(300); foto(pc, "horiz_tuna")
    check("la tuna: tres anotaciones, y la suya intacta", tuna(pc) == 3 and mias(pc) == 1, (tuna(pc), mias(pc)))
    check("antes de «Listo» no sale del móvil", pc.evaluate("id=>Media.api('GET','/notas/'+id).then(r=>r.json()).then(j=>j.v)", pdf) == 0)
    tool(pc, "e"); raya(pc, 120); check("la goma no toca la otra capa", mias(pc) == 1 and tuna(pc) == 3); tool(pc, "p")
    raya(pc, 330); pc.click('#ntBar [data-a="u"]'); pc.wait_for_timeout(200); check("deshacer, en la capa de la tuna", tuna(pc) == 3)
    pc.click("#ntBar .ntok"); pc.wait_for_timeout(2500); check("«Listo» publica", "ya lo ve toda la tuna" in pc.inner_text("#toast"), pc.inner_text("#toast")); check("franja con quién y cuándo", "Anotaciones de la tuna" in pc.inner_text("#ntInfo") and "Corcho" in pc.inner_text("#ntInfo"), pc.inner_text("#ntInfo")); foto(pc, "horiz_publicado")
    # el tuno las ve
    pp.reload(); pp.wait_for_timeout(4000); go(pp, "#/", 1500); pp.click('#tabs [data-tab="az"]'); pp.wait_for_timeout(600)
    r = pp.locator('.song[data-id="adelita"]').inner_text(); check("índice: «anotaciones nuevas» en la canción", "anotaciones nuevas" in r, r); check("  … y solo en esa", pp.locator(".song", has_text="anotaciones nuevas").count() == 1); foto(pp, "horiz_indice")
    go(pp, "#/c/adelita", 1500); check("ficha: lo dice el botón de partituras", "anotaciones nuevas" in pp.inner_text(".studybig"), pp.inner_text(".studybig"))
    abre(pp); check("tuno: ve las tres de la tuna y la suya", tuna(pp) == 3 and mias(pp) == 1, (tuna(pp), mias(pp))); foto(pp, "horiz_tuno")
    go(pp, "#/", 800); check("vistas: desaparece la marca", pp.locator(".song", has_text="anotaciones nuevas").count() == 0)
    abre(pp); pp.click("#ntBtn"); pp.wait_for_timeout(300); tool(pp, "e"); raya(pp, 180); raya(pp, 230); check("tuno: su goma no borra las de la tuna", tuna(pp) == 3); tool(pp, "p"); pp.click("#ntBar .ntok"); pp.wait_for_timeout(400)
    s = pp.evaluate("id=>Media.api('PUT','/notas/'+id,'read',{base:0,box:{iv:'x',ct:'y'}}).then(()=>200,e=>e.status)", pdf); check("tuno: ni por el servidor", s == 403, s)
    pp.click("#ntTog"); pp.wait_for_timeout(300); check("«Ocultar» las quita y deja las suyas", tuna(pp) == 0 and mias(pp) == 1); recarga(pp); check("  … y se acuerda", tuna(pp) == 0 and pp.inner_text("#ntTog") == "Ver"); pp.click("#ntTog"); pp.wait_for_timeout(300); check("«Ver» las devuelve", tuna(pp) == 3)
    # imprimir
    pp.evaluate("window.print=()=>{}"); menu_click(pp, "#stPrint"); pp.wait_for_timeout(6000)
    px = "async()=>{const i=document.querySelector('#printHost img');const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let n=0;for(let k=0;k<d.length;k+=4)if(d[k]>170&&d[k+1]<90&&d[k+2]<100)n++;return n}"
    n1 = pp.evaluate(px); cerrar(pp); pp.click("#ntTog"); pp.wait_for_timeout(300); menu_click(pp, "#stPrint"); pp.wait_for_timeout(6000); n2 = pp.evaluate(px); cerrar(pp); pp.click("#ntTog"); check("al imprimir salen las de la tuna, salvo si se ocultan", n1 > n2 * 1.8 and n2 > 50, (n1, n2))
    # dos organizadores a la vez
    abre(pm); check("el otro organizador las ve", tuna(pm) == 3); abre(pc)
    for q in (pc, pm): q.click("#ntBtn"); q.wait_for_timeout(300); capa(q, "t")
    raya(pc, 330); tool(pm, "e"); raya(pm, 180); tool(pm, "p"); raya(pm, 370); check("cada uno en su móvil: uno añade; el otro borra una y añade otra", tuna(pc) == 4 and tuna(pm) == 3, (tuna(pc), tuna(pm)))
    pc.click("#ntBar .ntok"); pc.wait_for_timeout(2500); pm.click("#ntBar .ntok"); pm.wait_for_timeout(3500); check("se unen: ni se pierde lo añadido ni vuelve lo borrado", tuna(pm) == 4, tuna(pm)); abre(pc); check("  … y el primero lo ve igual", tuna(pc) == 4, tuna(pc))
    # sin conexión
    pc.click("#ntBtn"); pc.wait_for_timeout(300); capa(pc, "t"); raya(pc, 420); cc.set_offline(True); pc.click("#ntBar .ntok"); pc.wait_for_timeout(1500); check("sin conexión: queda pendiente y lo dice", "Sin conexión" in pc.inner_text("#toast") and "sin enviar" in pc.inner_text("#ntInfo"), pc.inner_text("#toast")); cc.set_offline(False); pc.wait_for_timeout(4500)
    check("al volver la conexión se envía solo", "sin enviar" not in pc.inner_text("#ntInfo")); recarga(pp); check("  … y el tuno la ve", tuna(pp) == 5, tuna(pp))
    # salir sin pulsar Listo también publica; no cambiar nada no crea versión
    v0 = pc.evaluate("id=>Media.api('GET','/notas/'+id).then(r=>r.json()).then(j=>j.v)", pdf); pc.click("#ntBtn"); pc.wait_for_timeout(300); capa(pc, "t"); pc.click("#ntBar .ntok"); pc.wait_for_timeout(1500); check("sin cambios no se publica nada", pc.evaluate("id=>Media.api('GET','/notas/'+id).then(r=>r.json()).then(j=>j.v)", pdf) == v0)
    # notas personales aparte
    ex = pc.evaluate("Notas.ready().then(()=>Notas.ids())"); check("«Mi código» solo lleva las personales", ex == [pdf], ex); check("la personal del organizador no la ve nadie más", mias(pm) == 0)
    # administrador: deshacer y versiones
    pa.reload(); pa.wait_for_timeout(4000); go(pa, "#/administrar/cambios", 3000); r = pa.locator(".tulog p", has_text="Anotó «Bandurria 1» de Adelita"); check("Últimos cambios: quién anotó y en qué partitura", r.count() == 4, r.all_inner_texts()); foto(pa, "cambios")
    r.first.locator(".tuun").click(); pa.wait_for_timeout(3500); recarga(pp); check("deshacer la última", tuna(pp) == 4, tuna(pp))
    go(pa, "#/administrar", 300); go(pa, "#/administrar/cambios", 2500); pa.locator(".tulog p", has_text="Anotó «Bandurria 1»").last.locator(".tuun").click(); pa.wait_for_timeout(3500); recarga(pp); check("deshacer la primera: queda sin anotaciones", tuna(pp) == 0 and pp.is_hidden("#ntInfo"), tuna(pp)); check("  … y la suya sigue", mias(pp) == 1)
    abre(pa); menu_click(pa, "#stNotes"); pa.click("#ntVers"); pa.wait_for_timeout(1500); foto(pa, "versiones"); t = pa.inner_text("#nvL"); check("Versiones: con quién y cuántas", "Corcho · 3 anotaciones" in t, t); pa.locator("#nvL .fitem", has_text="5 anotaciones").first.locator("[data-nv]").click(); pa.wait_for_timeout(3000); check("volver a una versión", tuna(pa) == 5, tuna(pa)); recarga(pp); check("  … y el tuno la ve", tuna(pp) == 5)
    menu_click(pp, "#stNotes"); check("tuno: panel con las dos, sin versiones", "De la tuna" in pp.inner_text("#overlay") and "Mías" in pp.inner_text("#overlay") and pp.locator("#ntVers").count() == 0); foto(pp, "panel"); cerrar(pp)
    # deja de ser organizador
    go(pa, "#/administrar/tunos", 2500); pa.locator("#admTunos .xrow", has_text="Mochuelo").locator("[data-rol]").click(); pa.wait_for_timeout(2000); pm.reload(); pm.wait_for_timeout(4500); cerrar(pm); abre(pm); pm.click("#ntBtn"); pm.wait_for_timeout(300); check("ex organizador: ya no puede elegir «Para toda la tuna»", pm.is_hidden(".ntwho")); pm.click("#ntBar .ntok")
    # en la ficha, nada
    pc.select_option("#stDoc", "guitar"); pc.wait_for_timeout(600); check("ficha de letra y acordes: sin lápiz ni franja", pc.is_hidden("#ntBtn") and pc.is_hidden("#ntInfo"))
    # tamaños
    for n, w, h in (("tablet", 820, 1180), ("apaisado", 844, 390), ("mini", 320, 568)):
        pa.set_viewport_size({"width": w, "height": h}); abre(pa); pa.click("#ntBtn"); pa.wait_for_timeout(400); capa(pa, "t"); pa.wait_for_timeout(300); check("%s: la barra cabe" % n, pa.evaluate("document.querySelector('#ntBar .ntok').getBoundingClientRect().right<=innerWidth+1") and ancho(pa)); foto(pa, "horiz_" + n); pa.click("#ntBar .ntok"); pa.wait_for_timeout(500)
    check("sin errores de JavaScript", not errs, errs[:4])
    b.close()
srv.shutdown(); print("\n2.10: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
