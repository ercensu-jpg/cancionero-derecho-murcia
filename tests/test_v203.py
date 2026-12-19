#!/usr/bin/env python3
"""Versión 2.0.3: acordes en notación inglesa en «Nueva canción». Usa dos PDF reales de la tuna (en DM_FILES, fuera de GitHub)."""
import os, functools, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); F = os.environ["DM_FILES"]
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""), flush=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8799), functools.partial(Q, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.goto("http://127.0.0.1:8799/"); pg.wait_for_timeout(2000)
    conv = pg.evaluate("['G','Am','D7','F#m','Bb','A5dis','Am5-','G#','D/A','G/C/D','Am/C/D','Lam','Sol','DE','AH','BIS','FINAL','A','E'].map(SongImport._toES)")
    check("conversión: G Am D7 F#m Bb A5dis Am5- G# D/A G/C/D", conv[:10] == ["Sol", "Lam", "Re7", "Fa#m", "Sib", "La5dis", "Lam5-", "Sol#", "Re/La", "Sol/Do/Re"], conv)
    check("no toca acordes ya en español ni palabras (DE, AH, BIS, FINAL)", conv[11:17] == ["Lam", "Sol", "DE", "AH", "BIS", "FINAL"], conv)
    k = pg.evaluate("['G    Am   D','Y A PESAR DE LOS PESARES','AY AY AY AY FINAL','E A','Dicen que las flores'].map(SongImport._kind)")
    check("líneas: acordes ingleses sí; letra en mayúsculas no", k == ["acordes", "letra", "letra", "acordes", "letra"], k)
    pg.evaluate("document.body.insertAdjacentHTML('beforeend','<input type=file id=tf>')")
    def imp(name):
        pg.set_input_files("#tf", F + "/" + name)
        return pg.evaluate("SongImport.fromFile(document.getElementById('tf').files[0]).then(r=>{const p=Render.fromText(r.text,'x'); return {text:r.text, warns:r.warns, rows:p.rows}})")
    r = imp("Esta vida V1 Letra y acordes.pdf")
    rows = r["rows"]; ch = sum(len(x.get("chords", [])) for x in rows)
    check("Esta vida: 119 acordes colocados", ch == 119, ch)
    v = [x for x in rows if x.get("text", "").startswith("94 ME GUSTA ESCUCHAR")][0]
    pos = [(c["c"], v["text"][c["i"]:c["i"] + 6]) for c in v["chords"]]
    T = v["text"]; at = lambda w: T.index(w)
    exp = [("Sol", at("GUSTA"), at("GUSTA") + 5), ("Lam", at("VOZ"), at("VOZ") + 3), ("Re", at("GUITARRA") + 4, at("GUITARRA") + 11), ("Sol", at("POR AQUEL"), at("POR AQUEL") + 9), ("Do", at("QUE SE"), at("QUE SE") + 6)]
    okp = [c["c"] for c in v["chords"]] == ["Sol", "Lam", "Re", "Sol", "Do", "Re"] and all(lo <= v["chords"][n]["i"] < hi for n, (_, lo, hi) in enumerate(exp))
    check("Esta vida, compás 94: Sol sobre GUSTA, Lam sobre VOZ, Re al final de GUITARRA, Sol sobre POR AQUEL, Do sobre QUE SE (como en el PDF)", okp, pos)
    check("el número de compás se conserva al principio del verso", v["text"].startswith("94 "))
    check("aviso de notación inglesa", any("notación inglesa" in w for w in r["warns"]), r["warns"])
    r2 = imp("Letra y acordes de Mi Bendicion.pdf")
    ch2 = sum(len(x.get("chords", [])) for x in r2["rows"])
    check("Mi bendición: acordes reconocidos (La5dis, Lam5-, Sol#…)", ch2 > 80 and "La5dis" in r2["text"] and "Lam5-" in r2["text"] and "Sol#" in r2["text"], ch2)
    v2 = [x for x in r2["rows"] if x.get("text", "").startswith("Y la luna no se")][0]
    check("Mi bendición: «Lam5-» sobre «no se convenció»", any(c["c"] == "Lam5-" and 10 <= c["i"] <= 24 for c in v2["chords"]), [(c["c"], c["i"]) for c in v2["chords"]])
    b.close()
srv.shutdown()
ok = sum(1 for _, x in RES if x); print("\n2.0.3: %d de %d correctas" % (ok, len(RES)))
