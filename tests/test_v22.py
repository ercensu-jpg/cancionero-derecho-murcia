#!/usr/bin/env python3
"""Versión 2.2: avisos de la tuna (tablón, notificaciones al móvil y recordatorios la víspera a las 19:00).
   Requiere el Worker local (run_t.sh, con PUSH_TEST_HOST=127.0.0.1:8792).
   El servicio de notificaciones (Apple/Google) se simula en 127.0.0.1:8792; el «móvil» descifra en el navegador lo que recibe,
   igual que haría el iPhone."""
import os, re, json, time, base64, shutil, tempfile, threading, functools, subprocess, http.server, socketserver, datetime
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APW = os.environ["DM_ADMIN_PW"]; UPW = os.environ["DM_USER_PW"]; API = os.environ.get("DM_API", "http://127.0.0.1:8787")
OUT = os.environ.get("DM_SHOTS", "/tmp/shots"); os.makedirs(OUT, exist_ok=True)
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok))); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d)[:220] if d != "" else ""), flush=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
SITE = tempfile.mkdtemp(prefix="v22_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests", "node_modules", "worker"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
ix = open(os.path.join(SITE, "index.html")).read()
ix = re.sub(r'<meta name="dm-api" content="[^"]*">', '<meta name="dm-api" content="%s">' % API, ix)
ix = re.sub(r"https://api\.github\.com[^;]*;", "https://api.github.com %s;" % API, ix, count=1)
open(os.path.join(SITE, "index.html"), "w").write(ix)
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 8765), functools.partial(Q, directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()

# ---- servicio de notificaciones simulado
GOT = []
class P(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0); body = self.rfile.read(n)
        GOT.append({"id": self.path[1:], "body": base64.b64encode(body).decode(), "auth": self.headers.get("Authorization", "")})
        self.send_response(201); self.end_headers()
psrv = socketserver.ThreadingTCPServer(("127.0.0.1", 8792), P); threading.Thread(target=psrv.serve_forever, daemon=True).start()

# ---- «móvil» simulado: suscripción con claves reales generadas en el navegador; descifra como el iPhone
FAKE = r"""
(()=>{ if (!window.PushManager) return;
  // Chromium sin pantalla dice «denied» aunque se conceda: se simula el permiso concedido
  try { Object.defineProperty(Notification,'permission',{get:()=>'granted',configurable:true}); Notification.requestPermission=()=>Promise.resolve('granted'); } catch(e) {}
  const K='__fakepush', b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  async function keys(){ let k=JSON.parse(localStorage.getItem(K)||'null'); if(k) return k;
    const kp=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
    k={priv:await crypto.subtle.exportKey('jwk',kp.privateKey), pub:b64u(await crypto.subtle.exportKey('raw',kp.publicKey)), auth:b64u(crypto.getRandomValues(new Uint8Array(16))), id:'p'+Math.random().toString(36).slice(2,9)};
    localStorage.setItem(K,JSON.stringify(k)); return k; }
  const mk=k=>({endpoint:'http://127.0.0.1:8792/'+k.id, toJSON(){return {endpoint:this.endpoint,keys:{p256dh:k.pub,auth:k.auth}}}, unsubscribe(){localStorage.removeItem(K+'on');return Promise.resolve(true)}});
  PushManager.prototype.subscribe=async function(o){ window.__subOpts=o && o.applicationServerKey ? o.applicationServerKey.length : 0; localStorage.setItem(K+'on','1'); return mk(await keys()); };
  PushManager.prototype.getSubscription=async function(){ return localStorage.getItem(K+'on') ? mk(await keys()) : null; };
  window.__myPushId=async()=>(await keys()).id;
  window.__decrypt=async function(b64){
    const k=await keys(), unb=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'=='.slice(0,(4-s.length%4)%4)),c=>c.charCodeAt(0));
    const body=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)), salt=body.slice(0,16), idl=body[20], asPub=body.slice(21,21+idl), ct=body.slice(21+idl);
    const priv=await crypto.subtle.importKey('jwk',k.priv,{name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
    const asK=await crypto.subtle.importKey('raw',asPub,{name:'ECDH',namedCurve:'P-256'},false,[]);
    const ecdh=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:asK},priv,256));
    const hk=async(s,i,info,n)=>new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:s,info},await crypto.subtle.importKey('raw',i,'HKDF',false,['deriveBits']),n*8));
    const te=new TextEncoder(), ua=unb(k.pub), cat=(...a)=>{const o=new Uint8Array(a.reduce((s,x)=>s+x.length,0));let p=0;a.forEach(x=>{o.set(x,p);p+=x.length});return o};
    const ikm=await hk(unb(k.auth),ecdh,cat(te.encode('WebPush: info\0'),ua,asPub),32);
    const cek=await hk(salt,ikm,te.encode('Content-Encoding: aes128gcm\0'),16), nonce=await hk(salt,ikm,te.encode('Content-Encoding: nonce\0'),12);
    const pt=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce},await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']),ct));
    return JSON.parse(new TextDecoder().decode(pt.slice(0,-1)));
  };
})();
"""
URL = "http://127.0.0.1:8765/"
def login(pg, pw):
    pg.goto(URL); pg.wait_for_timeout(2800); pg.fill("#pw", pw); pg.click("#unlockBtn"); pg.wait_for_timeout(3500)
def go(pg, h, ms=1200): pg.evaluate("location.hash=%r" % h); pg.wait_for_timeout(ms)
def more(pg, t):
    if t == "admin": pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(700); return
    pg.click("#tabMore"); pg.wait_for_timeout(150); pg.click('#tabMenu [data-tab="%s"]' % t); pg.wait_for_timeout(500)
def phone(b, pw, collab=False, ios=False):
    kw = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    if ios: kw["user_agent"] = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
    c = b.new_context(**kw); c.grant_permissions(["notifications"], origin="http://127.0.0.1:8765")
    if ios: c.add_init_script("delete window.PushManager;")
    else: c.add_init_script(FAKE)
    pg = c.new_page(); errs = []
    pg.add_locator_handler(pg.locator("#chNo"), lambda l: l.click())   # 2.3: «¿Avisar a la tuna?» → No avisar
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 4" not in m.text and "favicon" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    login(pg, pw)
    if collab: go(pg, "#/"); more(pg, "settings"); pg.fill("#coKey", "colab-prueba-2026"); pg.click("#coOn"); pg.wait_for_timeout(1500)
    go(pg, "#/inicio", 2500)
    return c, pg, errs
def received(pg, pid): return [g for g in GOT if g["id"] == pid]
def ymd(d): return d.strftime("%Y-%m-%d")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")   # Chromium completo sin pantalla: concede el permiso de notificaciones
    # ------------------------------------------------ administrador
    ca, pa, ea = phone(b, APW)
    more_ok = True
    go(pa, "#/"); more(pa, "admin"); pa.wait_for_timeout(1800)
    pa.fill("#amK1", "colab-prueba-2026"); pa.fill("#amK2", "colab-prueba-2026"); pa.click("#amSet"); pa.wait_for_timeout(2500)
    go(pa, "#/inicio", 2500)
    check("inicio del administrador: tablón «Avisos» con «+ Nuevo aviso»", pa.is_visible("#avNew") and "No hay avisos" in pa.inner_text("#avisos"), pa.inner_text("#avisos")[:120])
    check("botón «🔔 Activar avisos en este móvil»", pa.is_visible("#avOn"))
    y_av = pa.evaluate("document.getElementById('avisos').getBoundingClientRect().top"); y_tu = pa.evaluate("document.getElementById('tunerSlot').getBoundingClientRect().top")
    check("los avisos salen antes que el afinador", y_av < y_tu, (y_av, y_tu))
    pa.click("#avOn"); pa.wait_for_timeout(2000)
    check("2.6.1: una vez activados, en el inicio no queda nada", pa.inner_text("#avBell").strip() == "", pa.inner_text("#avBell")); go(pa, "#/"); more(pa, "settings"); pa.wait_for_timeout(1000)
    check("activar: queda «Avisos activados en este móvil · Probar · Desactivar»", "Avisos activados" in pa.inner_text("#avBellSet") and pa.is_visible("#avTest"), pa.inner_text("#avBellSet"))
    check("la suscripción usa la clave del servidor (65 bytes)", pa.evaluate("window.__subOpts") == 65, pa.evaluate("window.__subOpts"))
    pid_a = pa.evaluate("window.__myPushId()")
    GOT.clear(); pa.click("#avTest"); pa.wait_for_timeout(2000)
    r = received(pa, pid_a); msg = pa.evaluate("b=>window.__decrypt(b)", r[0]["body"]) if r else {}
    check("«Probar»: llega una notificación cifrada a este móvil y se descifra", len(r) == 1 and "funcionan" in msg.get("body", ""), msg)
    go(pa, "#/inicio", 1500)
    # aviso solo en el tablón
    pa.click("#avNew"); pa.wait_for_timeout(400)
    check("formulario: texto, fecha (7 días) y casilla de notificación sin marcar", pa.is_visible("#avText") and not pa.is_checked("#avPush") and pa.input_value("#avExp") == ymd(datetime.date.today() + datetime.timedelta(days=7)), pa.input_value("#avExp"))
    pa.fill("#avText", "Recordad traer la capa el jueves.\nMás info: https://example.com/capa"); GOT.clear(); pa.click("#avOk"); pa.wait_for_timeout(2500)
    t = pa.inner_text("#avisos")
    check("el aviso sale en el tablón con fecha y caducidad", "Recordad traer la capa" in t and "hasta el" in t, t[:200])
    check("sin notificación (no se marcó la casilla)", len(GOT) == 0, len(GOT))
    check("el enlace del aviso se puede tocar", pa.locator("#avisos .avtext a[href='https://example.com/capa']").count() == 1)

    # ------------------------------------------------ tuno (solo lectura)
    cu, pu, eu = phone(b, UPW)
    t = pu.inner_text("#avisos")
    check("un tuno ve el aviso, marcado «Nuevo»", "Recordad traer la capa" in t and pu.locator("#avisos .avnewtag").count() == 1, t[:120])
    check("un tuno no ve «+ Nuevo aviso» ni «Borrar»", pu.locator("#avNew").count() == 0 and pu.locator("#avisos [data-del]").count() == 0)
    pu.click("#avOn"); pu.wait_for_timeout(2000); pid_u = pu.evaluate("window.__myPushId()")
    check("el tuno activa los avisos", "Avisos activados" in pu.inner_text("#toast") and pu.inner_text("#avBell").strip() == "")
    go(pu, "#/", 800); go(pu, "#/inicio", 2000)
    check("al volver, el aviso ya no sale como «Nuevo»", pu.locator("#avisos .avnewtag").count() == 0)

    # ------------------------------------------------ organizador: publica con notificación y borra el del administrador
    cc, pc, ec = phone(b, UPW, collab=True)
    check("el organizador ve «+ Nuevo aviso» y «Borrar»", pc.is_visible("#avNew") and pc.locator("#avisos [data-del]").count() == 1)
    pc.click("#avNew"); pc.wait_for_timeout(400)
    pc.fill("#avText", "Este jueves el ensayo empieza a las 21:00"); pc.check("#avPush"); GOT.clear(); pc.click("#avOk"); pc.wait_for_timeout(3500)
    ra, ru = received(pa, pid_a), received(pu, pid_u)
    mu = pu.evaluate("b=>window.__decrypt(b)", ru[0]["body"]) if ru else {}
    check("con la casilla: la notificación llega a los 2 móviles con avisos", len(ra) == 1 and len(ru) == 1, [g["id"] for g in GOT])
    check("el móvil del tuno la descifra: «📢 Aviso de la tuna» + texto", mu.get("title") == "📢 Aviso de la tuna" and mu.get("body") == "Este jueves el ensayo empieza a las 21:00", mu)
    check("firma VAPID en la petición", ru and ru[0]["auth"].startswith("vapid t="))
    t = pc.inner_text("#avisos")
    check("en el tablón: el nuevo primero, con «🔔 enviado al móvil»", t.index("Este jueves") < t.index("Recordad") and "enviado al móvil" in t, t[:200])
    pc.locator("#avisos .avcard", has_text="Recordad").locator("[data-del]").click(); pc.wait_for_timeout(2500)
    check("el organizador borra el aviso del administrador", "Recordad" not in pc.inner_text("#avisos"))
    go(pu, "#/", 300); pu.evaluate("Avisos.load(true)"); pu.wait_for_timeout(1500); go(pu, "#/inicio", 1500)
    t = pu.inner_text("#avisos")
    check("el tuno ya no lo ve; sí el nuevo", "Recordad" not in t and "Este jueves" in t, t[:150])

    # ------------------------------------------------ notificación en el móvil (service worker) y toque
    cdp = ca.new_cdp_session(pa); regs = []
    cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: regs.extend(e["registrations"]))
    cdp.send("ServiceWorker.enable"); pa.wait_for_timeout(800)
    rid = [r_["registrationId"] for r_ in regs if r_["scopeURL"].startswith("http://127.0.0.1:8765")]
    if rid:
        cdp.send("ServiceWorker.deliverPushMessage", {"origin": "http://127.0.0.1:8765", "registrationId": rid[0], "data": json.dumps({"title": "Recordatorio · TunApp", "body": "🎸 Mañana ensayo a las 21:15", "url": "#/ensayos", "tag": "rem-x"})})
        pa.wait_for_timeout(1500)
        ns = pa.evaluate("navigator.serviceWorker.ready.then(r=>r.getNotifications()).then(l=>l.map(n=>[n.title,n.body,n.data&&n.data.url]))")
        check("el service worker muestra la notificación", ["Recordatorio · TunApp", "🎸 Mañana ensayo a las 21:15", "#/ensayos"] in ns, ns)
    else: check("el service worker muestra la notificación", False, regs)
    pa.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open',url:'#/ensayos'}}))"); pa.wait_for_timeout(1200)
    check("tocarla abre la pantalla indicada", pa.evaluate("location.hash") == "#/ensayos" and pa.is_visible("#agenda"))
    pa.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open',url:'javascript:alert(1)'}}))"); pa.wait_for_timeout(300)
    check("no abre direcciones raras", pa.evaluate("location.hash") == "#/ensayos")

    # ------------------------------------------------ recordatorios: los prepara el móvil del administrador al cargar la agenda
    tz = ZoneInfo("Europe/Madrid"); today = datetime.date.today()
    d2 = today + datetime.timedelta(days=3)
    go(pa, "#/eventos"); pa.click("#agNew"); pa.wait_for_timeout(400)
    pa.select_option("#eType", "ronda"); pa.fill("#eTitle", "Ronda en la Plaza de las Flores"); pa.fill("#eDate", ymd(d2)); pa.fill("#eTime", "22:30")
    pa.select_option("#ePlaceS", "*"); pa.fill("#ePlace", "Plaza de las Flores"); pa.click("#eOk"); pa.wait_for_timeout(3500)
    go(pa, "#/inicio", 2500)
    rem = pa.evaluate("Avisos._remList().items")
    ron = [x for x in rem if "Plaza de las Flores" in x["body"]]
    exp_at = int(datetime.datetime.combine(d2 - datetime.timedelta(days=1), datetime.time(19, 0), tz).timestamp() * 1000)
    check("recordatorio de la ronda: la víspera a las 19:00 hora de Murcia", ron and ron[0]["at"] == exp_at, (ron[:1], exp_at))
    check("texto: «🌙 Mañana «Ronda en la Plaza de las Flores» a las 22:30 en Plaza de las Flores»", ron and ron[0]["body"] == "🌙 Mañana «Ronda en la Plaza de las Flores» a las 22:30 en Plaza de las Flores", ron[:1])
    ens = [x for x in rem if x["id"].startswith("r-")]
    check("ensayos: «🎸 Mañana ensayo a las 21:15 en el Centro Cultural de El Palmar»", ens and ens[0]["body"] == "🎸 Mañana ensayo a las 21:15 en Centro Cultural de El Palmar", ens[:1])
    check("los ensayos de las próximas 16 semanas (no solo 5)", 15 <= len(ens) <= 17, len(ens))
    j = pa.evaluate("Media.api('GET','/push/count','collab').then(r=>r.json())")
    check("el servidor tiene la lista y sabe cuál es el próximo", j["rem"]["n"] == len([x for x in rem if x["at"] > time.time() * 1000]) and j["n"] == 2, j)
    # cancelar el próximo ensayo: su recordatorio desaparece (la lista se rehace sola al cambiar la agenda)
    k0 = ens[0]["id"].split("@")[0]
    go(pa, "#/ev/" + k0, 1500); pa.click("#evCancel"); pa.wait_for_timeout(3500)
    rem2 = pa.evaluate("Media.api('GET','/push/rem','collab').then(r=>r.json())")
    av = pa.evaluate("Agenda._state().v")
    check("al cambiar la agenda, el servidor recibe la lista nueva (versión de agenda)", rem2["av"] == av, (rem2, av))
    check("un ensayo cancelado no tiene recordatorio", not any(x["id"].startswith(k0 + "@") for x in pa.evaluate("Avisos._remList().items")))
    # la tarea programada manda el que toca: se fuerza uno «para ya» para ver el envío completo hasta el móvil
    pa.evaluate("Media.api('PUT','/push/rem','collab',{av:%d,until:Date.now()+90*864e5,items:[{id:'prueba@hoy',at:Date.now()-1000,title:'Recordatorio · TunApp',body:'🎸 Mañana ensayo a las 21:15 en Centro Cultural de El Palmar',url:'#/ev/%s'}]})" % (av, k0)); pa.wait_for_timeout(500)
    GOT.clear(); subprocess.run(["curl", "-s", "--noproxy", "*", API + "/__scheduled?cron=0+17+*+*+*"], capture_output=True); time.sleep(2.5)
    ru = received(pu, pid_u); mu = pu.evaluate("b=>window.__decrypt(b)", ru[0]["body"]) if ru else {}
    check("a las 19:00 el recordatorio llega al móvil del tuno", mu.get("body", "").startswith("🎸 Mañana ensayo") and mu.get("url") == "#/ev/" + k0, mu)
    go(pa, "#/ev/" + k0, 1500); pa.click("#evCancel"); pa.wait_for_timeout(3000)   # se recupera el ensayo

    # ------------------------------------------------ administración
    go(pa, "#/"); more(pa, "admin"); pa.wait_for_timeout(2500)
    t = pa.inner_text("#admAvisos") if pa.locator("#admAvisos").count() else ""
    check("Administración › Estado: móviles con avisos y próximo recordatorio", "Móviles con los avisos activados: 2" in t and "Próximo recordatorio" in t, t[:200])

    # ------------------------------------------------ desactivar
    go(pu, "#/"); more(pu, "settings"); pu.wait_for_timeout(1000); pu.click("#avOff"); pu.wait_for_timeout(2000)
    check("el tuno desactiva los avisos: en Ajustes vuelve a salir «Activar»", pu.is_visible("#avBellSet #avOn")); go(pu, "#/inicio", 1500); check("…y en el inicio no se le vuelve a insistir", pu.locator("#avBell #avOn").count() == 0)
    j = pa.evaluate("Media.api('GET','/push/count','collab').then(r=>r.json())")
    check("…y el servidor deja de tenerlo", j["n"] == 1, j)

    # ------------------------------------------------ iPhone sin instalar (Safari): explicación
    ci, pi, ei = phone(b, UPW, ios=True)
    t = pi.inner_text("#avisos")
    check("iPhone en Safari (sin instalar): explica cómo instalar para recibir avisos", "pantalla de inicio" in t and pi.locator("#avOn").count() == 0, t[:200])
    pi.screenshot(path=OUT + "/v22_iphone_safari.png")
    pi.click("#avBell .avlater"); pi.wait_for_timeout(200); go(pi, "#/", 400); go(pi, "#/inicio", 1200); check("«Ahora no» quita la sugerencia del inicio", pi.inner_text("#avBell").strip() == "")

    # ------------------------------------------------ barra superior de la canción, nítida
    go(pa, "#/c/adelita", 2000)
    bf = pa.evaluate("getComputedStyle(document.querySelector('.rbar')).backdropFilter + '|' + getComputedStyle(document.querySelector('.rbar')).webkitBackdropFilter + '|' + getComputedStyle(document.querySelector('.rbar')).backgroundColor")
    check("barra superior de la canción sin efecto de desenfoque y con fondo opaco", bf.startswith("none|") and "rgb(8, 8, 8)" in bf, bf)
    go(pa, "#/inicio", 1500); pa.screenshot(path=OUT + "/v22_inicio_admin.png"); pc.screenshot(path=OUT + "/v22_inicio_colab.png")
    pu.screenshot(path=OUT + "/v22_inicio_tuno.png")
    check("versión 2.2 en la ayuda", "2.2" in pa.evaluate("APPVER") if pa.evaluate("typeof APPVER") != "undefined" else "2.2" in open(ROOT + "/js/app.js").read())
    allerr = ea + eu + ec + ei
    check("sin errores de JavaScript", not allerr, allerr[:4])
    b.close()
srv.shutdown(); psrv.shutdown()
print("\n2.2: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
