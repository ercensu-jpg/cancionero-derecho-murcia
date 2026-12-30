#!/usr/bin/env python3
"""Versión 2.5: «Mi código»: notas, favoritas y repertorios iguales en varios dispositivos. Requiere el Worker local y DM_FILES."""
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


RES2 = []
def ok(n, v, d=""): RES2.append(bool(v)); print(("  OK  " if v else "  FALLO ") + n + ("  · " + str(d)[:260] if d != "" else ""), flush=True)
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

errs = []
def device(b, name, **kw):
    c = b.new_context(**kw); c.set_default_timeout(15000); pg = c.new_page()
    pg.on("pageerror", lambda e: errs.append(name + ": " + str(e))); pg.on("dialog", lambda d: d.accept())
    login(pg, APW); return c, pg
def music(pg, doc=None):
    pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(1200)
    if pg.get_attribute('#studyBtn', 'aria-pressed') != 'true': pg.click("#studyBtn")
    pg.wait_for_timeout(1000)
    if doc: pg.select_option("#stDoc", doc)
    if doc or pg.locator("#stDoc option").count() > 1: pg.wait_for_selector("#stDocHost .ntsvg"); pg.wait_for_timeout(1200)
def sync(pg): r = pg.evaluate("Sync.run(true)"); pg.wait_for_timeout(300); return r
def g(pg): return pg.locator('.ntsvg[data-n="1"] g').count()
def store(pg): return pg.evaluate("(()=>{const s=__cancionero.store();return {fav:s.fav,status:s.status,sets:s.sets}})()")
def draw(pg, dy, keep=False):
    pg.click("#ntBtn"); pg.wait_for_timeout(300); x, y, w, h = box(pg); yy = max(y, 0) + 150 + dy; Hand(pg).pen(line(x + 60, yy, x + 260, yy))
    if not keep: pg.click('#ntBar [data-a="ok"]'); pg.wait_for_timeout(200)
def panel(pg): pg.evaluate("Sync.panel()"); pg.wait_for_timeout(500)
PCV = dict(viewport={"width": 1280, "height": 1000}); TAB = dict(viewport={"width": 900, "height": 1200}, is_mobile=True, has_touch=True, device_scale_factor=2)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    cp, pc = device(b, "pc", **PCV)
    pc.goto(URL + "#/c/bolero-a-murcia"); pc.wait_for_timeout(1000); pc.click("#studyBtn"); pc.wait_for_timeout(1000)
    upload(pc, F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", "Bandurria 1", "partitura", "Bandurria"); pc.wait_for_selector("#stDocHost .ntsvg"); pc.wait_for_timeout(1500); doc = state(pc)["doc"]

    # código
    r = pc.evaluate("(()=>{let mal=0,bien=0;for(let i=0;i<300;i++){const c=Sync._create();if(Sync._parse(Sync._pretty(c).toLowerCase())===c)bien++;const k=i%16,a='0123456789ABCDEFGHJKMNPQRSTVWXYZ',n=a[(a.indexOf(c[k])+1+i%31)%32];if(n!==c[k]&&Sync._parse(c.slice(0,k)+n+c.slice(k+1)))mal++}return [bien,mal]})()")
    ok("300 códigos: se leen en minúsculas y con guiones; un carácter equivocado siempre se detecta", r == [300, 0], r)
    ok("O por 0 e I por 1 se entienden", pc.evaluate("(()=>{let c;do{c=Sync._create()}while(!/0/.test(c)||!/1/.test(c));return Sync._parse(c.replace(/0/g,'O').replace(/1/g,'I'))===c})()"))
    draw(pc, 0); pc.evaluate("document.getElementById('fav').click()")
    ok("sin código: aviso de que está solo en este dispositivo", pc.evaluate("localStorage.getItem('derechoMurcia.codigo')") is None)
    menu_click(pc, "#stNotes"); pc.wait_for_timeout(300); pc.click("#ntSync"); pc.wait_for_timeout(300); pc.screenshot(path=OUT + "/v25_intro.png")
    pc.click("#syNew"); pc.wait_for_selector("#syQR svg"); pc.wait_for_timeout(1500); code = pc.inner_text(".sycode")
    ok("«Crear mi código»: 4 grupos de 4, QR y «Sincronizado ahora mismo»", re.fullmatch(r"([0-9A-Z]{4}-){3}[0-9A-Z]{4}", code) and "ahora mismo" in pc.inner_text("#syState"), pc.inner_text("#syState"))
    pc.screenshot(path=OUT + "/v25_codigo.png"); pc.locator("#syQR").screenshot(path="/tmp/qr.png"); pc.click("[data-close]")

    # tablet: escribir el código; lo que ya tenía se junta
    ct, tb = device(b, "tablet", **TAB); music(tb, doc); draw(tb, 60)
    tb.goto(URL + "#/c/adelita"); tb.wait_for_timeout(1000)
    if tb.is_visible("#study"): tb.evaluate("Media.leave&&0"); 
    tb.evaluate("document.getElementById('fav').click()"); panel(tb)
    tb.fill("#syIn", code[:-1] + ("A" if code[-1] != "A" else "B")); tb.click("#syUse"); tb.wait_for_timeout(300)
    ok("código mal escrito: lo dice", "no está bien escrito" in tb.inner_text("#syMsg"))
    tb.fill("#syIn", tb.evaluate("Sync._pretty(Sync._create())")); tb.click("#syUse"); tb.wait_for_timeout(1500)
    ok("código que no existe: lo dice y no lo guarda", "No hay nada guardado" in tb.inner_text("#syMsg") and not tb.evaluate("Sync.on()"), tb.inner_text("#syMsg"))
    tb.fill("#syIn", code.lower().replace("-", " ")); tb.click("#syUse"); tb.wait_for_selector("#overlay", state="hidden"); tb.wait_for_timeout(500)
    ok("código bueno: conectado", tb.evaluate("Sync.on()") and "Listo" in tb.inner_text("#toast"), tb.inner_text("#toast"))
    music(tb, doc); ok("en la tablet están la nota del PC y la suya", g(tb) == 2, g(tb))
    ok("y las dos favoritas", sorted(store(tb)["fav"]) == ["adelita", "bolero-a-murcia"], store(tb)["fav"])
    sync(pc); ok("en el PC también, sin cerrar la partitura", g(pc) == 2 and sorted(store(pc)["fav"]) == ["adelita", "bolero-a-murcia"], (g(pc), store(pc)["fav"]))

    pc.goto(URL + "#/c/clavelitos"); pc.wait_for_timeout(800); pd = pc.evaluate("Sync._state().pending"); music(pc, doc)
    ok("abrir una canción no deja «cambios por enviar»", pd is False)
    pc.evaluate("document.getElementById('fav').click()"); pd = pc.evaluate("Sync._state().pending"); pc.evaluate("document.getElementById('fav').click()"); ok("marcar una favorita, sí", pd is True)
    # solo: escribir en uno y abrir en el otro
    draw(pc, 120); pc.wait_for_timeout(7000)
    ok("se envía solo a los pocos segundos", pc.evaluate("Sync._state().pending") is False and pc.evaluate("Date.now()-Sync._state().ok") < 4000, pc.evaluate("Sync._state().err"))
    tb.wait_for_timeout(9000); tb.select_option("#stDoc", "guitar"); tb.wait_for_timeout(300); tb.select_option("#stDoc", doc); tb.wait_for_timeout(3000)
    ok("al abrir la partitura en la tablet, ahí está", g(tb) == 3, g(tb))

    # a la vez en los dos; borrar no reaparece; mover un sello
    draw(pc, 180); draw(tb, 240); sync(pc); sync(tb); sync(pc)
    ok("anotar en los dos a la vez: se juntan", g(pc) == 5 and g(tb) == 5, (g(pc), g(tb)))
    tb.click("#ntBtn"); tb.wait_for_timeout(300); tb.click('#ntBar [data-t="e"]'); x, y, w, h = box(tb); first = its(tb)[0]; ey = y + first["d"][1] * w / 1000; ex = x + first["d"][0] * w / 1000 + 60; Hand(tb).pen(line(ex, ey - 12, ex, ey + 12)); n = len(its(tb)); tb.click('#ntBar [data-a="ok"]')
    sync(tb); sync(pc); sync(tb); ok("lo borrado en la tablet se borra en el PC y no reaparece", n == 4 and g(pc) == 4 and g(tb) == 4, (n, g(pc), g(tb)))
    pc.click("#ntBtn"); pc.wait_for_timeout(300); pc.click('#ntBar [data-a="u"]') if pc.is_enabled('#ntBar [data-a="u"]') else None; pc.click('#ntBar [data-a="ok"]')

    # llegan notas mientras se está anotando
    tb.click("#ntBtn"); tb.wait_for_timeout(300); tb.click('#ntBar [data-t="p"]'); draw(pc, 300); sync(pc); H = Hand(tb); x, y, w, h = box(tb); yy = max(y, 0) + 500
    H.m("mousePressed", x + 60, yy); H.m("mouseMoved", x + 90, yy); tb.evaluate("window.__s=Sync.run(true)"); tb.wait_for_timeout(1200); H.m("mouseMoved", x + 200, yy); H.m("mouseReleased", x + 200, yy, 0, 0); tb.wait_for_timeout(300)
    ok("sincronizar en mitad de un trazo no lo rompe", g(tb) == 5 and len(its(tb)[-1]["d"]) >= 9, g(tb)); sync(tb); ok("y después llega lo del PC", g(tb) == 6, g(tb)); tb.click('#ntBar [data-a="ok"]'); sync(pc); ok("todo igual en ambos", g(pc) == 6, g(pc))

    # repertorios, progreso
    def edit(pg, js): pg.evaluate("(()=>{const s=__cancionero.store();%s;})()" % js); pg.evaluate("Sync.changed()")
    edit(pc, "s.sets.push({name:'Ronda',items:['adelita','clavelitos']});s.status['adelita']=2"); sync(pc); sync(tb)
    ok("repertorio y progreso pasan a la tablet", store(tb)["sets"] == [{"name": "Ronda", "items": ["adelita", "clavelitos"]}] and store(tb)["status"] == {"adelita": 2}, store(tb))
    edit(pc, "s.sets[0].items.push('guantanamera')"); edit(tb, "s.sets[0].items.splice(0,1);s.sets.push({name:'Boda',items:['clavelitos']})"); sync(pc); sync(tb); sync(pc)
    want = {"Ronda": ["clavelitos", "guantanamera"], "Boda": ["clavelitos"]}
    ok("el mismo repertorio cambiado en los dos: se unen añadir y quitar", {s["name"]: s["items"] for s in store(pc)["sets"]} == want == {s["name"]: s["items"] for s in store(tb)["sets"]}, store(pc)["sets"])
    edit(tb, "s.sets=s.sets.filter(x=>x.name!=='Boda');s.fav.splice(s.fav.indexOf('adelita'),1)"); tb.evaluate("localStorage.setItem('derechoMurcia.x','')"); sync(tb); sync(pc)
    ok("borrar un repertorio y quitar una favorita se copia", [s["name"] for s in store(pc)["sets"]] == ["Ronda"] and store(pc)["fav"] == ["bolero-a-murcia"], store(pc))
    m = pc.evaluate("(()=>{const B={fav:['a'],status:{},sets:[{name:'S',items:['a','b']}]};return Sync._mergeUser(B,{fav:[],status:{},sets:[]},{fav:['a'],status:{},sets:[{name:'S',items:['a','b','c']}]})})()")
    ok("ante la duda no se pierde: borrado aquí pero cambiado allí, se queda", len(m["sets"]) == 1 and m["fav"] == [], m)
    edit(pc, "s.fav.push('clavelitos')"); un = pc.evaluate("(async()=>{const k='u';const u=await Sync._state();return 1})()")

    # sin conexión
    sync(pc); sync(tb); ct.set_offline(True); draw(tb, 420); r = sync(tb); st = tb.evaluate("Sync._state()")
    ok("sin conexión: se guarda aquí y queda pendiente", r is False and st["pending"] and "Sin conexión" in st["err"] and g(tb) == 7, st)
    draw(pc, 480); sync(pc); ct.set_offline(False); tb.evaluate("window.dispatchEvent(new Event('online'))"); tb.wait_for_timeout(3000); sync(pc)
    ok("al volver la conexión se envía y se junta", g(tb) == 8 and g(pc) == 8, (g(tb), g(pc)))
    tb.reload(); tb.wait_for_timeout(5000); music(tb, doc); ok("al reabrir la app sigue todo", g(tb) == 8 and tb.evaluate("Sync.on()"), g(tb))

    # el servidor no ve nada legible; permisos
    k = pc.evaluate("(async()=>{const c=Sync._state().code,te=new TextEncoder(),k=await crypto.subtle.importKey('raw',te.encode(c),'PBKDF2',false,['deriveBits']),b=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:te.encode('tunapp-mi-codigo-v1'),iterations:200000},k,512);return [...new Uint8Array(b.slice(0,32))].map(x=>x.toString(16).padStart(2,'0')).join('')})()")
    j = pc.evaluate("id=>Media.api('GET','/sync/'+id).then(r=>r.json())", k)["keys"]
    raw = pc.evaluate("id=>Media.api('GET','/sync/'+id+'/u').then(r=>r.arrayBuffer()).then(b=>new TextDecoder('latin1').decode(b))", k)
    ok("en el servidor: favoritas y notas cifradas", sorted(j) == ["n-" + doc, "u"] and "clavelitos" not in raw and "Ronda" not in raw, list(j))
    code_ = lambda js: pc.evaluate("%s.then(r=>r.status,e=>e.status)" % js)
    ok("guardar sobre una versión vieja se rechaza (409)", code_("Media.api('PUT','/sync/%s/u?base=%s',null,new Blob([new Uint8Array(40)]))" % (k, "0" * 32)) == 409 and code_("Media.api('PUT','/sync/%s/u',null,new Blob([new Uint8Array(40)]))" % k) == 409)
    ok("demasiado grande se rechaza (413)", code_("Media.api('PUT','/sync/%s/n-prueba',null,new Blob([new Uint8Array(3e6)]))" % k) == 413)
    ok("sin haber entrado en la app no se puede leer", pc.evaluate("u=>fetch(u).then(r=>r.status)", API + "/sync/" + k) == 401)

    # QR con la cámara (móvil)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-i", "/tmp/qr.png", "-t", "2", "-r", "10", "-vf", "scale=360:360,pad=640:480:140:60:gray,format=yuv420p", "/tmp/qr.y4m"], check=True)
    b2 = p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-video-capture=/tmp/qr.y4m"])
    c3 = b2.new_context(**IP); c3.grant_permissions(["camera"], origin="http://127.0.0.1:8765"); c3.set_default_timeout(20000); mv = c3.new_page(); mv.on("pageerror", lambda e: errs.append("movil: " + str(e))); mv.on("dialog", lambda d: d.accept()); login(mv, APW)
    mv.evaluate("location.hash='#/'"); mv.wait_for_timeout(400); mv.click("#tabMore"); mv.click('#tabMenu [data-tab="settings"]'); mv.click("#syOpen"); mv.wait_for_timeout(300); mv.click("#syScan"); mv.wait_for_selector("#overlay", state="hidden"); mv.wait_for_timeout(800)
    ok("el móvil escanea el QR con la cámara y se conecta", mv.evaluate("Sync._pretty(Sync._state().code||'0000000000000000')") == code and mv.locator(".syscan").count() == 0)
    music(mv, doc); ok("y tiene las notas y favoritas", g(mv) == 8 and "bolero-a-murcia" in store(mv)["fav"], (g(mv), store(mv)["fav"]))

    # quitar y borrar
    panel(mv); mv.wait_for_selector("#syQR svg"); mv.wait_for_timeout(300); mv.screenshot(path=OUT + "/v25_movil.png"); mv.click("#syOff"); mv.wait_for_timeout(500); ok("quitar el código de un dispositivo: lo suyo se queda", not mv.evaluate("Sync.on()") and g(mv) == 8)
    panel(pc); pc.wait_for_timeout(300); pc.click("#syDel"); pc.wait_for_timeout(1500)
    ok("borrar la copia de internet: no queda nada en el servidor", pc.evaluate("id=>Media.api('GET','/sync/'+id).then(r=>r.json())", k)["keys"] == {} and g(pc) == 8)
    sync(tb); ok("la tablet se entera, conserva lo suyo y no lo vuelve a subir", not tb.evaluate("Sync.on()") and g(tb) == 8 and pc.evaluate("id=>Media.api('GET','/sync/'+id).then(r=>r.json())", k)["keys"] == {})
    ok("sin errores de JavaScript", not errs, errs[:4]); b2.close(); b.close()
srv.shutdown(); print("\n2.5: %d de %d correctas" % (sum(RES2), len(RES2)))
