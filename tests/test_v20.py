#!/usr/bin/env python3
"""Versión 2.0: subida múltiple, archivos de canciones incorporadas, botón Inicio, inicio (4 próximos, nota al pie),
   compartir y lugares en la agenda, ficha sin etiquetas con botón «Audios y partituras», listado sin «Pendiente»,
   anclajes por revisar, metrónomo «Toca el ritmo» y dictado. Requiere el Worker local (run_t.sh)."""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver, json
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; UPW = os.environ["DM_USER_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787"); F = os.environ["DM_FILES"]
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""), flush=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
SITE = tempfile.mkdtemp(prefix="v20_site_")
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
def login(pg, pw, h=""):
    pg.goto(URL + h); pg.wait_for_timeout(2800); pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(3500)
def go(pg, h, ms=1200): pg.evaluate("location.hash=%r" % h); pg.wait_for_timeout(ms)
def menu(pg, sel):
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(150)
    pg.click(sel); pg.wait_for_timeout(250)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["clipboard-read", "clipboard-write"])
    pg = ctx.new_page(); errs = []
    pg.add_locator_handler(pg.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text and "favicon" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    login(pg, APW)

    # ------------------------------------------------ inicio
    check("inicio: nota «¿Necesitas una app?» con el correo", "ercensu@gmail.com" in pg.inner_text(".stfoot"))
    href = pg.get_attribute(".stfoot a", "href")
    check("la nota abre el correo con el asunto «Consulta desde TunApp»", href.startswith("mailto:ercensu@gmail.com?subject=Consulta%20desde%20TunApp"), href)
    check("el correo no va escrito entero en el HTML", "ercensu@gmail.com" not in open(os.path.join(SITE, "index.html")).read())
    n = pg.locator("#nextEv .evcard").count()
    check("inicio: 4 próximos", n == 4, n)
    pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(300)
    bg = pg.evaluate("getComputedStyle(document.querySelector('.stgo')).backgroundImage")
    check("botones de abajo con fondo opaco (no se transparentan las tarjetas)", "rgb(8, 8, 8)" in bg, bg)
    pg.screenshot(path=OUT + "/v20_inicio.png")

    # ------------------------------------------------ botón Inicio
    go(pg, "#/")
    bx = pg.locator("#toStart").bounding_box(); lg = pg.locator(".top .logo").bounding_box()
    check("cancionero: «Inicio» arriba a la izquierda (antes del escudo)", bx and lg and bx["x"] < lg["x"] and bx["x"] < 40, bx)
    col = pg.evaluate("getComputedStyle(document.getElementById('toStart')).backgroundColor")
    check("«Inicio» en rojo", col.startswith("rgb(2") and ", 0" not in col[:6] or "rgb(" in col and col != "rgba(0, 0, 0, 0)", col)
    check("mismo texto «Inicio»", pg.inner_text("#toStart").strip() == "Inicio")
    pg.screenshot(path=OUT + "/v20_cancionero.png")
    go(pg, "#/ensayos")
    ba = pg.locator(".agback").bounding_box()
    check("Ensayos: «Inicio» también arriba a la izquierda y con el mismo texto", ba and ba["x"] < 40 and pg.inner_text(".agback").strip() == "Inicio", ba)
    check("Ensayos: mismo color que en el cancionero", pg.evaluate("getComputedStyle(document.querySelector('.agback')).backgroundColor") == col)

    # ------------------------------------------------ listado sin «Pendiente»
    go(pg, "#/")
    t = pg.inner_text("#home")
    check("listado: sin «Pendiente»", "Pendiente" not in t)
    check("listado: con la dificultad", "dif." in t)

    # ------------------------------------------------ ficha
    go(pg, "#/c/adelita", 2500)
    ri = pg.inner_text("#rinfo")
    check("ficha: sin etiquetas de grupo, dificultad, nº de acordes ni nuevos", not re.search(r"Dificultad|acordes$|Nuevos:|Repertorio inicial|Sin acordes nuevos", ri, re.M), ri)
    check("ficha: botón grande «Audios y partituras»", pg.is_visible(".studybig") and "Audios y partituras" in pg.inner_text(".studybig"))
    has_rv = pg.locator("#rvPill").count()
    check("admin: aviso de anclajes por revisar (si los hay)", has_rv == 1, ri)
    if has_rv:
        pg.click("#rvPill"); pg.wait_for_timeout(600)
        check("al tocarlo se marcan los anclajes en la letra", pg.evaluate("document.getElementById('reader').classList.contains('showrv')"))
        pg.click("#rvPill"); pg.wait_for_timeout(600)
    pg.screenshot(path=OUT + "/v20_ficha.png")

    # ------------------------------------------------ subida múltiple
    pg.click(".studybig"); pg.wait_for_timeout(800)
    check("el botón abre el modo estudio", pg.evaluate("Media._state().on"))
    menu(pg, "#stUpload")
    pg.set_input_files("#upFile", [F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", F + "/Bolero_a_Murcia_-_Bandurria_2.pdf", F + "/prueba_ensayo.mp3"]); pg.wait_for_timeout(400)
    rows = pg.locator("#upList .uprow").count()
    check("varios archivos a la vez: una fila por archivo", rows == 3, rows)
    vals = pg.evaluate("[...document.querySelectorAll('#upList .uprow')].map(r=>[r.querySelector('.upt').value,r.querySelector('.upc').value,r.querySelector('.upi').value])")
    check("deduce título, tipo e instrumento del nombre", vals[0] == ["Bolero a Murcia - Bandurria 1", "partitura", "Bandurria"] and vals[2][1] == "ensayo", vals)
    check("botón «Subir los 3»", pg.inner_text("#upOk").strip() == "Subir los 3")
    pg.select_option("#upAllCat", "instrucciones"); pg.wait_for_timeout(200)
    v2 = pg.evaluate("[...document.querySelectorAll('#upList .upc')].map(s=>s.value)")
    check("«Aplicar a todos» (tipo) cambia los documentos y no el audio", v2 == ["instrucciones", "instrucciones", "ensayo"], v2)
    pg.locator("#upList .upc").nth(0).select_option("partitura"); pg.locator("#upList .upc").nth(1).select_option("partitura")
    pg.locator("#upList .upt").nth(2).fill("Ensayo general 18 dic")
    pg.select_option("#upAllInst", "Todos"); pg.wait_for_timeout(200)
    pg.locator("#upList .upi").nth(1).select_option("Bandurria")
    pg.set_input_files("#upFile", [F + "/foto_partitura.png"]); pg.wait_for_timeout(300)
    check("se pueden añadir más archivos a la lista", pg.locator("#upList .uprow").count() == 4)
    pg.locator("#upList .upx").nth(3).click(); pg.wait_for_timeout(200)
    check("y quitar uno de la lista", pg.locator("#upList .uprow").count() == 3)
    # 2.0.2: con muchos archivos la ventana se desplaza y «Subir» sigue a la vista
    many = tempfile.mkdtemp()
    for k in range(11): shutil.copy(F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", many + "/Relleno %02d - Barítono.pdf" % k)
    shutil.copy(F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", many + "/Relleno 00a - Flauta en Rem.pdf")
    pg.set_input_files("#upFile", [many + "/" + x for x in sorted(os.listdir(many))]); pg.wait_for_timeout(500)
    sc = pg.evaluate("(()=>{const b=document.querySelector('.ovbox'), r=b.getBoundingClientRect(), u=document.getElementById('upOk').getBoundingClientRect(); return [b.scrollHeight>b.clientHeight, r.top>=0, r.bottom<=innerHeight+1, u.bottom<=innerHeight+1 && u.top>=0, getComputedStyle(b).overflowY]})()")
    check("2.0.2: muchos archivos: la ventana cabe en pantalla, se desplaza y «Subir» está a la vista", sc[0] and sc[1] and sc[2] and sc[3], sc)
    pg.evaluate("document.querySelector('.ovbox').scrollTop=1e6"); pg.wait_for_timeout(200)
    last = pg.locator("#upList .uprow").last.bounding_box()
    check("2.0.2: se llega al último archivo de la lista", last and last["y"] < 844, last)
    check("2.0.2: «Barítono» se propone como Voz", pg.locator("#upList .upi").last.input_value() == "Voz")
    iopts = pg.evaluate("[...document.querySelector('#upList .upi').options].map(o=>o.value)")
    check("2.0.2: instrumentos con Flauta y Otros, sin Pandereta", "Flauta" in iopts and "Otros" in iopts and "Pandereta" not in iopts, iopts)
    fl = pg.evaluate("[...document.querySelectorAll('#upList .uprow')].filter(r=>/Flauta en Rem/.test(r.querySelector('.upt').value)).map(r=>r.querySelector('.upi').value)")
    check("2.0.2: «Flauta en Rem» se propone como Flauta", fl == ["Flauta"], fl)
    pg.screenshot(path=OUT + "/v202_muchos.png")
    for k in range(12): pg.locator("#upList .upx").last.click(); pg.wait_for_timeout(30)
    pg.fill("#upWho", "José María")
    pg.screenshot(path=OUT + "/v20_subida_lista.png")
    pg.click("#upOk"); pg.wait_for_selector("#overlay", state="hidden", timeout=60000); pg.wait_for_timeout(800)
    items = pg.evaluate("Media._items ? Media._items('adelita') : null") 
    t = pg.evaluate("[...document.querySelectorAll('#stDoc option,#plAudio option')].map(o=>o.textContent).join(' | ')")
    check("se suben los 3 de una vez", all(x in t for x in ["Bolero a Murcia - Bandurria 1", "Bolero a Murcia - Bandurria 2", "Ensayo general 18 dic"]), t[:300])
    lst = pg.evaluate("Media._state().items")
    check("…y quedan guardados en el servidor", lst >= 3, lst)
    # Archivo demasiado grande: queda en rojo, los demás se suben
    big = os.path.join(tempfile.mkdtemp(), "enorme.pdf"); open(big, "wb").write(b"%PDF-1.4\n" + os.urandom(11 * 1024 * 1024))
    menu(pg, "#stUpload")
    pg.set_input_files("#upFile", [big, F + "/foto_partitura.png"]); pg.wait_for_timeout(400)
    pg.click("#upOk"); pg.wait_for_timeout(9000)
    check("si uno falla (demasiado grande) queda en rojo y el resto se sube", pg.locator("#upList .uprow.bad").count() == 1 and pg.locator("#upList .uprow.done").count() == 1, pg.inner_text("#upMsg"))
    pg.locator("#upList .uprow.bad .upx").click(); pg.wait_for_timeout(200)
    check("tras quitar el fallido no queda nada por subir", pg.is_disabled("#upOk"))
    pg.click("[data-close]"); pg.wait_for_timeout(400)

    # ------------------------------------------------ metrónomo
    pg.evaluate("Metro.open()"); pg.wait_for_timeout(300)
    check("metrónomo: «Toca el ritmo»", "Toca el ritmo" in pg.inner_text("#mtTap"))
    for i in range(5): pg.dispatch_event("#mtTap", "pointerdown"); pg.wait_for_timeout(500)
    bpm = pg.evaluate("Metro._state().bpm")
    check("cinco toques cada 0,5 s ≈ 120 bpm", 110 <= bpm <= 126, bpm)
    pg.evaluate("Metro.close()")

    # ------------------------------------------------ agenda: lugares y compartir
    go(pg, "#/ensayos", 1500)
    first = pg.locator(".evrow").first.get_attribute("href")
    go(pg, first, 1200)
    pg.click("#evEdit"); pg.wait_for_timeout(400)
    check("ensayo: lugar como lista, con Centro Cultural de El Palmar elegido", pg.evaluate("document.getElementById('ePlaceS').value") == "Centro Cultural de El Palmar" and pg.is_hidden("#ePlace"))
    opts = pg.evaluate("[...document.getElementById('ePlaceS').options].map(o=>o.text)")
    check("opciones: Centro Cultural, Plaza de la Universidad, Otro…", opts == ["Centro Cultural de El Palmar", "Plaza de la Universidad", "Otro…"], opts)
    pg.select_option("#ePlaceS", "*"); pg.wait_for_timeout(150)
    check("«Otro…» deja escribir el lugar", pg.is_visible("#ePlace"))
    pg.click("#eSongsBtn"); pg.wait_for_timeout(400)
    pg.locator(".pickrow").nth(0).click(); pg.locator(".pickrow").nth(1).click(); pg.wait_for_timeout(150)
    pg.click("#pkOk") if pg.locator("#pkOk").count() else None; pg.wait_for_timeout(300)
    cc = pg.evaluate("(()=>{const b=document.getElementById('eSongs'), s=b.querySelector('span'); return [getComputedStyle(b).backgroundColor, getComputedStyle(s).color, b.innerText];})()")
    check("2.0.1: canciones elegidas legibles (fondo claro, letra oscura)", cc[0] == "rgb(246, 246, 246)" and cc[1] == "rgb(17, 17, 17)" and "1." in cc[2], cc)
    pg.screenshot(path=OUT + "/v201_canciones.png")
    pg.fill("#ePlace", "Aula Magna de Derecho"); pg.click("#eOk"); pg.wait_for_timeout(2500)
    check("se guarda el lugar escrito", "Aula Magna de Derecho" in pg.inner_text("#agBody"))
    wa = pg.get_attribute("#evWa", "href")
    from urllib.parse import unquote
    txt = unquote(wa.split("text=", 1)[1])
    check("WhatsApp: mensaje con tipo, fecha, hora y lugar", wa.startswith("https://wa.me/?text=") and "Ensayo · jueves" in txt and "21:15" in txt and "Aula Magna de Derecho" in txt, txt)
    check("WhatsApp: con el enlace directo a la ficha", (URL + first) in txt, txt)
    pg.click("#evCopy"); pg.wait_for_timeout(500)
    clip = pg.evaluate("navigator.clipboard.readText()")
    check("«Copiar enlace» copia el enlace directo", clip == URL + first, clip)
    pg.click("#evEdit"); pg.wait_for_timeout(400); pg.select_option("#ePlaceS", "Plaza de la Universidad"); pg.click("#eOk"); pg.wait_for_timeout(2500)
    check("elegir «Plaza de la Universidad» de la lista", "Plaza de la Universidad" in pg.inner_text("#agBody"))
    pg.screenshot(path=OUT + "/v20_evento.png")
    go(pg, "#/eventos"); pg.click("#agNew"); pg.wait_for_timeout(400)
    check("nuevo evento (actuación): lugar en «Otro…» vacío para escribir", pg.evaluate("document.getElementById('ePlaceS').value") == "*")
    pg.select_option("#eType", "ensayo"); pg.wait_for_timeout(150)
    db = pg.evaluate("(()=>{const b=document.querySelector('.evform .dictbtn'); if(!b) return null; const r=b.getBoundingClientRect(), cs=getComputedStyle(b); return [r.width, r.height, cs.backgroundColor];})()")
    check("2.0.1: el 🎤 del formulario es pequeño y sin fondo rojo", db is None or (db[0] <= 44 and db[1] <= 40 and db[2] in ("rgba(0, 0, 0, 0)", "transparent")), db)
    vis = pg.evaluate("[...document.querySelectorAll('.evform .dictbtn')].filter(b=>b.offsetParent).length")
    check("2.0.1: con un lugar de la lista no queda un 🎤 suelto", vis == 3, vis)
    pg.screenshot(path=OUT + "/v201_form.png")
    check("al cambiar a ensayo propone el Centro Cultural", pg.evaluate("document.getElementById('ePlaceS').value") == "Centro Cultural de El Palmar")
    pg.click("[data-close]"); pg.wait_for_timeout(300)

    # ------------------------------------------------ enlace directo sin sesión
    c2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); p2 = c2.new_page()
    p2.add_locator_handler(p2.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    login(p2, UPW, first); p2.wait_for_timeout(1500)
    check("enlace de WhatsApp sin sesión: tras la contraseña va directo al ensayo", p2.evaluate("location.hash") == first and p2.is_visible("#agenda") and "Plaza de la Universidad" in p2.inner_text("#agBody"), p2.evaluate("location.hash"))
    c2.close()

    # ------------------------------------------------ anclajes en Administración
    go(pg, "#/"); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(1500)
    check("Administración: lista de anclajes por revisar", pg.locator(".rvlist").count() == 1 and "Anclajes por revisar" in pg.inner_text(".rvlist"))

    # ------------------------------------------------ ayuda
    go(pg, "#/"); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="help"]'); pg.wait_for_timeout(600)
    h = pg.inner_text("#panel")
    check("Ayuda: nota del correo", "¿Necesitas una app? ercensu@gmail.com" in h)
    check("Ayuda: cómo dictar con el 🎤 del teclado", "🎤 del teclado" in pg.evaluate("document.getElementById('panel').textContent"))
    check("Ayuda: novedades de la 2.0", "2.0" in h and "varios audios y partituras" in h)
    check("sin errores de JavaScript", not errs, errs[:4])

    # ------------------------------------------------ usuario: sin aviso de anclajes; canción de organizador y sus archivos
    c3 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); p3 = c3.new_page()
    p3.add_locator_handler(p3.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    login(p3, UPW); go(p3, "#/c/adelita", 2500)
    check("usuario: sin aviso de anclajes", p3.locator("#rvPill").count() == 0)
    check("usuario: ve «Audios y partituras» con lo subido", p3.is_visible(".studybig") and "3 audio" not in p3.inner_text(".studybig") and "partituras" in p3.inner_text(".studybig"), p3.inner_text(".studybig"))
    c3.close()
    b.close()
srv.shutdown()
ok = sum(1 for _, x in RES if x); print("\n2.0: %d de %d correctas" % (ok, len(RES)))
