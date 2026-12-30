#!/usr/bin/env python3
"""Versión 2.1: Administración ordenada, borrar ensayos, pestañas con «⋯ Más», grupos vacíos para el administrador,
   repertorios por evento (tarjetas, vista, recorrer en orden, copiar y ordenar) y correcciones de acordes de organizadores.
   Requiere el Worker local (run_t.sh)."""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; UPW = os.environ["DM_USER_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""), flush=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
SITE = tempfile.mkdtemp(prefix="v21_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos", "cielito-lindo", "fonseca"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
ix = re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="%s">' % API, ix)
ix = re.sub(r"https://api\.github\.com[^;]*;", "https://api.github.com %s;" % API, ix, count=1)
open(os.path.join(SITE, "index.html"), "w").write(ix)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"
def login(pg, pw):
    pg.goto(URL); pg.wait_for_timeout(2800); pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(3500)
def go(pg, h, ms=1200): pg.evaluate("location.hash=%r" % h); pg.wait_for_timeout(ms)
def more(pg, t):
    if t == "admin": pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(700); return
    pg.click("#tabMore"); pg.wait_for_timeout(150); pg.click('#tabMenu [data-tab="%s"]' % t); pg.wait_for_timeout(500)
def new_event(pg, typ, title, days, songs=None, copy=None, place=None):
    go(pg, "#/eventos"); pg.click("#agNew"); pg.wait_for_timeout(400)
    d = pg.evaluate("(n=>{const d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})(%d)" % days)
    pg.select_option("#eType", typ); pg.fill("#eTitle", title); pg.fill("#eDate", d); pg.fill("#eTime", "20:00")
    if place: pg.fill("#ePlace", place)
    if copy:
        v = pg.evaluate("t=>[...document.querySelectorAll('#eCopy option')].find(o=>o.textContent.startsWith(t)).value", copy)
        pg.select_option("#eCopy", v); pg.wait_for_timeout(300)
    if songs:
        pg.click("#eSongsBtn"); pg.wait_for_timeout(300)
        for t in songs: pg.locator(".pickrow", has_text=t).first.click(); pg.wait_for_timeout(80)
        pg.click("#pkOk"); pg.wait_for_timeout(200)
    return d
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []
    pg.add_locator_handler(pg.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text and "favicon" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    login(pg, APW)

    # ------------------------------------------------ pestañas y «⋯ Más»
    go(pg, "#/")
    tabs = pg.evaluate("[...document.querySelectorAll('#tabs button')].map(b=>b.textContent.trim())")
    check("pestañas: A–Z · Grupos · Repertorios · Favoritas · Aprendizaje · ⋯ Más", tabs == ["A–Z", "Grupos", "Repertorios", "Favoritas", "Aprendizaje", "⋯ Más"], tabs)
    fits = pg.evaluate("(()=>{const t=document.getElementById('tabs'), r=t.getBoundingClientRect();return t.scrollWidth<=t.clientWidth+1 && [...t.children].every(c=>{const x=c.getBoundingClientRect();return x.left>=r.left-1&&x.right<=r.right+1})})()")
    check("todas las pestañas a la vista, sin desplazar de lado (móvil: 3 × 2)", fits)
    check("menú «⋯ Más» cerrado al entrar", pg.is_hidden("#tabMenu"))
    pg.click("#tabMore"); pg.wait_for_timeout(200)
    items = pg.evaluate("[...document.querySelectorAll('#tabMenu button')].filter(b=>!b.hidden).map(b=>b.textContent.trim())")
    check("«⋯ Más»: Acordes, Ajustes, Contactar y Ayuda", items == ["🎸 Acordes", "⚙️ Ajustes", "💬 Contactar", "❓ Ayuda"], items)
    pg.screenshot(path=OUT + "/v21_mas.png")
    pg.click('#tabMenu [data-tab="settings"]'); pg.wait_for_timeout(400)
    check("Ajustes se abre y el botón dice «⋯ Ajustes»", pg.is_visible("#logout") and pg.inner_text("#tabMore").strip() == "⋯ Ajustes" and pg.is_hidden("#tabMenu"))
    pg.click("#tabMore"); pg.wait_for_timeout(150); pg.mouse.click(20, 120); pg.wait_for_timeout(150)
    check("el menú se cierra al tocar fuera", pg.is_hidden("#tabMenu"))

    # ------------------------------------------------ Administración ordenada
    more(pg, "admin"); pg.wait_for_timeout(1500)
    heads = pg.evaluate("[...document.querySelectorAll('#admBox .box > b, #admBox details.box > summary > b, #admBox h3.admmore')].map(x=>x.textContent.trim())")
    order = [h for h in heads if h in ("Estado", "Importar canciones", "Editar canción", "Grupos", "Más ajustes", "Anclajes por revisar")]
    check("Administración: Estado (publicar) · Importar canciones · Editar canción · Grupos", order[:4] == ["Estado", "Importar canciones", "Editar canción", "Grupos"], heads)
    check("«Nueva canción» y las correcciones de organizadores en «Importar canciones»", pg.locator("#admCat #admNew").count() == 1 and pg.locator("#admCat #admFixList").count() == 1)
    pg.screenshot(path=OUT + "/v21_admin.png", full_page=True)
    # grupo vacío visible solo para el administrador
    pg.click("#admGAdd"); pg.wait_for_timeout(600)
    go(pg, "#/"); pg.click('#tabs [data-tab="groups"]'); pg.wait_for_timeout(400)
    check("Grupos: el administrador ve el grupo vacío", pg.locator(".grpempty").count() == 1 and "Grupo nuevo" in pg.inner_text(".grpempty"))
    more(pg, "admin"); pg.wait_for_timeout(1000)
    pg.locator("[data-gdel]").last.click(); pg.wait_for_timeout(600)
    check("y lo puede borrar (✕) porque está vacío", pg.locator("[data-gname]").count() == 4)
    pg.click("#admDiscard"); pg.wait_for_timeout(800)

    # ------------------------------------------------ borrar un ensayo
    go(pg, "#/ensayos", 1500)
    n0 = pg.locator(".evrow").count(); first = pg.locator(".evrow").first.get_attribute("href")
    go(pg, first, 1000)
    check("ensayo del horario: botón «Borrar»", pg.is_visible("#evDelR"))
    pg.click("#evDelR"); pg.wait_for_timeout(2500)
    check("al borrarlo desaparece de la lista", pg.evaluate("location.hash") == "#/ensayos" and pg.locator('.evrow[href="%s"]' % first).count() == 0, pg.locator(".evrow").count())
    check("…y se puede recuperar al final de la lista", pg.locator("[data-undel]").count() == 1)
    pg.click("[data-undel]"); pg.wait_for_timeout(2500)
    check("recuperado: vuelve a la lista", pg.locator('.evrow[href="%s"]' % first).count() == 1 and pg.locator("[data-undel]").count() == 0)

    # ------------------------------------------------ repertorios por evento
    new_event(pg, "certamen", "Certamen de Tunas de Murcia", 20, songs=["Guantanamera", "Clavelitos", "Adelita"])
    pg.click("#eOk"); pg.wait_for_timeout(2500)
    new_event(pg, "actuacion", "Actuación en el Casino", 6, copy="Certamen de Tunas de Murcia")
    got = pg.evaluate("[...document.querySelectorAll('#eSongs .evsrow span')].map(s=>s.textContent)")
    check("«Copiar el repertorio de otro evento» copia las canciones en su orden", got == ["1. Guantanamera", "2. Clavelitos", "3. Adelita"], got)
    pg.locator('#eSongs [data-mv="-1"]').nth(2).click(); pg.wait_for_timeout(150)   # Adelita sube
    pg.locator("#eSongs [data-rm]").first.click(); pg.wait_for_timeout(150)        # quita Guantanamera
    got = pg.evaluate("[...document.querySelectorAll('#eSongs .evsrow span')].map(s=>s.textContent)")
    check("se ordena con ↑ ↓ y se quita con ✕", got == ["1. Adelita", "2. Clavelitos"], got)
    pg.screenshot(path=OUT + "/v21_copiar.png")
    pg.click("#eOk"); pg.wait_for_timeout(2500)
    go(pg, "#/", 1500); pg.click('#tabs [data-tab="az"]'); pg.wait_for_timeout(400)
    cards = pg.evaluate("[...document.querySelectorAll('#repCards .repcard b')].map(b=>b.textContent)")
    check("cancionero: tarjetas de los próximos eventos con repertorio, por fecha", pg.is_visible("#repCards") and cards == ["Actuación en el Casino", "Certamen de Tunas de Murcia"], cards)
    pg.screenshot(path=OUT + "/v21_cancionero.png")
    pg.locator("#repCards .repcard").nth(1).click(); pg.wait_for_timeout(600)
    rows = pg.evaluate("[...document.querySelectorAll('#panel .song .t')].map(t=>t.textContent)")
    check("al tocarla: el repertorio en su orden", rows == ["Guantanamera", "Clavelitos", "Adelita"] and "Certamen de Tunas de Murcia" in pg.inner_text(".rephead"), rows)
    pg.screenshot(path=OUT + "/v21_repertorio.png")
    pg.click("#repPlay"); pg.wait_for_timeout(1500)
    c1 = pg.inner_text("#ctx")
    check("«Recorrer en orden» abre la 1.ª con el contador del repertorio", "Repertorio · Certamen de Tunas de Murcia · 1/3" in c1 and "guantanamera" in pg.evaluate("location.hash"), c1)
    pg.click("#next"); pg.wait_for_timeout(1200)
    check("«Siguiente» va a la 2.ª del repertorio", "clavelitos" in pg.evaluate("location.hash") and "2/3" in pg.inner_text("#ctx"), pg.inner_text("#ctx"))
    go(pg, "#/"); pg.click('#tabs [data-tab="sets"]'); pg.wait_for_timeout(500)
    t = pg.inner_text("#panel")
    check("pestaña Repertorios: los de los próximos eventos y «Mis repertorios»", "De los próximos eventos" in t and "Mis repertorios" in t and pg.locator("#panel .repcard").count() == 2)

    # ------------------------------------------------ clave de organizador (para la parte siguiente)
    more(pg, "admin"); pg.wait_for_timeout(1800)
    pg.fill("#amK1", "colab-prueba-2026"); pg.fill("#amK2", "colab-prueba-2026"); pg.click("#amSet"); pg.wait_for_timeout(2500)
    check("sin errores de JavaScript (administrador)", not errs, errs[:4])

    # ------------------------------------------------ organizador corrige acordes
    c2 = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True); p2 = c2.new_page()
    p2.add_locator_handler(p2.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    p2.on("dialog", lambda d: d.accept())
    login(p2, UPW); go(p2, "#/"); more(p2, "settings"); p2.fill("#coKey", "colab-prueba-2026"); p2.click("#coOn"); p2.wait_for_timeout(1500)
    go(p2, "#/c/adelita", 2500)
    check("organizador: «Corregir acordes» en la ficha", p2.is_visible("#fixEdit"))
    p2.click("#fixEdit"); p2.wait_for_timeout(500)
    txt = p2.input_value("#fxText")
    lines = txt.split("\n"); k = next(i for i, l in enumerate(lines) if l.startswith("|") and l.strip("| "))
    lines[k] = "|  " + lines[k][1:]   # mueve los acordes de esa línea dos letras a la derecha
    p2.fill("#fxText", "\n".join(lines)); p2.fill("#fxNote", "El primer acorde entra en la sílaba siguiente"); p2.fill("#fxWho", "Pepe")
    p2.click("#fxPrev"); p2.wait_for_timeout(300)
    check("vista previa: cuenta los cambios de acordes y no de letra", "1 línea con acordes cambiados" in p2.inner_text("#fxMsg") and "letra" not in p2.inner_text("#fxMsg"), p2.inner_text("#fxMsg"))
    p2.screenshot(path=OUT + "/v21_corregir.png")
    p2.click("#fxOk"); p2.wait_for_timeout(3000)
    check("enviada: la ficha se ve con la corrección y la marca «sin revisar»", "Acordes corregidos por Pepe · sin revisar" in p2.inner_text("#rinfo"), p2.inner_text("#rinfo"))
    c2.close()
    c3 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); p3 = c3.new_page()
    p3.add_locator_handler(p3.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    login(p3, UPW); go(p3, "#/c/adelita", 3000)
    check("un usuario ve la corrección al momento, marcada «sin revisar»", "Acordes corregidos por Pepe" in p3.inner_text("#rinfo") and not p3.is_visible("#fixEdit") and not p3.is_visible("#fixOk"))
    hc = p3.inner_html("#host")
    p3.click("#fixView"); p3.wait_for_timeout(600)
    check("«Ver original» muestra la ficha del cancionero", p3.inner_html("#host") != hc and "Viendo el original" in p3.inner_text("#rinfo"))
    c3.close()
    # administrador: lista en Administración, incorporar
    go(pg, "#/"); more(pg, "admin"); pg.wait_for_timeout(2500)
    fl = pg.inner_text("#admFixList")
    check("Administración: la corrección aparece con quién, cambios y nota", "Adelita" in fl and "Pepe" in fl and "1 línea con acordes cambiados" in fl and "sílaba siguiente" in fl, fl)
    go(pg, "#/c/adelita", 2000)
    check("administrador: «Incorporar» y «Rechazar» en la ficha", pg.is_visible("#fixOk") and pg.is_visible("#fixNo"))
    rv0 = int(re.search(r"(\d+) anclajes", pg.inner_text("#rinfo")).group(1)) if "anclajes" in pg.inner_text("#rinfo") else -1
    pg.click("#fixOk"); pg.wait_for_timeout(1500)
    rv1 = int(re.search(r"(\d+) anclajes", pg.inner_text("#rinfo")).group(1)) if "anclajes" in pg.inner_text("#rinfo") else -1
    check("al incorporar, las líneas no tocadas conservan sus marcas (anclajes por revisar)", rv0 > 0 and rv0 - 3 <= rv1 <= rv0, (rv0, rv1))
    check("incorporada: deja de salir como «sin revisar»", "sin revisar" not in pg.inner_text("#rinfo"))
    rv = pg.evaluate("(()=>{const s=JSON.parse(localStorage.getItem('derechoMurcia.draft')||'null');return !!s})()")
    go(pg, "#/"); more(pg, "admin"); pg.wait_for_timeout(1500)
    check("queda en borrador, pendiente de «Publicar cambios»", "Hay cambios sin publicar" in pg.inner_text("#admBox"))
    check("sin errores de JavaScript", not errs, errs[:4])
    b.close()
srv.shutdown()
ok = sum(1 for _, x in RES if x); print("\n2.1: %d de %d correctas" % (ok, len(RES)))
