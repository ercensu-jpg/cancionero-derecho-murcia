#!/usr/bin/env python3
"""Afinador: con un micrófono simulado que «toca» cuerdas pulsadas (WAV), comprueba nota y cents.
   DM_ADMIN_PW=… python3 tests/test_tuner.py  (genera los tonos en /tmp/tones si no existen)"""
import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver, math
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PW = os.environ["DM_ADMIN_PW"]; T = "/tmp/tones"; SR = 48000
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
SITE = tempfile.mkdtemp(prefix="tu_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
open(os.path.join(SITE, "index.html"), "w").write(re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="">', ix))
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:%d/" % srv.server_address[1]
import numpy as np, wave
def eff(name, f):   # frecuencia real del tono de prueba, medida con una FFT muy fina (la síntesis no es exacta)
    w = wave.open("%s/%s.wav" % (T, name)); x = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float); sr = w.getframerate()
    seg = x[2000:2000 + sr // 2]; N = 1 << 22; S = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), N)); fr = np.fft.rfftfreq(N, 1 / sr)
    lo, hi = np.searchsorted(fr, f * 0.9), np.searchsorted(fr, f * 1.1); return fr[lo + np.argmax(S[lo:hi])]
cents = lambda f, ref: 1200 * math.log2(f / ref)

# (archivo, instrumento, modo, cuerda, nota esperada, frecuencia nominal del tono, desvío pedido, frecuencia objetivo)
CASES = [
    ("bandurria_la_afinado", "bandurria", "auto", 0, "La4", 440.0, 0, 440.0),
    ("bandurria_mi_alto20", "bandurria", "auto", 0, "Mi4", 329.63, 20, 329.63),
    ("laud_solsos_bajo10", "laud", "manual", 5, "Sol#1", 51.91, -10, 51.91),
    ("contrabajo_mi", "contrabajo", "auto", 0, "Mi1", 41.20, 0, 41.20),
    ("guitarra_si_bajo30", "guitarra", "auto", 0, "Si3", 246.94, -30, 246.94),
]
with sync_playwright() as p:
    for name, inst, mode, s, note, fnom, dev, ftarget in CASES:
        b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-audio-capture=%s/%s.wav" % (T, name)])
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.grant_permissions(["microphone"]); pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL); pg.fill("#pw", PW); pg.click("#unlockBtn"); pg.wait_for_timeout(1500)
        pg.click("#tunerTab"); pg.wait_for_timeout(300)
        pg.select_option("#tuInst", inst); pg.wait_for_timeout(100)
        if mode == "manual": pg.locator("#tuStrings button").nth(s).click()
        else: pg.click("#tuAuto")
        vals = []
        for _ in range(16):
            pg.wait_for_timeout(250); l = pg.evaluate("Tuner._state().last");
            if l: vals.append(l)
        st = pg.evaluate("Tuner._state()")
        exp = cents(eff(name, fnom * 2 ** (dev / 1200)), ftarget)
        good = [v for v in vals if v["note"] == note]
        med = sorted(v["cents"] for v in good)[len(good) // 2] if good else None
        check("%s: escucha el micrófono" % name, st["listening"])
        check("%s: reconoce %s" % (name, note), len(good) >= len(vals) * 0.7 and good, [v["note"] for v in vals][-4:])
        check("%s: cents %s (esperado %+.1f)" % (name, "%+.1f" % med if med is not None else "—", exp), med is not None and abs(med - exp) < 3)
        if name == "bandurria_mi_alto20": pg.screenshot(path=OUT + "/afinador.png")
        if name == "bandurria_la_afinado":
            pg.click("#tuRefUp"); pg.wait_for_timeout(100)
            check("referencia ajustable (441 Hz)", pg.inner_text("#tuRef") == "441 Hz")
            pg.click("#tuRefDown")
            pg.click("#tuTone"); pg.wait_for_timeout(200)
            check("«Oír la nota» suena", pg.get_attribute("#tuTone", "aria-pressed") == "true")
            check("bandurria: 6 órdenes La Mi Si Fa# Do# Sol#", [t.split("\n")[1] for t in pg.locator("#tuStrings button").all_inner_texts()] == ["La", "Mi", "Si", "Fa#", "Do#", "Sol#"],
                  pg.locator("#tuStrings button").all_inner_texts())
            pg.click("#tuClose"); pg.wait_for_timeout(200)
            check("al cerrar deja de escuchar", not pg.evaluate("Tuner._state().listening") and pg.is_hidden("#tuner"))
        check("%s: sin errores" % name, not errs, errs[:2])
        b.close()
ok = sum(1 for r in RES if r[1]); print("\n%d/%d correctas" % (ok, len(RES)))
raise SystemExit(0 if ok == len(RES) else 1)
