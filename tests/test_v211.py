import os, re, shutil, tempfile, threading, functools, subprocess, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT="/home/claude/cancionero-derecho-murcia"; APW=os.environ["DM_ADMIN_PW"]; API="http://127.0.0.1:8787"; F=os.environ["DM_FILES"]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
S=tempfile.mkdtemp(); shutil.copytree(ROOT,S,dirs_exist_ok=True,ignore=shutil.ignore_patterns(".git","tests","node_modules","worker"))
for f in os.listdir(S+"/private/songs"):
    if f[:-5] not in ("guantanamera","adelita","clavelitos"): os.remove(S+"/private/songs/"+f)
subprocess.run(["node","tools/vault.mjs","create"],cwd=S,check=True,capture_output=True,env=dict(os.environ))
ix=open(S+"/index.html").read(); ix=re.sub(r'<meta name="dm-api" content="[^"]*">','<meta name="dm-api" content="%s">'%API,ix); ix=re.sub(r"https://api\.github\.com[^;]*;","https://api.github.com %s;"%API,ix,count=1); open(S+"/index.html","w").write(ix)
socketserver.TCPServer.allow_reuse_address=True
srv=socketserver.ThreadingTCPServer(("127.0.0.1",8765),functools.partial(Q,directory=S)); threading.Thread(target=srv.serve_forever,daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"]); c=b.new_context(viewport={"width":1280,"height":800}); pg=c.new_page()
    pg.on("console", lambda m: print("CONSOLA", m.type, m.text[:120]) if m.type in ("error","warning") else None)
    pg.goto("http://127.0.0.1:8765/"); pg.wait_for_timeout(2600); pg.fill("#pw",APW); pg.click("#unlockBtn"); pg.wait_for_timeout(3500)
    pg.evaluate("location.hash='#/c/adelita'"); pg.wait_for_timeout(2500); pg.click(".studybig"); pg.wait_for_timeout(800)
    if pg.is_hidden("#stMenu"): pg.click("#stMenuBtn"); pg.wait_for_timeout(150)
    pg.click("#stUpload"); pg.wait_for_timeout(300)
    pg.set_input_files("#upFile",[F+"/prueba_ensayo.mp3"]); pg.wait_for_timeout(300); pg.click("#upOk"); pg.wait_for_selector("#overlay",state="hidden",timeout=60000); pg.wait_for_timeout(2500)
    st=lambda: pg.evaluate("(()=>{const a=document.getElementById('plEl');return [a.paused, Math.round(a.currentTime*10)/10, a.duration, document.getElementById('plPlay').textContent, document.querySelectorAll('audio').length, Metro._state? JSON.stringify(Metro._state()).slice(0,80):'']})()")
    print("cargado", st())
    RES=[]
    def check(n, ok, d=""): RES.append(ok); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d != "" else ""), flush=True)
    pg.click("#plPlay"); pg.wait_for_timeout(2500); a=st()
    check("▶ reproduce y el botón pasa a ❚❚", a[0] is False and a[3] == "❚❚", a)
    pg.click("#plPlay"); pg.wait_for_timeout(1500); a=st(); pg.wait_for_timeout(1500); b2=st()
    check("❚❚ para (normal)", a[0] and a[1] == b2[1] and b2[3] == "▶", (a, b2))
    pg.click("#plPlay"); pg.wait_for_timeout(2000)
    # Simula el fallo de Safari: el navegador dice «en pausa» aunque siga sonando
    pg.evaluate("Object.defineProperty(document.getElementById('plEl'),'paused',{get:()=>true,configurable:true})"); pg.wait_for_timeout(600)
    a=st(); check("con el fallo de Safari, el botón sigue mostrando ❚❚ mientras suena", a[3] == "❚❚", a)
    t0=pg.evaluate("document.getElementById('plEl').currentTime"); pg.click("#plPlay"); pg.wait_for_timeout(1500)
    t1=pg.evaluate("document.getElementById('plEl').currentTime"); pg.wait_for_timeout(1500); t2=pg.evaluate("document.getElementById('plEl').currentTime")
    check("…y la pausa para de verdad", abs(t2 - t1) < 0.05 and pg.inner_text("#plPlay").strip() == "▶", (t0, t1, t2))
    pg.evaluate("delete document.getElementById('plEl').paused")
    pg.click("#plPlay"); pg.wait_for_timeout(1500); a=st(); check("y vuelve a reproducir", a[0] is False and a[3] == "❚❚", a)
    pg.keyboard.press("k"); pg.wait_for_timeout(800); a=st(); check("tecla «k» pausa", a[0] is True, a)
    print("\n2.1.1: %d de %d correctas" % (sum(RES), len(RES)))
    b.close()
srv.shutdown()
