#!/usr/bin/env python3
"""Versión 1.4: espacio para la partitura, zoom, pasar página, pantalla completa, reproductor compacto/al lado,
   pestañas y metrónomo. Requiere el Worker local (como tests/test_media.py)."""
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
SITE = tempfile.mkdtemp(prefix="v14_site_")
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
st = lambda pg: pg.evaluate("Media._state()")
def menu(pg, sel):
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(100)
    pg.click(sel); pg.wait_for_timeout(200)
def upload(pg, path, title, cat, inst):
    menu(pg, "#stUpload"); pg.set_input_files("#upFile", path); pg.wait_for_timeout(150)
    pg.fill("#upList .upt", title); pg.select_option("#upList .upc", cat); pg.select_option("#upList .upi", inst); pg.click("#upOk")
    pg.wait_for_selector("#overlay", state="hidden", timeout=30000); pg.wait_for_timeout(300)
def wait_pdf(pg):
    pg.wait_for_selector("#stDocHost canvas", timeout=20000); pg.wait_for_timeout(2500)
def vis(pg):
    return pg.evaluate("""(()=>{const t=document.querySelector('#reader .rbar').getBoundingClientRect().bottom, d=document.getElementById('dock').getBoundingClientRect();
      return {top:t, bot:Math.min(innerHeight, d.height? d.top: innerHeight), h:innerHeight}})()""")

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    pg.goto(URL); pg.fill("#pw", APW); pg.click("#unlockBtn"); pg.wait_for_timeout(1500); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    # pestañas en el móvil: indica que hay más
    check("móvil (2.1): todas las pestañas a la vista, sin desplazar de lado", pg.evaluate("(()=>{const t=document.getElementById('tabs');return t.scrollWidth<=t.clientWidth+1})()"))
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300); pg.fill("#admTok", GHTOK); pg.click("#admTokSave"); pg.wait_for_timeout(2500)
    pg.goto(URL + "#/c/bolero-a-murcia"); pg.wait_for_timeout(800)
    pg.click("#studyBtn"); pg.wait_for_timeout(600)
    upload(pg, F + "/Bolero_a_Murcia_-_Bandurria_1.pdf", "Bandurria 1ª", "partitura", "Bandurria")
    upload(pg, F + "/Bolero_a_Murcia_-_Bandurria_2.pdf", "Bandurria 2ª", "partitura", "Bandurria")
    upload(pg, F + "/prueba_ensayo.mp3", "Ensayo completo", "ensayo", "Todos")
    pg.select_option("#stDoc", label="Bandurria 1ª · Bandurria · nuevo"); wait_pdf(pg)

    # cabecera
    check("cabecera: «Ver» y zoom en la barra del título", pg.is_visible("#stDoc") and pg.is_visible("#stZoomOut") and pg.is_visible("#stZoomIn") and pg.is_visible("#stMenuBtn"))
    check("cabecera: etiquetas, ☆ y Aa ocultas en el modo estudio", pg.is_hidden("#rinfo") and pg.is_hidden("#fav") and pg.is_hidden("#menuBtn"))
    v = vis(pg)
    check("móvil vertical: la partitura dispone de más del 70 % del alto", (v["bot"] - v["top"]) / v["h"] > 0.70, round((v["bot"] - v["top"]) / v["h"], 2))
    pg.screenshot(path=OUT + "/v14_movil.png")

    # zoom
    w1 = pg.evaluate("parseInt(document.querySelector('#stDocHost canvas').style.width)")
    pg.click("#stZoomOut"); wait_pdf(pg); pg.click("#stZoomOut"); wait_pdf(pg)
    w2 = pg.evaluate("parseInt(document.querySelector('#stDocHost canvas').style.width)")
    check("zoom más pequeño que el inicial", st(pg)["zoom"] < 1 and w2 < w1, (st(pg)["zoom"], w1, w2))
    for _ in range(8):
        if pg.is_disabled("#stZoomOut"): break
        pg.click("#stZoomOut"); pg.wait_for_timeout(400)
    wait_pdf(pg)
    check("zoom mínimo 0,4", abs(st(pg)["zoom"] - 0.4) < 0.01 and pg.is_disabled("#stZoomOut"))
    menu(pg, "#stFitWidth"); wait_pdf(pg)
    check("ajustar al ancho vuelve a 1", st(pg)["zoom"] == 1)
    menu(pg, "#stFitPage"); wait_pdf(pg)
    r = pg.evaluate("document.querySelector('#stDocHost .stpage').getBoundingClientRect().height"); v = vis(pg)
    check("página entera: la página cabe en lo visible", r <= v["bot"] - v["top"] + 2, (round(r), round(v["bot"] - v["top"])))
    menu(pg, "#stFitWidth"); wait_pdf(pg)

    # pasar página
    n = st(pg)["staves"]
    check("detecta los pentagramas de la partitura (7 en esta página)", n >= 6, n)
    for _ in range(4): pg.click("#stZoomIn"); pg.wait_for_timeout(300)
    wait_pdf(pg)   # ampliada, para que haya que desplazarse
    before = pg.evaluate("scrollY")
    tops = pg.evaluate("""(()=>{const v=document.querySelector('#reader .rbar').getBoundingClientRect().bottom,b=document.getElementById('dock').getBoundingClientRect().top;
      const out=[];document.querySelectorAll('#stDocHost canvas').forEach(c=>{const r=c.getBoundingClientRect();JSON.parse(c.dataset.staves||'[]').forEach(s=>out.push([r.top+s[0]*r.height,r.top+s[1]*r.height]))});
      return out.filter(x=>x[0]>=v-2&&x[1]<=b+2).map(x=>x[0]-v)})()""")
    maxs = pg.evaluate("document.documentElement.scrollHeight - innerHeight") - before
    pg.click("#pgDown"); pg.wait_for_timeout(900)
    moved = pg.evaluate("scrollY") - before
    check("▼ deja arriba el último pentagrama que se veía (o llega al final)", tops and abs(moved - min(tops[-1] - 6, maxs)) < 4, (round(moved), round(maxs), [round(x) for x in tops]))
    pg.click("#pgUp"); pg.wait_for_timeout(900)
    check("▲ vuelve atrás", pg.evaluate("scrollY") < before + moved - 50)
    y0 = pg.evaluate("scrollY"); pg.keyboard.press("PageDown"); pg.wait_for_timeout(900)
    check("teclado / pedal (Av Pág) pasa página", pg.evaluate("scrollY") > y0)
    pg.evaluate("scrollTo(0,0)"); menu(pg, "#stFitWidth"); wait_pdf(pg)

    # pellizco / ⌘ + rueda
    pg.mouse.move(200, 400); pg.keyboard.down("Control"); pg.mouse.wheel(0, 150); pg.keyboard.up("Control"); pg.wait_for_timeout(600); wait_pdf(pg)
    check("zoom con Ctrl/⌘ + rueda (gesto del trackpad)", st(pg)["zoom"] < 1, st(pg)["zoom"])
    menu(pg, "#stFitWidth"); wait_pdf(pg)

    # pantalla completa
    menu(pg, "#stFull"); pg.wait_for_timeout(800)
    check("pantalla completa: sin cabecera, con botón para salir", pg.is_hidden("#reader .rbar") and pg.is_visible("#fsExit") and pg.is_visible("#player"))
    v = vis(pg)
    pg.screenshot(path=OUT + "/v14_pantalla_completa.png")
    check("pantalla completa: más del 85 % del alto para la partitura", (v["bot"]) / v["h"] > 0.85, round(v["bot"] / v["h"], 2))
    pg.click("#fsExit"); pg.wait_for_timeout(500)
    check("salir de pantalla completa", pg.is_visible("#reader .rbar"))

    # ficha de guitarra: − + cambian el tamaño de letra; ▼ salta por estrofas
    pg.select_option("#stDoc", "guitar"); pg.wait_for_timeout(500)
    fs1 = pg.evaluate("getComputedStyle(document.querySelector('#host .v')).fontSize")
    pg.click("#stZoomIn"); pg.wait_for_timeout(400)
    fs2 = pg.evaluate("getComputedStyle(document.querySelector('#host .v')).fontSize")
    check("en la ficha, + agranda la letra", float(fs2[:-2]) > float(fs1[:-2]), (fs1, fs2))
    pg.click("#stZoomOut"); pg.wait_for_timeout(300)
    pg.click("#pgDown"); pg.wait_for_timeout(900)
    check("en la ficha, ▼ baja por estrofas", pg.evaluate("scrollY") > 100)
    pg.evaluate("scrollTo(0,0)")

    # metrónomo
    menu(pg, "#stMetro"); pg.wait_for_timeout(300)
    check("metrónomo: se abre encima del reproductor", pg.is_visible("#metro") and pg.evaluate("document.getElementById('metro').getBoundingClientRect().bottom <= document.getElementById('player').getBoundingClientRect().top + 1"))
    pg.fill("#mtBpm", "120"); pg.dispatch_event("#mtBpm", "change")
    pg.click("#mtPlay"); pg.wait_for_timeout(1200)
    m = pg.evaluate("Metro._state()")
    check("metrónomo: suena (audio en marcha) a 120", m["on"] and m["ctx"] == "running" and m["bpm"] == 120, m)
    flashes = pg.evaluate("""new Promise(r=>{let n=0;const d=document.getElementById('mtDot');const o=new MutationObserver(()=>{if(d.classList.contains('on'))n++});o.observe(d,{attributes:true});setTimeout(()=>{o.disconnect();r(n)},2000)})""")
    check("metrónomo: pulso visual (unos 4 destellos en 2 s a 120)", 3 <= flashes <= 5, flashes)
    pg.click("#mtPlay"); pg.wait_for_timeout(200)
    for _ in range(4): pg.click("#mtTap"); pg.wait_for_timeout(500)
    check("metrónomo: «Marcar» calcula el tempo (≈120)", 105 <= pg.evaluate("Metro._state().bpm") <= 135, pg.evaluate("Metro._state().bpm"))
    pg.fill("#mtBpm", "120"); pg.dispatch_event("#mtBpm", "change")
    pg.check("#mtCount"); pg.select_option("#mtBeats", "4")
    pg.evaluate("plEl.currentTime=0"); pg.click("#plPlay"); pg.wait_for_timeout(700)
    check("cuenta de entrada: el audio espera", pg.evaluate("plEl.paused"))
    pg.wait_for_timeout(2300)
    check("cuenta de entrada: tras un compás arranca el audio", not pg.evaluate("plEl.paused"))
    pg.click("#plPlay")
    pg.reload(); pg.wait_for_timeout(1500)
    check("metrónomo: recuerda el tempo de la canción", pg.evaluate("Metro._state().bpm") == 120)
    pg.click("#studyBtn"); pg.wait_for_timeout(2500)
    pg.select_option("#stDoc", label="Bandurria 1ª · Bandurria · nuevo"); wait_pdf(pg)

    # horizontal (móvil)
    pg.set_viewport_size({"width": 844, "height": 390}); pg.wait_for_timeout(1500); wait_pdf(pg)
    if pg.is_visible("#metro"): pg.click("#mtClose"); pg.wait_for_timeout(300)
    ph = pg.evaluate("document.getElementById('dock').getBoundingClientRect().height")
    check("horizontal: reproductor en una sola fila (< 70 px)", ph < 70, round(ph))
    v = vis(pg)
    check("horizontal: más del 70 % del alto para la partitura", (v["bot"] - v["top"]) / v["h"] > 0.70, round((v["bot"] - v["top"]) / v["h"], 2))
    pg.screenshot(path=OUT + "/v14_horizontal.png")
    menu(pg, "#stSide"); pg.wait_for_timeout(1500)
    side = pg.evaluate("(()=>{const d=document.getElementById('dock').getBoundingClientRect();return [d.width,d.height,innerHeight]})()")
    check("reproductor al lado: columna a la derecha con todo el alto para la partitura", side[0] < 260 and side[1] > 250, side)
    pg.screenshot(path=OUT + "/v14_horizontal_lado.png")
    menu(pg, "#stSide"); pg.wait_for_timeout(500)

    # escritorio
    pg.set_viewport_size({"width": 1280, "height": 800}); pg.wait_for_timeout(1500)
    ph = pg.evaluate("document.getElementById('dock').getBoundingClientRect().height")
    check("pantalla ancha: reproductor en dos filas, desplegado (< 120 px)", pg.is_visible("#plAudio") and ph < 120, round(ph))
    pg.click("#plMore"); pg.wait_for_timeout(300)
    ph2 = pg.evaluate("document.getElementById('dock').getBoundingClientRect().height")
    check("pantalla ancha: se pliega a una fila", ph2 < 70, round(ph2))
    pg.click("#plMore"); pg.wait_for_timeout(200)
    pg.screenshot(path=OUT + "/v14_escritorio.png")
    pg.goto(URL + "#/"); pg.wait_for_timeout(800)
    cut = pg.evaluate("(()=>{const t=document.getElementById('tabs').getBoundingClientRect();return [...document.querySelectorAll('#tabs button')].filter(b=>!b.hidden&&b.offsetParent).some(b=>b.getBoundingClientRect().right>t.right+1)})()")
    pg.click("#tabMore"); pg.wait_for_timeout(150)
    check("pantalla ancha: ninguna pestaña cortada («⋯ Más» con Ajustes)", not cut and pg.is_visible('#tabMenu [data-tab="settings"]'))
    pg.keyboard.press("Escape")
    pg.screenshot(path=OUT + "/v14_inicio_escritorio.png")
    check("sin errores en la consola", not errs, errs[:4])
    b.close()
ok = sum(1 for r in RES if r[1]); print("\n%d/%d correctas" % (ok, len(RES)))
raise SystemExit(0 if ok == len(RES) else 1)
