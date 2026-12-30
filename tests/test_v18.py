#!/usr/bin/env python3
"""Versiones 1.7 y 1.8: afinador renovado (nota inglesa grande + española pequeña, número de cuerda, aguja en arco),
   ajuste «Nombres de las notas», capa de fondo en el cancionero, imprimir (ficha, repertorio, partitura PDF, guía)
   y ayuda (botón «?», sección Ayuda con buscador, novedades). Requiere el Worker local, como tests/test_v16.py."""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787"); F = os.environ["DM_FILES"]
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def guess_type(self, path): return "text/javascript" if path.endswith(".mjs") else super().guess_type(path)
SITE = tempfile.mkdtemp(prefix="v18_site_")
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
URL = "http://127.0.0.1:8765/"; GHTOK = "github_pat_admin_" + "z" * 24
PRINT_STUB = "window.__prints = 0; window.print = function () { window.__prints++; };"
tu = lambda pg: pg.evaluate("Tuner._state()")
def pdf_pages(pg, name):
    pg.emulate_media(media="print"); path = OUT + "/" + name + ".pdf"; pg.pdf(path=path, format="A4"); pg.emulate_media(media="screen")
    n = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", path], capture_output=True, text=True).stdout).group(1))
    subprocess.run(["pdftoppm", "-r", "50", "-png", "-f", "1", "-l", "2", path, OUT + "/" + name], check=True)
    txt = subprocess.run(["pdftotext", path, "-"], capture_output=True, text=True).stdout
    return n, txt

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                                "--use-file-for-fake-audio-capture=/tmp/tones/bandurria_la_afinado.wav"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["microphone"])
    ctx.add_init_script(PRINT_STUB)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    pg.goto(URL); pg.wait_for_timeout(2800); pg.fill("#pw", APW); pg.click("#unlockBtn"); pg.wait_for_timeout(2500)

    # ------------------------------------------------------------ novedades
    check("novedades: tarjeta en el inicio tras actualizar", pg.is_visible("#newsCard") and pg.evaluate("Help.latest") in pg.inner_text("#newsCard"))
    pg.click("#newsOpen"); pg.wait_for_timeout(300)
    t = pg.inner_text("#overlay")
    check("novedades: muestra 1.8, 1.7, 1.6.1 y 1.6", all(("Versión " + v) in t for v in ["1.8", "1.7", "1.6.1", "1.6"]), t[:120])
    pg.click("#overlay [data-close]"); pg.wait_for_timeout(200)
    check("novedades: al verlas, la tarjeta desaparece", pg.is_hidden("#newsCard"))
    pg.reload(); pg.wait_for_timeout(3000)
    check("novedades: no vuelve a salir en la misma versión", pg.is_hidden("#newsCard"))
    pg.evaluate("localStorage.setItem('derechoMurcia.news','1.6.1')"); pg.reload(); pg.wait_for_timeout(3000)
    pg.click("#newsOpen"); pg.wait_for_timeout(300); t = pg.inner_text("#overlay")
    check("novedades: desde la 1.6.1 solo enseña 1.7 y 1.8", "Versión 1.8" in t and "Versión 1.7" in t and "Versión 1.6" not in t, t[:80])
    pg.click("#overlay [data-close]"); pg.wait_for_timeout(200)

    # ------------------------------------------------------------ afinador renovado
    pg.click("#tuChips button[data-k='bandurria']"); pg.wait_for_timeout(150)
    ses = pg.evaluate("[...document.querySelectorAll('#tuStrings .tuses')].map(x=>x.textContent.trim())")
    btn = pg.evaluate("[...document.querySelectorAll('#tuStrings button')].map(b=>[b.querySelector('b').textContent,b.querySelector('small').textContent])")
    check("cuerdas: español encima y fuera (La Mi Si Fa# Do# Sol#)", ses == ["La", "Mi", "Si", "Fa#", "Do#", "Sol#"], ses)
    check("cuerdas: inglés grande dentro con el número (A 1ª … G# 6ª)", btn == [["A", "1ª"], ["E", "2ª"], ["B", "3ª"], ["F#", "4ª"], ["C#", "5ª"], ["G#", "6ª"]], btn)
    pg.click("#tuStart"); pg.wait_for_timeout(300)
    cs = pg.evaluate("[...document.querySelectorAll('#tuStrings .tuscol')].map(c=>{const a=c.querySelector('.tuses').getBoundingClientRect(),b=c.querySelector('button').getBoundingClientRect();return a.bottom<=b.top+1})")
    check("cuerdas: el nombre español queda fuera del recuadro, encima", all(cs), cs)
    pg.wait_for_timeout(2300)
    note = pg.inner_text("#tuNote").split("\n")
    check("nota grande en inglés (A) y debajo, pequeña, en español (La)", note == ["A", "La"], note)
    nb = pg.evaluate("(()=>{const n=document.getElementById('tuNote').getBoundingClientRect(),s=document.querySelector('#tuNote small').getBoundingClientRect(),d=document.getElementById('tuDial').getBoundingClientRect();return {below:s.top>=n.top+30,inside:s.bottom<=d.bottom&&s.top>=d.top,big:parseFloat(getComputedStyle(document.getElementById('tuNote')).fontSize),small:parseFloat(getComputedStyle(document.querySelector('#tuNote small')).fontSize)}})()")
    check("la española va debajo y dentro del recuadro, más pequeña", nb["below"] and nb["inside"] and nb["small"] < nb["big"] / 2, nb)
    check("número de cuerda al lado: «1ª cuerda»", pg.inner_text("#tuStr").strip() == "1ª cuerda")
    rot = pg.get_attribute("#tuNeedle", "transform") or ""
    ang = float(re.search(r"rotate\(([-\d.]+)", rot).group(1)) if "rotate" in rot else None
    c = tu(pg)["last"]["cents"]
    check("aguja en arco: gira según los cents", ang is not None and abs(ang - max(-50, min(50, c)) * 1.2) < 0.2, (ang, c))
    check("recuadro coloreado según el veredicto", any(k in pg.get_attribute("#tuDial", "class") for k in ["ok", "near", "far"]), pg.get_attribute("#tuDial", "class"))
    check("mensaje con los cents dentro del recuadro", pg.evaluate("document.getElementById('tuDial').contains(document.getElementById('tuMsg'))") and pg.inner_text("#tuMsg").strip() != "")
    pg.screenshot(path=OUT + "/v18_afinador.png")
    pg.click("#tuStart"); pg.wait_for_timeout(200)

    # ------------------------------------------------------------ nombres de las notas
    pg.click("#goSongs"); pg.wait_for_timeout(600)
    pg.click("#tabMore"); pg.click("#tabMenu [data-tab='settings']"); pg.wait_for_timeout(300)
    check("Ajustes › Afinador › Nombres de las notas (3 opciones)", pg.evaluate("document.getElementById('tuNamesSel').options.length") == 3)
    pg.select_option("#tuNamesSel", "es"); pg.click("#toStart"); pg.wait_for_timeout(400)
    pg.click("#tuStart"); pg.wait_for_timeout(300)
    check("solo español: cuerdas «La Mi Si…» sin nombre encima", [x[0] for x in pg.evaluate("[...document.querySelectorAll('#tuStrings button')].map(b=>[b.querySelector('b').textContent,b.querySelector('small').textContent])")][:3] == ["La", "Mi", "Si"] and not pg.is_visible("#tuStrings .tuses"))
    pg.click("#tuStart"); pg.wait_for_timeout(200)
    pg.click("#tuStart"); pg.wait_for_timeout(2000)
    check("solo español: nota grande «La» sin nombre debajo", pg.inner_text("#tuNote").strip() == "La", pg.inner_text("#tuNote"))
    pg.click("#tuStart"); pg.wait_for_timeout(200)
    pg.evaluate("Tuner.setNames('en')"); pg.wait_for_timeout(200)
    check("solo inglés: cuerdas «A E B…» y «Oír A (1ª)»", [x[0] for x in pg.evaluate("[...document.querySelectorAll('#tuStrings button')].map(b=>[b.querySelector('b').textContent,b.querySelector('small').textContent])")][:3] == ["A", "E", "B"] and pg.inner_text("#tuTone").strip() == "♪ Oír A (1ª)", pg.inner_text("#tuTone"))
    pg.reload(); pg.wait_for_timeout(3000)
    check("el ajuste se recuerda", pg.evaluate("Tuner.names()") == "en")
    pg.evaluate("Tuner.setNames('both')")

    # ------------------------------------------------------------ ayuda
    pg.click("#start [data-help]"); pg.wait_for_timeout(300)
    check("«?» en el inicio: ayuda del inicio y afinador", "Ayuda · Inicio y afinador" in pg.inner_text("#overlay"))
    pg.screenshot(path=OUT + "/v18_ayuda_inicio.png")
    pg.click("#hAll"); pg.wait_for_timeout(600)
    check("«Toda la ayuda» abre la sección Ayuda del cancionero", pg.is_visible("#home") and pg.is_visible("#hq") and pg.evaluate("document.querySelectorAll('#hFaq details').length") >= 15)
    pg.fill("#hq", "imprimir"); pg.wait_for_timeout(150)
    nq = pg.evaluate("document.querySelectorAll('#hFaq details').length")
    check("buscador de preguntas: «imprimir» filtra", 1 <= nq <= 3, nq)
    pg.fill("#hq", "zzzz"); pg.wait_for_timeout(150)
    check("buscador sin resultados: lo dice", "No hay preguntas" in pg.inner_text("#hFaq"))
    pg.fill("#hq", "microfono"); pg.wait_for_timeout(150)
    check("buscador ignora acentos («microfono»)", pg.evaluate("document.querySelectorAll('#hFaq details').length") >= 1)
    check("sección Ayuda: guía por pantallas y novedades", "Guía por pantallas" in pg.inner_text("#panel") and "Versión 1.8" in pg.inner_text("#panel"))
    pg.screenshot(path=OUT + "/v18_ayuda.png", full_page=False)
    pg.click(".top [data-help]"); pg.wait_for_timeout(300)
    check("«?» en el cancionero: ayuda del cancionero", "Ayuda · Cancionero" in pg.inner_text("#overlay"))
    pg.click("#overlay [data-close]")
    pg.click("#hPrint"); pg.wait_for_timeout(300); pg.click("#prGo"); pg.wait_for_timeout(300)
    n, txt = pdf_pages(pg, "v18_guia")
    check("imprimir la guía: abre el diálogo del dispositivo", pg.evaluate("window.__prints") == 1)
    check("guía impresa: con la guía y las preguntas, solo eso", "Guía rápida de TunApp" in txt and "Preguntas frecuentes" in txt and "Todas las canciones" not in txt and 2 <= n <= 6, n)
    pg.evaluate("document.body.classList.remove('printing')")

    # ------------------------------------------------------------ imprimir ficha y repertorio
    pg.goto(URL + "#/c/adelita"); pg.wait_for_timeout(1200)
    pg.click("#menuBtn"); pg.click("#tPrint"); pg.wait_for_timeout(300)
    check("ficha › Aa › Imprimir: opciones con diagramas", pg.is_visible("#prGo") and pg.is_visible("#prDg"))
    pg.uncheck("#prDg"); pg.click("#prGo"); pg.wait_for_timeout(300)
    n, txt = pdf_pages(pg, "v18_ficha")
    check("ficha impresa: en A4 (1–2 páginas) con el título y la letra", 1 <= n <= 2 and "ADELITA" in txt.upper(), n)
    check("ficha impresa sin diagramas si se desmarca", pg.evaluate("getComputedStyle(document.querySelector('#printHost .dgrow')).display") == "none" if False else pg.evaluate("document.getElementById('printHost').classList.contains('nodg')"))
    pg.evaluate("document.body.classList.remove('printing')")
    pg.click("#menuBtn"); pg.click("#tPrint"); pg.wait_for_timeout(200); pg.click("#prGo"); pg.wait_for_timeout(300)
    pg.emulate_media(media="print")
    dg = pg.evaluate("getComputedStyle(document.querySelector('#printHost .dgrow')).display")
    st = pg.evaluate("getComputedStyle(document.querySelector('#printHost .st')).breakInside")
    pg.emulate_media(media="screen")
    check("con diagramas: se imprimen; las estrofas no se cortan entre páginas", dg != "none" and st == "avoid", (dg, st))
    pg.screenshot(path=OUT + "/v18_ficha_pantalla.png")
    check("imprimir no cambia lo que se ve en pantalla", pg.is_visible("#reader") and pg.is_hidden("#printHost"))
    pg.evaluate("document.body.classList.remove('printing')")
    pg.evaluate("""(()=>{const s=JSON.parse(localStorage.getItem('derechoMurcia.v3')||'{}');s.sets=[{name:'Ronda del sábado',items:['adelita','guantanamera','clavelitos']}];localStorage.setItem('derechoMurcia.v3',JSON.stringify(s));})()""")
    pg.goto(URL + "#/"); pg.reload(); pg.wait_for_timeout(3000); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    pg.click("button[data-tab='sets']"); pg.wait_for_timeout(300)
    if pg.locator("[data-act='print']").count():
        pg.click("[data-act='print']"); pg.wait_for_timeout(300)
        check("repertorio: «Imprimir la lista» dice cuántas canciones", "3 canciones" in pg.inner_text("#overlay"))
        pg.click("#prGo"); pg.wait_for_timeout(300)
        n, txt = pdf_pages(pg, "v18_repertorio")
        check("repertorio impreso: cada canción en su página", n >= 3 and all(x in txt.upper() for x in ["ADELITA", "GUANTANAMERA", "CLAVELITOS"]), n)
        pg.evaluate("document.body.classList.remove('printing')")
    else:
        check("repertorio: botón «Imprimir la lista»", False, pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('derechoMurcia.v3')||'{}'))"))

    # ------------------------------------------------------------ partitura PDF (modo estudio)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300); pg.fill("#admTok", GHTOK); pg.click("#admTokSave"); pg.wait_for_timeout(2500)
    pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(800); pg.click("#studyBtn"); pg.wait_for_timeout(600)
    pg.click("#stMenuBtn"); pg.click("#stUpload"); pg.wait_for_timeout(200)
    pg.set_input_files("#upFile", F + "/Bolero_a_Murcia_-_Bandurria_1.pdf"); pg.wait_for_timeout(150)
    pg.fill("#upList .upt", "Bandurria 1ª"); pg.select_option("#upList .upc", "partitura"); pg.select_option("#upList .upi", "Bandurria"); pg.click("#upOk")
    pg.wait_for_selector("#overlay", state="hidden", timeout=30000); pg.wait_for_timeout(300)
    pg.select_option("#stDoc", label="Bandurria 1ª · Bandurria · nuevo"); pg.wait_for_selector("#stDocHost canvas", timeout=20000); pg.wait_for_timeout(1500)
    pg.click("#stMenuBtn"); pg.click("#stPrint"); pg.wait_for_selector("#prGo", timeout=20000)
    check("partitura › ⋯ › Imprimir: prepara todas sus páginas", "página" in pg.inner_text("#overlay"), pg.inner_text("#overlay")[:80])
    pg.click("#prGo"); pg.wait_for_timeout(300)
    n, txt = pdf_pages(pg, "v18_partitura")
    pages_src = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", F + "/Bolero_a_Murcia_-_Bandurria_1.pdf"], capture_output=True, text=True).stdout).group(1))
    check("partitura impresa: las mismas páginas que el PDF original", n == pages_src, (n, pages_src))
    pg.evaluate("document.body.classList.remove('printing')")
    pg.click("#stMenuBtn"); pg.click("#stMenu [data-help]"); pg.wait_for_timeout(300)
    check("⋯ › Ayuda en el modo estudio: ayuda del modo estudio", "Ayuda · Modo estudio" in pg.inner_text("#overlay"))
    pg.click("#overlay [data-close]")

    # ------------------------------------------------------------ fondo con la capa
    pg.goto(URL + "#/"); pg.wait_for_timeout(600)
    bg = pg.evaluate("getComputedStyle(document.body,'::before')")
    m = pg.evaluate("(()=>{const s=getComputedStyle(document.body,'::before');return {img:s.backgroundImage,pos:s.position,h:s.height}})()")
    check("móvil: franja con la capa arriba del cancionero", "capa.webp" in m["img"] and m["pos"] == "absolute" and 250 <= float(m["h"][:-2]) <= 400, m)
    pg.screenshot(path=OUT + "/v18_cancionero_movil.png")
    pg.goto(URL + "#/c/adelita"); pg.wait_for_timeout(800)
    check("dentro de una ficha no hay imagen de fondo", pg.evaluate("getComputedStyle(document.body,'::before').backgroundImage") in ("none", ""))
    pg.set_viewport_size({"width": 1280, "height": 800}); pg.goto(URL + "#/"); pg.wait_for_timeout(800)
    d = pg.evaluate("(()=>{const s=getComputedStyle(document.body,'::before'),h=getComputedStyle(document.getElementById('home'));return {img:s.backgroundImage,pos:s.position,panel:h.backgroundColor}})()")
    check("tablet/ordenador: capa fija de fondo y la lista sobre un panel oscuro", "capa.webp" in d["img"] and d["pos"] == "fixed" and "rgba(10, 10, 10" in d["panel"], d)
    pg.screenshot(path=OUT + "/v18_cancionero_ordenador.png")
    check("sin errores en la consola", not errs, errs[:5])
    b.close()
fails = [n for n, ok in RES if not ok]
print("\n%d/%d comprobaciones correctas" % (len(RES) - len(fails), len(RES)))
if fails: print("Fallos:", fails)
