#!/usr/bin/env python3
"""Versión 1.6 (TunApp): pantalla de carga, acceso con la capa, inicio con el afinador incrustado, agenda «Próximamente»,
   afinador (empezar/parar, pantalla encendida, «Oír» por el altavoz sin escucharse) y móvil en horizontal
   (barra mínima, extras flotantes, reproductor escondido en ▶, cabecera de una fila que se esconde al bajar).
   Requiere el Worker local (como tests/test_media.py) y los tonos de /tmp/tones (tests/test_tuner.py los genera)."""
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
SITE = tempfile.mkdtemp(prefix="v16_site_")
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
URL = "http://127.0.0.1:8765/"; GHTOK = "github_pat_admin_" + "y" * 24
# pantalla encendida y sesión de audio del iPhone, simuladas para poder comprobarlas
STUBS = """
window.__wl = {req: 0, active: 0};
Object.defineProperty(navigator, 'wakeLock', {configurable: true, value: {request: function () {
  window.__wl.req++; window.__wl.active++;
  var l = {released: false, _h: [], addEventListener: function (e, f) { this._h.push(f); },
    release: function () { if (!this.released) { this.released = true; window.__wl.active--; this._h.forEach(function (f) { f(); }); } return Promise.resolve(); }};
  return Promise.resolve(l); }}});
window.__as = []; var __t = 'auto';
Object.defineProperty(navigator, 'audioSession', {configurable: true, value: {get type() { return __t; }, set type(v) { __t = v; window.__as.push(v); }}});
"""
tu = lambda pg: pg.evaluate("Tuner._state()")
def menu(pg, sel):
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(100)
    pg.click(sel); pg.wait_for_timeout(200)
def upload(pg, path, title, cat, inst):
    menu(pg, "#stUpload"); pg.set_input_files("#upFile", path); pg.wait_for_timeout(150)
    pg.fill("#upList .upt", title); pg.select_option("#upList .upc", cat); pg.select_option("#upList .upi", inst); pg.click("#upOk")
    pg.wait_for_selector("#overlay", state="hidden", timeout=30000); pg.wait_for_timeout(300)
def wait_pdf(pg):
    pg.wait_for_selector("#stDocHost canvas", timeout=20000); pg.wait_for_timeout(2500)
rect = lambda pg, s: pg.evaluate("(()=>{const r=document.querySelector(%r).getBoundingClientRect();return {t:r.top,b:r.bottom,h:r.height,l:r.left,r:r.right,w:r.width}})()" % s)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                                "--use-file-for-fake-audio-capture=/tmp/tones/bandurria_la_afinado.wav"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["microphone"])
    ctx.add_init_script(STUBS)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())

    # ---------------------------------------------------------------- carga y acceso
    pg.goto(URL); pg.wait_for_timeout(500)
    check("carga: la pantalla con la capa se ve al abrir", pg.is_visible("#splash") and "capa.webp" in pg.evaluate("getComputedStyle(document.getElementById('splash')).backgroundImage"))
    check("carga: TunApp y «el hub de contenidos de la Tuna de Derecho de Murcia»",
          pg.inner_text("#splash .tbname").strip() == "TunApp" and re.sub(r"\s+", " ", pg.inner_text("#splash .tbsub")).strip() == "el hub de contenidos de la Tuna de Derecho de Murcia",
          pg.inner_text("#splash .tbsub"))
    pg.screenshot(path=OUT + "/v16_carga.png")
    pg.wait_for_timeout(900)
    check("carga: dura al menos 1,8 s", pg.is_visible("#splash"))
    pg.wait_for_timeout(2200)
    check("carga: se funde y deja ver el acceso", pg.is_hidden("#splash") and pg.is_visible("#lock"))
    lb = rect(pg, "#lock .tbrand"); lf = rect(pg, "#lockForm .primary")
    check("acceso: nombre arriba a la izquierda y formulario abajo", lb["t"] < 120 and lb["l"] < 60 and lf["b"] > 600, (lb, lf))
    check("acceso: fondo con la capa", "capa.webp" in pg.evaluate("getComputedStyle(document.getElementById('lock')).backgroundImage"))
    pg.screenshot(path=OUT + "/v16_acceso.png")
    pg.fill("#pw", APW); pg.click("#unlockBtn"); pg.wait_for_timeout(1500)

    # ---------------------------------------------------------------- inicio con el afinador
    check("tras entrar: inicio con el afinador (#/inicio)", pg.evaluate("location.hash") == "#/inicio" and pg.is_visible("#start") and pg.is_hidden("#home"))
    s = tu(pg)
    check("inicio: afinador incrustado y sin escuchar", s["embedded"] and not s["listening"] and pg.is_visible("#tuStart") and pg.is_hidden("#tuClose"), s)
    check("inicio: «Empezar a afinar» visible", pg.inner_text("#tuStart").strip() == "Empezar a afinar")
    check("inicio: botones Ensayos, Eventos y Cancionero (desde la 1.9)", pg.is_visible("#goSongs") and pg.is_visible("#goEns") and pg.is_visible("#goEv"))
    gs = rect(pg, "#goSongs")
    check("inicio: los botones se ven sin desplazarse", gs["b"] <= 844 + 1, gs)
    check("inicio: fondo con la capa", "capa.webp" in pg.evaluate("getComputedStyle(document.body,'::before').backgroundImage"))
    check("inicio: instrumentos como botones (6, con el cuatro)", pg.evaluate("document.querySelectorAll('#tuChips button').length") == 6)
    pg.click("#tuChips button[data-k='cuatro']"); pg.wait_for_timeout(150)
    cu = pg.evaluate("[...document.querySelectorAll('#tuStrings .tuscol')].map(c=>[c.querySelector('.tuses').textContent,c.querySelector('b').textContent,c.querySelector('small').textContent].join(' '))")
    lab = pg.evaluate("[...document.querySelectorAll('#tuStrings button')].map(b=>b.getAttribute('aria-label'))")
    check("cuatro venezolano: 1ª Si, 2ª Fa#, 3ª Re, 4ª La", cu == ["Si B 1ª", "Fa# F# 2ª", "Re D 3ª", "La A 4ª"], cu)
    check("cuatro venezolano: octavas Si3, Fa#4, Re4, La3", lab == ["1ª cuerda, Si (B3)", "2ª cuerda, Fa# (F#4)", "3ª cuerda, Re (D4)", "4ª cuerda, La (A3)"], lab)
    pg.click("#tuChips button[data-k='laud']"); pg.wait_for_timeout(150)
    check("instrumentos: elegir Laúd cambia las cuerdas", tu(pg)["inst"] == "laud" and "Sol#" in pg.text_content("#tuStrings"))
    pg.click("#tuChips button[data-k='bandurria']"); pg.wait_for_timeout(150)
    pg.screenshot(path=OUT + "/v16_inicio.png")
    check("sin escuchar: no se pide la pantalla encendida", pg.evaluate("__wl.req") == 0)
    pg.click("#tuStart"); pg.wait_for_timeout(2500)
    s = tu(pg)
    check("Empezar a afinar: escucha y detecta La", s["listening"] and s["last"] and s["last"]["note"] == "La4", s)
    check("escuchando: botón «Parar» e indicador «Escuchando»", pg.inner_text("#tuStart").strip() == "Parar" and pg.is_visible("#tuLive"))
    check("escuchando: la pantalla se mantiene encendida", pg.evaluate("__wl.active") == 1, pg.evaluate("__wl"))
    check("escuchando: sesión de audio de grabación", pg.evaluate("navigator.audioSession.type") == "play-and-record")
    check("Oír: el botón dice qué nota suena", pg.inner_text("#tuTone").strip() == "♪ Oír La (1ª)", pg.inner_text("#tuTone"))
    pg.screenshot(path=OUT + "/v16_escuchando.png")
    pg.click("#tuTone"); pg.wait_for_timeout(300)
    s = tu(pg)
    check("Oír: mientras suena la nota no se escucha el micrófono", s["tone"] and not s["listening"], s)
    check("Oír: sale por el altavoz (sesión de reproducción)", pg.evaluate("navigator.audioSession.type") == "playback")
    check("Oír: el botón permite parar la nota y el aviso lo explica", pg.inner_text("#tuTone").strip() == "■ Parar la nota" and "referencia" in pg.inner_text("#tuHz"))
    check("Oír: sigue en modo «Parar» (volverá a escuchar)", pg.inner_text("#tuStart").strip() == "Parar")
    pg.wait_for_timeout(3200)
    s = tu(pg)
    check("Oír: al terminar la nota vuelve a escuchar", s["listening"] and not s["tone"], s)
    check("Oír: tras la nota, pantalla encendida otra vez", pg.evaluate("__wl.active") == 1, pg.evaluate("__wl"))
    pg.click("#tuStrings button[data-i='1']"); pg.wait_for_timeout(100)
    check("Oír: con la 2ª cuerda elegida dice «Oír Mi (2ª)»", pg.inner_text("#tuTone").strip() == "♪ Oír Mi (2ª)", pg.inner_text("#tuTone"))
    pg.click("#tuAuto"); pg.wait_for_timeout(100)
    pg.click("#tuStart"); pg.wait_for_timeout(300)
    check("Parar: deja de escuchar y suelta la pantalla", not tu(pg)["listening"] and pg.evaluate("__wl.active") == 0 and pg.inner_text("#tuStart").strip() == "Empezar a afinar")
    # al salir de la app (pantalla bloqueada / otra app) deja de escuchar
    pg.click("#tuStart"); pg.wait_for_timeout(800)
    pg.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}); document.dispatchEvent(new Event('visibilitychange'))")
    pg.wait_for_timeout(200)
    check("al salir de la app deja de escuchar", not tu(pg)["listening"] and pg.evaluate("__wl.active") == 0)
    pg.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'}); document.dispatchEvent(new Event('visibilitychange'))")

    # ---------------------------------------------------------------- cancionero, agenda y vuelta
    pg.click("#tuStart"); pg.wait_for_timeout(500)
    pg.click("#goSongs"); pg.wait_for_timeout(600)
    check("Cancionero: abre el índice y el afinador deja de escuchar", pg.is_visible("#home") and pg.is_hidden("#start") and not tu(pg)["listening"])
    check("cabecera: TunApp y botón «‹ Inicio»", pg.inner_text(".top .brand strong").strip() == "TunApp" and pg.is_visible("#toStart"))
    pg.click("#tunerBtn"); pg.wait_for_timeout(500)
    check("botón Afinador del cancionero lleva al inicio", pg.is_visible("#start") and pg.evaluate("location.hash") == "#/inicio")
    pg.click("#goEv"); pg.wait_for_timeout(500)
    check("Eventos (desde la 1.9) con la foto de la ronda", pg.is_visible("#agenda") and "Eventos" in pg.inner_text("#agTitle")
          and "ronda.webp" in pg.evaluate("getComputedStyle(document.querySelector('.aghero')).backgroundImage"))
    pg.screenshot(path=OUT + "/v16_agenda.png")
    pg.click(".agback"); pg.wait_for_timeout(400)
    check("Agenda: «‹ Inicio» vuelve", pg.is_visible("#start"))
    pg.click("#goSongs"); pg.wait_for_timeout(400); pg.click("#toStart"); pg.wait_for_timeout(400)
    check("cabecera «‹ Inicio» vuelve al inicio", pg.is_visible("#start"))

    # ---------------------------------------------------------------- volver a abrir la app
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    pg.reload(); pg.wait_for_timeout(600)
    check("al volver a abrir: pantalla de carga otra vez", pg.is_visible("#splash"))
    pg.wait_for_timeout(2600)
    check("al volver a abrir: sin pedir la contraseña, directo al inicio", pg.is_hidden("#lock") and pg.is_visible("#start") and pg.evaluate("location.hash") == "#/inicio")
    pg.goto(URL + "#/c/adelita"); pg.reload(); pg.wait_for_timeout(2800)
    check("un enlace directo a una canción la abre", pg.is_visible("#reader") and pg.inner_text("#rt").strip() != "")
    # afinador sobre una canción: ventana que escucha en el acto
    pg.click("#menuBtn"); pg.click("#tTuner"); pg.wait_for_timeout(1500)
    s = tu(pg)
    check("desde una canción: ventana del afinador que escucha en el acto", pg.is_visible("#tuner") and not s["embedded"] and s["listening"] and pg.is_visible("#tuClose"), s)
    pg.click("#tuClose"); pg.wait_for_timeout(300)
    check("cerrar la ventana: deja de escuchar y vuelve a la canción", not tu(pg)["listening"] and pg.is_hidden("#tuner") and pg.is_visible("#reader"))
    pg.evaluate("location.hash='#/inicio'"); pg.wait_for_timeout(400)
    s = tu(pg)
    check("de vuelta al inicio: afinador incrustado otra vez, sin escuchar", s["embedded"] and not s["listening"] and pg.is_visible("#tuner"), s)

    # ---------------------------------------------------------------- móvil en horizontal
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300); pg.fill("#admTok", GHTOK); pg.click("#admTokSave"); pg.wait_for_timeout(2500)
    pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(800)
    pg.click("#studyBtn"); pg.wait_for_timeout(600)
    upload(pg, F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", "Bandurria 1ª", "partitura", "Bandurria")
    upload(pg, F + "/prueba_ensayo.mp3", "Ensayo completo", "ensayo", "Todos")
    pg.select_option("#stDoc", label="Bandurria 1ª · Bandurria · nuevo"); wait_pdf(pg)
    check("vertical: el botón para esconder el reproductor no aparece", pg.is_hidden("#plHide"))
    pg.set_viewport_size({"width": 844, "height": 390}); pg.wait_for_timeout(1500); wait_pdf(pg)
    if pg.is_visible("#metro"): pg.click("#mtClose"); pg.wait_for_timeout(300)
    hb = rect(pg, "#reader .rbar"); t = rect(pg, "#rt"); sel = rect(pg, "#stDoc")
    check("horizontal: cabecera baja (< 48 px)", hb["h"] < 48, round(hb["h"]))
    check("horizontal: título y «Ver» en la misma fila", abs((t["t"] + t["b"]) / 2 - (sel["t"] + sel["b"]) / 2) < 8 and sel["l"] > t["l"], (t, sel))
    ph = rect(pg, "#dock")["h"]
    check("horizontal: reproductor mínimo (< 50 px)", ph < 50, round(ph))
    v = pg.evaluate("(innerHeight - document.querySelector('#reader .rbar').getBoundingClientRect().bottom - document.getElementById('dock').getBoundingClientRect().height) / innerHeight")
    check("horizontal: más del 75 % del alto para la partitura", v > 0.75, round(v, 2))
    pg.screenshot(path=OUT + "/v16_horizontal.png")
    dh = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--dockh')")
    pg.click("#plMore"); pg.wait_for_timeout(300)
    pe = rect(pg, "#plExtra")
    check("⋯: los extras flotan encima sin quitar sitio", pg.is_visible("#plAudio") and pe["b"] <= rect(pg, "#player")["t"] + 1 and rect(pg, "#dock")["h"] < 50, (pe, rect(pg, "#dock")))
    check("⋯: no cambia el hueco reservado al reproductor", pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--dockh')") == dh)
    check("⋯: no se recuerda abierto", pg.evaluate("localStorage.getItem('derechoMurcia.popen.n')") in (None, "0"))
    pg.screenshot(path=OUT + "/v16_horizontal_extras.png")
    pg.mouse.click(300, 150); pg.wait_for_timeout(300)
    check("⋯: al tocar fuera se cierra", pg.is_hidden("#plAudio") and pg.get_attribute("#plMore", "aria-expanded") == "false")
    pg.click("#plHide"); pg.wait_for_timeout(500)
    check("esconder: queda solo un botón ▶ flotante", pg.is_hidden("#player") and pg.is_visible("#plMiniPlay") and pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--dockh')").strip() == "0px")
    pg.click("#plMiniPlay"); pg.wait_for_timeout(1200)
    check("▶ flotante: reproduce sin abrir el reproductor", pg.evaluate("!document.getElementById('plEl').paused") and pg.inner_text("#plMiniPlay").strip() == "❚❚")
    pg.screenshot(path=OUT + "/v16_horizontal_mini.png")
    pg.click("#plMiniPlay"); pg.wait_for_timeout(300)
    check("▶ flotante: pausa", pg.evaluate("document.getElementById('plEl').paused"))
    pg.click("#plMiniOpen"); pg.wait_for_timeout(500)
    check("⌃: vuelve el reproductor", pg.is_visible("#player") and pg.is_hidden("#plMini"))
    # desplazar: la cabecera y el reproductor se esconden al bajar y vuelven al subir
    pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(200)
    pg.mouse.move(400, 200); pg.mouse.wheel(0, 300); pg.wait_for_timeout(600)
    hid = pg.evaluate("document.body.classList.contains('lshide')"); top = rect(pg, "#reader .rbar")["b"]
    check("bajar: se esconden la cabecera y el reproductor", hid and top <= 2 and rect(pg, "#dock")["t"] >= 389, (hid, top, rect(pg, "#dock")))
    pg.screenshot(path=OUT + "/v16_horizontal_lectura.png")
    pg.mouse.wheel(0, -120); pg.wait_for_timeout(600)
    check("subir: vuelven", not pg.evaluate("document.body.classList.contains('lshide')") and rect(pg, "#reader .rbar")["t"] >= -1)
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(1200)
    pg.mouse.wheel(0, 300); pg.wait_for_timeout(500)
    check("vertical: al bajar no se esconde nada", not pg.evaluate("document.body.classList.contains('lshide')"))

    check("sin errores en la consola", not errs, errs[:5])
    b.close()
fails = [n for n, ok in RES if not ok]
print("\n%d/%d comprobaciones correctas" % (len(RES) - len(fails), len(RES)))
if fails: print("Fallos:", fails)
