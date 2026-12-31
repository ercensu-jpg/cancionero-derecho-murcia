#!/usr/bin/env python3
"""Versión 2.9: autonomía de los organizadores, papelera, versiones y deshacer. Requiere el Worker local y DM_MOTE=1."""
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
SITE = tempfile.mkdtemp(prefix="v29_site_")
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
    except Exception: pg.screenshot(path=OUT + "/v29_fallo.png"); print("lock:", pg.is_visible("#lock"), pg.inner_text("#lockMsg"), errs, pg.evaluate("Date.now()")); raise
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
def foto(pg, n): pg.screenshot(path=OUT + "/v29_%s.png" % n, full_page=not n.startswith("horiz"))
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")
    ca, pa = dev(b, "admin", APW); pa.wait_for_timeout(2000); pa.evaluate("localStorage.removeItem('derechoMurcia.moteLuego')"); pa.is_visible("#moIn") or pa.reload(); mote(pa, "Censu"); pa.click("[data-close]"); pa.wait_for_timeout(500)
    cp, pp = crear(b, "Pelusa"); cc, pc = crear(b, "Corcho"); cm, pm = crear(b, "Mochuelo")
    go(pa, "#/administrar/tunos", 2500)
    for n in ("Corcho", "Mochuelo"): pa.locator("#admTunos .xrow", has_text=n).locator("[data-rol]").click(); pa.wait_for_timeout(2200)
    for q in (pc, pm):
        q.reload(); q.wait_for_timeout(4500)
        if q.is_visible("#overlay"): q.click("#overlay [data-close]")
    check("dos organizadores nombrados", botones(pc) == (1, 0) and botones(pm) == (1, 0))
    host = lambda q: q.evaluate("(()=>{const h=document.getElementById('host').cloneNode(true);h.querySelectorAll('.c').forEach(e=>e.remove());return h.textContent})()")
    def corregir(q, viejo, nuevo, guardar=True):
        go(q, "#/", 200); go(q, "#/c/clavelitos", 1800); q.click("#fixEdit"); q.wait_for_selector("#fxText"); q.wait_for_timeout(300); x = q.input_value("#fxText"); assert viejo in x, x[:400]
        q.fill("#fxText", x.replace(viejo, nuevo, 1))
        if guardar: q.click("#fxOk"); q.wait_for_timeout(3000)
    def recarga(q, h="#/c/clavelitos"):
        q.reload(); q.wait_for_timeout(3500); go(q, "#/", 200); go(q, h, 2500)
    # primera palabra larga de la letra: se cambia por otra de prueba
    go(pc, "#/c/clavelitos", 2000); pc.click("#fixEdit"); pc.wait_for_selector("#fxText"); base = pc.input_value("#fxText"); cerrar(pc)
    pal = next(w for l in base.split("\n") if l.startswith(" ") for w in re.findall(r"[a-záéíóúñ]{6,}", l))
    corregir(pc, pal, "PRUEBAUNO"); foto(pc, "ficha_org")
    check("organizador corrige LETRA de una canción del cancionero", "PRUEBAUNO" in host(pc).replace("\n", "")); check("  … sin «sin revisar»", "sin revisar" not in pc.inner_text("#rinfo"))
    recarga(pp); check("la tuna la ve al momento, sin marcas", "PRUEBAUNO" in host(pp).replace("\n", "") and pp.inner_text("#rinfo").strip() == "", pp.inner_text("#rinfo")); foto(pp, "ficha_tuno")
    cp.set_offline(True); recarga(pp); check("y también sin conexión, recién abierta la app", "PRUEBAUNO" in host(pp).replace("\n", "")); cp.set_offline(False)
    # dos a la vez: no se pisan
    corregir(pc, "PRUEBAUNO", "PRUEBAPERDIDA", guardar=False)
    corregir(pm, "PRUEBAUNO", "PRUEBADOS"); check("otro organizador corrige lo del primero", "PRUEBADOS" in host(pm).replace("\n", ""))
    pc.click("#fxOk"); pc.wait_for_timeout(2500); check("dos a la vez: avisa y no pisa; el texto sigue ahí", "Otra persona ha cambiado" in pc.inner_text("#fxMsg") and "PRUEBAPERDIDA" in pc.input_value("#fxText"), pc.inner_text("#fxMsg")); foto(pc, "conflicto"); cerrar(pc)

    # canción nueva de uno, la corrige el otro
    go(pc, "#/organizar", 1200); pc.click("#orSong"); pc.wait_for_timeout(300); pc.fill("#sfTitle", "Ronda de prueba"); pc.fill("#sfText", "|LAm      MI\n una ronda nueva\n|MI       LAm\n de la tuna entera"); pc.click("#sfSend"); pc.wait_for_timeout(3500)
    col = pc.evaluate("location.hash"); check("canción nueva: vale al momento", col.startswith("#/c/col-") and "sin revisar" not in pc.inner_text("#rinfo"), pc.inner_text("#rinfo"))
    recarga(pm, col); check("el otro organizador la puede editar", pm.is_visible("#editCollab")); pm.click("#editCollab"); pm.wait_for_selector("#sfTitle"); pm.fill("#sfTitle", "Ronda de prueba bis"); pm.click("#sfSend"); pm.wait_for_timeout(3500); check("  … y queda cambiada", "Ronda de prueba bis" in pm.inner_text("#rt"))

    # archivos: sube uno, lo borra el otro, se recupera en la papelera
    go(pc, "#/organizar", 800); pc.click("#orUp"); pc.wait_for_timeout(300); pc.click('[data-pk="adelita"]'); pc.wait_for_timeout(2000)
    pc.set_input_files("#upFile", os.environ["DM_FILES"] + "/Bolero_a_Murcia_-_Bandurria_1.pdf"); pc.wait_for_timeout(300); pc.fill("#upList .upt", "Partitura de prueba"); pc.click("#upOk"); pc.wait_for_selector("#overlay", state="hidden", timeout=30000); pc.wait_for_timeout(1000)
    def archivos(q):
        go(q, "#/", 200); q.evaluate("Media.loadIndex(true).then(()=>0)"); go(q, "#/c/adelita", 1500); q.click(".studybig"); q.wait_for_timeout(1200)
        if q.is_hidden("#stFiles"):
            if q.is_hidden("#stMenu"): q.click("#stMenuBtn"); q.wait_for_timeout(200)
            q.click("#stFilesBtn"); q.wait_for_timeout(300)
        return q.locator("#stFiles .fitem", has_text="Partitura de prueba")
    it = archivos(pm); it.locator('[data-f="trash"]').click(); pm.wait_for_timeout(2000); check("otro organizador manda el archivo a la papelera", "En la papelera" in it.inner_text())
    recarga(pp, "#/c/adelita"); check("la tuna deja de verlo", pp.locator(".studybig").count() == 0 or "1 partitura" not in pp.inner_text(".studybig"))
    go(pm, "#/organizar", 1200); foto(pm, "organizar"); pm.click("#orTrash"); pm.wait_for_timeout(1500); foto(pm, "papelera"); check("Organizar › Papelera lo enseña", "Partitura de prueba" in pm.inner_text("#tpL")); pm.locator("[data-tp]").first.click(); pm.wait_for_timeout(2000); check("  … y lo recupera", "vacía" in pm.inner_text("#tpL")); cerrar(pm)
    it = archivos(pm); it.locator('[data-f="trash"]').click(); pm.wait_for_timeout(2000)

    # agenda y avisos
    d2 = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
    go(pc, "#/organizar", 800); pc.click("#orEv"); pc.wait_for_timeout(400); pc.fill("#eTitle", "Ronda de Reyes"); pc.fill("#eDate", d2); pc.fill("#eTime", "21:00"); pc.click("#eOk"); pc.wait_for_timeout(3000); cerrar(pc)
    key = pc.evaluate("Agenda.upcoming().filter(o=>o.title==='Ronda de Reyes')[0].key")
    go(pc, "#/organizar", 800); pc.evaluate("k=>Agenda.edit(k)", key); pc.wait_for_timeout(400); pc.fill("#eTime", "22:30"); pc.click("#eOk"); pc.wait_for_timeout(3000); cerrar(pc)
    pc.click("#orAviso"); pc.wait_for_timeout(300); pc.fill("#avText", "Traed la capa"); pc.click("#avOk"); pc.wait_for_timeout(2500)
    go(pc, "#/inicio", 1500); pc.click("[data-del]"); pc.wait_for_timeout(2500); check("aviso borrado", "Traed la capa" not in pc.inner_text("#start"))

    # ------------------------------------------------ administrador: últimos cambios y deshacer
    pa.reload(); pa.wait_for_timeout(4000); go(pa, "#/administrar", 2500); check("Administrar: «Todo al día», nada que aprobar", "por incorporar" not in pa.inner_text("#admHome") and "corrección" not in pa.inner_text("#admHome"), pa.inner_text("#admHome")[:200])
    dlg = []; pa.on("dialog", lambda d: dlg.append(d.message))
    def deshacer(txt):
        go(pa, "#/administrar", 200); go(pa, "#/administrar/cambios", 2500); r = pa.locator(".tulog p", has_text=txt).filter(has=pa.locator(".tuun")).first; r.locator(".tuun").click(); pa.wait_for_timeout(3500)
    go(pa, "#/administrar/cambios", 2500); foto(pa, "cambios"); t = pa.inner_text(".tulog"); check("Últimos cambios: canciones, archivos, agenda y avisos", all(x in t for x in ("Corrigió «Clavelitos»", "Añadió la canción «Ronda de prueba»", "Mandó a la papelera «Partitura de prueba»", "Ronda de Reyes", "Aviso borrado", "Corcho", "Mochuelo")), t[:900])
    ev = lambda q: q.evaluate("(Agenda.upcoming().filter(o=>o.title==='Ronda de Reyes')[0]||{}).time")
    r = pa.locator(".tulog p", has_text="Ronda de Reyes"); check("agenda: dos apuntes con «Deshacer»", r.locator(".tuun").count() == 2, r.all_inner_texts())
    r.first.locator(".tuun").click(); pa.wait_for_timeout(3500); check("deshacer un cambio de hora", ev(pa) == "21:00", ev(pa)); check("  … queda marcado «Deshecho»", "Deshecho" in pa.inner_text(".tulog")); foto(pa, "deshecho")
    deshacer("Aviso borrado"); go(pa, "#/inicio", 2000); check("deshacer el borrado de un aviso", "Traed la capa" in pa.inner_text("#start"))
    deshacer("Mandó a la papelera"); recarga(pp, "#/c/adelita"); check("deshacer un borrado de archivo: la tuna lo vuelve a ver", "1 partitura" in pp.inner_text(".studybig"), pp.inner_text(".studybig"))
    dlg.clear(); go(pa, "#/administrar", 200); go(pa, "#/administrar/cambios", 2500); rows = pa.locator(".tulog p", has_text="Corrigió «Clavelitos»"); check("dos correcciones apuntadas", rows.count() == 2)
    rows.first.locator(".tuun").click(); pa.wait_for_timeout(3500); recarga(pp); check("deshacer la última corrección: vuelve la anterior", "PRUEBAUNO" in host(pp).replace("\n", "")); check("  … sin aviso de otros cambios", "OJO" not in dlg[0], dlg)
    deshacer("Deshizo: Corrigió «Clavelitos»"); recarga(pp); check("deshacer lo deshecho", "PRUEBADOS" in host(pp).replace("\n", ""))
    dlg.clear(); go(pa, "#/administrar", 200); go(pa, "#/administrar/cambios", 2500); pa.locator(".tulog p").filter(has_text="Corrigió «Clavelitos»").filter(has_not_text="Deshizo").last.locator(".tuun").click(); pa.wait_for_timeout(3500)
    check("deshacer la primera avisa de lo que vino después", "OJO" in dlg[0], dlg); recarga(pp); check("  … y vuelve al cancionero", pal in host(pp).replace("\n", "") and "PRUEBA" not in host(pp).replace("\n", ""))
    deshacer("Deshizo: Corrigió «Clavelitos»"); recarga(pp); check("  … y se puede recuperar", "PRUEBADOS" in host(pp).replace("\n", ""))
    # versiones
    go(pa, "#/administrar/cancionero", 2500); foto(pa, "cancionero"); check("Cancionero: añadidas y corregidas", "Ronda de prueba bis" in pa.inner_text("#admXList") and "Clavelitos" in pa.inner_text("#admFixList"))
    pa.click('[data-fixv="clavelitos"]'); pa.wait_for_timeout(1800); n = pa.locator("[data-vb]").count(); pa.locator("[data-vs]").last.click(); pa.wait_for_timeout(1500); foto(pa, "versiones"); check("Versiones: se ven y se pueden mirar", n >= 2 and "PRUEBAUNO" in pa.evaluate("(()=>{const h=document.getElementById('vrP').cloneNode(true);h.querySelectorAll('.c').forEach(e=>e.remove());return h.textContent})()").replace("\n", ""), n)
    pa.locator("[data-vb]").last.click(); pa.wait_for_timeout(3500); recarga(pp); check("volver a una versión anterior", "PRUEBAUNO" in host(pp).replace("\n", ""))
    # editor del administrador
    go(pa, "#/administrar", 300); go(pa, "#/administrar/cancionero", 2000); pa.select_option("#admSong", "clavelitos"); pa.wait_for_timeout(300); x = pa.input_value("#admText"); check("el editor del administrador parte del texto corregido", "PRUEBAUNO" in x)
    pa.fill("#admText", x.replace("PRUEBAUNO", "PRUEBAADMIN")); pa.click("#admSave"); pa.wait_for_timeout(800); go(pa, "#/c/clavelitos", 1500); check("  … y lo que guarda manda sobre la corrección", "PRUEBAADMIN" in host(pa).replace("\n", ""))
    corregir(pm, "PRUEBAUNO", "PRUEBATRES"); pa.evaluate("Media.loadIndex(true)"); go(pa, "#/administrar", 3000); go(pa, "#/c/clavelitos", 2500); check("  … hasta que un organizador la vuelve a corregir", "PRUEBATRES" in host(pa).replace("\n", ""))
    # retirar una canción entera: solo administrador
    go(pc, "#/", 200); go(pc, col, 1500); check("organizador: no puede retirar la canción entera", "Retirar" not in pc.inner_text("#reader"))
    s = pc.evaluate("i=>Media.api('PATCH','/item/'+i,'collab',{deleted:true}).then(()=>200,e=>e.status)", col[8:]); check("  … ni por el servidor", s == 403, s)
    go(pa, "#/administrar/cancionero", 2500); pa.locator("#admXList .fitem", has_text="Ronda de prueba bis").locator('[data-xa="rej"]').click(); pa.wait_for_timeout(3000); check("administrador: la retira", "Ronda de prueba bis" not in pa.inner_text("#admXList"))
    deshacer("Retiró la canción"); go(pa, "#/administrar/cancionero", 2500); check("  … y se deshace", "Ronda de prueba bis" in pa.inner_text("#admXList"))
    ed = pa.evaluate("(()=>{let t='';const o=URL.createObjectURL;URL.createObjectURL=b=>{window.__b=b;return o(b)};document.getElementById('admExport').click();URL.createObjectURL=o;return window.__b.text()})()"); check("la copia incluye lo corregido y lo añadido", "Ronda de prueba bis" in ed and "PRUEBATRES" in ed)
    check("sin errores de JavaScript", not errs, errs[:4])
    b.close()
srv.shutdown(); print("\n2.9: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
