#!/usr/bin/env python3
"""Versión 2.6: motes y asistencia, con varios tunos a la vez. Requiere el Worker local y DM_MOTE=1."""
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
SITE = tempfile.mkdtemp(prefix="v26_site_")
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
def mote(pg, m): pg.wait_for_selector("#moIn"); pg.fill("#moIn", m); pg.click("#moOk"); pg.wait_for_timeout(2500)
def refresh(pg, h): pg.reload(); pg.wait_for_timeout(3500); go(pg, h, 2000)
def det(pg): return pg.inner_text(".asis-full")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")
    ca, pa = dev(b, "admin", APW)
    # la contraseña de lectura y de organizador se activan desde el administrador
    more(pa, "admin"); pa.wait_for_timeout(1500); pa.fill("#amK1", "colab-prueba-2026"); pa.fill("#amK2", "colab-prueba-2026"); pa.click("#amSet"); pa.wait_for_timeout(2500)
    pa.reload()
    pa.wait_for_selector("#moIn"); check("espera a que se vaya la portada de carga", pa.locator(".booting").count() == 0); check("al entrar por primera vez pide el mote", "¿Cuál es tu mote?" in pa.inner_text("#overlay")); pa.screenshot(path=OUT + "/v26_mote.png")
    pa.fill("#moIn", "<b>x"); pa.click("#moOk"); pa.wait_for_timeout(200); check("mote con símbolos raros: no", "de 2 a 24" in pa.inner_text("#moMsg"))
    mote(pa, "Jefe"); t = pa.inner_text("#overlay")
    check("bienvenida por el mote y con su código", "¡Hola, Jefe!" in t and re.search(r"([0-9A-Z]{4}-){3}[0-9A-Z]{4}", t), t[:120]); pa.screenshot(path=OUT + "/v26_hola.png"); code_a = re.search(r"([0-9A-Z]{4}-){3}[0-9A-Z]{4}", t).group(0); pa.click("[data-close]")
    go(pa, "#/eventos"); pa.click("#agNew"); pa.wait_for_timeout(400); d3 = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
    pa.select_option("#eType", "ronda"); pa.fill("#eTitle", "Ronda de prueba"); pa.fill("#eDate", d3); pa.fill("#eTime", "22:00"); pa.click("#eOk"); pa.wait_for_timeout(2500); ev = pa.evaluate("location.hash").split("/")[-1]

    cp, pp = dev(b, "pelusa", UPW)
    pp.wait_for_selector("#moIn"); pp.fill("#moIn", "  jéfe "); pp.click("#moOk"); pp.wait_for_timeout(2000)
    check("mote ya cogido (aunque cambien mayúsculas o tildes): lo dice y no deja rastro", "ya está cogido" in pp.inner_text("#moMsg") and not pp.evaluate("Sync.on()"), pp.inner_text("#moMsg"))
    mote(pp, "Pelusa"); pp.click("[data-close]"); go(pp, P26, 2500)
    check("saludo en el inicio, con lo que falta por contestar", "¡Hola, Pelusa!" in pp.inner_text("#hola") and "Te falta decir si vienes a 4 citas" in pp.inner_text("#hola"), pp.inner_text("#hola"))
    check("«Voy / No voy / No lo sé» en las próximas citas", pp.locator("#nextEv .asis-card").count() == 4 and pp.locator("#nextEv .asis-card").first.locator("button").count() == 3)
    card = pp.locator('.asis-card[data-ev="%s"]' % ev); card.locator('[data-a="s"]').click(); pp.wait_for_timeout(1500)
    check("contesta «Voy» desde el inicio", card.locator('[data-a="s"]').get_attribute("aria-pressed") == "true" and "1 va" in card.inner_text() and "Pelusa" in pp.inner_text("#toast") and "3 citas" in pp.inner_text("#hola"), (card.inner_text(), pp.inner_text("#hola")))
    pp.screenshot(path=OUT + "/v26_inicio.png")

    cc, pc = dev(b, "corcho", UPW); pc.wait_for_selector("#moIn"); pc.click("#moNo"); pc.wait_for_timeout(300); go(pc, P26, 1500)
    check("«Ahora no»: se puede seguir, y queda un botón para decirlo", pc.is_visible(".holabtn") and pc.is_hidden("#overlay"))
    refresh(pc, "#/ev/" + ev); check("no vuelve a pedirlo el mismo día", pc.is_hidden("#overlay"))
    pc.click('.asis-full [data-a="n"]'); mote(pc, "Corcho"); pc.click("[data-close]"); pc.wait_for_timeout(1500); t = det(pc)
    check("al contestar sin mote lo pide y después apunta la respuesta", "Corcho, ¿vienes?" in t and "No van (1) Corcho" in t and "Van (1) Pelusa" in t and "Sin contestar (1) Jefe" in t, t); pc.screenshot(path=OUT + "/v26_ficha.png")
    pc.click('.asis-full [data-a="q"]'); pc.wait_for_timeout(1200); check("cambiar la respuesta", "No lo saben (1) Corcho" in det(pc) and "No van" not in det(pc), det(pc))
    go(pa, "#/ev/" + ev, 500); refresh(pa, "#/ev/" + ev); check("lo ve toda la tuna", "Van (1) Pelusa" in det(pa) and "No lo saben (1) Corcho" in det(pa), det(pa))
    go(pp, "#/eventos", 2000); check("en la lista de eventos: cuántos van y lo tuyo", "1 va · Tú: voy" in pp.inner_text('[data-evn="%s"]' % ev), pp.inner_text('[data-evn="%s"]' % ev))

    # contestar todos a la vez
    r = pa.evaluate("""async ev=>{const c=[];for(let i=0;i<12;i++)c.push(Sync.create());const H=await Promise.all(c.map(async x=>({'X-User':await Sync.token(x)})));
      const hex=i=>(i.toString(16)+'0'.repeat(64)).slice(0,64);const u=await Promise.all(H.map((h,i)=>Media.api('PUT','/users/me',null,{box:{iv:'a',ct:'b'},k:hex(i+1)},h).then(r=>r.status,e=>e.status)));
      const a=await Promise.all(H.map(h=>Media.api('PUT','/asis/'+ev,null,{a:'s'},h).then(r=>r.status,e=>e.status)));const l=await (await Media.api('GET','/asis?k='+ev)).json();
      const d=await Promise.all(H.map(h=>Media.api('DELETE','/users/me',null,null,h).then(r=>r.status,e=>e.status)));return [u,a,Object.keys(l[ev]).length,d]}""", ev)
    check("12 altas y 12 respuestas a la vez: no se pisan", r[0] == [200] * 12 and r[1] == [200] * 12 and r[2] == 14 and r[3] == [200] * 12, r)
    refresh(pp, "#/ev/" + ev); check("las respuestas de quien ya no está no se cuentan", "Van (1) Pelusa" in det(pp), det(pp))

    # permisos
    st = lambda pg, js: pg.evaluate("(async()=>{const h={'X-User':await Sync.token(Sync.code())};return %s.then(r=>r.status,e=>e.status)})()" % js)
    us = pp.evaluate("Media.api('GET','/users').then(r=>r.json())"); uj = pp.evaluate("Tunos.me().u"); other = [i["u"] for i in us["items"] if i["u"] != uj][0]
    check("un tuno no puede tocar el mote de otro", st(pp, "Media.api('DELETE','/users/%s',null,null,h)" % other) == 403 and st(pp, "Media.api('PUT','/users/%s',null,{box:{iv:'a',ct:'b'},k:'%s'},h)" % (other, "a" * 64)) == 403)
    check("sin mote no se puede contestar; llave inventada tampoco", st(pp, "Media.api('PUT','/asis/%s',null,{a:'s'})" % ev) == 400 and st(pp, "Media.api('PUT','/asis/%s',null,{a:'s'},{'X-User':'%s'})" % (ev, "b" * 64)) == 404)
    check("respuesta o evento inventados: no", st(pp, "Media.api('PUT','/asis/%s',null,{a:'x'},h)" % ev) == 400 and st(pp, "Media.api('PUT','/asis/zzz',null,{a:'s'},h)") in (404, 405))
    check("los motes van cifrados al servidor", "Pelusa" not in json.dumps(us) and "llave" not in json.dumps(us) and set(us["items"][0]) == {"u", "box", "at"}, list(us["items"][0]))

    # segundo dispositivo con el código
    ct, pt = dev(b, "tablet", UPW, viewport={"width": 900, "height": 1200}); pt.wait_for_selector("#moIn"); pt.click("#moOther"); pt.wait_for_timeout(300)
    pt.fill("#syIn", pp.evaluate("Sync.pretty(Sync.code())")); pt.click("#syUse"); pt.wait_for_timeout(4000)
    check("en la tablet, con su código, es Pelusa sin escribir el mote", "¡Hola, Pelusa!" in pt.inner_text("#overlay"), pt.inner_text("#overlay")[:80]); pt.click("[data-close]")
    go(pt, "#/ev/" + ev, 2000); check("y ve su respuesta", pt.get_attribute('.asis-full [data-a="s"]', "aria-pressed") == "true"); pt.click('.asis-full [data-a="n"]'); pt.wait_for_timeout(1200)
    refresh(pp, "#/ev/" + ev); check("si la cambia en la tablet, cambia en el móvil", "No van (1) Pelusa" in det(pp), det(pp))

    # sin conexión
    cp.set_offline(True); pp.click('.asis-full [data-a="s"]'); pp.wait_for_timeout(1000); check("sin conexión: lo dice y no finge que está guardado", "Sin conexión" in pp.inner_text("#toast") and pp.get_attribute('.asis-full [data-a="s"]', "aria-pressed") == "false", pp.inner_text("#toast")); cp.set_offline(False)

    # firma
    more(pc, "settings"); pc.fill("#coKey", "colab-prueba-2026"); pc.click("#coOn"); pc.wait_for_timeout(1500); go(pc, P26, 2500); pc.click("#avNew"); pc.wait_for_timeout(400); pc.fill("#avText", "Traed la capa"); pc.click("#avOk"); pc.wait_for_timeout(2000)
    check("el aviso va firmado con el mote", "Corcho" in pc.inner_text("#avisos .avmeta"), pc.inner_text("#avisos .avmeta"))
    go(pc, "#/ev/" + ev, 1500); pc.click("#evCancelE"); pc.wait_for_timeout(2500); check("el aviso de un cambio también", "— Corcho" in pc.inner_text(".chgtext"), pc.inner_text(".chgtext")); pc.click("#chNo"); pc.wait_for_timeout(300)
    check("cancelado: no se pregunta si vienes", pc.locator(".asis-full").count() == 0)

    # cambiar mote; administrador
    more(pp, "settings"); pp.click("#moEdit"); pp.wait_for_timeout(300); pp.fill("#moIn", "Corcho"); pp.click("#moOk"); pp.wait_for_timeout(1500); check("cambiarlo por uno cogido: no", "ya lo tiene otro" in pp.inner_text("#moMsg"))
    pp.fill("#moIn", "Pelusilla"); pp.click("#moOk"); pp.wait_for_timeout(2500); go(pp, P26, 1000); check("cambiar mi mote", "¡Hola, Pelusilla!" in pp.inner_text("#hola"))
    more(pa, "admin"); pa.wait_for_timeout(2500); t = pa.inner_text("#admTunos"); check("Administración: lista de tunos", "Tunos (3)" in t and all(x in t for x in ("Corcho", "Jefe", "Pelusilla")), t[:200]); pa.locator("#admTunos").screenshot(path=OUT + "/v26_admin.png")
    pa.locator("#admTunos .xrow", has_text="Pelusilla").locator("[data-ren]").click(); pa.wait_for_timeout(300); pa.fill("#moIn", "Pelusa"); pa.click("#moOk"); pa.wait_for_timeout(2500)
    refresh(pt, P26); check("el administrador corrige un mote y le llega al tuno", "¡Hola, Pelusa!" in pt.inner_text("#hola"), pt.inner_text("#hola"))
    pa.locator("#admTunos .xrow", has_text="Corcho").locator("[data-rm]").click(); pa.wait_for_timeout(2500); check("y borra a otro", "Tunos (2)" in pa.inner_text("#admTunos"))
    pc.reload(); pc.wait_for_timeout(4500); check("al borrado se le vuelve a pedir el mote (conserva su código)", pc.is_visible("#moIn") and pc.evaluate("Sync.on()")); mote(pc, "Corcho"); check("y puede volver a apuntarse", "¡Hola, Corcho!" in pc.inner_text("#overlay") or "¡Hola, Corcho!" in pc.inner_text("#hola"), pc.inner_text("#overlay")[:80])
    pc.click("[data-close]"); pc.evaluate("Sync.panel()"); pc.wait_for_timeout(300); pc.click("#syOff"); pc.wait_for_timeout(2500); check("quitar el código pregunta si el mote era un error, y lo borra", any("por error" in m for m in pc._dlg) and pc.evaluate("Tunos.me()") is None and len(pa.evaluate("Media.api('GET','/users').then(r=>r.json())")["items"]) == 2)
    check("sin errores de JavaScript", not errs, errs[:4]); b.close()
srv.shutdown(); print("\n2.6: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
