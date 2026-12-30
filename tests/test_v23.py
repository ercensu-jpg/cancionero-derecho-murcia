#!/usr/bin/env python3
"""Versión 2.3: calendario suscrito (.ics), aviso de cambios y guardar un evento suelto. Requiere el Worker local (run_t.sh) y `pip install icalendar`."""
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
SITE = tempfile.mkdtemp(prefix="v23_site_")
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
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "status of 4" not in m.text and "favicon" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    login(pg, pw)
    if collab: go(pg, "#/"); more(pg, "settings"); pg.fill("#coKey", "colab-prueba-2026"); pg.click("#coOn"); pg.wait_for_timeout(1500)
    go(pg, "#/inicio", 2500)
    return c, pg, errs
def received(pg, pid): return [g for g in GOT if g["id"] == pid]
def ymd(d): return d.strftime("%Y-%m-%d")

import urllib.request, urllib.error, icalendar
def get(u, method="GET"):
    try:
        r = urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(u, method=method)); return r.status, r.read(), dict(r.headers)
    except urllib.error.HTTPError as e: return e.code, e.read(), {}
def cal(u): return [e for e in icalendar.Calendar.from_ical(get(u)[1]).walk("VEVENT")]
def summ(evs): return {str(e["UID"]).split("@")[0]: e for e in evs}

with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium")
    ca, pa, ea = phone(b, APW)
    go(pa, "#/"); more(pa, "admin"); pa.wait_for_timeout(1800)
    pa.fill("#amK1", "colab-prueba-2026"); pa.fill("#amK2", "colab-prueba-2026"); pa.click("#amSet"); pa.wait_for_timeout(2500)
    go(pa, "#/inicio", 2500)
    cu, pu, eu = phone(b, UPW); pu.click("#avOn"); pu.wait_for_timeout(2000); pid = pu.evaluate("window.__myPushId()")
    cc, pc, ec = phone(b, UPW, collab=True)
    last = lambda: pu.evaluate("b=>window.__decrypt(b)", received(pu, pid)[-1]["body"]) if received(pu, pid) else {}
    tz = ZoneInfo("Europe/Madrid"); today = datetime.date.today(); d3 = today + datetime.timedelta(days=3); d5 = today + datetime.timedelta(days=5)

    # crear un evento: no pregunta
    go(pc, "#/eventos"); pc.click("#agNew"); pc.wait_for_timeout(400)
    pc.select_option("#eType", "ronda"); pc.fill("#eTitle", "Ronda; capas, cintas y ñ"); pc.fill("#eDate", ymd(d3)); pc.fill("#eTime", "22:30"); pc.fill("#eEnd", "01:00")
    pc.select_option("#ePlaceS", "*"); pc.fill("#ePlace", "Plaza de las Flores, Murcia"); pc.fill("#eNotes", "SECRETO comentario"); pc.fill("#eDesc", "SECRETO descripcion"); pc.click("#eOk"); pc.wait_for_timeout(3500)
    key = pc.evaluate("location.hash").split("/")[-1]
    check("crear un evento no pregunta si avisar", key.startswith("e-") and not pc.is_visible("#chYes"), key)

    # suscribirse (tuno)
    go(pu, "#/inicio", 1500)
    check("el tuno ve «Suscribirme al calendario» en el inicio", pu.is_visible("#nextEv [data-cal]"))
    pu.click("#nextEv [data-cal]"); pu.wait_for_timeout(1200)
    web = pu.get_attribute("#calApple", "href"); url = web.replace("webcal:", "http:")
    check("enlace webcal: con llave de 40 cifras", re.fullmatch(r"webcal://127\.0\.0\.1:8787/cal/[0-9a-f]{40}\.ics", web), web)
    pu.screenshot(path=OUT + "/v23_suscribir.png"); 
    st, raw, h = get(url)
    check("el calendario se abre sin contraseña, como text/calendar", st == 200 and h["Content-Type"].startswith("text/calendar"), (st, h.get("Content-Type")))
    check("HEAD también responde", get(url, "HEAD")[0] == 200)
    check("líneas de 75 bytes como mucho y CRLF", all(len(l) <= 75 for l in raw.split(b"\r\n")) and b"\n" not in raw.replace(b"\r\n", b""))
    evs = summ(cal(url)); e = evs.get(key)
    check("la ronda: nombre con ; , y ñ, lugar", e is not None and str(e["SUMMARY"]) == "Ronda; capas, cintas y ñ" and str(e["LOCATION"]) == "Plaza de las Flores, Murcia", e and str(e["SUMMARY"]))
    check("de 22:30 a 01:00 del día siguiente, hora de Murcia", e is not None and e.decoded("DTSTART") == datetime.datetime.combine(d3, datetime.time(22, 30), tz) and e.decoded("DTEND") == datetime.datetime.combine(d3 + datetime.timedelta(days=1), datetime.time(1, 0), tz), e and (e.decoded("DTSTART"), e.decoded("DTEND")))
    ens = sorted(k for k in evs if k.startswith("r-"))
    check("16 semanas de ensayos", 15 <= len(ens) <= 17, len(ens))
    check("no salen comentarios, descripción ni canciones", b"SECRETO" not in raw)
    check("enlace equivocado: 404", get(url.replace("/cal/", "/cal/")[:-6] + "00.ics")[0] in (404, 401))
    pu.click("#calYa"); pu.wait_for_timeout(400); n0 = pu.locator("#nextEv [data-cal]").count(); go(pu, "#/ensayos", 1000)
    check("2.6.1: «Ya estoy suscrito» lo quita del inicio y de las listas", n0 == 0 and pu.locator("#agBody [data-cal]").count() == 0)
    go(pu, "#/"); more(pu, "settings"); pu.click("#calSet"); pu.wait_for_timeout(1000); check("…y queda en Ajustes", pu.is_visible("#calApple") and pu.locator("#calYa").count() == 0); pu.click("[data-close]")
    pu.click("#updCheck"); pu.wait_for_timeout(2500); check("Ajustes › «Buscar actualización»", "última versión" in pu.inner_text("#updMsg"), pu.inner_text("#updMsg")); pu.locator("#panel").screenshot(path=OUT + "/v261_ajustes.png")

    # cambio de hora de un ensayo -> pregunta y notifica
    k0 = ens[1]; dd = k0[2:]
    go(pc, "#/ev/" + k0, 1500); pc.click("#evEdit"); pc.wait_for_timeout(500); pc.fill("#eTime", "21:45"); GOT.clear(); pc.click("#eOk"); pc.wait_for_timeout(3000)
    t = pc.inner_text("#overlay")
    check("cambiar la hora: pregunta «¿Avisar a la tuna de este cambio?» y enseña el texto", "¿Avisar a la tuna" in t and "pasa a las 21:45" in t, t[:200])
    pc.screenshot(path=OUT + "/v23_avisar.png")
    check("sin tocar «Sí» no se envía nada", len(GOT) == 0)
    pc.click("#chYes"); pc.wait_for_timeout(2500); m = last()
    check("«Sí, avisar»: llega al móvil del tuno y abre ese ensayo", m.get("body", "").startswith("⚠️ Cambio: el ensayo del ") and "pasa a las 21:45" in m["body"] and m["url"] == "#/ev/" + k0, m)
    check("el calendario suscrito ya tiene la hora nueva", summ(cal(url))[k0].decoded("DTSTART").strftime("%H:%M") == "21:45")
    pc.click("#evEdit"); pc.wait_for_timeout(500); pc.fill("#eNotes", "Traed cuerdas"); pc.click("#eOk"); pc.wait_for_timeout(3000)
    check("cambiar solo los comentarios no pregunta", not pc.is_visible("#chYes"))
    pc.click("#evCancel"); pc.wait_for_timeout(3000); GOT.clear(); t = pc.inner_text("#overlay"); pc.click("#chNo"); pc.wait_for_timeout(1000)
    check("cancelar el ensayo pregunta; con «No avisar» no se envía", "Cancelado: ensayo del" in t and len(GOT) == 0, t[:150])
    c0 = summ(cal(url))[k0]
    check("en el calendario sale «❌ CANCELADO»", str(c0["SUMMARY"]).startswith("❌ CANCELADO · Ensayo") , str(c0["SUMMARY"]))
    rem = pa.evaluate("Media.api('GET','/push/count','collab').then(r=>r.json())")
    pc.click("#evCancel"); pc.wait_for_timeout(3000); t = pc.inner_text("#overlay"); pc.click("#chNo")
    check("recuperarlo: «Se mantiene»", "Se mantiene: el ensayo del" in t, t[:150])

    # eventos: fecha y lugar, cancelar, borrar
    go(pc, "#/ev/" + key, 1500); pc.click("#evEdit"); pc.wait_for_timeout(500); pc.fill("#eDate", ymd(d5)); pc.select_option("#ePlaceS", "Plaza de la Universidad"); pc.click("#eOk"); pc.wait_for_timeout(3000)
    GOT.clear(); pc.click("#chYes"); pc.wait_for_timeout(2500); m = last()
    check("cambio de fecha y lugar en un solo aviso", "pasa al " in m.get("body", "") and "será en Plaza de la Universidad" in m["body"], m)
    check("en el calendario es el mismo evento, movido", summ(cal(url))[key].decoded("DTSTART").date() == d5)
    pc.click("#evCancelE"); pc.wait_for_timeout(3000); GOT.clear(); pc.click("#chYes"); pc.wait_for_timeout(2500); m = last()
    check("«Cancelar este evento» avisa y sale cancelado", m.get("body", "").startswith("❌ Cancelado: «Ronda") and "cancelado" in pc.inner_text("#agBody .evdet").lower() and str(summ(cal(url))[key]["SUMMARY"]).startswith("❌"), m)
    pc.click("#evDel"); pc.wait_for_timeout(3000)
    check("borrar uno ya cancelado no vuelve a preguntar y sale del calendario", not pc.is_visible("#chYes") and key not in summ(cal(url)))
    go(pc, "#/ev/" + k0, 1500); pc.click("#evDelR"); pc.wait_for_timeout(3000)
    check("borrar un ensayo pregunta si avisar, ya en la lista", pc.is_visible("#chYes") and pc.evaluate("location.hash") == "#/ensayos"); pc.click("#chNo"); pc.wait_for_timeout(300)

    # horario habitual
    pc.click("#agRule"); pc.wait_for_timeout(400); pc.select_option("#rDow", "6"); pc.click("#rOk"); pc.wait_for_timeout(3000); t = pc.inner_text("#overlay")
    check("cambiar el horario habitual también pregunta", "los ensayos pasan a ser los sábados a las 21:15" in t, t[:160]); pc.click("#chNo"); pc.wait_for_timeout(300)
    check("el calendario pasa a sábados", all(v.decoded("DTSTART").weekday() == 5 for k, v in summ(cal(url)).items() if k.startswith("r-")))
    pc.click("#agRule"); pc.wait_for_timeout(400); pc.select_option("#rDow", "4"); pc.click("#rOk"); pc.wait_for_timeout(3000); pc.click("#chNo")

    # guardar un evento suelto
    go(pu, "#/inicio", 500); pu.evaluate("Agenda.load(true)"); pu.wait_for_timeout(1500); go(pu, "#/ev/" + ens[2], 1500); pu.click("#evCal"); pu.wait_for_timeout(1200)
    one, g = pu.get_attribute("#calOne", "href"), pu.get_attribute("#calOneG", "href")
    e1 = cal(one)
    check("«Guardar en mi calendario»: un .ics con solo ese ensayo", len(e1) == 1 and str(e1[0]["UID"]).startswith(ens[2]) and e1[0].decoded("DTEND") - e1[0].decoded("DTSTART") == datetime.timedelta(hours=2), one[-25:])
    check("y un enlace a Google con fecha y hora de Murcia", "dates=" + ens[2][2:].replace("-", "") + "T211500/" in g and "ctz=Europe/Madrid" in g, g[:160])
    check("avisa de que la copia no se actualiza sola", "no se actualiza sola" in pu.inner_text("#overlay")); pu.screenshot(path=OUT + "/v23_guardar.png")
    pu.click("#calAll"); pu.wait_for_timeout(1200); check("de ahí se pasa a la suscripción", pu.is_visible("#calApple")); pu.click("[data-close]")

    # permisos y renovar enlace
    code = lambda pg, js: pg.evaluate("%s.then(r=>r.status,e=>e.status||e.kind||String(e))" % js)
    check("un tuno no puede enviar avisos de cambios ni cambiar el enlace", code(pu, "Media.api('POST','/push/change',null,{body:'x',url:'#/ensayos'})") == 403 and code(pu, "Media.api('POST','/cal/link')") == 403)
    check("un organizador no puede cambiar el enlace", code(pc, "Media.api('POST','/cal/link','collab')") == 403)
    go(pa, "#/"); more(pa, "admin"); pa.wait_for_timeout(2500); pa.click("#calRenew"); pa.wait_for_timeout(1500)
    nu = pu.evaluate("Media.api('GET','/cal/link').then(r=>r.json())")["path"]
    check("el administrador cambia el enlace: el viejo deja de funcionar y el nuevo va", get(url)[0] == 404 and get(API + nu)[0] == 200 and nu not in url)
    go(pc, "#/inicio", 1500); pc.screenshot(path=OUT + "/v23_inicio.png")
    allerr = ea + eu + ec
    check("sin errores de JavaScript", not allerr, allerr[:4])
    b.close()
srv.shutdown(); psrv.shutdown()
print("\n2.3: %d de %d correctas" % (sum(1 for _, o in RES if o), len(RES)))
