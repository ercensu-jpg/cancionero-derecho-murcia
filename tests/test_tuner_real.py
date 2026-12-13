#!/usr/bin/env python3
"""Afinador con grabaciones reales (no van al repositorio: private/grabaciones/).
   guitarra_2026-12-13.m4a: guitarra afinada, 6 cuerdas pulsadas varias veces, con voz entre medias y ajustes de clavija en la 5ª.
   Referencia por cuerda medida aparte (YIN fuera de línea): Mi4 +3, Si3 +1, Sol3 −2, Re3 +2, La2 +1, Mi2 +3 cents.
   Se reproduce como micrófono simulado, en modo automático, y se registra lo que muestra el afinador cada 0,1 s."""
import os, re, json, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "private", "grabaciones", "guitarra_2026-12-13.m4a")
GAIN = float(os.environ.get("DM_GAIN", "1"))   # p. ej. 0.05 simula un micrófono muy flojo (Chrome en algunos Android)
PW = os.environ["DM_ADMIN_PW"]
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""))
if not os.path.exists(SRC): print("Sin grabación (private/grabaciones): se omite."); raise SystemExit(0)
WAV = tempfile.mktemp(suffix=".wav"); subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", SRC, "-ac", "1", "-ar", "48000", "-af", "volume=%s" % GAIN, WAV], check=True)
print("Ganancia de la grabación:", GAIN)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
SITE = tempfile.mkdtemp(prefix="treal_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
open(os.path.join(SITE, "index.html"), "w").write(re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="">', ix))
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Q, directory=SITE)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:%d/" % srv.server_address[1]
SEGS = [(27.2, 35.4, "Mi4"), (37.3, 38.9, "Mi4"), (40.2, 41.9, "Mi4"), (57.6, 59.0, "Si3"), (61.3, 63.1, "Si3"), (64.4, 66.0, "Si3"), (67.8, 69.4, "Si3"), (71.5, 73.2, "Si3"),
        (77.0, 79.2, "Sol3"), (80.5, 82.5, "Sol3"), (83.7, 85.6, "Sol3"), (86.5, 88.5, "Sol3"), (90.0, 91.8, "Sol3"), (95.0, 104.0, "Re3"), (168.8, 172.0, "La2"), (174.5, 211.7, "Mi2")]
TUNE = [(106.5, 147.1, "La2"), (158.8, 162.1, "La2")]   # con ajustes de clavija: solo se exige la nota
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-audio-capture=" + WAV])
    c = b.new_context(viewport={"width": 390, "height": 844}, permissions=["microphone"]); pg = c.new_page()
    pg.goto(URL); pg.wait_for_timeout(3000); pg.fill("#pw", PW); pg.click("#unlockBtn"); pg.wait_for_timeout(2500)
    pg.click("#tuChips button[data-k='guitarra']"); pg.wait_for_timeout(200); pg.click("#tuStart")
    L = pg.evaluate("""(async()=>{const L=[];const t0=performance.now();while(performance.now()-t0<212000){const s=Tuner._state().last;
      L.push([(performance.now()-t0)/1000,s?s.note:null,s?s.cents:null,s?s.state:null,s?s.held:null]);await new Promise(r=>setTimeout(r,100));}return L;})()""")
    b.close()
# desfase entre el inicio de la escucha y el del audio: el que mejor encaja la primera nota
best = max([x / 10 for x in range(0, 16)], key=lambda off: sum(1 for r in L if 27.5 <= r[0] - off <= 35 and r[1] == "Mi4"))
def inside(x, segs, pre=0.0, post=0.0): return any(a - pre <= x <= b + post for a, b, *_ in segs)
wrong = shown = n = 0; states = {}
for a, bb, nm in SEGS + TUNE:
    for r in L:
        x = r[0] - best
        if a <= x <= bb:
            n += 1
            if r[1]: shown += 1; wrong += r[1] != nm
            if r[1] == nm and (a, bb, nm) in SEGS: states[r[3]] = states.get(r[3], 0) + 1
voice = [r for r in L if r[1] and not r[4] and not inside(r[0] - best, SEGS + TUNE, 0.3, 2.6)]
check("reconoce la cuerda correcta (≥ 99,5 % de las lecturas; con el ordenador muy cargado puede colarse alguna suelta)", wrong <= shown * 0.005, (wrong, shown))
check("muestra lectura casi todo el tiempo que suena (≥ 92 %, incluye los finales de cada nota)", shown / n >= 0.92, round(shown / n, 3))
amber = states.get("near", 0) + states.get("far", 0); tot = sum(states.values())
check("cuerdas afinadas: casi nunca pide aflojar o apretar (≤ 3 %)", amber / tot <= 0.03, states)
check("al hablar entre pulsaciones apenas aparecen lecturas (≤ 15)", len(voice) <= 15, len(voice))
cents = {}
for a, bb, nm in SEGS:
    cs = sorted(r[2] for r in L if a + 1 <= r[0] - best <= bb and r[1] == nm and not r[4])
    if cs: cents.setdefault(nm, []).append(cs[len(cs) // 2])
REF = {"Mi4": 3, "Si3": 1, "Sol3": -2, "Re3": 2, "La2": 1, "Mi2": 3}
dev = {k: round(max(abs(v - REF[k]) for v in vs), 1) for k, vs in cents.items()}
check("cents de cada cuerda a ±3 de la referencia", all(d <= 3 for d in dev.values()), dev)
fails = [x for x, ok in RES if not ok]
print("\n%d/%d comprobaciones correctas" % (len(RES) - len(fails), len(RES)))
