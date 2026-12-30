#!/usr/bin/env python3
"""Versión 2.7: organizadores por mote, asistencia privada en los ensayos, última entrada y registro de cambios. Requiere el Worker local y DM_MOTE=1."""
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
SITE = tempfile.mkdtemp(prefix="v27_site_")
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


ASIS = "async k=>{const h=Sync.code()?{'X-User':await Sync.token(Sync.code())}:undefined;return await (await Media.api('GET','/asis?k='+k,null,null,h)).json()}"
def crear(b, n, pw=UPW, **k): c, pg = dev(b, n, pw, **k); mote(pg, n); pg.click("[data-close]"); pg.wait_for_timeout(300); return c, pg
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")
    ca, pa = dev(b, "admin", APW)
    more(pa, "admin"); pa.wait_for_timeout(1500); pa.fill("#amK1", "colab-prueba-2026"); pa.fill("#amK2", "colab-prueba-2026"); pa.click("#amSet"); pa.wait_for_timeout(2500)
    pa.reload(); mote(pa, "Censu"); check("saludo: «¡Hola, Censu!»", "¡Hola, Censu!" in pa.inner_text("#overlay")); pa.click("[data-close]"); go(pa, P26, 1500); check("y en el inicio", "¡Hola, Censu!" in pa.inner_text("#hola") and "Aúpa" not in pa.inner_text("#hola"), pa.inner_text("#hola"))
    d2 = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
    def nuevo(pg, h, tipo, tit):
        go(pg, h); pg.click("#agNew"); pg.wait_for_timeout(400); pg.select_option("#eType", tipo) if pg.locator("#eType").count() and pg.is_visible("#eType") else None
        pg.fill("#eTitle", tit) if tit and pg.is_visible("#eTitle") else None; pg.fill("#eDate", d2); pg.fill("#eTime", "22:00"); pg.click("#eOk"); pg.wait_for_timeout(3000); return pg.evaluate("location.hash").split("/")[-1]
    ronda = nuevo(pa, "#/eventos", "ronda", "Ronda de prueba"); extra = nuevo(pa, "#/ensayos", "ensayo", "Ensayo de voces")
    ens = pa.evaluate("Agenda.upcoming().filter(o=>o.type==='ensayo'&&o.rule)[0].key")
    cp, pp = crear(b, "Pelusa"); cc, pc = crear(b, "Corcho"); ks = ",".join([ens, extra, ronda])
    for pg in (pa, pp, pc):
        for k in (ens, extra, ronda): go(pg, "#/ev/" + k, 1000); pg.click('.asis-full [data-a="%s"]' % ("s" if pg != pc else "n")); pg.wait_for_timeout(700)

    # tuno básico: ensayos privados, resto a la vista
    j = pp.evaluate(ASIS, ks); u = pp.evaluate("Tunos.me().u")
    check("el servidor manda a un tuno SOLO su respuesta en los ensayos (fijo y extra)", list(j[ens]) == [u] and list(j[extra]) == [u] and sorted(j["_priv"]) == sorted([ens, extra]), j)
    check("…y todas en la ronda", len(j[ronda]) == 3)
    go(pp, "#/ev/" + ens, 1500); t = pp.inner_text(".asis-full"); check("ficha del ensayo: vota, pero no ve a nadie", "Pelusa, ¿vienes?" in t and "solo la ven los organizadores" in t and "Censu" not in t and "Corcho" not in t and "Van" not in t and pp.get_attribute('.asis-full [data-a="s"]', "aria-pressed") == "true", t); pp.screenshot(path=OUT + "/v27_ensayo_tuno.png")
    go(pp, "#/ev/" + ronda, 1500); t = pp.inner_text(".asis-full"); check("ficha de la ronda: ve quién va", "Van (2) Censu, Pelusa" in t and "No van (1) Corcho" in t, t)
    go(pp, P26, 1500); t = pp.inner_text('#nextEv .asis-card[data-ev="%s"]' % ens); check("en el inicio, el ensayo no dice cuántos van; la ronda sí", "va" not in t.replace("Voy", "").lower().split() and "van" not in t.lower().split() and "2 van" in pp.inner_text('#nextEv .asis-card[data-ev="%s"]' % ronda), t)
    go(pp, "#/ensayos", 1500); check("en la lista de ensayos, solo lo suyo", pp.inner_text('[data-evn="%s"]' % ens) == "Tú: voy", pp.inner_text('[data-evn="%s"]' % ens))
    check("no queda nada de los demás guardado en el móvil", pp.evaluate("k=>Object.keys(JSON.parse(localStorage.getItem('derechoMurcia.asistencia2'))[k]).length", ens) == 1)
    st = pp.evaluate("k=>fetch(%r+'/asis?k='+k,{}).then(r=>r.status)" % API, ens); check("sin entrar en la app, nada", st == 401)
    us = pp.evaluate("Media.api('GET','/users').then(r=>r.json())"); check("un tuno no ve la última entrada ni quién es organizador", all(set(i) == {"u", "box", "at"} for i in us["items"]), list(us["items"][0]))
    code = lambda pg, js: pg.evaluate("%s.then(r=>r.status,e=>e.status||e.kind)" % js)
    check("un tuno no puede nombrarse organizador ni leer el registro", code(pp, "Media.api('PUT','/users/%s/rol',null,{c:true})" % u) == 403 and code(pp, "Media.api('GET','/log')") == 403)
    tok = pp.evaluate("Sync.token(Sync.code())"); f = "fetch('%s/agenda',{method:'PUT',headers:{Authorization:'Bearer u:%s','Content-Type':'application/json'},body:'{}'}).then(r=>r.status)" % (API, tok)
    check("su llave no vale como organizador", pp.evaluate(f) == 401)

    # nombrar
    more(pa, "admin"); pa.wait_for_timeout(2500); t = pa.inner_text("#admTunos"); check("Administración › Tunos: cuántos, organizadores, quién ha entrado y cuándo", "Tunos (3)" in t and "0 organizadores · 3 han entrado en los últimos 7 días" in t and t.count("Última entrada: hoy") == 3, t[:300])
    check("avisa de que la clave común sigue activa", pa.is_visible("#tuKey"))
    pa.locator("#admTunos .xrow", has_text="Corcho").locator("[data-rol]").click(); pa.wait_for_timeout(2500); t = pa.inner_text("#admTunos"); check("«Hacer organizador»", "1 organizador ·" in t and "Corcho Organizador" in t.replace("\n", " "), t[:160]); pa.locator("#admTunos").screenshot(path=OUT + "/v27_tunos.png")
    go(pc, "#/ensayos", 400); check("hasta que se entera, Corcho no puede cambiar la agenda", pc.locator("#agNew").count() == 0)
    pc.reload(); pc.wait_for_timeout(5000); check("al abrir la app se lo dice", pc.evaluate("Tunos.collab()")); go(pc, "#/ensayos", 1500)
    check("sin escribir ninguna clave: «+ Ensayo extra» y «Cambiar el horario»", pc.is_visible("#agNew") and pc.is_visible("#agRule") and pc.evaluate("localStorage.getItem('derechoMurcia.collab')") is None)
    go(pc, "#/ev/" + ens, 2000); t = pc.inner_text(".asis-full"); check("y ve quién va al ensayo", "Van (2) Censu, Pelusa" in t and "No van (1) Corcho" in t, t); pc.screenshot(path=OUT + "/v27_ensayo_colab.png")
    pc.click("#evCancel"); pc.wait_for_timeout(3000); pc.click("#chNo"); pc.wait_for_timeout(300); check("puede cancelar un ensayo", "cancelado" in pc.inner_text("#agBody .evdet").lower())
    pc.click("#evCancel"); pc.wait_for_timeout(3000); pc.click("#chNo"); go(pc, P26, 1500); pc.click("#avNew"); pc.wait_for_timeout(300); pc.fill("#avText", "Traed la capa"); pc.click("#avOk"); pc.wait_for_timeout(2000); check("puede publicar avisos", "Traed la capa" in pc.inner_text("#avisos"))
    check("pero no nombrar a otros, ni ver el registro ni la última entrada", code(pc, "Media.api('PUT','/users/%s/rol','collab',{c:true})" % u) == 403 and code(pc, "Media.api('GET','/log','collab')") == 403 and "seen" not in json.dumps(pc.evaluate("Media.api('GET','/users','collab').then(r=>r.json())")))
    more(pc, "settings"); check("Ajustes: «Eres organizador»", "eres organizador" in pc.inner_text("#panel") and pc.locator("#coKey").count() == 0)

    # registro
    go(pa, "#/administrar/cambios", 2000); t = pa.inner_text(".tulog"); check("«Últimos cambios»: quién hizo qué", "Corcho · Ensayo cancelado" in t and "Corcho · Aviso publicado: Traed la capa" in t and "Censu · Nombró organizador a Corcho" in t and "Censu · Evento creado: Ronda de prueba" in t, t[:300]); pa.screenshot(path=OUT + "/v27_log.png"); go(pa, "#/administrar/todo", 2000)
    raw = json.dumps(pa.evaluate("Media.api('GET','/log','admin').then(r=>r.json())")); check("el registro va cifrado", "Corcho" not in raw and "capa" not in raw)

    # clave común: con ella se sigue siendo organizador hasta que se retira
    ck, pk = crear(b, "Lince"); more(pk, "settings"); pk.fill("#coKey", "colab-prueba-2026"); pk.click("#coOn"); pk.wait_for_timeout(2000); go(pk, "#/ensayos", 1000); check("la clave común sigue valiendo de momento", pk.is_visible("#agNew"))
    more(pa, "admin"); pa.wait_for_timeout(2500); pa.click("#tuKey"); pa.wait_for_timeout(2500); check("«Retirar la clave común»", pa.locator("#tuKey").count() == 0)
    pk.reload(); pk.wait_for_timeout(5000); go(pk, "#/ensayos", 2000); check("quien solo tenía la clave vuelve a ser tuno, y la app le sigue funcionando", pk.locator("#agNew").count() == 0 and pk.evaluate("localStorage.getItem('derechoMurcia.collab')") is None and pk.locator(".evrow").count() > 3 and pk.evaluate("Media.loadSongs?1:0") == 1)
    more(pk, "settings"); check("y ya no se le ofrece escribirla", pk.locator("#coKey").count() == 0)
    pc.evaluate("Agenda.load(true)"); go(pc, "#/ensayos", 1500); check("Corcho, nombrado, sigue siéndolo", pc.is_visible("#agNew") and code(pc, "Media.api('GET','/push/count','collab')") == 200)

    # quitar
    pa.locator("#admTunos .xrow", has_text="Corcho").locator("[data-rol]").click(); pa.wait_for_timeout(2500)
    check("al quitarlo, el servidor deja de aceptarlo al momento (sin esperar a que abra la app)", code(pc, "Media.api('GET','/push/count','collab')") == "collab" and not pc.evaluate("Tunos.collab()"))
    j = pc.evaluate(ASIS, ens); check("y deja de recibir quién va al ensayo", len(j[ens]) == 1, j); go(pc, "#/ev/" + ens, 2000); t = pc.inner_text(".asis-full"); check("tampoco se queda en su pantalla", "Censu" not in t and "Pelusa" not in t, t)

    # evento que pasa a ser ensayo; cambiar mote conserva el cargo
    pa.locator("#admTunos .xrow", has_text="Pelusa").locator("[data-rol]").click(); pa.wait_for_timeout(2000); pa.locator("#admTunos .xrow", has_text="Pelusa").locator("[data-ren]").click(); pa.wait_for_timeout(300); pa.fill("#moIn", "Pelusilla"); pa.click("#moOk"); pa.wait_for_timeout(2500)
    check("corregir el mote no quita el cargo", "Pelusilla Organizador" in pa.inner_text("#admTunos").replace("\n", " ")); pp.reload(); pp.wait_for_timeout(5000); more(pp, "settings"); pp.click("#moEdit"); pp.wait_for_timeout(300); pp.fill("#moIn", "Pelusa"); pp.click("#moOk"); pp.wait_for_timeout(2500); check("cambiárselo él mismo, tampoco", pp.evaluate("Tunos.collab()"))
    go(pa, "#/ev/" + ronda, 1500); pa.click("#evEdit"); pa.wait_for_timeout(400); pa.select_option("#eType", "ensayo"); pa.click("#eOk"); pa.wait_for_timeout(3500); j = pc.evaluate(ASIS, ronda); check("si un evento pasa a ser ensayo, se vuelve privado", len(j[ronda]) == 1 and j["_priv"] == [ronda], j)
    check("sin errores de JavaScript", not errs, errs[:4]); b.close()
srv.shutdown(); print("\n2.7: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
