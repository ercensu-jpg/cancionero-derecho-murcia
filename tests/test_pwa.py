#!/usr/bin/env python3
"""Prueba integral de la PWA (Chromium, iPhone 15 Pro Max emulado, servidor local).
   DM_USER_PW=… DM_ADMIN_PW=… python3 tests/test_pwa.py"""
import os, sys, json, base64, threading, http.server, socketserver, functools, subprocess
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPW, APW = os.environ["DM_USER_PW"], os.environ["DM_ADMIN_PW"]
RES = []
def check(n, ok, d=""): RES.append((n, bool(ok), d)); print(("  OK  " if ok else "  FALLO ") + n + ("  · " + str(d) if d else ""))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
# Sitio temporal con un cofre de prueba (no se toca el data/vault.json real, que lleva las claves del administrador)
import shutil, tempfile
SITE = tempfile.mkdtemp(prefix="pwa_site_")
shutil.copytree(ROOT, SITE, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "tests"))
for f in os.listdir(os.path.join(SITE, "private", "songs")):        # cofre de prueba: solo las 3 del piloto
    if f[:-5] not in ("guantanamera", "adelita", "clavelitos"): os.remove(os.path.join(SITE, "private", "songs", f))
subprocess.run(["node", "tools/vault.mjs", "create"], cwd=SITE, check=True, capture_output=True, env=dict(os.environ))
srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Q, directory=SITE)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:%d/" % port
IP = dict(viewport={"width": 430, "height": 932}, device_scale_factor=3, is_mobile=True, has_touch=True)
ANCH = """()=>{let n=0,mx=0,bad=0;document.querySelectorAll('#host .c').forEach(c=>{const k=c.parentElement,t=[...k.childNodes].find(x=>x.nodeType===3);
 const r=document.createRange();r.selectNodeContents(t);const cr=r.getBoundingClientRect(),e=cr.left+(k.classList.contains('h')?cr.width/2:0);
 const d=Math.abs(c.getBoundingClientRect().left-e);n++;mx=Math.max(mx,d);if(d>0.75)bad++});return [n,mx,bad]}"""

def login(pg, pw, remember=True):
    pg.fill("#pw", pw)
    if not remember: pg.uncheck("#remember")
    pg.click("#unlockBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#start"): pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(**IP); pg = ctx.new_page(); errs = []; ext = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    ctx.on("request", lambda r: ext.append(r.url) if not r.url.startswith(URL) else None)
    pg.goto(URL); pg.wait_for_timeout(2800)
    check("pantalla de acceso al abrir", pg.is_visible("#lock") and pg.is_hidden("#app"))
    pg.fill("#pw", "abc"); pg.click('#lock .eye')
    check("pantalla de acceso: botón Mostrar", pg.get_attribute("#pw", "type") == "text"); pg.click('#lock .eye')
    check("sin contenido legible antes de entrar", "Guantanamera" not in pg.content())
    login(pg, "clave-falsa-123")
    check("clave incorrecta rechazada", "incorrecta" in pg.inner_text("#lockMsg"))
    login(pg, UPW)
    check("usuario: entra y ve 66 canciones", pg.locator("#panel .song").count() == 66)
    check("usuario: sin pestaña ni botón de administración", pg.locator("#goAdm").count() == 0 and pg.locator("#goOrg").count() == 0 and pg.is_hidden("#editSong"))
    pg.goto(URL + "#/c/adelita"); pg.wait_for_timeout(500)
    n, mx, bad = pg.evaluate(ANCH)
    check("ficha Adelita: acordes anclados al carácter", n == 37 and bad == 0, "%d acordes, máx %.2f px" % (n, mx))
    check("ficha Adelita: 4 diagramas", pg.locator("#host .card").count() == 4)
    pg.click("#menuBtn"); pg.click("#suggestSong"); pg.wait_for_timeout(100)
    href = pg.get_attribute("#sgGo", "href")
    check("contactar con el administrador: WhatsApp con la canción", href.startswith("https://wa.me/34610717216") and "Adelita" in base64.b64decode(b"") .decode() + __import__("urllib.parse").parse.unquote(href))
    pg.keyboard.press("Escape")
    # sin conexión
    pg.wait_for_timeout(1500)
    ctx.set_offline(True); pg.reload(); pg.wait_for_timeout(2800)
    check("sin conexión: abre con la sesión recordada", pg.is_visible("#app") and pg.inner_text("#rt") == "Adelita")
    pg.goto(URL + "#/c/clavelitos"); pg.wait_for_timeout(500)
    check("sin conexión: otra ficha", pg.locator("#host .c").count() == 20)
    ctx.set_offline(False)
    # cerrar sesión
    pg.goto(URL + "#/"); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="settings"]')
    pg.on("dialog", lambda d: d.accept())
    pg.click("#logout"); pg.wait_for_timeout(300)
    check("cerrar sesión vuelve a pedir clave", pg.is_visible("#lock"))
    pg.reload(); pg.wait_for_timeout(800)
    check("tras cerrar sesión no entra sin clave", pg.is_visible("#lock"))
    # administrador
    login(pg, APW)
    pg.evaluate("location.hash='#/inicio'"); pg.wait_for_timeout(300); check("administrador: «Administrar» visible en el inicio", pg.is_visible("#goAdm"))
    pg.goto(URL + "#/c/clavelitos"); pg.wait_for_timeout(300)
    check("administrador: botón Editar en la ficha", pg.get_attribute("#editSong", "hidden") is None)
    pg.goto(URL + "#/"); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(200)
    pg.select_option("#admSong", "clavelitos"); pg.wait_for_timeout(100)
    txt = pg.input_value("#admText")
    check("editor carga la canción en formato de columnas", txt.startswith("!Introducción") and "|Lam     MI         Lam" in txt)
    # mover el primer MI una columna a la derecha
    new = txt.replace("|Lam     MI         Lam", "|Lam      MI        Lam", 1)
    pg.fill("#admText", new); pg.click("#admPrev"); pg.wait_for_timeout(200)
    mi = pg.evaluate("()=>{const c=document.querySelector('#admPreview .v.hc .c[data-c=\"MI\"]');return [c.dataset.i,c.parentElement.textContent.slice(-1)]}")
    check("vista previa: el acorde movido cae en su nuevo carácter", mi == ["9", "m"], mi)
    pg.check("#admValid"); pg.click("#admSave"); pg.wait_for_timeout(200)
    check("guardado en borrador y botón Publicar activo", pg.is_enabled("#admPublish"))
    # el borrador sobrevive a una recarga (p. ej. al aceptar una actualización)
    pg.reload(); pg.wait_for_timeout(2500); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(300)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(200)
    check("el borrador sobrevive a recargar la app", pg.is_enabled("#admPublish") and "cambios sin publicar" in pg.inner_text("#admBox"))
    pg.reload(); pg.wait_for_timeout(2500); check("al recargar estando en Administrar, abre por el inicio", pg.is_visible("#start") and pg.is_visible("#goAdm"))
    pg.evaluate("location.hash='#/administrar'"); pg.wait_for_timeout(300); check("la portada avisa de los cambios sin publicar", "sin publicar" in pg.inner_text("#admHome"))
    pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300)
    # GitHub simulado
    put = {}; mode = {"v": "ok"}
    def gh(route):
        r = route.request; u = r.url
        if mode["v"] == "401": return route.fulfill(status=401, content_type="application/json", body=json.dumps({"message": "Bad credentials"}))
        if r.method == "GET" and u.endswith("/cancionero-derecho-murcia"): return route.fulfill(status=200, content_type="application/json", headers={"github-authentication-token-expiration": "2027-12-07 10:00:00 UTC", "access-control-expose-headers": "github-authentication-token-expiration"}, body=json.dumps({"full_name": "ercensu-jpg/cancionero-derecho-murcia"}))
        if r.method == "GET": return route.fulfill(status=200, content_type="application/json", body=json.dumps([{"name": "vault.json", "sha": "abc123"}]))
        if mode["v"] == "403": return route.fulfill(status=403, content_type="application/json", body=json.dumps({"message": "Resource not accessible by personal access token"}))
        put.update(json.loads(r.post_data)); route.fulfill(status=200, content_type="application/json", body=json.dumps({"content": {}}))
    ctx.route("https://api.github.com/**", gh)
    pg.click("#admPublish"); pg.wait_for_timeout(300)
    check("publicar sin token: mensaje fijo y claro", "Falta el token" in pg.inner_text("#admStatus"))
    pg.click("#admTest"); pg.wait_for_timeout(300)
    check("«Probar conexión» sin token responde y explica qué hacer", "No hay ningún token" in pg.inner_text("#admStatusGh") and pg.is_hidden("#overlay"))
    check("aviso visible de que no hay token en este dispositivo", "No hay ningún token guardado en este dispositivo" in pg.inner_text("#admBox"))
    # token con el formato antiguo (cifrado con la clave): se convierte pidiendo la clave UNA vez
    pg.evaluate("""a=>Vault.sealWithPassword(JSON.parse(localStorage.getItem('derechoMurcia.v3')?'{}':'{}')||{}, a, 'x').catch(()=>0)""", APW)
    old = pg.evaluate("""a=>fetch('data/vault.json').then(r=>r.json()).then(v=>Vault.sealWithPassword(v,a,'github_pat_ANTIGUO_000')).then(b=>{localStorage.setItem('derechoMurcia.ghtoken',JSON.stringify(b));return 1})""", APW)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(200)
    pg.click("#admTest"); pg.wait_for_timeout(300)
    check("token antiguo: pide la clave una sola vez para convertirlo", "una última vez" in pg.inner_text("#overlay"))
    pg.fill("#ovPw", APW); pg.click("#ovOk"); pg.wait_for_timeout(3000)
    conv = pg.evaluate("()=>JSON.parse(localStorage.getItem('derechoMurcia.ghtoken')).v")
    check("token antiguo convertido (ya no depende de la clave)", conv == 2 and "Conexión correcta" in pg.inner_text("#admStatusGh"), pg.inner_text("#admStatusGh")[:60])
    pg.click("#admTest"); pg.wait_for_timeout(1500)
    check("segunda prueba de conexión sin pedir clave", pg.is_hidden("#overlay") and "Conexión correcta" in pg.inner_text("#admStatusGh"))
    pg.click("#admTokDel"); pg.wait_for_timeout(200)
    # guardar token nuevo: sin pedir clave
    pg.fill("#admTok", "github_pat_PRUEBA_SIMULADA_000"); pg.click("#admTokSave"); pg.wait_for_timeout(800)
    check("guardar token no pide clave", pg.is_hidden("#overlay") and "Token guardado" in pg.inner_text("#admStatusGh"))
    stored = pg.evaluate("()=>localStorage.getItem('derechoMurcia.ghtoken')")
    check("token guardado cifrado (no en claro)", stored and "PRUEBA" not in stored)
    pg.click("#admTest"); pg.wait_for_timeout(2500)
    check("probar conexión (sin clave): correcto y fecha de caducidad", "Conexión correcta" in pg.inner_text("#admStatusGh") and "2027-12-07" in pg.inner_text("#admStatusGh"), pg.inner_text("#admStatusGh")[:90])
    mode["v"] = "401"
    pg.click("#admTest"); pg.wait_for_timeout(2500)
    check("token caducado/incorrecto: explica qué hacer", "no acepta el token" in pg.inner_text("#admStatusGh"))
    mode["v"] = "403"
    pg.click("#admPublish"); pg.wait_for_timeout(3000)
    st = pg.inner_text("#admStatus")
    check("token sin permiso de escritura: explica Contents › Read and write", "No se ha publicado" in st and "Read and write" in st and pg.is_enabled("#admPublish"))
    mode["v"] = "ok"
    pg.click("#admPublish"); pg.wait_for_timeout(4000)
    check("publicar sin pedir clave: PUT a GitHub con sha y mensaje", put.get("sha") == "abc123" and put.get("branch") == "main" and "rev. 2" in put.get("message", ""), put.get("message"))
    check("tras publicar: estado confirmado y borrador eliminado", "Publicado: rev. 2" in pg.inner_text("#admStatus") and pg.evaluate("()=>localStorage.getItem('derechoMurcia.draft')") is None)
    pg.click("#admPublish"); pg.wait_for_timeout(300)
    check("publicar sin cambios pendientes: lo explica", "No hay cambios pendientes" in pg.inner_text("#admStatus"))
    if put:
        vault = base64.b64decode(put["content"]).decode()
        open(os.path.join(ROOT, "tests", "_published.json"), "w").write(vault)
        env = dict(os.environ, DM_PW=UPW)
        out = subprocess.run(["node", "-e", """const V=require('./js/vault.js');const v=JSON.parse(require('fs').readFileSync('tests/_published.json'));
          V.unlock(v,process.env.DM_PW).then(u=>V.readData(v,u.key)).then(c=>{const s=c.songs.clavelitos;const r=s.rows.find(r=>r.text==='Mocita dame un clavel,');
          console.log(JSON.stringify([s.validated,r.chords.map(c=>c.c+'@'+c.i),v.rev]))})"""], cwd=ROOT, env=env, capture_output=True, text=True)
        check("el cofre publicado lo abre la clave de usuario y trae el cambio", out.stdout.strip() == '[true,["Lam@0","MI@9","Lam@19"],2]', out.stdout.strip() or out.stderr[-200:])
        check("el cofre publicado no contiene texto en claro", "Mocita" not in vault and "34610717216" not in vault and "PRUEBA" not in vault)
    # importar las 63 canciones pendientes
    PACK = os.environ.get("DM_PACK")
    if PACK:
        pg.set_input_files("#admImpFile", PACK); pg.wait_for_timeout(2500)
        t = pg.inner_text("#admImpMsg")
        check("importar paquete: 63 canciones nuevas, las existentes intactas", "Importadas 63 canciones nuevas" in t, t[:120])
        pg.goto(URL + "#/"); pg.wait_for_timeout(300)
        check("tras importar ya no hay fichas pendientes", "ficha pendiente" not in pg.inner_text("#panel"))
        pg.goto(URL + "#/c/fonseca"); pg.wait_for_timeout(700)
        n2, mx2, bad2 = pg.evaluate(ANCH)
        check("canción importada (Fonseca) con acordes anclados", n2 > 10 and bad2 == 0, "%d acordes, máx %.2f px" % (n2, mx2))
        pg.goto(URL + "#/"); pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='#/administrar/todo'"); pg.wait_for_timeout(300)
        pg.click("#admPublish"); pg.wait_for_timeout(5000)
        check("publicar las 63 canciones importadas", "Publicado: rev. 3" in pg.inner_text("#admStatus"), pg.inner_text("#admStatus")[:80])
    # cambio de la clave de administrador, de principio a fin
    NEW = "nueva-clave-de-prueba-ronda"
    pg.click("#admPwAdmin"); pg.wait_for_timeout(200)
    pg.fill("#ovN1", NEW); pg.fill("#ovN2", NEW + "x"); pg.click("#ovNOk"); pg.wait_for_timeout(100)
    check("nueva clave: avisa si las dos casillas no coinciden", "no coinciden" in pg.inner_text("#ovNMsg"))
    pg.click('#overlay .eye[data-for="ovN2"]')
    check("botón Mostrar enseña la clave", pg.get_attribute("#ovN2", "type") == "text")
    pg.fill("#ovN2", NEW); pg.click("#ovNOk"); pg.wait_for_timeout(1500)
    pg.fill("#admCheckPw", NEW); pg.click("#admCheck"); pg.wait_for_timeout(2500)
    t = pg.inner_text("#admCheckMsg")
    check("comprobar clave nueva antes de publicar", "publicada: NO es válida" in t and "sin publicar: abre como ADMINISTRADOR" in t, t.replace("\n", " | "))
    pg.click("#admPublish"); pg.wait_for_timeout(600)
    check("cambio de clave: publicar no abre ninguna ventana de clave", pg.is_hidden("#overlay"))
    pg.wait_for_timeout(3500)
    check("publicar el cambio de clave sin escribir ninguna clave", ("Publicado: rev. 4" if os.environ.get("DM_PACK") else "Publicado: rev. 3") in pg.inner_text("#admStatus"), pg.inner_text("#admStatus")[:80])
    pg.fill("#admCheckPw", NEW); pg.click("#admCheck"); pg.wait_for_timeout(2500)
    check("tras publicar, la clave nueva abre como administrador", "publicada: abre como ADMINISTRADOR" in pg.inner_text("#admCheckMsg"))
    pg.fill("#admCheckPw", APW); pg.click("#admCheck"); pg.wait_for_timeout(2500)
    check("y la antigua ya no vale", "publicada: NO es válida" in pg.inner_text("#admCheckMsg"))
    pg.click("#admTest"); pg.wait_for_timeout(3000)
    check("el token sigue funcionando tras cambiar la clave (sin volver a guardarlo)", "Conexión correcta" in pg.inner_text("#admStatusGh"), pg.inner_text("#admStatusGh")[:80])
    pg.goto(URL + "#/"); pg.click('#tabMore'); pg.click('#tabMenu [data-tab="settings"]'); pg.click("#logout"); pg.wait_for_timeout(300)
    left = pg.evaluate("()=>[localStorage.getItem('derechoMurcia.ghtoken'),localStorage.getItem('derechoMurcia.devkey')]")
    check("cerrar sesión de administrador borra el token y la llave del dispositivo", left == [None, None])
    check("sin peticiones a terceros salvo GitHub simulado y el almacenamiento de audios", not [u for u in ext if "api.github.com" not in u and not u.startswith("https://cancionero-dm.tuna-derecho-murcia.workers.dev/")], ext[:3])
    check("sin errores de JavaScript", not errs, errs[:2])
    # manifiesto y SW
    man = pg.evaluate("()=>fetch('manifest.webmanifest').then(r=>r.json())")
    check("manifiesto instalable (standalone, iconos 192/512)", man["display"] == "standalone" and {"192x192", "512x512"} <= {i["sizes"] for i in man["icons"]})
    check("service worker activo", pg.evaluate("()=>navigator.serviceWorker.getRegistration().then(r=>!!(r&&r.active))"))
    b.close()
srv.shutdown(); shutil.rmtree(SITE, ignore_errors=True)
ok = sum(1 for r in RES if r[1]); print("\nResultado: %d/%d" % (ok, len(RES)))
json.dump([{"prueba": n, "ok": o, "detalle": str(d)} for n, o, d in RES], open(os.path.join(ROOT, "tests", "informe_pwa.json"), "w"), ensure_ascii=False, indent=1)
sys.exit(0 if ok == len(RES) else 1)
