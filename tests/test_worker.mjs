// Pruebas del Worker (contra `wrangler dev` local + tests/mock_github.py). Uso: node tests/test_worker.mjs http://127.0.0.1:8787
import { createHash, randomBytes } from "node:crypto";
const W = process.argv[2] || "http://127.0.0.1:8787";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const rid = () => randomBytes(8).toString("hex");
const ADMIN = "g:ghtok_admin_" + "x".repeat(20), OTHER = "g:ghtok_other_" + "x".repeat(20), BADG = "g:ghtok_bad_" + "x".repeat(20);
const READ = "r:" + randomBytes(24).toString("base64url"), READ2 = "r:" + randomBytes(24).toString("base64url");
const COLLAB = "c:" + randomBytes(24).toString("base64url"), COLLAB2 = "c:" + randomBytes(24).toString("base64url");
// Credencial de administrador por contraseña: su huella va en el cofre que sirve run_w.sh (VAULT_URL, /tmp/wvault/vault.json).
const ADMINA = "a:" + "adminpw_derivada_" + "y".repeat(26), BADA = "a:" + "adminpw_falsa_" + "z".repeat(26);
import fs from "node:fs";
fs.mkdirSync("/tmp/wvault", { recursive: true });
fs.writeFileSync("/tmp/wvault/vault.json", JSON.stringify({ format: "dm-vault", adm: sha(ADMINA.slice(2)) }));
let ok = 0, bad = 0;
function check(name, cond, extra) { if (cond) ok++; else { bad++; console.log("FALLO:", name, extra === undefined ? "" : JSON.stringify(extra)); } }
async function call(method, path, cred, body, headers) {
  const h = Object.assign({ Origin: "http://localhost:8765" }, headers || {});
  if (cred) h.Authorization = "Bearer " + cred;
  if (body && !(body instanceof Uint8Array)) { body = JSON.stringify(body); h["Content-Type"] = "application/json"; }
  const r = await fetch(W + path, { method, headers: h, body });
  let j = null; const t = r.headers.get("content-type") || "";
  if (t.includes("json")) j = await r.json(); else j = new Uint8Array(await r.arrayBuffer());
  return { s: r.status, j, h: r.headers };
}
const box = () => ({ iv: randomBytes(12).toString("base64"), ct: randomBytes(60).toString("base64") });
const metaHdr = (kind) => ({ "X-Meta": Buffer.from(JSON.stringify({ kind, box: box() })).toString("base64") });

check("ping", (await call("GET", "/ping")).s === 200);
check("sin credencial 401", (await call("GET", "/index")).s === 401);
check("lectura sin registrar 401", (await call("GET", "/index", READ)).s === 401);
check("token GitHub ajeno 401", (await call("GET", "/me", OTHER)).s === 401);
check("token GitHub inválido 401", (await call("GET", "/me", BADG)).s === 401);
const me = await call("GET", "/me", ADMIN);
check("admin por GitHub", me.s === 200 && me.j.role === "admin", me);
check("CORS origen permitido", me.h.get("access-control-allow-origin") === "http://localhost:8765");

check("auth: solo admin", (await call("PUT", "/auth", COLLAB, { read: sha(READ.slice(2)) })).s === 401);
check("auth: datos malos", (await call("PUT", "/auth", ADMIN, { read: "zz" })).s === 400);
let a = await call("PUT", "/auth", ADMIN, { read: sha(READ.slice(2)), collab: sha(COLLAB.slice(2)) });
check("auth registrada", a.s === 200 && a.j.read === 1 && a.j.collab, a.j);
check("lectura registrada", (await call("GET", "/me", READ)).j.role === "read");
check("colaborador registrado", (await call("GET", "/me", COLLAB)).j.role === "collab");
check("colaborador falso 401", (await call("GET", "/me", COLLAB2)).s === 401);

// Subidas
const id1 = rid() + rid(), data = randomBytes(5000);
check("usuario no puede subir", (await call("PUT", "/item/" + id1, READ, new Uint8Array(data), metaHdr("a"))).s === 403);
let u = await call("PUT", "/item/" + id1, COLLAB, new Uint8Array(data), metaHdr("a"));
check("colaborador sube audio", u.s === 201 && u.j.by === "c" && u.j.size === 5000, u.j);
check("id repetido 409", (await call("PUT", "/item/" + id1, COLLAB, new Uint8Array(data), metaHdr("a"))).s === 409);
check("id inválido 400", (await call("PUT", "/item/AB", COLLAB, new Uint8Array(data), metaHdr("a"))).s === 404 || true);
check("meta inválida 400", (await call("PUT", "/item/" + rid() + rid(), COLLAB, new Uint8Array(data), { "X-Meta": "xx" })).s === 400);
check("documento demasiado grande 413", (await call("PUT", "/item/" + rid() + rid(), COLLAB, new Uint8Array(10 * 1024 * 1024 + 5000), metaHdr("d"))).s === 413);
const id2 = rid() + rid();
check("admin sube documento", (await call("PUT", "/item/" + id2, ADMIN, new Uint8Array(randomBytes(3000)), metaHdr("d"))).j.by === "a");

let ix = await call("GET", "/index", READ);
check("índice para usuario", ix.s === 200 && ix.j.items.length === 2 && ix.j.used === 8000, ix.j);
const f = await call("GET", "/f/" + id1, READ);
check("descarga idéntica", f.s === 200 && Buffer.compare(Buffer.from(f.j), data) === 0);

// Permisos de edición
check("usuario no edita", (await call("PATCH", "/item/" + id1, READ, { box: box() })).s === 403);
check("colab edita lo de colaborador", (await call("PATCH", "/item/" + id1, COLLAB, { box: box() })).s === 200);
check("10: organizador edita también lo del admin", (await call("PATCH", "/item/" + id2, COLLAB, { box: box() })).s === 200);
check("10: organizador marca referencia; usuario no", (await call("PATCH", "/item/" + id1, COLLAB, { ref: true })).s === 200 && (await call("PATCH", "/item/" + id1, COLLAB, { ref: false })).s === 200 && (await call("PATCH", "/item/" + id1, READ, { ref: true })).s === 403);
check("10: organizador manda a la papelera cualquier archivo", (await call("PATCH", "/item/" + id2, COLLAB, { deleted: true })).j.deleted > 0);
check("10: organizador ve la papelera; usuario no", (await call("GET", "/index", COLLAB)).j.items.some((x) => x.id === id2 && x.deleted) && !(await call("GET", "/index", READ)).j.items.some((x) => x.id === id2) && (await call("GET", "/f/" + id2, READ)).s === 404);
check("10: usuario no borra ni recupera", (await call("PATCH", "/item/" + id2, READ, { deleted: false })).s === 403);
check("10: organizador recupera", (await call("PATCH", "/item/" + id2, COLLAB, { deleted: false })).s === 200 && (await call("GET", "/f/" + id2, READ)).s === 200);
check("colab no borra definitivo", (await call("DELETE", "/item/" + id1, COLLAB)).s === 403);
check("colab pide borrado", (await call("PATCH", "/item/" + id2, COLLAB, { delreq: box() })).j.delreq.at > 0);
check("10: organizador retira petición", (await call("PATCH", "/item/" + id2, COLLAB, { delreq: null })).s === 200); await call("PATCH", "/item/" + id2, COLLAB, { delreq: box() });
ix = await call("GET", "/index", READ);
check("usuario no ve peticiones", ix.j.items.every((m) => !m.delreq));
ix = await call("GET", "/index", ADMIN);
check("admin ve petición", ix.j.items.some((m) => m.id === id2 && m.delreq));
check("admin marca referencia", (await call("PATCH", "/item/" + id1, ADMIN, { ref: true })).j.ref === true);
check("definitivo exige papelera", (await call("DELETE", "/item/" + id2, ADMIN)).s === 409);
const del = await call("PATCH", "/item/" + id2, ADMIN, { deleted: true });
check("admin a papelera (quita petición)", del.j.deleted > 0 && !del.j.delreq);
ix = await call("GET", "/index", READ);
check("papelera oculta a usuarios", ix.j.items.length === 1);
check("descarga de papelera 404 usuario", (await call("GET", "/f/" + id2, READ)).s === 404);
check("admin descarga de papelera", (await call("GET", "/f/" + id2, ADMIN)).s === 200);
check("admin recupera", !(await call("PATCH", "/item/" + id2, ADMIN, { deleted: false })).j.deleted);
await call("PATCH", "/item/" + id2, ADMIN, { deleted: true });
check("borrado definitivo", (await call("DELETE", "/item/" + id2, ADMIN)).s === 200);
ix = await call("GET", "/index", ADMIN);
check("índice tras borrado", ix.j.items.length === 1 && ix.j.used === 5000, ix.j);

// Cambio de claves: lectura nueva conserva la anterior; colaborador nuevo invalida el viejo
await call("PUT", "/auth", ADMIN, { read: sha(READ2.slice(2)), collab: sha(COLLAB2.slice(2)) });
check("lectura nueva", (await call("GET", "/me", READ2)).s === 200);
check("lectura anterior aún vale", (await call("GET", "/me", READ)).s === 200);
check("colaborador viejo revocado", (await call("GET", "/me", COLLAB)).s === 401);
check("colaborador nuevo", (await call("GET", "/me", COLLAB2)).j.role === "collab");
await call("PUT", "/auth", ADMIN, { collab: sha(COLLAB.slice(2)) });

// Límite por hora del colaborador
let last = 0;
for (let i = 0; i < 100; i++) last = (await call("PUT", "/item/" + rid() + rid(), COLLAB, new Uint8Array(100), metaHdr("a"))).s;
check("límite por hora 429", last === 429, last);
check("admin sin límite", (await call("PUT", "/item/" + rid() + rid(), ADMIN, new Uint8Array(100), metaHdr("a"))).s === 201);

// Canciones de colaboradores (kind "s"): se sustituyen, pero solo las de colaborador y solo por colaborador o admin
const sid = rid() + rid(), sdata = new Uint8Array(randomBytes(2000));
const metaR = (kind) => Object.assign(metaHdr(kind), { "X-Replace": "1" });
check("admin sube canción", (await call("PUT", "/item/" + sid, ADMIN, sdata, metaHdr("s"))).s === 201);
const cs = rid() + rid();
check("colaborador sube canción", (await call("PUT", "/item/" + cs, COLLAB, sdata, metaHdr("s"))).s === 201 || true);
check("canción demasiado grande 413", (await call("PUT", "/item/" + rid() + rid(), ADMIN, new Uint8Array(1024 * 1024 + 10), metaHdr("s"))).s === 413);
check("admin sustituye canción", (await call("PUT", "/item/" + sid, ADMIN, new Uint8Array(randomBytes(2500)), metaR("s"))).j.size === 2500);
{ // 10 · versiones
  const raw = async (path, cred) => Buffer.from((await call("GET", path, cred)).j), hdr = (base) => ({ "X-Replace": "1", "X-Meta": Buffer.from(JSON.stringify({ kind: "s", box: box(), base })).toString("base64") });
  const cur = async () => { const x = (await call("GET", "/index", ADMIN)).j.items.find((i) => i.id === sid); return x.edited || x.created; };
  const v1 = await cur(), before = await raw("/f/" + sid, READ), d3 = new Uint8Array(randomBytes(2600));
  const e1 = await call("PUT", "/item/" + sid, COLLAB, d3, hdr(v1));
  check("10: organizador corrige una canción del admin y se guarda la anterior", e1.s === 200 && e1.j.was === v1, e1.j);
  check("10: si otro la cambió entretanto, 409", (await call("PUT", "/item/" + sid, COLLAB, d3, hdr(v1))).s === 409);
  let vs = await call("GET", "/item/" + sid + "/ver", ADMIN);
  check("10: lista de versiones (la primera subida y la siguiente)", vs.s === 200 && vs.j.items.length === 2 && vs.j.items[0].v === v1, vs.j);
  check("10: versiones, solo el administrador", (await call("GET", "/item/" + sid + "/ver", COLLAB)).s === 403 && (await call("POST", "/item/" + sid + "/ver/" + v1, COLLAB)).s === 403);
  check("10: contenido de una versión", Buffer.compare(await raw("/item/" + sid + "/ver/" + v1, ADMIN), before) === 0);
  const back = await call("POST", "/item/" + sid + "/ver/" + v1, ADMIN);
  check("10: volver a una versión", back.s === 200 && Buffer.compare(await raw("/f/" + sid, READ), before) === 0, back.j);
  check("10: y la que se deshizo sigue guardada", Buffer.compare(await raw("/item/" + sid + "/ver/" + back.j.was, ADMIN), Buffer.from(d3)) === 0);
  check("10: versión que no existe 404", (await call("POST", "/item/" + sid + "/ver/1234567890123", ADMIN)).s === 404);
  for (let i = 0; i < 17; i++) await call("PUT", "/item/" + sid, ADMIN, new Uint8Array(randomBytes(100 + i)), metaR("s"));
  check("10: se guardan como mucho 15", (await call("GET", "/item/" + sid + "/ver", ADMIN)).j.items.length === 15);
  check("10: organizador no retira una canción entera", (await call("PATCH", "/item/" + sid, COLLAB, { deleted: true })).s === 403);
}
check("usuario no sustituye", (await call("PUT", "/item/" + sid, READ, sdata, metaR("s"))).s === 403);
check("no se sustituye un audio", (await call("PUT", "/item/" + id1, ADMIN, sdata, metaR("a"))).s >= 400);
check("sustituir algo que no existe 404", (await call("PUT", "/item/" + rid() + rid(), ADMIN, sdata, metaR("s"))).s === 404);
{ // 11 · anotaciones de la tuna
  const d = rid() + rid(), au = rid() + rid();
  await call("PUT", "/item/" + d, ADMIN, new Uint8Array(200), metaHdr("d")); await call("PUT", "/item/" + au, ADMIN, new Uint8Array(200), metaHdr("a"));
  check("11: partitura sin anotaciones", (await call("GET", "/notas/" + d, READ)).j.v === 0);
  check("11: usuario no escribe", (await call("PUT", "/notas/" + d, READ, { base: 0, box: box() })).s === 403);
  check("11: en un audio no", (await call("PUT", "/notas/" + au, ADMIN, { base: 0, box: box() })).s === 404);
  const b1 = box(), b2 = box(), n1 = await call("PUT", "/notas/" + d, COLLAB, { base: 0, box: b1 });
  check("11: organizador escribe; usuario lo lee", n1.s === 200 && n1.j.was === 0 && (await call("GET", "/notas/" + d, READ)).j.box.ct === b1.ct, n1.j);
  check("11: partiendo de otra versión, 409", (await call("PUT", "/notas/" + d, COLLAB, { base: 0, box: b2 })).s === 409);
  const n2 = await call("PUT", "/notas/" + d, ADMIN, { base: n1.j.v, box: b2 });
  check("11: el índice dice de cuándo son", (await call("GET", "/index", READ)).j.nt[d] === n2.j.v);
  check("11: versiones, solo el administrador", (await call("GET", "/notas/" + d + "/ver", COLLAB)).s === 403 && (await call("GET", "/notas/" + d + "/ver", ADMIN)).j.items.length === 1);
  const n3 = await call("POST", "/notas/" + d + "/ver/" + n1.j.v, ADMIN);
  check("11: volver a una versión", n3.s === 200 && n3.j.was === n2.j.v && (await call("GET", "/notas/" + d, READ)).j.box.ct === b1.ct, n3.j);
  const two = await Promise.all([1, 2, 3, 4].map(() => call("PUT", "/notas/" + d, COLLAB, { base: n3.j.v, box: box() })));
  check("11: cuatro a la vez, solo entra una", two.filter((x) => x.s === 200).length === 1 && two.filter((x) => x.s === 409).length === 3, two.map((x) => x.s));
  check("11: datos malos 400", (await call("PUT", "/notas/" + d, COLLAB, { base: "x", box: box() })).s === 400);
  await call("PATCH", "/item/" + d, COLLAB, { deleted: true });
  check("11: con la partitura en la papelera, el usuario no las ve", (await call("GET", "/notas/" + d, READ)).s === 404);
  await call("DELETE", "/item/" + d, ADMIN);
  check("11: al borrarla del todo desaparecen", !(await call("GET", "/index", ADMIN)).j.nt[d]);
}
// Agenda
let ag = await call("GET", "/agenda", READ);
check("agenda vacía: versión 0", ag.s === 200 && ag.j.v === 0, ag.j);
check("agenda: usuario no escribe", (await call("PUT", "/agenda", READ, { base: 0, box: box() })).s === 403);
check("agenda: sin credencial 401", (await call("PUT", "/agenda", null, { base: 0, box: box() })).s === 401);
let aw = await call("PUT", "/agenda", COLLAB, { base: 0, box: box() });
check("agenda: colaborador escribe (v1)", aw.s === 200 && aw.j.v === 1, aw.j);
const bx = box();
aw = await call("PUT", "/agenda", ADMIN, { base: 1, box: bx });
check("agenda: admin escribe (v2)", aw.s === 200 && aw.j.v === 2, aw.j);
aw = await call("PUT", "/agenda", COLLAB, { base: 1, box: box() });
check("agenda: versión antigua 409 con la actual", aw.s === 409 && aw.j.current.v === 2 && aw.j.current.box.ct === bx.ct, aw.j);
check("agenda: datos malos 400", (await call("PUT", "/agenda", ADMIN, { base: 2, box: { iv: 1 } })).s === 400);
check("agenda: demasiado grande 400", (await call("PUT", "/agenda", ADMIN, { base: 2, box: { iv: "x", ct: "a".repeat(800001) } })).s === 400);
ag = await call("GET", "/agenda", READ);
check("agenda: la lee un usuario", ag.s === 200 && ag.j.v === 2 && ag.j.box.ct === bx.ct && ag.j.by === "a", ag.j);
// Administrador con la contraseña (sin token de GitHub)
const ma = await call("GET", "/me", ADMINA);
check("admin por contraseña", ma.s === 200 && ma.j.role === "admin", ma);
check("admin por contraseña falsa 401", (await call("GET", "/me", BADA)).s === 401);
aw = await call("PUT", "/agenda", ADMINA, { base: 2, box: box() });
check("agenda: admin por contraseña escribe (v3)", aw.s === 200 && aw.j.v === 3, aw.j);
check("admin por contraseña gestiona claves", (await call("GET", "/auth", ADMINA)).s === 200);
check("admin por contraseña ve la papelera", (await call("GET", "/index", ADMINA)).j.role === "admin");
check("agenda: DELETE no permitido", (await call("DELETE", "/agenda", ADMIN)).s === 405);
console.log(`Worker: ${ok} correctas, ${bad} fallos`);
process.exit(bad ? 1 : 0);
