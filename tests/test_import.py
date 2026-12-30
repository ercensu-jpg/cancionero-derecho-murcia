#!/usr/bin/env python3
"""Prueba de «Nueva canción»: importar desde PDF, Word, texto e imagen, y gestión de grupos.
   Compara lo importado con la ficha ya revisada de la misma canción (acorde y carácter exactos).
   DM_USER_PW=… DM_ADMIN_PW=… DM_IMP=/tmp/imp python3 tests/test_import.py"""
import os, shutil, tempfile, threading, functools, subprocess, http.server, socketserver, json
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; IMP = os.environ.get("DM_IMP", "/tmp/imp")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def guess_type(self, path): return "text/javascript" if path.endswith(".mjs") else super().guess_type(path)
SITE = tempfile.mkdtemp(prefix="imp_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
import re
_ix = open(os.path.join(SITE, "index.html")).read()   # sin almacenamiento de audios: esta prueba no lo usa
open(os.path.join(SITE, "index.html"), "w").write(re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="">', _ix))
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:%d/" % srv.server_address[1]

COMPARE = """([ref, got]) => {
  const norm = t => t.toLowerCase().normalize('NFD').replace(/[^a-zñ]/g, '');
  const V = t => Render.fromText(t, 'x').rows.filter(r => r.k === 'verse' && r.chords.length);
  const pool = V(got), used = new Set();
  const take = k => { const i = pool.findIndex((r, j) => !used.has(j) && norm(r.text) === k); if (i < 0) return null; used.add(i); return pool[i]; };
  let verses = 0, found = 0, chords = 0, exact = 0, near = 0, bad = [];
  V(ref).forEach(r => { verses++; const o = take(norm(r.text)); chords += r.chords.length; if (!o) return; found++;
    r.chords.forEach(c => { const m = o.chords.filter(x => x.c === c.c); const d = Math.min(...m.map(x => Math.abs(x.i - c.i)), 99);
      if (d === 0) exact++; if (d <= 1) near++; else if (bad.length < 4) bad.push(c.c + '@' + c.i + ' ' + r.text.slice(0, 25)); }); });
  return { verses, found, chords, exact, near, bad };
}"""

def new_song(pg, path, title="", timeout=180000):
    pg.click("#admNew"); pg.wait_for_timeout(200)
    if path: pg.set_input_files("#nsFile", path)
    if title: pg.fill("#nsTitle", title)
    pg.click("#nsOk")
    pg.wait_for_selector("#overlay", state="hidden", timeout=timeout); pg.wait_for_timeout(400)
    return pg.input_value("#admText"), pg.inner_text("#admMsg"), pg.input_value("#admSong")

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1280, "height": 900}); pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("dialog", lambda d: d.accept())
    pg.goto(URL); pg.fill("#pw", APW); pg.click("#unlockBtn"); pg.wait_for_timeout(1500); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(400)
    n0 = len(pg.query_selector_all("#admSong option"))

    def compare(ref_id, got, label, need_exact, need_found=0.9):
        ref = open(os.path.join(IMP, ref_id + ".ref.txt")).read()
        r = pg.evaluate(COMPARE, [ref, got])
        open(os.path.join(OUT, "got_" + "".join(ch for ch in label if ch.isalnum()) + ".txt"), "w").write(got)
        fv = r["found"] / max(1, r["verses"]); ex = r["exact"] / max(1, r["chords"]); nr = r["near"] / max(1, r["chords"])
        check("%s: versos con acordes reconocidos %d/%d" % (label, r["found"], r["verses"]), fv >= need_found)
        check("%s: acordes en su carácter exacto %d/%d (±1: %d)" % (label, r["exact"], r["chords"], r["near"]), ex >= need_exact, r["bad"])
        return r

    # PDF (del cancionero original)
    txt, msg, sid = new_song(pg, IMP + "/agua-del-pozo.pdf", "Agua del pozo (prueba PDF)")
    check("PDF: crea la canción y la abre en el editor", sid.startswith("agua-del-pozo-prueba-pdf") and len(txt) > 200, sid)
    check("PDF: asigna grupo automático", "Grupo automático" in msg, msg[:160])
    compare("agua-del-pozo", txt, "PDF Agua del pozo", 0.95)
    txt, msg, sid = new_song(pg, IMP + "/bolero-a-murcia.pdf", "Bolero (prueba PDF)")
    compare("bolero-a-murcia", txt, "PDF Bolero a Murcia", 0.95)
    pg.screenshot(path=OUT + "/imp_pdf.png", full_page=False)
    # Word con letra de ancho fijo: debe ser exacto
    txt, msg, sid = new_song(pg, IMP + "/agua_mono.docx")
    check("Word: título tomado del documento", "Agua del pozo" in pg.input_value("#admTitle"), pg.input_value("#admTitle"))
    compare("agua-del-pozo", txt, "Word (Courier)", 0.99)
    check("Word (Courier): sin aviso de posiciones aproximadas", "aproximada" not in msg, msg[:200])
    # Word con letra proporcional: avisa
    txt, msg, sid = new_song(pg, IMP + "/agua_prop.docx", "Agua (Calibri)")
    check("Word (Calibri): avisa de que la posición es aproximada", "aproximada" in msg, msg[:200])
    # Texto
    txt, msg, sid = new_song(pg, IMP + "/agua.txt", "Agua (texto)")
    compare("agua-del-pozo", txt, "Texto", 0.99)
    # Imagen (OCR)
    txt, msg, sid = new_song(pg, IMP + "/adelita_foto.png", "Adelita (foto)", timeout=300000)
    check("Foto: avisa de revisar", "imagen" in msg, msg[:200])
    r = compare("adelita", txt, "Foto Adelita (OCR, orientativo)", 0.0, 0.5)
    pg.screenshot(path=OUT + "/imp_foto.png", full_page=False)
    # en blanco
    txt, msg, sid = new_song(pg, None, "Canción en blanco")
    check("En blanco: se crea sin ficha", sid.startswith("cancion-en-blanco") and txt == "")
    check("Las canciones nuevas aparecen en el selector", len(pg.query_selector_all("#admSong option")) == n0 + 7, len(pg.query_selector_all("#admSong option")))

    # Editar y guardar una importada (vista previa + guardar)
    pg.select_option("#admSong", "agua-del-pozo-prueba-pdf"); pg.wait_for_timeout(200)
    pg.click("#admPrev"); pg.wait_for_timeout(500)
    check("Vista previa de la importada", pg.locator("#admPreview .c").count() > 10)
    pg.click("#admSave"); pg.wait_for_timeout(600)
    check("Guardar en borrador recalcula el grupo", "Grupo automático" in pg.inner_text("#admStatus"), pg.inner_text("#admStatus")[:200])

    # Grupos
    pg.click("#admGAdd"); pg.wait_for_timeout(300)
    check("Añadir grupo", len(pg.query_selector_all("[data-gname]")) == 5)
    pg.fill('[data-gname="4"]', "Repertorio de fiestas"); pg.click("#admGName"); pg.wait_for_timeout(300)
    check("Renombrar grupo", pg.input_value('[data-gname="4"]') == "Repertorio de fiestas")
    pg.select_option("#admSong", "cancion-en-blanco"); pg.wait_for_timeout(200)
    pg.select_option("#admGroup", "5"); pg.fill("#admPos", "1"); pg.click("#admMeta"); pg.wait_for_timeout(300)
    check("Mover canción a otro grupo", "Repertorio de fiestas" in pg.inner_text("#admMetaMsg"), pg.inner_text("#admMetaMsg"))
    pg.click('[data-gup="4"]'); pg.wait_for_timeout(300)
    check("Subir grupo (orden)", pg.input_value('[data-gname="3"]') == "Repertorio de fiestas")
    pg.select_option("#admSong", "cancion-en-blanco"); pg.wait_for_timeout(200)
    check("La canción sigue en su grupo tras reordenar", pg.input_value("#admGroup") == "4")
    pg.select_option("#admSong", "adelita"); pg.wait_for_timeout(200)
    pg.fill("#admPos", "1"); pg.click("#admMeta"); pg.wait_for_timeout(300)
    check("Cambiar posición dentro del grupo", pg.input_value("#admPos") == "1")
    pg.click("#admRetire"); pg.wait_for_timeout(300)
    check("Retirar canción", "retirada" in pg.inner_text("#admCatMsg") and pg.locator('[data-unretire="adelita"]').count() == 1)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300); pg.click('#tabs [data-tab="az"]'); pg.wait_for_timeout(300)
    check("La retirada no sale en el índice", pg.locator('#panel .song[data-id="adelita"]').count() == 0 and pg.locator('#panel .song[data-id="guantanamera"]').count() == 1)
    pg.click('#tabs [data-tab="groups"]'); pg.wait_for_timeout(300)
    check("El índice por grupos muestra el grupo nuevo", "Repertorio de fiestas" in pg.inner_text("#panel"))
    pg.screenshot(path=OUT + "/imp_grupos.png", full_page=True)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300)
    pg.click('[data-unretire="adelita"]'); pg.wait_for_timeout(300)
    check("Recuperar canción", pg.locator('[data-unretire="adelita"]').count() == 0)
    pg.screenshot(path=OUT + "/imp_admin.png", full_page=False)
    # recarga: el borrador conserva todo
    pg.reload(); pg.wait_for_timeout(2500); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(400)
    check("El borrador conserva grupos y canciones nuevas", len(pg.query_selector_all("[data-gname]")) == 5 and len(pg.query_selector_all("#admSong option")) == n0 + 7)
    check("Sin errores en la consola", not errs, errs[:4])
    b.close()
ok = sum(1 for r in RES if r[1]); print("\n%d/%d correctas" % (ok, len(RES)))
raise SystemExit(0 if ok == len(RES) else 1)
