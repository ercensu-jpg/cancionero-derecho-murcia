// Pruebas del Worker 5: tablón de avisos, suscripciones, envío cifrado (se descifra aquí como lo haría el móvil),
// firma VAPID, tandas de 40, recordatorios a las 19:00 y permisos.
// Uso: node tests/test_push.mjs http://127.0.0.1:8787   (con PUSH_TEST_HOST=127.0.0.1:8792 y --test-scheduled)
import http from "node:http";
import crypto from "node:crypto";
const API = process.argv[2] || "http://127.0.0.1:8787";
const S = crypto.webcrypto.subtle, te = new TextEncoder(), td = new TextDecoder();
const RES = [];
const check = (n, ok, d) => { RES.push(!!ok); console.log((ok ? "  OK  " : "  FALLO ") + n + (d !== undefined ? "  · " + (typeof d === "string" ? d : JSON.stringify(d)).slice(0, 160) : "")); };
const b64u = (b) => Buffer.from(b).toString("base64url"), unb = (s) => new Uint8Array(Buffer.from(s, "base64url"));
const hex = (s) => crypto.createHash("sha256").update(s).digest("hex");

// credenciales: lectura y colaborador registrados como en las pruebas del Worker (auth.json lo pone el administrador con token de GitHub simulado)
const GH = "g:ghtok_admin_" + "x".repeat(20);
const READ = "prueba-lectura-" + "r".repeat(20), COL = "prueba-colab-" + "c".repeat(20);
async function call(method, path, cred, body, raw) {
  const h = {}; if (cred) h.Authorization = "Bearer " + cred; if (body) h["Content-Type"] = "application/json";
  const r = await fetch(API + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const j = raw ? null : await r.json().catch(() => null);
  return { s: r.status, j };
}

// --- servicio de notificaciones simulado: guarda lo que recibe
const got = []; let gone = new Set();
const srv = http.createServer((req, res) => {
  const ch = []; req.on("data", (c) => ch.push(c)).on("end", () => {
    const id = req.url.slice(1);
    got.push({ id, headers: req.headers, body: Buffer.concat(ch) });
    res.writeHead(gone.has(id) ? 410 : 201); res.end();
  });
});
await new Promise((r) => srv.listen(8792, "127.0.0.1", r));

// --- un «móvil»: claves ECDH y secreto auth; descifra como el navegador (RFC 8291)
async function phone(id) {
  const kp = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await S.exportKey("raw", kp.publicKey)), auth = crypto.randomBytes(16);
  return { id, kp, pub, auth, sub: { endpoint: "http://127.0.0.1:8792/" + id, keys: { p256dh: b64u(pub), auth: b64u(auth) } } };
}
async function hk(salt, ikm, info, n) { const k = await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]); return new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, n * 8)); }
async function decrypt(ph, body) {
  const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idl = body[20], asPub = body.subarray(21, 21 + idl), ct = body.subarray(21 + idl);
  const asKey = await S.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await S.deriveBits({ name: "ECDH", public: asKey }, ph.kp.privateKey, 256));
  const ikm = await hk(ph.auth, ecdh, Buffer.concat([te.encode("WebPush: info\0"), ph.pub, asPub]), 32);
  const cek = await hk(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const k = await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const pt = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, k, ct));
  if (pt[pt.length - 1] !== 2) throw new Error("delimitador");
  return { rs, msg: JSON.parse(td.decode(pt.subarray(0, pt.length - 1))) };
}
async function vapidOK(h, pubKey) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h.authorization || ""); if (!m || m[2] !== pubKey) return false;
  const [a, b, c] = m[1].split("."), claims = JSON.parse(Buffer.from(b, "base64url"));
  const k = await S.importKey("raw", unb(pubKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const ok = await S.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb(c), te.encode(a + "." + b));
  return ok && claims.aud === "http://127.0.0.1:8792" && claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86400 && /^https:|^mailto:/.test(claims.sub);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// --- preparación: el administrador (token de GitHub simulado) registra lectura y colaborador
let r = await call("PUT", "/auth", GH, { read: hex(READ), collab: hex(COL) });
check("el administrador registra lectura y colaborador", r.s === 200, r);
const RD = "r:" + READ, CO = "c:" + COL;

// --- claves
r = await call("GET", "/push/key", RD); const PUB = r.j && r.j.key;
check("clave pública de notificaciones (generada por el Worker)", r.s === 200 && /^[A-Za-z0-9_-]{87}$/.test(PUB || ""), PUB && PUB.slice(0, 12));
r = await call("GET", "/push/key", RD); check("la clave es siempre la misma", r.j.key === PUB);
r = await call("GET", "/push/key", null); check("sin credencial no responde", r.s === 401);

// --- suscribirse
const A = await phone("movilA"), B = await phone("movilB");
r = await call("PUT", "/push/sub", RD, { sub: A.sub }); check("un tuno (lectura) activa los avisos", r.s === 201, r);
r = await call("PUT", "/push/sub", RD, { sub: A.sub }); check("activarlos otra vez no duplica", r.s === 200);
r = await call("PUT", "/push/sub", RD, { sub: B.sub }); check("segundo móvil", r.s === 201);
r = await call("PUT", "/push/sub", RD, { sub: Object.assign({}, A.sub, { endpoint: "https://evil.example.com/x" }) }); check("no admite direcciones que no son de un servicio de notificaciones", r.s === 400);
r = await call("PUT", "/push/sub", null, { sub: A.sub }); check("sin credencial no se suscribe", r.s === 401);
r = await call("GET", "/push/count", RD); check("un tuno no ve el recuento", r.s === 403);
r = await call("GET", "/push/count", CO); check("el colaborador ve 2 móviles con avisos", r.s === 200 && r.j.n === 2, r.j);

// --- probar en este móvil
got.length = 0;
r = await call("POST", "/push/test", RD, { endpoint: A.sub.endpoint }); await wait(300);
check("«Probar en este móvil» manda solo a ese móvil", r.s === 200 && got.length === 1 && got[0].id === "movilA", { s: r.s, n: got.length });
let d = await decrypt(A, got[0].body);
check("el móvil descifra la prueba", /funcionan/.test(d.msg.body), d.msg);
check("firma VAPID válida (Apple/Google la exigen)", await vapidOK(got[0].headers, PUB));
check("cabeceras: aes128gcm, TTL y urgencia", got[0].headers["content-encoding"] === "aes128gcm" && +got[0].headers.ttl > 0 && got[0].headers.urgency === "high", got[0].headers);

// --- avisos
const box = { iv: "aaaaaaaaaaaaaaaa", ct: "bbbbbbbbbbbbbbbbbbbbbbbbbbbb" }, exp = Date.now() + 3 * 86400000;
r = await call("POST", "/avisos", RD, { box, exp }); check("un tuno no puede publicar avisos", r.s === 403);
got.length = 0;
r = await call("POST", "/avisos", CO, { box, exp }); await wait(300);
check("el colaborador publica un aviso solo en el tablón (sin notificación)", r.s === 201 && got.length === 0 && r.j.push === null, r.j);
const id1 = r.j.id;
r = await call("POST", "/avisos", CO, { box, exp, push: { body: "El jueves se ensaya a las 21:00" } }); await wait(300);
check("…y otro con notificación: llega a los 2 móviles", r.s === 201 && r.j.push.ok === 2 && got.length === 2, r.j);
d = await decrypt(B, got.find((g) => g.id === "movilB").body);
check("el texto llega bien y abre el inicio", d.msg.body === "El jueves se ensaya a las 21:00" && d.msg.url === "#/inicio" && /Aviso/.test(d.msg.title), d.msg);
const id2 = r.j.id;
r = await call("GET", "/avisos", RD); check("un tuno lee el tablón (2 avisos, cifrados)", r.s === 200 && r.j.items.length === 2 && r.j.items[0].box.ct === box.ct, r.j.items.map((x) => x.id));
r = await call("POST", "/avisos", CO, { box, exp: Date.now() - 1000 }); check("no admite avisos ya caducados", r.s === 400);
r = await call("POST", "/avisos", CO, { box, exp: Date.now() + 400 * 86400000 }); check("ni de más de 6 meses", r.s === 400);
r = await call("DELETE", "/avisos/" + id2, RD); check("un tuno no borra avisos", r.s === 403);
r = await call("DELETE", "/avisos/" + id2, CO); check("un colaborador borra cualquier aviso", r.s === 200);
r = await call("GET", "/avisos", RD); check("queda 1", r.j.items.length === 1 && r.j.items[0].id === id1);

// --- suscripción caducada: se borra sola
gone.add("movilB"); got.length = 0;
r = await call("POST", "/avisos", GH, { box, exp, push: { body: "Prueba" } }); await wait(300);
check("el administrador también publica; el móvil dado de baja (410) se borra", r.s === 201 && r.j.push.ok === 1 && r.j.push.gone === 1, r.j);
r = await call("GET", "/push/count", CO); check("quedan 1 móvil", r.j.n === 1, r.j);
gone.clear();

// --- desactivar
r = await call("DELETE", "/push/sub", RD, { endpoint: A.sub.endpoint }); r = await call("GET", "/push/count", CO);
check("desactivar los avisos en un móvil", r.j.n === 0);

// --- tandas: 45 móviles (más de 40 por invocación)
const many = []; for (let i = 0; i < 45; i++) many.push(await phone("m" + i));
for (const ph of many) await call("PUT", "/push/sub", RD, { sub: ph.sub });
got.length = 0;
r = await call("POST", "/avisos", GH, { box, exp, push: { body: "A todos" } }); await wait(1500);
const ids = new Set(got.map((g) => g.id));
check("45 móviles: llega a todos (tanda de 40 + tanda aparte)", r.j.push.ok === 45 && ids.size === 45 && got.length === 45, { push: r.j.push, recibidos: got.length });
d = await decrypt(many[44], got.find((g) => g.id === "m44").body); check("el último de la 2.ª tanda descifra bien", d.msg.body === "A todos");
r = await call("POST", "/push/_batch", RD, { keys: [], payload: {} }); check("la llamada interna de tandas no se puede usar desde fuera", r.s === 403);
r = await fetch(API + "/push/_batch", { method: "POST", headers: { "X-Internal": "x", "Content-Type": "application/json" }, body: "{}" }); check("…ni sin credencial", r.status === 403);

// --- recordatorios
const now = Date.now();
const items = [
  { id: "r-2026-12-31@pasado", at: now - 8 * 3600000, body: "viejo (más de 6 h): no se manda", url: "#/ev/r-x" },
  { id: "r-hoy", at: now - 60000, title: "Recordatorio · TunApp", body: "🎸 Mañana ensayo a las 21:15 en el Centro Cultural de El Palmar", url: "#/ev/r-2027-01-07" },
  { id: "e-futuro", at: now + 86400000, body: "aún no", url: "#/ev/e-1" },
];
r = await call("PUT", "/push/rem", RD, { av: 3, until: now + 100 * 86400000, items }); check("un tuno no programa recordatorios", r.s === 403);
r = await call("PUT", "/push/rem", CO, { av: 3, until: now + 100 * 86400000, items: [{ id: "x", at: "mañana", body: "" }] }); check("datos incorrectos se rechazan", r.s === 400);
r = await call("PUT", "/push/rem", CO, { av: 3, until: now + 100 * 86400000, items }); check("el colaborador guarda los recordatorios", r.s === 200 && r.j.n === 3);
r = await call("GET", "/push/rem", CO); check("versión de agenda y horizonte", r.j.av === 3 && r.j.until > now);
r = await call("GET", "/push/count", CO); check("el recuento muestra el próximo recordatorio", r.j.rem.n === 1 && /aún no/.test(r.j.rem.next.body), r.j.rem);
got.length = 0;
let sc = await fetch(API + "/__scheduled?cron=0+17+*+*+*"); await wait(2500);
const remGot = got.filter((g) => g.id === "m3");
check("la tarea programada envía solo el que toca (a los 45 móviles)", got.length === 45 && remGot.length === 1, { s: sc.status, recibidos: got.length });
d = await decrypt(many[3], remGot[0].body);
check("texto del recordatorio y enlace al evento", d.msg.body === items[1].body && d.msg.url === "#/ev/r-2027-01-07" && d.msg.tag === "rem-r-hoy", d.msg);
got.length = 0; await fetch(API + "/__scheduled?cron=0+18+*+*+*"); await wait(1500);
check("a la hora siguiente no se repite", got.length === 0, got.length);

srv.close();
console.log("\nWorker 5 (avisos): " + RES.filter(Boolean).length + " de " + RES.length + " correctas");
process.exit(RES.every(Boolean) ? 0 : 1);
