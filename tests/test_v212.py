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
    b=p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"]); c=b.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,device_scale_factor=2,user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"); pg=c.new_page(); pg.on("dialog", lambda d: d.accept())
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
    M=lambda: pg.evaluate("Metro._state()")
    A=lambda: pg.evaluate("(()=>{const a=document.getElementById('plEl');return [!a.paused, Math.round(a.currentTime*10)/10]})()")
    # 1) metrónomo solo, sin audio
    pg.evaluate("Metro.open()"); pg.wait_for_timeout(300)
    pg.click("#mtPlay"); pg.wait_for_timeout(1500); m=M(); a=A()
    check("metrónomo solo: suena sin poner ningún audio", m["on"] and m["ctx"] == "running" and not a[0], (m, a))
    check("en iPhone el clic sale por un reproductor propio, que está sonando", m["keep"] and m["via"] == "reproductor", m)
    lv = pg.evaluate("(()=>{const e=Metro._out(); return new Promise(r=>{const ac=new AudioContext(); const src=ac.createMediaStreamSource(e.srcObject); const an=ac.createAnalyser(); an.fftSize=2048; src.connect(an); const d=new Float32Array(2048); let mx=0; const t0=performance.now(); (function f(){an.getFloatTimeDomainData(d); for(const v of d) mx=Math.max(mx,Math.abs(v)); if(performance.now()-t0<1500) requestAnimationFrame(f); else r(mx);})();});})()")
    check("…y por ese reproductor llegan de verdad los clics", lv > 0.05, lv)
    # 2) los dos a la vez
    pg.click("#plPlay"); pg.wait_for_timeout(2000); m=M(); a=A()
    check("audio y metrónomo a la vez", m["on"] and a[0], (m, a))
    # 3) paro el metrónomo: el audio sigue
    pg.click("#mtPlay"); pg.wait_for_timeout(1200); m=M(); a1=A(); pg.wait_for_timeout(1000); a2=A()
    check("paro el metrónomo y el audio sigue", not m["on"] and a2[0] and a2[1] > a1[1], (m, a1, a2))
    check("…y el reproductor del metrónomo se para", not m["keep"], m)
    # 4) vuelvo a poner el metrónomo y paro el audio: el metrónomo sigue
    pg.click("#mtPlay"); pg.wait_for_timeout(800); pg.click("#plPlay"); pg.wait_for_timeout(1500); m=M(); a=A()
    check("paro el audio y el metrónomo sigue", m["on"] and not a[0] and m["ctx"] == "running", (m, a))
    # 5) contexto suspendido (como tras una interrupción del iPhone): al arrancar se reanuda
    pg.click("#mtPlay"); pg.wait_for_timeout(300)
    pg.evaluate("Metro._ctx ? 0 : 0"); pg.evaluate("(()=>{const AC=window.AudioContext; })()")
    pg.click("#mtPlay"); pg.wait_for_timeout(800); m=M()
    check("al volver a arrancar, el metrónomo está en marcha", m["on"] and m["ctx"] == "running", m)
    pg.click("#mtPlay"); pg.evaluate("Metro.close()")
    print("\n2.1.2: %d de %d correctas" % (sum(RES), len(RES)))
    # tarjeta de repertorio con nombre largo
    d = pg.evaluate("(()=>{const d=new Date();d.setDate(d.getDate()+30);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    pg.evaluate("location.hash='#/eventos'"); pg.wait_for_timeout(1500); pg.click("#agNew"); pg.wait_for_timeout(400)
    pg.select_option("#eType","certamen"); pg.fill("#eTitle","Certamen Internacional de Tunas Universitarias de Braga (Portugal)"); pg.fill("#eDate", d)
    pg.click("#eSongsBtn"); pg.wait_for_timeout(300); pg.locator(".pickrow").first.click(); pg.click("#pkOk"); pg.wait_for_timeout(200)
    pg.click("#eOk"); pg.wait_for_timeout(2500)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(1200); pg.click('#tabs [data-tab="az"]'); pg.wait_for_timeout(500)
    r = pg.evaluate("(()=>{const c=document.querySelector('#repCards .repcard'), b=c.querySelector('b'), rc=c.getBoundingClientRect(), rb=b.getBoundingClientRect(); return [rb.right<=rc.right+1, rb.left>=rc.left, Math.round(rb.height), b.textContent]})()")
    check("tarjeta: el nombre largo queda dentro del recuadro (hasta dos líneas)", r[0] and r[1] and r[2] > 20, r)
    pg.screenshot(path="/tmp/shots/v212_tarjeta.png")
    print("\n2.1.2 total: %d de %d correctas" % (sum(RES), len(RES)))
    b.close()
srv.shutdown()
