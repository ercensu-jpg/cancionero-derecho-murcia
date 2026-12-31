#!/usr/bin/env python3
"""Versión 1.9: agenda informativa (ensayos con horario habitual y eventos), próximos en el inicio, fichas con canciones,
   edición por organizadores y administradores, selector de canciones, cancelar, historial y copia sin conexión.
   Requiere el Worker local (endpoint /agenda), como tests/test_v16.py."""
import datetime, os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; UPW = os.environ["DM_USER_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def guess_type(self, path): return "text/javascript" if path.endswith(".mjs") else super().guess_type(path)
SITE = tempfile.mkdtemp(prefix="v19_site_")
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
URL = "http://127.0.0.1:8765/"; GHTOK = "github_pat_admin_" + "v" * 24
DAY = "(n=>{const d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})"
def login(pg, pw):
    pg.goto(URL); pg.wait_for_timeout(2800); pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(2500)
def go(pg, h, ms=900): pg.evaluate("location.hash=%r" % h); pg.wait_for_timeout(ms)
with sync_playwright() as p:
    b = p.chromium.launch()
    ca = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ca.new_page(); errs = []
    pg.add_locator_handler(pg.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text and "status of 409" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    login(pg, APW)
    go(pg, "#/"); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300); pg.fill("#admTok", GHTOK); pg.click("#admTokSave"); pg.wait_for_timeout(2500)
    go(pg, "#/inicio", 2500)

    # ------------------------------------------------------------ inicio
    check("inicio: botones Ensayos, Eventos y Cancionero", [x.strip() for x in pg.locator(".stgo .stbtn b").all_inner_texts()] == ["Ensayos", "Eventos", "Cancionero"])
    cards = pg.locator("#nextEv .evcard")
    check("inicio: 4 próximos (2.0) (ensayos del horario habitual aunque la agenda esté vacía)", cards.count() == 4 and all("Ensayo" in t for t in cards.all_inner_texts()), cards.all_inner_texts())
    first = pg.evaluate("Agenda._occ()[0]")
    check("el horario habitual por defecto: jueves 21:15, Centro Cultural de El Palmar", first["time"] == "21:15" and first["place"] == "Centro Cultural de El Palmar" and pg.evaluate("new Date(%r+'T12:00').getDay()" % first["date"]) == 4, first)
    pg.screenshot(path=OUT + "/v19_inicio.png")

    # ------------------------------------------------------------ ensayos
    pg.click("#goEns"); pg.wait_for_timeout(1200)
    check("Ensayos: lista de las próximas 5 semanas", pg.locator("#agBody .evlist .evrow").count() == 5, pg.locator("#agBody .evrow").count())
    check("Ensayos: muestra el horario habitual", "cada jueves a las 21:15" in pg.inner_text("#agBody"))
    check("Ensayos: con permiso, botones para editar", pg.is_visible("#agRule") and pg.is_visible("#agNew"))
    pg.screenshot(path=OUT + "/v19_ensayos.png")
    pg.locator("#agBody .evrow").first.click(); pg.wait_for_timeout(600)
    check("ficha del ensayo: día, hora y lugar", "jueves" in pg.inner_text("#agBody") and "21:15" in pg.inner_text("#agBody") and "El Palmar" in pg.inner_text("#agBody"))
    check("ficha del ensayo: «Abrir en Mapas»", "google.com/maps" in (pg.get_attribute("#agBody a[target=_blank]", "href") or ""))
    key1 = pg.evaluate("location.hash")
    pg.click("#evEdit"); pg.wait_for_timeout(300)
    pg.click("#eSongsBtn"); pg.wait_for_timeout(300)
    n_all = pg.locator("#pkL .pickrow").count()
    titles = [x.strip() for x in pg.locator("#pkL .pickrow span").all_inner_texts()]
    ok_sort = pg.evaluate("t=>JSON.stringify(t)===JSON.stringify(t.slice().sort(new Intl.Collator('es').compare))", titles)
    check("selector: todas las canciones por orden alfabético", n_all == 66 and ok_sort, (n_all, titles[:4]))
    pg.fill("#pkQ", "guanta"); pg.wait_for_timeout(150)
    check("selector: buscador", pg.locator("#pkL .pickrow").count() == 1)
    pg.check("#pkL input"); pg.fill("#pkQ", "adelita"); pg.wait_for_timeout(150); pg.check("#pkL input")
    check("selector: cuenta las marcadas", "2 canciones" in pg.inner_text("#pkN"))
    pg.screenshot(path=OUT + "/v19_selector.png")
    pg.click("#pkOk"); pg.wait_for_timeout(200)
    check("formulario: muestra las canciones elegidas", "Guantanamera" in pg.inner_text("#eSongs") and "Adelita" in pg.inner_text("#eSongs"))
    pg.fill("#eNotes", "Traer la bandurria afinada"); pg.click("#eOk"); pg.wait_for_timeout(2500)
    t = pg.inner_text("#agBody")
    check("ensayo guardado: canciones y comentarios en su ficha", "Guantanamera" in t and "Adelita" in t and "Traer la bandurria afinada" in t, t[:200])
    pg.screenshot(path=OUT + "/v19_ficha_ensayo.png")
    pg.click("#agBody .evsong >> nth=1"); pg.wait_for_timeout(1200)
    check("una canción del ensayo abre su ficha del cancionero", pg.evaluate("location.hash") == "#/c/adelita" and pg.is_visible("#reader"))
    go(pg, key1, 1200)
    pg.click("#evCancel"); pg.wait_for_timeout(2500)
    check("cancelar un ensayo: queda marcado «Cancelado»", "CANCELADO" in pg.inner_text("#agBody").upper() and pg.locator("#agBody .evcan").count() == 1)
    go(pg, "#/inicio", 1200)
    check("inicio: el cancelado sale marcado", pg.locator("#nextEv .evcard.cancel .evcan").count() == 1)

    # ------------------------------------------------------------ eventos
    go(pg, "#/eventos", 1200)
    check("Eventos: vacío al principio", "No hay eventos previstos" in pg.inner_text("#agBody"))
    pg.click("#agNew"); pg.wait_for_timeout(300)
    pg.select_option("#eType", "actuacion"); pg.fill("#eTitle", "Boda en Los Jerónimos"); pg.fill("#eDate", pg.evaluate(DAY + "(1)")); pg.fill("#eTime", "19:30")
    pg.fill("#ePlace", "Monasterio de los Jerónimos"); pg.fill("#eDesc", "Traje completo. Quedada 18:45 en la puerta.")
    pg.click("#eSongsBtn"); pg.wait_for_timeout(300); pg.fill("#pkQ", "clavel"); pg.wait_for_timeout(150); pg.check("#pkL input"); pg.click("#pkOk"); pg.wait_for_timeout(200)
    pg.click("#eOk"); pg.wait_for_timeout(2500)
    check("actuación: canciones elegidas igual que en los ensayos («Repertorio»)", "REPERTORIO" in pg.inner_text("#agBody").upper() and pg.locator("#agBody .evsong").count() == 1)
    check("evento creado: abre su ficha", "#/ev/e-" in pg.evaluate("location.hash") and "Boda en Los Jerónimos" in pg.inner_text("#agTitle") and "Quedada 18:45" in pg.inner_text("#agBody"))
    go(pg, "#/eventos", 900)
    pg.click("#agNew"); pg.wait_for_timeout(300)
    pg.select_option("#eType", "ronda"); pg.fill("#eTitle", "Ronda antigua"); pg.fill("#eDate", pg.evaluate(DAY + "(-3)")); pg.fill("#eTime", "22:00"); pg.click("#eOk"); pg.wait_for_timeout(2500)
    go(pg, "#/eventos", 900)
    rows = pg.locator("#agBody > .evlist .evrow").all_inner_texts()
    check("Eventos: tabla con fecha, hora, tipo y nombre", len(rows) == 1 and "19:30" in rows[0] and "ACTUACIÓN" in rows[0].upper() and "Boda" in rows[0], rows)
    check("Eventos: los pasados, fuera de la vista en «Ver pasados»", "Ver pasados (1)" in pg.inner_text("#agBody") and "Ronda antigua" not in "".join(rows))
    pg.click("#agBody [data-f='actuacion certamen']"); pg.wait_for_timeout(200)
    check("filtro «Actuaciones y certámenes» (mismo grupo)", pg.locator("#agBody > .evlist .evrow").count() == 1)
    pg.click("#agBody [data-f='ronda']"); pg.wait_for_timeout(200)
    check("Eventos: filtro por tipo", "No hay eventos previstos" in pg.inner_text("#agBody"))
    pg.click("#agBody [data-f='']"); pg.wait_for_timeout(200)
    pg.screenshot(path=OUT + "/v19_eventos.png")
    go(pg, "#/inicio", 1200)
    nx = pg.locator("#nextEv .evcard").all_inner_texts()
    check("inicio: los 4 más próximos (2.0) de todos los tipos, por fecha", len(nx) == 4 and ("Boda" in nx[0] or ("Boda" in nx[1] and datetime.date.today().weekday() == 3)), nx)
    pg.screenshot(path=OUT + "/v19_inicio2.png")

    # ------------------------------------------------------------ horario habitual
    go(pg, "#/ensayos", 900); pg.click("#agRule"); pg.wait_for_timeout(300)
    pg.select_option("#rDow", "3"); pg.fill("#rTime", "20:30"); pg.click("#rOk"); pg.wait_for_timeout(2500)
    check("cambiar el horario habitual: miércoles 20:30", "cada miércoles a las 20:30" in pg.inner_text("#agBody") and pg.locator("#agBody > .evlist .evrow").count() == 5)
    pg.click("#agRule"); pg.wait_for_timeout(300); pg.select_option("#rDow", "4"); pg.fill("#rTime", "21:15"); pg.click("#rOk"); pg.wait_for_timeout(2500)
    check("volver al jueves: el ensayo con canciones sigue ahí", "2 canciones" in pg.inner_text("#agBody"))

    # ------------------------------------------------------------ otro tuno (usuario): lo ve, sin editar, y sin conexión
    cb = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pu = cb.new_page(); pu.on("pageerror", lambda e: errs.append(str(e)))
    pu.add_locator_handler(pu.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    login(pu, UPW); go(pu, "#/inicio", 2500)
    nu = pu.locator("#nextEv .evcard").all_inner_texts()
    check("usuario: ve los mismos próximos", nu == nx, (nu, nx))
    go(pu, "#/eventos", 1500)
    check("usuario: sin botones de edición", pu.locator("#agNew").count() == 0)
    pu.locator("#agBody .evrow").first.click(); pu.wait_for_timeout(600)
    check("usuario: ficha sin «Editar»", pu.locator("#evEdit").count() == 0 and "Boda" in pu.inner_text("#agTitle"))
    cb.set_offline(True); pu.reload(); pu.wait_for_timeout(3500); go(pu, "#/inicio", 1500)
    check("sin conexión: la agenda guardada sigue visible", pu.locator("#nextEv .evcard").count() == 4, pu.locator("#nextEv .evcard").all_inner_texts())
    cb.set_offline(False)
    check("los datos de la agenda van cifrados en el dispositivo", "Boda" not in (pu.evaluate("localStorage.getItem('derechoMurcia.agenda')") or "Boda"))

    # ------------------------------------------------------------ borrar y ayuda
    go(pg, "#/eventos", 900); pg.locator("#agBody .evrow").first.click(); pg.wait_for_timeout(600)
    pg.click("#evDel"); pg.wait_for_timeout(2500)
    check("borrar un evento", pg.evaluate("location.hash") == "#/eventos" and "Boda" not in pg.inner_text("#agBody"))
    pg.click(".aghelp"); pg.wait_for_timeout(300)
    check("«?» en eventos: ayuda de eventos", "Ayuda · Eventos" in pg.inner_text("#overlay"))
    check("sin errores en la consola", not errs, errs[:5])
    b.close()
fails = [n for n, ok in RES if not ok]
print("\n%d/%d comprobaciones correctas" % (len(RES) - len(fails), len(RES)))
if fails: print("Fallos:", fails)
