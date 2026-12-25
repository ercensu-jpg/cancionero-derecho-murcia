#!/usr/bin/env python3
"""2.1.4 · Metrónomo en ordenador/Android (Web Audio): tras una pausa del sistema no se sueltan de golpe los golpes atrasados."""
import os, functools, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8801), functools.partial(Q, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
RES = []
def check(n, ok, d=""): RES.append(ok); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""), flush=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"]); pg = b.new_page(); pg.goto("http://127.0.0.1:8801/"); pg.wait_for_timeout(1500)
    pg.evaluate("Metro.song('x', 120)")
    pg.evaluate("if(!document.getElementById('mtPlay').onclick) Metro.init(); Metro.open(); Metro.stop(); document.getElementById('mtPlay').click()"); pg.wait_for_timeout(800)
    st = pg.evaluate("Metro._state()"); check("ordenador/Android: modo Web Audio (no pista)", st["via"] == "directo" and st["on"], st)
    pg.evaluate("""(()=>{const c=Metro._ctx(); window.__n=0; const o=c.createOscillator.bind(c); c.createOscillator=function(){window.__n++; return o();};})()""")
    pg.wait_for_timeout(2000); n1 = pg.evaluate("__n")
    check("suena: unos 4 golpes en 2 s a 120", 3 <= n1 <= 5, n1)
    pg.evaluate("Metro._ctx().suspend()"); pg.wait_for_timeout(300)
    pg.evaluate("window.__n=0"); pg.wait_for_timeout(3000)
    pg.evaluate("Metro._ctx().resume()"); pg.wait_for_timeout(400); burst = pg.evaluate("__n")
    check("al reanudarse no hay ráfaga de golpes (el «trémolo»)", burst <= 2, burst)
    pg.wait_for_timeout(2000); n2 = pg.evaluate("__n") - burst
    check("y sigue al tempo (≈4 golpes en 2 s)", 3 <= n2 <= 5, n2)
    b.close()
srv.shutdown()
print("\nresync: %d de %d correctas" % (sum(RES), len(RES)))
