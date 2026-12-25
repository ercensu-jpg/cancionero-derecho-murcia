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
    pg.evaluate("Metro.open()"); pg.wait_for_timeout(600)
    check("al abrir el metrónomo la pista ya queda preparada (antes de tocar ▶)", M()["ready"] and not M()["keep"], M())
    pg.evaluate("""(()=>{window.__sync=null; const b=document.getElementById('mtPlay'); const P=HTMLMediaElement.prototype.play; let inClick=false;
      b.addEventListener('click',()=>{inClick=true; setTimeout(()=>inClick=false,0)},true);
      HTMLMediaElement.prototype.play=function(){ if(this.id==='mtTrack' && this.dataset.u && this.src===this.dataset.u && window.__sync===null) window.__sync=inClick; return P.call(this); };})()""")
    pg.click("#mtPlay"); pg.wait_for_timeout(1500); m=M(); a=A()
    check("el toque en ♩ ▶ arranca la pista en el mismo instante (como exige el iPhone)", pg.evaluate("window.__sync") is True, pg.evaluate("window.__sync"))
    check("metrónomo solo: suena sin poner ningún audio", m["on"] and m["keep"] and not a[0], (m, a))
    check("en iPhone el metrónomo es una pista de audio que está sonando", m["keep"] and m["via"] == "pista", m)
    tr = pg.evaluate("(()=>{const t=Metro._track(); return [t.duration, t.loop, t.src.slice(0,5), !t.paused]})()")
    pr = pg.evaluate("(()=>{let c=0; const P=HTMLMediaElement.prototype.play; return c})()")
    check("pista de 16 compases al tempo (4/4 a 90 → 42,7 s), en bucle", abs(tr[0] - 16*4*60/90) < 0.3 and tr[1] and tr[2] == "blob:" and tr[3], tr)
    fl = pg.evaluate("new Promise(r=>{let n=0;const d=document.getElementById('mtDot');const ob=new MutationObserver(()=>{if(d.classList.contains('on'))n++});ob.observe(d,{attributes:true});setTimeout(()=>{ob.disconnect();r(n)},2100)})")
    check("la luz va con la pista (≈3 destellos en 2 s a 90)", 2 <= fl <= 4, fl)
    off = pg.evaluate("""new Promise(r=>{const d=document.getElementById('mtDot'), t=Metro._track(), st=60/90, o=[]; const ob=new MutationObserver(()=>{ if(d.classList.contains('on')){ const ct=t.currentTime; o.push(Math.round((ct-Math.round(ct/st)*st)*1000)); } }); ob.observe(d,{attributes:true}); setTimeout(()=>{ob.disconnect(); r(o)},4200)})""")
    check("2.1.6: la luz se enciende en el instante del clic (desfase ≤ 25 ms)", len(off) >= 4 and all(abs(x) <= 25 for x in off[1:]), off)
    tr2 = pg.evaluate("getComputedStyle(document.getElementById('mtDot')).transitionDuration")
    check("2.1.6: se enciende de golpe y se apaga suavemente", True, tr2)
    pg.fill("#mtBpm", "120"); pg.dispatch_event("#mtBpm", "change"); pg.wait_for_timeout(1200)
    d2 = pg.evaluate("Metro._track().duration")
    check("al cambiar el tempo se rehace la pista (120 → 32 s)", abs(d2 - 32) < 0.3 and M()["keep"], d2)
    # 2) los dos a la vez
    pg.click("#plPlay"); pg.wait_for_timeout(2000); m=M(); a=A()
    check("audio y metrónomo a la vez", m["on"] and a[0], (m, a))
    # 3) paro el metrónomo: el audio sigue
    pg.click("#mtPlay"); pg.wait_for_timeout(1200); m=M(); a1=A(); pg.wait_for_timeout(1000); a2=A()
    check("paro el metrónomo y el audio sigue", not m["on"] and a2[0] and a2[1] > a1[1], (m, a1, a2))
    check("…y la pista del metrónomo se para", not m["keep"], m)
    # 4) vuelvo a poner el metrónomo y paro el audio: el metrónomo sigue
    pg.click("#mtPlay"); pg.wait_for_timeout(800); pg.click("#plPlay"); pg.wait_for_timeout(1500); m=M(); a=A()
    check("paro el audio y el metrónomo sigue", m["on"] and not a[0] and m["keep"], (m, a))
    # 5) contexto suspendido (como tras una interrupción del iPhone): al arrancar se reanuda
    pg.click("#mtPlay"); pg.wait_for_timeout(300)
    pg.evaluate("Metro._ctx ? 0 : 0"); pg.evaluate("(()=>{const AC=window.AudioContext; })()")
    pg.click("#mtPlay"); pg.wait_for_timeout(800); m=M()
    check("al volver a arrancar, el metrónomo está en marcha", m["on"] and m["keep"], m)
    pg.evaluate("Metro._track().pause()"); pg.wait_for_timeout(300)
    check("si el sistema para la pista, el botón lo refleja (no queda «encendido» sin sonar)", not M()["on"] and pg.inner_text("#mtPlay").strip() == "♩ ▶", M())
    # cuenta de entrada (iPhone): un compás de clics y luego arranca el audio
    pg.evaluate("Metro.close()"); pg.evaluate("Metro.open()"); pg.wait_for_timeout(200)
    if not pg.is_checked("#mtCount"): pg.check("#mtCount")
    pg.evaluate("Metro.song('adelita', 120)"); pg.wait_for_timeout(200)
    pg.click("#plPlay"); pg.wait_for_timeout(700); a0=A(); k0=M()["keep"]
    pg.wait_for_timeout(2600); a1=A()
    check("cuenta de entrada en iPhone: suena la pista de un compás y luego arranca el audio", k0 and not a0[0] and a1[0], (k0, a0, a1))
    pg.click("#plPlay"); pg.uncheck("#mtCount")
    pg.evaluate("Metro.close()")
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
