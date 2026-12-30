#!/usr/bin/env python3
"""Versión 2.4: notas sobre las partituras. Lápiz con presión (CDP, pointerType pen), dedo, dos dedos y palma. Requiere el Worker local y DM_FILES."""
import json
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPW, APW = os.environ["DM_USER_PW"], os.environ["DM_ADMIN_PW"]
API = os.environ.get("DM_API", "http://127.0.0.1:8787")
F = os.environ["DM_FILES"]
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok), d)); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d else ""))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def guess_type(self, path):
        return "text/javascript" if path.endswith(".mjs") else super().guess_type(path)
SITE = tempfile.mkdtemp(prefix="media_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos", "bolero-a-murcia"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
ix = re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="%s">' % API, ix)
ix = re.sub(r"https://api\.github\.com[^;]*;", "https://api.github.com %s;" % API, ix, count=1)
open(os.path.join(SITE, "index.html"), "w").write(ix)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"
IP = dict(viewport={"width": 430, "height": 932}, device_scale_factor=2, is_mobile=True, has_touch=True)
GHTOK = "github_pat_admin_" + "y" * 24

def login(pg, pw):
    pg.goto(URL); pg.wait_for_timeout(600)
    if pg.is_visible("#lock"):
        pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(1500)
    pg.wait_for_timeout(1300); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
def logout(pg):
    pg.goto(URL + "#/"); pg.wait_for_timeout(200); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="settings"]'); pg.click("#logout"); pg.wait_for_timeout(300)
def state(pg): return pg.evaluate("Media._state()")
def menu_click(pg, sel):
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(100)
    pg.click(sel); pg.wait_for_timeout(150)
def upload(pg, path, title, cat=None, inst=None):
    menu_click(pg, "#stUpload")
    pg.set_input_files("#upFile", path); pg.wait_for_timeout(150)
    pg.fill("#upList .upt", title)
    if cat: pg.select_option("#upList .upc", cat)
    if inst: pg.select_option("#upList .upi", inst)
    pg.click("#upOk")
    pg.wait_for_selector("#overlay", state="hidden", timeout=30000)
    pg.wait_for_timeout(300)


TAB = dict(viewport={"width": 1000, "height": 1300}, device_scale_factor=2, is_mobile=True, has_touch=True)
RES2 = []
def ok(n, v, d=""): RES2.append(bool(v)); print(("  OK  " if v else "  FALLO ") + n + ("  · " + str(d)[:230] if d != "" else ""), flush=True)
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

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(**TAB); ctx.set_default_timeout(15000); pg = ctx.new_page(); errs = []
    def watch(pg):
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "favicon" not in m.text and "status of 4" not in m.text else None)
    watch(pg); login(pg, APW); pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(1500)
    pg.click("#studyBtn"); pg.wait_for_timeout(1200)
    ok("con la ficha de guitarra no sale ✏️", pg.is_hidden("#ntBtn"))
    upload(pg, F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", "Bandurria 1", "partitura", "Bandurria"); pg.wait_for_selector("#stDocHost .ntsvg"); pg.wait_for_timeout(1500)
    pdf = state(pg)["doc"]
    ok("con la partitura abierta sale el botón ✏️", pg.is_visible("#ntBtn"))
    pg.click("#ntBtn"); pg.wait_for_timeout(400); H = Hand(pg)
    ok("barra: lápiz, subrayador, sellos, goma, deshacer, rehacer, dedo y Listo", pg.is_visible("#ntBar") and pg.locator("#ntBar .ntrow:first-child button").count() == 8)
    ok("sin lápiz conocido, el dedo escribe", pg.get_attribute('#ntBar [data-a="d"]', "aria-pressed") == "true")
    x, y, w, h = box(pg); y0 = max(y, 0) + 200

    # dedo
    H.finger(line(x + 100, y0, x + 300, y0 + 30)); l = its(pg)
    ok("un dedo escribe un trazo", len(l) == 1 and l[0]["t"] == "p", len(l))
    ok("en su sitio (coordenadas de la página)", l and abs(l[0]["d"][0] - 100 / w * 1000) < 3 and abs(l[0]["d"][1] - (y0 - y) / w * 1000) < 3, l and l[0]["d"][:3])
    sy = pg.evaluate("scrollY"); H.finger(line(x + 300, y0 + 500, x + 300, y0 + 200), line(x + 420, y0 + 500, x + 420, y0 + 200)); sy2 = pg.evaluate("scrollY")
    ok("dos dedos mueven la página sin pintar", sy2 - sy > 150 and len(its(pg)) == 1, (sy, sy2, len(its(pg))))
    z0 = state(pg)["zoom"]; H.finger(line(x + 350, y0 + 200, x + 200, y0 + 200), line(x + 400, y0 + 200, x + 550, y0 + 200)); pg.wait_for_timeout(1800)
    ok("pellizcar amplía y el trazo sigue ahí", state(pg)["zoom"] > z0 and pg.locator('.ntsvg[data-n="1"] g').count() == 1 and len(its(pg)) == 1, (z0, state(pg)["zoom"]))
    x2, y2, w2, h2 = box(pg); g = pg.evaluate("(()=>{const r=document.querySelector('.ntsvg g path').getBoundingClientRect();return [r.left,r.top]})()")
    ok("ampliada, la nota cae en el mismo punto de la partitura", abs((g[0] - x2) / w2 - 100 / w) < 0.008 and abs((g[1] - y2) / w2 - (y0 - y) / w) < 0.008, (round((g[0] - x2) / w2, 4), round(100 / w, 4)))
    pg.evaluate("document.getElementById('stFitWidth').click()"); pg.wait_for_timeout(1500); pg.evaluate("scrollTo(0,0)"); pg.wait_for_timeout(300)

    # lápiz
    x, y, w, h = box(pg); y0 = max(y, 0) + 260
    H.pen(line(x + 100, y0, x + 500, y0, 40), lambda i: 0.1 + i / 45); l = its(pg)
    ok("el lápiz escribe, con la presión", len(l) == 2 and l[1]["d"][2] < 0.2 and l[1]["d"][-1] > 0.8, l[-1]["d"][:3] + l[-1]["d"][-3:])
    ok("más presión, trazo más grueso", pg.evaluate("(()=>{const w=[...document.querySelectorAll('.ntsvg[data-n=\"1\"] g:last-child path')].map(p=>+p.getAttribute('stroke-width'));return w.length>2&&w[w.length-1]>w[0]*1.8})()"))
    ok("al usar un lápiz, el dedo pasa a mover la página", pg.get_attribute('#ntBar [data-a="d"]', "aria-pressed") == "false" and "Lápiz detectado" in pg.inner_text("#toast"), pg.inner_text("#toast"))
    pg.wait_for_timeout(900); sy = pg.evaluate("scrollY"); H.finger(line(x + 300, y0 + 500, x + 300, y0 + 200)); pg.wait_for_timeout(400)
    ok("el dedo mueve la página y no pinta", pg.evaluate("scrollY") - sy > 100 and len(its(pg)) == 2, pg.evaluate("scrollY") - sy)
    pg.evaluate("scrollTo(0,0)"); pg.wait_for_timeout(900)
    # palma: mano apoyada y arrastrando con el lápiz escribiendo
    H.m("mousePressed", x + 100, y0 + 60); H.m("mouseMoved", x + 150, y0 + 60); sy = pg.evaluate("scrollY")
    H.t("touchStart", [(x + 400, y0 + 500)]); 
    for k in range(1, 12): H.t("touchMove", [(x + 400, y0 + 500 - 25 * k)]); H.m("mouseMoved", x + 150 + 10 * k, y0 + 60)
    H.t("touchEnd", []); H.m("mouseReleased", x + 260, y0 + 60, 0, 0); pg.wait_for_timeout(300); l = its(pg)
    ok("palma apoyada: ni pinta ni mueve la página, y el trazo del lápiz sale entero", pg.evaluate("scrollY") == sy and len(l) == 3 and abs(l[-1]["d"][-3] - 260 / w * 1000) < 3, (pg.evaluate("scrollY") - sy, len(l), l[-1]["d"][-3:]))

    # subrayador, sellos
    tool(pg, "h"); H.pen(line(x + 80, y0 + 120, x + 480, y0 + 120)); l = its(pg)
    ok("subrayador: ancho, amarillo y translúcido", l[-1]["t"] == "h" and l[-1]["c"] == "#ffd400" and l[-1]["w"] == 20 and pg.evaluate("getComputedStyle(document.querySelector('.nt-h')).mixBlendMode") == "multiply")
    tool(pg, "s"); pg.click('#ntBar [data-s="mf"]'); H.pen([(x + 300, y0 + 200)]); l = its(pg)
    ok("sello mf con un toque", l[-1]["t"] == "s" and l[-1]["s"] == "mf" and pg.locator(".ntsvg text", has_text="mf").count() == 1)
    H.pen(line(x + 300, y0 + 200, x + 360, y0 + 230)); l2 = its(pg)
    ok("arrastrarlo lo mueve (no pone otro)", len(l2) == len(l) and abs(l2[-1]["x"] - l[-1]["x"] - 60 / w * 1000) < 3)
    for i, s in enumerate(["<", ">", "’", "► entra", "¡ojo!", "cresc.", "p", "ff"]): pg.click('#ntBar [data-s="%s"]' % s); H.pen([(x + 90 + 110 * i, y0 + 300)])
    ok("reguladores, respiración, entrada, ¡ojo!…", len(its(pg)) == len(l2) + 8)
    pg.click('#ntBar [data-t="p"]'); pg.wait_for_timeout(200); pg.screenshot(path=OUT + "/v24_tablet.png")

    # goma, deshacer, rehacer
    n = len(its(pg)); tool(pg, "e"); H.pen(line(x + 300, y0 + 90, x + 300, y0 + 150)); 
    ok("la goma borra solo lo que toca (el subrayado)", len(its(pg)) == n - 1 and not any(i["t"] == "h" for i in its(pg)))
    pg.click('#ntBar [data-a="u"]'); ok("deshacer lo recupera", len(its(pg)) == n and pg.locator('.ntsvg[data-n="1"] g').count() == n)
    pg.click('#ntBar [data-a="r"]'); ok("rehacer lo vuelve a borrar", len(its(pg)) == n - 1)
    pg.click('#ntBar [data-a="u"]'); tool(pg, "p")
    H.pen(line(x + 300, y0 + 90, x + 300, y0 + 150), buttons=2, button="right"); ok("botón lateral del lápiz: borra", len(its(pg)) == n - 1, len(its(pg))); pg.keyboard.press("Control+z"); ok("Ctrl+Z deshace", len(its(pg)) == n)
    ok("no se pasa página ni se actualiza la app mientras se anota", pg.evaluate("Notas.blocks({pointerType:'pen'})"))

    # guardar y volver
    pg.click('#ntBar [data-a="ok"]'); pg.wait_for_timeout(500); ok("«Listo» cierra la barra y las notas quedan a la vista", pg.is_hidden("#ntBar") and pg.locator('.ntsvg[data-n="1"] g').count() == n)
    H.pen(line(x + 100, y0 + 400, x + 300, y0 + 400)); ok("sin «Anotar» no se escribe", len(its(pg)) == n)
    pg.reload(); pg.wait_for_timeout(3000)
    if pg.is_visible("#lock"): pg.fill("#pw", APW); pg.click("#unlockBtn"); pg.wait_for_timeout(3000)
    pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(1000)
    if pg.is_hidden("#study"): pg.click("#studyBtn")
    pg.wait_for_selector("#stDocHost .ntsvg g", timeout=20000); pg.wait_for_timeout(800)
    ok("al recargar la app siguen todas", pg.locator('.ntsvg[data-n="1"] g').count() == n, pg.locator('.ntsvg[data-n="1"] g').count())

    # imprimir con notas
    pg.evaluate("window.print=()=>{}"); menu_click(pg, "#stPrint"); pg.wait_for_selector("#prGo", timeout=20000)
    red = "(async()=>{const im=document.querySelector('#printHost img');await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const g=c.getContext('2d');g.drawImage(im,0,0);const d=g.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]>170&&d[i+1]<70&&d[i+2]<80)n++;return n})()"
    r = pg.evaluate(red); ok("al imprimir salen las notas", r > 300, r); pg.click("[data-close]")
    # ocultar
    menu_click(pg, "#stNotes"); pg.wait_for_timeout(300); pg.screenshot(path=OUT + "/v24_panel.png"); pg.click("#ntHide"); pg.wait_for_timeout(200)
    ok("ocultar mis notas", pg.locator(".ntsvg g").count() == 0)
    menu_click(pg, "#stNotes"); pg.wait_for_timeout(300); pg.click("#ntHide"); pg.wait_for_timeout(200); ok("y mostrarlas", pg.locator(".ntsvg g").count() == n)
    menu_click(pg, "#stNotes"); pg.wait_for_timeout(300)
    with pg.expect_download() as dl: pg.click("#ntExp")
    copy = "/tmp/notas.json"; dl.value.save_as(copy); d = json.load(open(copy))
    ok("guardar una copia (.json)", d["format"] == "tunapp-notas" and len(d["docs"]) == 1 and len(d["docs"][0]["pages"]["1"]) == n, dl.value.suggested_filename); pg.click("[data-close]")

    # partitura en imagen, otra canción sin mezclar
    upload(pg, F + "/foto_partitura.png", "Foto", "partitura", "Laúd"); pg.wait_for_selector("#stDocHost img + .ntsvg, #stDocHost .ntsvg"); pg.wait_for_timeout(1000)
    ok("otra partitura empieza sin notas", pg.locator(".ntsvg g").count() == 0)
    pg.click("#ntBtn"); pg.wait_for_timeout(300); H = Hand(pg); x, y, w, h = box(pg); yy = max(y, 0) + 200; H.pen(line(x + 50, yy, x + 200, yy)); 
    ok("también se anota en imágenes", len(its(pg)) == 1)
    pg.select_option("#stDoc", pdf); pg.wait_for_selector('.ntsvg g'); pg.wait_for_timeout(1000)
    ok("al cambiar de partitura se deja de anotar y cada una tiene las suyas", pg.is_hidden("#ntBar") and pg.locator('.ntsvg[data-n="1"] g').count() == n)

    # otro dispositivo (móvil): cargar la copia
    c2 = b.new_context(**IP); c2.set_default_timeout(15000); pm = c2.new_page(); watch(pm); login(pm, APW); pm.goto(URL + "#/c/bolero-a-murcia"); pm.wait_for_timeout(1500)
    if pm.is_hidden("#study"): pm.click("#studyBtn")
    pm.wait_for_timeout(1500); pm.select_option("#stDoc", pdf); pm.wait_for_selector(".ntsvg"); pm.wait_for_timeout(1500)
    ok("en otro dispositivo no se ven mis notas", pm.locator(".ntsvg g").count() == 0)
    menu_click(pm, "#stNotes"); pm.wait_for_timeout(300); pm.set_input_files("#ntFile", copy); pm.wait_for_timeout(1000)
    ok("«Cargar una copia» las trae", pm.locator('.ntsvg[data-n="1"] g').count() == n, pm.inner_text("#toast"))
    r = pm.evaluate("t=>Notas._import(t)", open(copy).read()); ok("cargarla dos veces no duplica", r["added"] == 0, r)
    bad = pm.evaluate("Notas._import('{\"format\":\"otra\"}').then(()=>'mal',e=>e.message)"); ok("un archivo que no es una copia se rechaza", "no es una copia" in bad, bad)
    evil = json.dumps({"format": "tunapp-notas", "docs": [{"id": pdf, "pages": {"1": [{"i": "aaaaaa", "t": "s", "s": "<img src=x>", "c": "#d0161d", "x": 1, "y": 1, "z": 20}, {"i": "bbbbbb", "t": "p", "c": "red;x", "w": 2, "d": [1, 1, 1]}]}}]})
    ok("y lo que no sea una nota válida se ignora", pm.evaluate("t=>Notas._import(t)", evil)["added"] == 0)
    pm.click("#ntBtn"); pm.wait_for_timeout(400); tool(pm, "s"); pm.wait_for_timeout(200); pm.screenshot(path=OUT + "/v24_movil.png")
    fits = pm.evaluate("(()=>{const b=document.querySelector('#ntBar .ntok').getBoundingClientRect();return b.right<=innerWidth && document.documentElement.scrollWidth<=innerWidth+1})()"); ok("en el móvil la barra cabe a lo ancho", fits)
    hm = Hand(pm); x, y, w, h = box(pm); m0 = len(its(pm)); yy = pm.evaluate("document.getElementById('ntBar').getBoundingClientRect().bottom") + 220; hm.finger([(x + 60, yy), (x + 60, yy)]); ok("en el móvil, un sello con el dedo", len(its(pm)) == m0 + 1, (m0, len(its(pm))))
    ok("sin errores de JavaScript", not errs, errs[:4]); b.close()
srv.shutdown(); print("\n2.4: %d de %d correctas" % (sum(RES2), len(RES2)))
