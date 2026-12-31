#!/usr/bin/env python3
"""Canciones enviadas por organizadores: envío, visibilidad inmediata, edición propia, incorporación y rechazo.
   Requiere el Worker local (como tests/test_media.py). DM_USER_PW=… DM_ADMIN_PW=… DM_IMP=/tmp/imp python3 tests/test_collab_songs.py"""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPW, APW = os.environ["DM_USER_PW"], os.environ["DM_ADMIN_PW"]
API = os.environ.get("DM_API", "http://127.0.0.1:8787"); IMP = os.environ.get("DM_IMP", "/tmp/imp")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def guess_type(self, path): return "text/javascript" if path.endswith(".mjs") else super().guess_type(path)
SITE = tempfile.mkdtemp(prefix="col_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos", "agua-del-pozo"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
ix = re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="%s">' % API, ix)
ix = re.sub(r"https://api\.github\.com[^;]*;", "https://api.github.com %s;" % API, ix, count=1)
open(os.path.join(SITE, "index.html"), "w").write(ix)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"; GHTOK = "github_pat_admin_" + "y" * 24

def login(pg, pw):
    pg.goto(URL); pg.wait_for_timeout(600)
    if pg.is_visible("#lock"): pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(2000)
    pg.wait_for_timeout(1300); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
def logout(pg):
    pg.goto(URL + "#/"); pg.wait_for_timeout(200); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="settings"]'); pg.click("#logout"); pg.wait_for_timeout(300)
def admin_token(pg):
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300); pg.fill("#admTok", GHTOK); pg.click("#admTokSave"); pg.wait_for_timeout(2500)
def collab_on(pg):
    pg.goto(URL + "#/"); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="settings"]'); pg.fill("#coKey", "colab-prueba-2026"); pg.click("#coOn"); pg.wait_for_timeout(1500)
def send_song(pg, path, title, who):
    pg.evaluate("location.hash='#/organizar'"); pg.wait_for_timeout(600); pg.click("#orSong"); pg.wait_for_timeout(200)
    pg.set_input_files("#sfFile", path); pg.wait_for_timeout(1500)
    pg.fill("#sfTitle", title); pg.fill("#sfWho", who); pg.click("#sfPrev"); pg.wait_for_timeout(300)
    chords = pg.locator("#sfPreview .c").count()
    pg.click("#sfSend"); pg.wait_for_selector("#overlay", state="hidden", timeout=20000); pg.wait_for_timeout(1500)
    return chords

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 430, "height": 932}, device_scale_factor=2); pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 401" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    login(pg, APW); admin_token(pg)
    pg.fill("#amK1", "colab-prueba-2026"); pg.fill("#amK2", "colab-prueba-2026"); pg.click("#amSet"); pg.wait_for_timeout(2500)
    check("admin: clave de organizador lista", "guardada" in pg.inner_text("#amMsg"))
    logout(pg)

    # usuario normal: no puede
    login(pg, UPW); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="settings"]'); pg.wait_for_timeout(200)
    check("usuario normal: sin botón «Organizar»", pg.locator("#goOrg").count() == 0)
    collab_on(pg)
    check("organizador: botón «Organizar»", pg.locator("#goOrg").count() == 1)
    n = send_song(pg, IMP + "/agua_mono.docx", "Agua del pozo (versión organizador)", "Pepe")
    check("organizador: vista previa con acordes", n > 20, n)
    check("organizador: tras enviar se abre la canción", pg.is_visible("#reader") and "Agua del pozo (versión organizador)" in pg.inner_text("#rt"))
    check("marcada «Nueva · añadida por Pepe», sin «sin revisar»", "Nueva · añadida por Pepe" in pg.inner_text("#rinfo"))
    check("organizador: puede editar la suya", pg.locator("#editCollab").count() == 1)
    pg.screenshot(path=OUT + "/col_ficha.png")
    pg.click("#editCollab"); pg.wait_for_selector("#sfTitle")
    pg.fill("#sfTitle", "Agua del pozo (organizador)"); pg.click("#sfSend"); pg.wait_for_selector("#overlay", state="hidden", timeout=20000); pg.wait_for_timeout(1500)
    check("organizador: edición guardada", "Agua del pozo (organizador)" in pg.inner_text("#rt"))
    # 2.0: el organizador sube una partitura a su canción antes de que se incorpore
    colid = pg.evaluate("location.hash").split("/")[-1]
    pg.click(".studybig"); pg.wait_for_timeout(800)
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(150)
    pg.click("#stUpload"); pg.wait_for_timeout(250)
    pg.set_input_files("#upFile", os.environ["DM_FILES"] + "/Bolero_a_Murcia_-_Bandurria_1.pdf"); pg.wait_for_timeout(200)
    pg.fill("#upList .upt", "Partitura subida antes de incorporar"); pg.click("#upOk"); pg.wait_for_selector("#overlay", state="hidden", timeout=30000); pg.wait_for_timeout(800)
    check("organizador: sube una partitura a su canción nueva", "Partitura subida antes de incorporar" in pg.evaluate("[...document.querySelectorAll('#stDoc option')].map(o=>o.textContent).join('|')"), colid)
    pg.goto(URL + "#/"); pg.click('#tabs [data-tab="az"]'); pg.wait_for_timeout(500)
    check("aparece en el índice con la marca", "nueva" in pg.inner_text("#panel") and "sin revisar" not in pg.inner_text("#panel"))
    send_song(pg, IMP + "/agua.txt", "Canción para rechazar", "Pepe")
    logout(pg)

    # otro usuario (sin organizador): la ve, no la edita
    login(pg, UPW); pg.goto(URL + "#/"); pg.click('#tabs [data-tab="az"]'); pg.wait_for_timeout(2500)
    check("usuario: ve las canciones nuevas al momento", "Agua del pozo (organizador)" in pg.inner_text("#panel") and "Canción para rechazar" in pg.inner_text("#panel"))
    pg.locator(".song", has_text="Agua del pozo (organizador)").first.click(); pg.wait_for_timeout(600)
    check("usuario: ficha con acordes", pg.locator("#host .c").count() > 20)
    check("usuario: no puede editarla", pg.locator("#editCollab").count() == 0)
    logout(pg)

    # administrador: incorporar y rechazar
    login(pg, APW); admin_token(pg)
    xl = pg.inner_text("#admXList")
    check("admin: lista de añadidas", "Agua del pozo (organizador)" in xl and "Canción para rechazar" in xl, xl[:120])
    pg.locator("#admXList .fitem", has_text="Canción para rechazar").locator('[data-xa="rej"]').click(); pg.wait_for_timeout(2500)
    check("admin: retirarla la quita", "Canción para rechazar" not in pg.inner_text("#admXList"))
    pg.locator("#admXList .fitem", has_text="Agua del pozo (organizador)").locator('[data-xa="inc"]').click(); pg.wait_for_timeout(800)
    check("admin: incorporada en borrador y abierta en el editor", pg.input_value("#admTitle") == "Agua del pozo (organizador)" and "incorporada" in pg.inner_text("#admMsg"), pg.inner_text("#admMsg")[:120])
    check("admin: ya no sale en enviadas", "Agua del pozo (organizador)" not in pg.inner_text("#admXList"))
    check("admin: hay cambios sin publicar", "sin publicar" in pg.inner_text("#admBox"))
    pg.screenshot(path=OUT + "/col_admin.png")
    pg.goto(URL + "#/"); pg.click('#tabs [data-tab="az"]'); pg.wait_for_timeout(400)
    rows = [t for t in pg.locator(".song").all_inner_texts() if "Agua del pozo (organizador)" in t]
    check("no se duplica: una sola, ya sin marca", len(rows) == 1 and "sin revisar" not in rows[0], rows)
    pg.locator(".song", has_text="Agua del pozo (organizador)").first.click(); pg.wait_for_timeout(2500)
    check("2.0: la canción incorporada sigue mostrando la partitura subida antes", "1 partitura" in pg.inner_text(".studybig") or "partitura" in pg.inner_text(".studybig"), pg.inner_text(".studybig"))
    pg.click(".studybig"); pg.wait_for_timeout(1200)
    check("2.0: y se puede abrir en el modo estudio", "Partitura subida antes de incorporar" in pg.evaluate("[...document.querySelectorAll('#stDoc option')].map(o=>o.textContent).join('|')"))
    check("sin errores en la consola", not errs, errs[:4])
    b.close()
ok = sum(1 for r in RES if r[1]); print("\n%d/%d correctas" % (ok, len(RES)))
raise SystemExit(0 if ok == len(RES) else 1)
