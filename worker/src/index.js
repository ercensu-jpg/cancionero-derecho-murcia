/* Worker del cancionero: guarda audios y documentos (cifrados en el móvil) en R2 y controla quién puede qué.
 *
 * Nunca ve el contenido: los archivos y sus datos (título, canción…) llegan ya cifrados con la clave del cancionero.
 * Solo guarda en claro lo imprescindible para aplicar permisos: tipo (a = audio, d = documento, s = canción), tamaño, fecha,
 * quién lo subió (c = colaborador, a = administrador), referencia, borrado y petición de borrado.
 *
 * Credenciales (cabecera Authorization: Bearer <rol>:<valor>):
 *   r:<token de lectura>   — derivado en el móvil de la clave del cancionero; aquí solo se guarda su SHA-256.
 *   c:<credencial colab.>  — derivada de la clave de colaborador; aquí solo su SHA-256. Incluye lectura.
 *   g:<token de GitHub>    — administrador: se comprueba con GitHub que el token es del dueño del repositorio.
 *   a:<credencial admin.>  — administrador: derivada de la contraseña de administrador; se compara su SHA-256 con la huella
 *                            «adm» del cofre publicado (data/vault.json). Si cambia la contraseña y se publica, la anterior deja de valer.
 *
 * Objetos en R2:  f/<id> (archivo cifrado)  ·  m/<id>.json (datos)  ·  sys/index.json (índice)  ·  sys/auth.json (hashes)
 *                 sys/agenda.json (agenda cifrada: ensayos y eventos; versión v)  ·  sys/agenda-prev.json (la anterior)
 *                 sys/avisos.json (tablón: avisos cifrados con caducidad)
 *                 push/<hash>.json (suscripción de un móvil a las notificaciones: dirección del servicio y claves públicas)
 *                 sys/rem.json (recordatorios programados: fecha, hora y lugar de los próximos eventos, EN CLARO porque los envía
 *                 el propio Worker a las 19:00 del día anterior)  ·  sys/rem-sent.json (los ya enviados)
 *
 *                 sys/vapid.json (claves de las notificaciones, generadas aquí; la privada no sale de Cloudflare)
 *                 sys/cal.json (enlace secreto del calendario)  ·  sys/cal-data.json (6: fecha, hora, lugar y nombre de los ensayos
 *                 y eventos, EN CLARO, para el calendario suscrito)  ·  sys/cambios.json (cuándo se avisó de cambios: límite diario)
 *                 sync/<huella>/<cosa> (7: «Mi código»: notas, favoritas y repertorios de cada uno, cifrados con SU código; ni la
 *                 huella ni el contenido dicen de quién son, y aquí no se pueden leer)
 *                 sys/users.json (8: motes, cifrados con la clave del cancionero; la llave de cada uno, solo como huella)
 *                 (9: en users.json, c = colaborador nombrado por el administrador; seen = último día que entró, solo el día)
 *                 sys/log.json (9: últimos cambios de colaboradores y administrador; el texto, cifrado)
 *                 h/<id>/<fecha>.bin y .json (10: versiones anteriores de una canción o corrección, cifradas, para poder volver atrás)
 *                 nt/<id>.json (11: anotaciones de la tuna sobre una partitura, cifradas)  ·  nh/<id>/<v>.json (las 15 versiones anteriores)
 *                 sys/nt.json (11: qué partituras tienen anotaciones de la tuna y de cuándo son)
 *                 asis/<evento>/<tuno> (8: asistencia: s, n o q; se borra a los 200 días)
 * Notificaciones (5): el texto de un aviso que se manda al móvil pasa en claro por el Worker solo para cifrarlo para cada
 * móvil (no se guarda); el tablón sigue cifrado. El servicio de notificaciones (Apple, Google…) recibe el mensaje cifrado.
 */
import { send, keys } from "./webpush.js";
import { ics } from "./ical.js";
const MB = 1024 * 1024;
const LIMIT = { a: 20 * MB + 4096, d: 10 * MB + 4096, s: 1 * MB };   // + margen del cifrado; s = canción (JSON)
const QUOTA = 9 * 1000 * MB;                              // ~9 GB: por debajo de los 10 GB gratuitos
const COLLAB_PER_HOUR = 100, KEEP_VERS = 15;   // 10: subidas por hora entre todos los organizadores; versiones anteriores que se guardan de cada canción
const TRASH_DAYS = 30;
const ID = /^[a-z0-9]{12,32}$/;
const VERSION = "11";
const NOTES_MAX = 2000000;   // 11: anotaciones de la tuna en una partitura (texto cifrado)
const AGENDA_MAX = 800000;   // tamaño máximo del texto cifrado de la agenda (~600 KB de datos)
const AVISOS_MAX = 60, AVISO_DAYS = 180, COLLAB_PUSH_DAY = 10, SUBS_MAX = 600, BATCH = 40, REM_MAX = 400;
// Servicios de notificaciones admitidos (no se envía a otras direcciones)
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|[a-z0-9.-]*\.push\.apple\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9.-]*\.notify\.windows\.com|[a-z0-9.-]*\.push\.samsung\.com)$/;

const te = new TextEncoder();
async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", te.encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const ghCache = new Map();
const vaultCache = { at: 0, adm: null };   // huella de administrador del cofre publicado (se relee cada 5 min o si no coincide, como mucho cada 30 s)
async function admHash(env, fresh) {
  const now = Date.now();
  if (now - vaultCache.at < (fresh ? 30000 : 300000)) return vaultCache.adm;
  if (!env.VAULT_URL) return null;
  const r = await fetch(env.VAULT_URL + "?w=" + Math.floor(now / 30000), { headers: { "User-Agent": "cancionero-dm" } }).catch(() => null);
  if (r && r.ok) {
    const v = await r.json().catch(() => null);
    if (v) { vaultCache.adm = typeof v.adm === "string" && /^[0-9a-f]{64}$/.test(v.adm) ? v.adm : null; vaultCache.at = now; }
  }
  return vaultCache.adm;
}   // hash del token -> caducidad (ms); evita preguntar a GitHub en cada petición

function cors(env, req) {
  const o = req.headers.get("Origin") || "";
  const ok = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    "Access-Control-Allow-Origin": ok.includes(o) ? o : ok[0] || "null",
    "Access-Control-Allow-Methods": "GET,PUT,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Meta,X-Replace,X-User",
    "Access-Control-Expose-Headers": "X-V",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
function json(data, status, h) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, h) });
}
const fail = (status, error, h) => json({ error }, status, h);

async function getJSON(env, key) { const o = await env.BUCKET.get(key); return o ? o.json() : null; }
const putJSON = (env, key, v) => env.BUCKET.put(key, JSON.stringify(v), { httpMetadata: { contentType: "application/json" } });

async function role(env, req) {
  const a = req.headers.get("Authorization") || "";
  const m = /^Bearer ([rcgau]):(.{16,400})$/.exec(a);
  if (!m) return null;
  const [, kind, val] = m;
  if (kind === "g") {
    const h = await sha("g" + val), now = Date.now();
    if ((ghCache.get(h) || 0) > now) return "admin";
    const r = await fetch((env.GH_API || "https://api.github.com") + "/user", {
      headers: { Authorization: "Bearer " + val, "User-Agent": "cancionero-dm", Accept: "application/vnd.github+json" },
    }).catch(() => null);
    if (!r || !r.ok) return null;
    const u = await r.json().catch(() => ({}));
    if (String(u.login || "").toLowerCase() !== String(env.OWNER || "").toLowerCase()) return null;
    ghCache.set(h, now + 10 * 60 * 1000);
    return "admin";
  }
  if (kind === "a") {
    const h = await sha(val);
    let adm = await admHash(env, false);
    if (adm !== h) adm = await admHash(env, true);
    return adm && adm === h ? "admin" : null;
  }
  if (kind === "u") {          // 9: tuno nombrado colaborador: entra con la llave de su mote; si deja de serlo, deja de valer al momento
    if (!/^[0-9a-f]{64}$/.test(val)) return null;
    const h = await sha("llave" + val), l = ((await getJSON(env, "sys/users.json")) || { items: [] }).items;
    return l.some((x) => x.h === h && x.c) ? "collab" : null;
  }
  const auth = (await getJSON(env, "sys/auth.json")) || {};
  const h = await sha(val);
  if (kind === "c") return auth.collab && auth.collab === h ? "collab" : null;
  return (auth.read || []).includes(h) ? "read" : null;
}
const can = { read: 1, collab: 2, admin: 3 };

async function rebuild(env) {
  const items = [];
  let cursor;
  do {
    const l = await env.BUCKET.list({ prefix: "m/", cursor, limit: 1000 });
    const got = await Promise.all(l.objects.map((o) => getJSON(env, o.key)));
    got.forEach((m) => m && items.push(m));
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  const limit = Date.now() - TRASH_DAYS * 86400000, keep = [];
  for (const m of items) {
    if (m.deleted && m.deleted < limit) { await env.BUCKET.delete(["f/" + m.id, "m/" + m.id + ".json"]); if (m.kind === "s") await dropVersions(env, m.id); if (m.kind === "d") await dropNotes(env, m.id); continue; }
    keep.push(m);
  }
  keep.sort((a, b) => a.created - b.created);
  const idx = { v: 1, updated: Date.now(), used: keep.reduce((s, m) => s + (m.size || 0), 0), items: keep };
  await putJSON(env, "sys/index.json", idx);
  return idx;
}
/* 10 · Versiones anteriores de una canción: antes de sustituirla se guarda la que había. */
async function versions(env, id) {
  const l = await env.BUCKET.list({ prefix: "h/" + id + "/" });
  return l.objects.filter((o) => o.key.endsWith(".json")).map((o) => +o.key.slice(id.length + 3, -5)).sort((a, b) => b - a);
}
const verKeys = (id, v) => ["h/" + id + "/" + v + ".bin", "h/" + id + "/" + v + ".json"];
async function dropVersions(env, id) { const l = await versions(env, id); if (l.length) await env.BUCKET.delete(l.flatMap((v) => verKeys(id, v))); }
async function keepVersion(env, meta) {
  const f = await env.BUCKET.get("f/" + meta.id); if (!f) return 0;
  const v = meta.edited || meta.created, k = verKeys(meta.id, v);
  await env.BUCKET.put(k[0], await f.arrayBuffer());
  await putJSON(env, k[1], { v, box: meta.box, size: meta.size });
  const old = (await versions(env, meta.id)).slice(KEEP_VERS);
  if (old.length) await env.BUCKET.delete(old.flatMap((x) => verKeys(meta.id, x)));
  return v;
}
/* 11 · Anotaciones de la tuna: una capa por partitura. */
async function noteVers(env, id) { const l = await env.BUCKET.list({ prefix: "nh/" + id + "/" }); return l.objects.map((o) => +o.key.slice(id.length + 4, -5)).sort((a, b) => b - a); }
async function noteMark(env, id, v) { return update(env, "sys/nt.json", {}, (cur) => { const n = Object.assign({}, cur); if (v) n[id] = Math.max(v, n[id] || 0); else delete n[id]; return n; }); }
async function dropNotes(env, id) {
  const l = (await noteVers(env, id)).map((v) => "nh/" + id + "/" + v + ".json");
  await env.BUCKET.delete(l.concat(["nt/" + id + ".json"]));
  if (((await getJSON(env, "sys/nt.json")) || {})[id]) await noteMark(env, id, 0);
}
/* Guarda una versión nueva partiendo de la actual (base). Devuelve null si otro la cambió entretanto. */
async function putNote(env, id, base, box, by) {
  const key = "nt/" + id + ".json", o = await env.BUCKET.get(key), cur = o ? await o.json() : null;
  if ((cur ? cur.v : 0) !== base) return null;
  if (cur) await putJSON(env, "nh/" + id + "/" + cur.v + ".json", cur);
  const nx = { v: Math.max(Date.now(), base + 1), by, box: { iv: box.iv, ct: box.ct } };
  if (!(await env.BUCKET.put(key, JSON.stringify(nx), { onlyIf: o ? { etagMatches: o.etag } : { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } }))) return null;
  await noteMark(env, id, nx.v);
  const old = (await noteVers(env, id)).slice(KEEP_VERS);
  if (old.length) await env.BUCKET.delete(old.map((v) => "nh/" + id + "/" + v + ".json"));
  return { v: nx.v, was: base };
}
async function index(env) { return (await getJSON(env, "sys/index.json")) || rebuild(env); }
function view(idx, r) {
  // Los usuarios no ven la papelera ni las peticiones de borrado. Los organizadores ven la papelera de archivos (10), no la de canciones.
  const items = r === "admin" ? idx.items : r === "collab" ? idx.items.filter((m) => !m.deleted || m.kind !== "s") : idx.items.filter((m) => !m.deleted).map((m) => Object.assign({}, m, { delreq: undefined }));
  return { items, used: idx.used, quota: QUOTA, role: r, version: VERSION };
}
function validBox(b, max) {
  return b && typeof b.iv === "string" && typeof b.ct === "string" && b.iv.length < 40 && b.ct.length < (max || 8000);
}

/* ---------------------------------------------------------------- notificaciones */
function pushHostOK(env, endpoint) {
  let u; try { u = new URL(endpoint); } catch (e) { return false; }
  if (env.PUSH_TEST_HOST && u.host === env.PUSH_TEST_HOST) return true;       // solo en las pruebas locales
  return u.protocol === "https:" && PUSH_HOSTS.test(u.hostname);
}
function validSub(env, s) {
  return s && typeof s.endpoint === "string" && s.endpoint.length < 1000 && pushHostOK(env, s.endpoint) && s.keys &&
    typeof s.keys.p256dh === "string" && /^[A-Za-z0-9_-]{80,100}$/.test(s.keys.p256dh) && typeof s.keys.auth === "string" && /^[A-Za-z0-9_-]{16,32}$/.test(s.keys.auth);
}
async function subs(env) {
  const out = []; let cursor;
  do {
    const l = await env.BUCKET.list({ prefix: "push/", cursor, limit: 1000 });
    const got = await Promise.all(l.objects.map((o) => getJSON(env, o.key).then((v) => v && Object.assign(v, { key: o.key }))));
    got.forEach((v) => v && v.sub && out.push(v));
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  return out;
}
/* Envía a una lista de suscripciones (como mucho BATCH por invocación: el plan gratuito permite 50 conexiones salientes);
   borra las caducadas. */
async function sendList(env, list, payload, ttl) {
  let ok = 0, gone = 0, bad = 0;
  await Promise.all(list.map(async (s) => {
    const st = await send(env, s.sub, payload, ttl);
    if (st >= 200 && st < 300) ok++;
    else if (st === 404 || st === 410) { gone++; await env.BUCKET.delete(s.key); }
    else bad++;
  }));
  return { ok, gone, bad };
}
async function sendAll(env, payload, ttl, only) {
  let list = await subs(env);
  if (only) list = list.filter((s) => s.sub.endpoint === only);
  const tot = { ok: 0, gone: 0, bad: 0, n: list.length };
  const add = (r) => { tot.ok += r.ok || 0; tot.gone += r.gone || 0; tot.bad += r.bad || 0; };
  const chunks = []; for (let i = 0; i < list.length; i += BATCH) chunks.push(list.slice(i, i + BATCH));
  if (!chunks.length) return tot;
  add(await sendList(env, chunks[0], payload, ttl));
  // El resto, cada tanda en una invocación nueva del propio Worker (enlace SELF), con su propio cupo de conexiones.
  for (const c of chunks.slice(1)) {
    if (!env.SELF) { tot.bad += c.length; continue; }
    const r = await env.SELF.fetch("https://self/push/_batch", { method: "POST", headers: { "X-Internal": await internal(env), "Content-Type": "application/json" },
      body: JSON.stringify({ keys: c.map((s) => s.key), payload, ttl }) }).then((x) => x.json()).catch(() => ({ bad: c.length }));
    add(r);
  }
  return tot;
}
async function internal(env) { return sha("batch" + JSON.stringify((await keys(env)).jwk)); }
function madridHour(ms) { return +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23" }).format(new Date(ms)); }
/* Recordatorios: a las 19:00 (hora de Murcia) se envían los que ya tocan y no se han enviado. Si el Worker estuvo parado,
   los atrasados de más de 6 h ya no se mandan. */
async function reminders(env, now) {
  const rem = await getJSON(env, "sys/rem.json"), sent = (await getJSON(env, "sys/rem-sent.json")) || {};
  if (!rem || !Array.isArray(rem.items)) return { due: 0 };
  const due = rem.items.filter((x) => x.at <= now && x.at > now - 6 * 3600000 && !sent[x.id]);
  const res = { due: due.length, sent: [] };
  for (const x of due) {
    const r = await sendAll(env, { title: x.title || "Recordatorio · TunApp", body: x.body, url: x.url || "", tag: "rem-" + x.id }, 20 * 3600);
    sent[x.id] = now; res.sent.push({ id: x.id, ok: r.ok, n: r.n });
  }
  Object.keys(sent).forEach((k) => { if (sent[k] < now - 40 * 86400000) delete sent[k]; });
  if (due.length) await putJSON(env, "sys/rem-sent.json", sent);
  return res;
}
/* ---------------------------------------------------------------- calendario suscrito (6) */
const SYNC_ONE = 2 * MB + 4096, SYNC_ALL = 25 * MB, SYNC_KEYS = 400, SYNC_CODES = 900;   // «Mi código» (7)
const LOG_MAX = 200, USERS_MAX = 300, ASIS_DAYS = 200;
/* Lee, cambia y guarda un JSON sin pisar a otro que escriba a la vez (reintenta si cambió entretanto). fn devuelve el nuevo valor o una Response. */
async function update(env, key, empty, fn) {
  for (let i = 0; i < 8; i++) {
    const o = await env.BUCKET.get(key), cur = o ? await o.json() : empty, nx = await fn(cur);
    if (nx instanceof Response) return nx;
    if (await env.BUCKET.put(key, JSON.stringify(nx), { onlyIf: o ? { etagMatches: o.etag } : { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } })) return null;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 160 * (i + 1)));
  }
  throw new Error("ocupado");
}
/* Quién llama: la cabecera X-User trae la llave que sale de su código; aquí solo se guarda su huella. */
async function userOf(env, req) {
  const t = req.headers.get("X-User") || ""; if (!/^[0-9a-f]{64}$/.test(t)) return null;
  return { u: (await sha("u" + t)).slice(0, 16), h: await sha("llave" + t) };
}
async function known(env, w) { return !!w && ((await getJSON(env, "sys/users.json")) || { items: [] }).items.some((x) => x.u === w.u && x.h === w.h); }
async function purgeAsis(env, now) {
  let c; do {
    const l = await env.BUCKET.list({ prefix: "asis/", cursor: c }), old = l.objects.filter((o) => o.uploaded.getTime() < now - ASIS_DAYS * 86400000).map((o) => o.key);
    if (old.length) await env.BUCKET.delete(old);
    c = l.truncated ? l.cursor : undefined;
  } while (c);
}
const CAL_MAX = 600, CHANGE_DAY = 20, YEAR = 366 * 86400000;
function newToken() { return [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function calLink(env) {
  let c = await getJSON(env, "sys/cal.json");
  if (!c) {
    c = { token: newToken(), at: Date.now() };
    const put = await env.BUCKET.put("sys/cal.json", JSON.stringify(c), { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
    if (!put) c = await getJSON(env, "sys/cal.json");
  }
  return c;
}
function calItem(x) {
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!x || typeof x.id !== "string" || !/^[re]-[\w-]{1,50}$/.test(x.id) || typeof x.date !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x.date) || !str(x.title, 120) || !x.title) return null;
  if ((x.time && !t.test(x.time)) || (x.end && !t.test(x.end)) || (x.place && !str(x.place, 200))) return null;
  return { id: x.id, date: x.date, time: x.time || "", end: x.end || "", title: x.title, place: x.place || "", cancel: !!x.cancel, ens: x.ens === undefined ? null : !!x.ens };
}
async function calendar(env, req, token, one) {
  const no = () => new Response("Este enlace ya no es válido. Pide el nuevo en TunApp.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const c = await getJSON(env, "sys/cal.json");
  if (!c || c.token !== token) return no();
  const d = (await getJSON(env, "sys/cal-data.json")) || { items: [], updated: c.at };
  const items = one ? d.items.filter((x) => x.id === one) : d.items;
  if (one && !items.length) return no();
  const app = (env.ALLOWED_ORIGINS || "").split(",")[0].trim() + "/cancionero-derecho-murcia/";
  const body = ics(items, d.updated, app, !one);
  return new Response(req.method === "HEAD" ? null : body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="' + (one ? "evento" : "tuna-derecho-murcia") + '.ics"', "Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex" } });
}
const str = (v, n) => typeof v === "string" && v.length <= n;

export default {
  async fetch(req, env) {
    const H = cors(env, req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (p === "/" || p === "/ping") return json({ ok: true, version: VERSION }, 200, H);

      // Llamada interna (otra tanda de notificaciones): solo la acepta si trae la huella del secreto.
      if (p === "/push/_batch" && req.method === "POST") {
        if (req.headers.get("X-Internal") !== (await internal(env))) return fail(403, "permiso", H);
        const b = await req.json().catch(() => null);
        if (!b || !Array.isArray(b.keys) || b.keys.length > BATCH) return fail(400, "datos", H);
        const list = (await Promise.all(b.keys.filter((k) => /^push\/[0-9a-f]{64}\.json$/.test(k)).map((k) => getJSON(env, k).then((v) => v && Object.assign(v, { key: k }))))).filter(Boolean);
        return json(await sendList(env, list, b.payload, b.ttl), 200, H);
      }
      // 6 · Calendario suscrito: sin contraseña (Apple y Google no pueden mandarla); la llave es el propio enlace secreto.
      const cm = /^\/cal\/([0-9a-f]{40})(?:\/([re]-[\w-]{1,50}))?\.ics$/.exec(p);
      if (cm && (req.method === "GET" || req.method === "HEAD")) return calendar(env, req, cm[1], cm[2]);

      const r = await role(env, req);
      if (!r) return fail(401, "credencial", H);

      if (p === "/me" && req.method === "GET") return json({ role: r }, 200, H);
      if (p === "/index" && req.method === "GET") return json(Object.assign(view(await index(env), r), { nt: (await getJSON(env, "sys/nt.json")) || {} }), 200, H);

      if (p === "/auth") {
        if (r !== "admin") return fail(403, "permiso", H);
        const auth = (await getJSON(env, "sys/auth.json")) || { read: [] };
        if (req.method === "GET") return json({ read: (auth.read || []).length, collab: !!auth.collab }, 200, H);
        if (req.method === "PUT") {
          const b = await req.json().catch(() => ({}));
          const hex = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
          if (b.read !== undefined) {
            if (!hex(b.read)) return fail(400, "datos", H);
            auth.read = [b.read].concat((auth.read || []).filter((x) => x !== b.read)).slice(0, 3);   // la última + 2 anteriores
          }
          if (b.collab !== undefined) { if (b.collab !== null && !hex(b.collab)) return fail(400, "datos", H); auth.collab = b.collab; }
          await putJSON(env, "sys/auth.json", auth);
          return json({ read: auth.read.length, collab: !!auth.collab }, 200, H);
        }
      }

      // Agenda (ensayos y eventos): un solo documento cifrado. La leen todos; la cambian colaboradores y administradores.
      // Para no pisar cambios de otro, cada escritura indica la versión de la que parte (base); si no coincide, 409.
      if (p === "/agenda") {
        const cur = (await getJSON(env, "sys/agenda.json")) || { v: 0 };
        if (req.method === "GET") return json(cur, 200, H);
        if (req.method === "PUT") {
          if (can[r] < can.collab) return fail(403, "permiso", H);
          const b = await req.json().catch(() => null);
          if (!b || typeof b.base !== "number" || !validBox(b.box, AGENDA_MAX)) return fail(400, "datos", H);
          if (b.base !== (cur.v || 0)) return json({ error: "conflicto", current: cur }, 409, H);
          if (cur.v) await putJSON(env, "sys/agenda-prev.json", cur);
          const nx = { v: (cur.v || 0) + 1, updated: Date.now(), by: r === "admin" ? "a" : "c", box: b.box };
          await putJSON(env, "sys/agenda.json", nx);
          return json({ v: nx.v, updated: nx.updated }, 200, H);
        }
        return fail(405, "método", H);
      }


      // 5 · Tablón de avisos: lo leen todos; publican y borran colaboradores y administradores. El texto va cifrado.
      if (p === "/avisos") {
        const cur = (await getJSON(env, "sys/avisos.json")) || { v: 0, items: [] }, now = Date.now();
        const live = (cur.items || []).filter((a) => a.exp > now);
        if (req.method === "GET") return json({ v: cur.v || 0, items: live.map((a) => ({ id: a.id, at: a.at, by: a.by, exp: a.exp, box: a.box, pushed: !!a.pushed })) }, 200, H);
        if (req.method === "POST") {
          if (can[r] < can.collab) return fail(403, "permiso", H);
          const b = await req.json().catch(() => null);
          if (!b || !validBox(b.box, 8000) || typeof b.exp !== "number" || b.exp < now || b.exp > now + AVISO_DAYS * 86400000) return fail(400, "datos", H);
          if (b.push && (!str(b.push.body, 400) || !b.push.body.trim())) return fail(400, "datos", H);
          if (b.push && r === "collab" && (cur.items || []).filter((a) => a.pushed && a.by === "c" && a.at > now - 86400000).length >= COLLAB_PUSH_DAY) return fail(429, "límite", H);
          if (live.length >= AVISOS_MAX) return fail(507, "demasiados avisos", H);
          // el móvil propone el id (el texto va cifrado ligado a él); si no, lo pone el servidor
          const id = typeof b.id === "string" && /^[a-z0-9]{6,20}$/.test(b.id) ? b.id : now.toString(36) + Math.random().toString(36).slice(2, 6);
          if ((cur.items || []).some((a) => a.id === id)) return fail(409, "ya existe", H);
          const a = { id, at: now, by: r === "admin" ? "a" : "c", exp: b.exp, box: b.box, pushed: !!b.push };
          await putJSON(env, "sys/avisos.json", { v: (cur.v || 0) + 1, items: live.concat([a]) });
          let res = null;
          if (b.push) res = await sendAll(env, { title: "📢 Aviso de la tuna", body: b.push.body.trim().slice(0, 400), url: "#/inicio", tag: "aviso-" + id }, Math.max(3600, Math.min(7 * 86400, Math.floor((b.exp - now) / 1000))));
          return json({ id, v: (cur.v || 0) + 1, push: res }, 201, H);
        }
        return fail(405, "método", H);
      }
      let am = /^\/avisos\/([a-z0-9]{6,20})$/.exec(p);
      if (am && req.method === "DELETE") {
        if (can[r] < can.collab) return fail(403, "permiso", H);
        const cur = (await getJSON(env, "sys/avisos.json")) || { v: 0, items: [] };
        const items = (cur.items || []).filter((a) => a.id !== am[1]);
        if (items.length === (cur.items || []).length) return fail(404, "no existe", H);
        await putJSON(env, "sys/avisos.json", { v: (cur.v || 0) + 1, items });
        return json({ ok: true }, 200, H);
      }

      // 5 · Notificaciones al móvil
      if (p === "/push/key" && req.method === "GET") return json({ key: (await keys(env)).pub, on: true }, 200, H);
      if (p === "/push/sub") {
        const b = await req.json().catch(() => null);
        if (req.method === "PUT") {
          if (!b || !validSub(env, b.sub)) return fail(400, "datos", H);
          const key = "push/" + (await sha(b.sub.endpoint)) + ".json", old = await getJSON(env, key);
          if (!old) { const l = await env.BUCKET.list({ prefix: "push/", limit: SUBS_MAX }); if (l.objects.length >= SUBS_MAX) return fail(507, "demasiados", H); }
          await putJSON(env, key, { sub: { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }, at: old ? old.at : Date.now(), seen: Date.now() });
          return json({ ok: true }, old ? 200 : 201, H);
        }
        if (req.method === "DELETE") {
          if (!b || !str(b.endpoint, 1000)) return fail(400, "datos", H);
          await env.BUCKET.delete("push/" + (await sha(b.endpoint)) + ".json");
          return json({ ok: true }, 200, H);
        }
        return fail(405, "método", H);
      }
      if (p === "/push/test" && req.method === "POST") {        // «Probar en este móvil»: solo a la propia suscripción
        const b = await req.json().catch(() => null);
        if (!b || !str(b.endpoint, 1000)) return fail(400, "datos", H);
        const res = await sendAll(env, { title: "TunApp", body: "✅ Los avisos funcionan en este móvil.", url: "#/inicio", tag: "prueba" }, 3600, b.endpoint);
        return json(res, res.n ? 200 : 404, H);
      }
      if (p === "/push/count" && req.method === "GET") {
        if (can[r] < can.collab) return fail(403, "permiso", H);
        const l = await subs(env), rem = (await getJSON(env, "sys/rem.json")) || {};
        const now = Date.now(), next = (rem.items || []).filter((x) => x.at > now).sort((a, b) => a.at - b.at)[0];
        return json({ n: l.length, rem: { av: rem.av || 0, until: rem.until || 0, n: (rem.items || []).filter((x) => x.at > now).length, next: next ? { at: next.at, body: next.body } : null } }, 200, H);
      }
      if (p === "/push/rem") {
        if (can[r] < can.collab) return fail(403, "permiso", H);
        if (req.method === "GET") { const rem = (await getJSON(env, "sys/rem.json")) || {}; const cal = (await getJSON(env, "sys/cal-data.json")) || {}; return json({ av: rem.av || 0, until: rem.until || 0, updated: rem.updated || 0, cv: cal.av || 0, cf: cal.cf || 1 }, 200, H); }
        if (req.method === "PUT") {
          const b = await req.json().catch(() => null);
          if (!b || typeof b.av !== "number" || typeof b.until !== "number" || !Array.isArray(b.items) || b.items.length > REM_MAX) return fail(400, "datos", H);
          const items = [];
          for (const x of b.items) {
            if (!x || !str(x.id, 60) || typeof x.at !== "number" || !str(x.body, 300) || (x.title && !str(x.title, 80)) || (x.url && !str(x.url, 120))) return fail(400, "datos", H);
            items.push({ id: x.id, at: x.at, title: x.title || "", body: x.body, url: x.url || "" });
          }
          let cal = null;
          if (b.cal !== undefined) {
            if (!Array.isArray(b.cal) || b.cal.length > CAL_MAX) return fail(400, "datos", H);
            cal = b.cal.map(calItem);
            if (cal.some((x) => !x)) return fail(400, "datos", H);
          }
          await putJSON(env, "sys/rem.json", { av: b.av, until: b.until, updated: Date.now(), items });
          if (cal) {
            // los ensayos semanales ya pasados no vienen en la lista: se conservan un año para que no desaparezcan del calendario
            const today = new Date().toISOString().slice(0, 10), from = new Date(Date.now() - YEAR).toISOString().slice(0, 10);
            const old = ((await getJSON(env, "sys/cal-data.json")) || {}).items || [], ids = new Set(cal.map((x) => x.id));
            const keep = old.filter((x) => x.id.startsWith("r-") && x.date < today && x.date >= from && !ids.has(x.id));
            await putJSON(env, "sys/cal-data.json", { av: b.av, cf: cal.every((x) => x.ens !== null) ? 2 : 1, updated: Date.now(), items: keep.concat(cal) });
          }
          return json({ ok: true, n: items.length }, 200, H);
        }
        return fail(405, "método", H);
      }
      // 8 · Motes: los lee cualquiera que haya entrado; cada uno pone el suyo con su llave; el administrador corrige y borra.
      if (p === "/users" && req.method === "GET") {
        const l = ((await getJSON(env, "sys/users.json")) || { items: [] }).items, w = await userOf(env, req), mine = w && l.find((x) => x.u === w.u && x.h === w.h);
        const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
        // 9: último día que entró (una escritura al día por tuno, como mucho). Solo lo ve el administrador.
        if (mine && mine.seen !== day) { mine.seen = day; await update(env, "sys/users.json", { items: [] }, (cur) => ({ items: cur.items.map((x) => (x.u === mine.u ? Object.assign({}, x, { seen: day }) : x)) })).catch(() => null); }
        const adm = r === "admin";
        return json({ items: l.map((x) => Object.assign({ u: x.u, box: x.box, at: x.at }, adm ? { c: !!x.c, seen: x.seen || "" } : {})), me: mine ? mine.u : "", c: !!(mine && mine.c), key: !!((await getJSON(env, "sys/auth.json")) || {}).collab }, 200, H);
      }
      const rm = /^\/users\/([0-9a-f]{16})\/rol$/.exec(p);          // 9: nombrar o quitar colaborador
      if (rm && req.method === "PUT") {
        if (r !== "admin") return fail(403, "permiso", H);
        const b = await req.json().catch(() => null); if (!b || typeof b.c !== "boolean") return fail(400, "datos", H);
        const bad = await update(env, "sys/users.json", { items: [] }, (cur) => (cur.items.some((x) => x.u === rm[1]) ? { items: cur.items.map((x) => (x.u === rm[1] ? Object.assign({}, x, { c: b.c }) : x)) } : fail(404, "no existe", H)));
        return bad || json({ ok: true }, 200, H);
      }
      if (p === "/log") {                                          // 9: registro de cambios: escriben colaboradores y administrador; lo lee el administrador
        if (can[r] < can.collab || (req.method === "GET" && r !== "admin")) return fail(403, "permiso", H);
        if (req.method === "GET") return json((await getJSON(env, "sys/log.json")) || { items: [] }, 200, H);
        if (req.method === "POST") {
          const b = await req.json().catch(() => null), w = await userOf(env, req); if (!b || !validBox(b.box, 16000)) return fail(400, "datos", H);   // 10: lleva también cómo deshacerlo
          const u = (await known(env, w)) ? w.u : "";
          await update(env, "sys/log.json", { items: [] }, (cur) => ({ items: [{ at: Date.now(), u, r: r === "admin" ? "a" : "c", box: { iv: b.box.iv, ct: b.box.ct } }].concat(cur.items).slice(0, LOG_MAX) }));
          return json({ ok: true }, 200, H);
        }
        return fail(405, "método", H);
      }
      const um = /^\/users\/(me|[0-9a-f]{16})$/.exec(p);
      if (um && (req.method === "PUT" || req.method === "DELETE")) {
        const self = um[1] === "me", w = self ? await userOf(env, req) : { u: um[1] };
        if (!self && r !== "admin") return fail(403, "permiso", H);
        if (!w) return fail(400, "datos", H);
        const b = req.method === "PUT" ? await req.json().catch(() => null) : null;
        if (req.method === "PUT" && (!b || !validBox(b.box, 400) || typeof b.k !== "string" || !/^[0-9a-f]{64}$/.test(b.k))) return fail(400, "datos", H);
        const bad = await update(env, "sys/users.json", { items: [] }, (cur) => {
          const old = cur.items.find((x) => x.u === w.u && (!self || x.h === w.h)), rest = cur.items.filter((x) => x.u !== w.u);
          if (req.method === "DELETE") return old ? { items: rest } : fail(404, "no existe", H);
          if (!old && !self) return fail(404, "no existe", H);
          if (rest.some((x) => x.k === b.k)) return fail(409, "mote en uso", H);
          if (!old && rest.length >= USERS_MAX) return fail(507, "lleno", H);
          return { items: rest.concat([{ u: w.u, h: self ? w.h : old.h, k: b.k, box: { iv: b.box.iv, ct: b.box.ct }, at: old ? old.at : Date.now(), c: !!(old && old.c), seen: (old && old.seen) || "" }]) };
        });
        return bad || json({ ok: true, u: w.u }, 200, H);
      }
      // 8 · Asistencia: un objeto por tuno y evento (así pueden contestar todos a la vez sin pisarse).
      if (p === "/asis" && req.method === "GET") {
        const ks = (url.searchParams.get("k") || "").split(",").filter(Boolean);
        if (!ks.length || ks.length > 12 || ks.some((k) => !/^[re]-[\w-]{1,50}$/.test(k))) return fail(400, "datos", H);
        /* 9 · Quién va a un ENSAYO solo lo ven colaboradores y administrador; a los demás se les manda únicamente su respuesta. En los demás
           eventos lo ve toda la tuna. Si no consta que un evento no es un ensayo, se trata como privado. */
        const w = await userOf(env, req), all = can[r] >= can.collab, pub = new Set(all ? [] : (((await getJSON(env, "sys/cal-data.json")) || {}).items || []).filter((x) => x.ens === false).map((x) => x.id));
        const out = {}, priv = [];
        await Promise.all(ks.map(async (k) => { const pre = "asis/" + k + "/", l = await env.BUCKET.list({ prefix: pre, include: ["customMetadata"] }); out[k] = {}; l.objects.forEach((o) => { out[k][o.key.slice(pre.length)] = { a: (o.customMetadata || {}).a || "", at: o.uploaded.getTime() }; });
          if (!all && !pub.has(k)) { priv.push(k); out[k] = w && out[k][w.u] ? { [w.u]: out[k][w.u] } : {}; } }));
        return json(Object.assign(out, { _priv: priv }), 200, H);
      }
      const as = /^\/asis\/([re]-[\w-]{1,50})$/.exec(p);
      if (as && req.method === "PUT") {
        const w = await userOf(env, req), b = await req.json().catch(() => null);
        if (!w || !b || !["s", "n", "q"].includes(b.a)) return fail(400, "datos", H);
        if (!(await known(env, w))) return fail(404, "mote", H);
        await env.BUCKET.put("asis/" + as[1] + "/" + w.u, b.a, { customMetadata: { a: b.a } });
        return json({ ok: true }, 200, H);
      }
      // 7 · «Mi código»: cada cosa se guarda con versión (etag); para escribir hay que partir de la última (base) o da 409.
      const sm = /^\/sync\/([0-9a-f]{64})(?:\/(u|n-[A-Za-z0-9]{4,40}))?$/.exec(p);
      if (sm) {
        const pre = "sync/" + (await sha("sync" + sm[1])) + "/", all = async () => { let o = [], c; do { const l = await env.BUCKET.list({ prefix: pre, cursor: c }); o = o.concat(l.objects); c = l.truncated ? l.cursor : undefined; } while (c); return o; };
        if (!sm[2]) {
          if (req.method === "GET") { const keys = {}; (await all()).forEach((o) => { keys[o.key.slice(pre.length)] = o.etag; }); return json({ keys }, 200, H); }
          if (req.method === "DELETE") { const l = await all(); if (l.length) await env.BUCKET.delete(l.map((o) => o.key)); return json({ ok: true, n: l.length }, 200, H); }
          return fail(405, "método", H);
        }
        const key = pre + sm[2];
        if (req.method === "GET") {
          const o = await env.BUCKET.get(key); if (!o) return fail(404, "no existe", H);
          return new Response(o.body, { headers: Object.assign({ "Content-Type": "application/octet-stream", "Cache-Control": "no-store", "X-V": o.etag }, H) });
        }
        if (req.method === "PUT") {
          if (+(req.headers.get("Content-Length") || 0) > SYNC_ONE) return fail(413, "tamaño", H);
          const body = await req.arrayBuffer(), base = url.searchParams.get("base") || "";
          if (body.byteLength > SYNC_ONE) return fail(413, "tamaño", H);
          if (body.byteLength < 28 || !/^[0-9a-f]{0,64}$/.test(base)) return fail(400, "datos", H);
          if (!base) {
            const l = await all();
            if (l.length >= SYNC_KEYS || l.reduce((n, o) => n + o.size, 0) + body.byteLength > SYNC_ALL) return fail(507, "lleno", H);
            if (!l.length) { const d = await env.BUCKET.list({ prefix: "sync/", delimiter: "/" }); if (d.delimitedPrefixes.length >= SYNC_CODES) return fail(507, "lleno", H); }
          }
          const o = await env.BUCKET.put(key, body, { onlyIf: base ? { etagMatches: base } : { etagDoesNotMatch: "*" } });
          return o ? json({ v: o.etag }, 200, H) : fail(409, "conflicto", H);
        }
        return fail(405, "método", H);
      }
      // 6 · Aviso de un cambio en la agenda (hora, fecha, lugar, cancelación): solo se envía; no queda guardado.
      if (p === "/push/change" && req.method === "POST") {
        if (can[r] < can.collab) return fail(403, "permiso", H);
        const b = await req.json().catch(() => null);
        if (!b || !str(b.body, 400) || !b.body.trim() || !str(b.url, 120) || !/^#\/[\w\/-]*$/.test(b.url)) return fail(400, "datos", H);
        const now = Date.now(), log = ((await getJSON(env, "sys/cambios.json")) || []).filter((t) => t > now - 86400000);
        if (r === "collab" && log.length >= CHANGE_DAY) return fail(429, "límite", H);
        await putJSON(env, "sys/cambios.json", log.concat([now]));
        const res = await sendAll(env, { title: "Cambio en la agenda · TunApp", body: b.body.trim(), url: b.url, tag: "cambio-" + b.url.replace(/[^\w-]/g, "") }, 2 * 86400);
        return json(res, 200, H);
      }
      // 6 · Enlace del calendario: lo ve cualquiera que haya entrado; solo el administrador lo cambia (el anterior deja de funcionar).
      if (p === "/cal/link" && req.method === "GET") return json({ path: "/cal/" + (await calLink(env)).token + ".ics" }, 200, H);
      if (p === "/cal/link" && req.method === "POST") {
        if (r !== "admin") return fail(403, "permiso", H);
        const c = { token: newToken(), at: Date.now() };
        await putJSON(env, "sys/cal.json", c);
        return json({ path: "/cal/" + c.token + ".ics" }, 200, H);
      }
      // 11 · Anotaciones de la tuna en una partitura: las lee quien haya entrado; las escriben organizadores y administrador.
      const nm = /^\/notas\/([a-z0-9]{12,32})(?:\/ver(?:\/(\d{10,16}))?)?$/.exec(p);
      if (nm) {
        const id = nm[1], ver = /\/ver/.test(p), item = await getJSON(env, "m/" + id + ".json");
        if (!item || item.kind !== "d" || (item.deleted && can[r] < can.collab)) return fail(404, "no existe", H);
        if (!ver) {
          if (req.method === "GET") return json((await getJSON(env, "nt/" + id + ".json")) || { v: 0 }, 200, H);
          if (req.method !== "PUT") return fail(405, "método", H);
          if (can[r] < can.collab) return fail(403, "permiso", H);
          if (+(req.headers.get("Content-Length") || 0) > NOTES_MAX + 1000) return fail(413, "tamaño", H);
          const b = await req.json().catch(() => null);
          if (!b || typeof b.base !== "number" || !validBox(b.box, NOTES_MAX)) return fail(400, "datos", H);
          const x = await putNote(env, id, b.base, b.box, r === "admin" ? "a" : "c");
          return x ? json(x, 200, H) : fail(409, "conflicto", H);
        }
        if (r !== "admin") return fail(403, "permiso", H);          // versiones anteriores: solo el administrador
        if (!nm[2]) {
          if (req.method !== "GET") return fail(405, "método", H);
          const l = await Promise.all((await noteVers(env, id)).map((v) => getJSON(env, "nh/" + id + "/" + v + ".json")));
          return json({ now: ((await getJSON(env, "nt/" + id + ".json")) || { v: 0 }).v, items: l.filter(Boolean) }, 200, H);
        }
        const old = await getJSON(env, "nh/" + id + "/" + nm[2] + ".json"); if (!old) return fail(404, "no existe", H);
        if (req.method !== "POST") return fail(405, "método", H);
        const x = await putNote(env, id, ((await getJSON(env, "nt/" + id + ".json")) || { v: 0 }).v, old.box, "a");
        return x ? json(x, 200, H) : fail(409, "conflicto", H);
      }
      let m = /^\/f\/([a-z0-9]+)$/.exec(p);
      if (m && req.method === "GET") {
        if (!ID.test(m[1])) return fail(400, "id", H);
        const meta = await getJSON(env, "m/" + m[1] + ".json");
        if (!meta || (meta.deleted && can[r] < can.collab)) return fail(404, "no existe", H);
        const o = await env.BUCKET.get("f/" + m[1]);
        if (!o) return fail(404, "no existe", H);
        return new Response(o.body, { headers: Object.assign({ "Content-Type": "application/octet-stream", "Content-Length": String(o.size), "Cache-Control": "private, max-age=31536000, immutable" }, H) });
      }

      // 10 · Versiones de una canción: el administrador las ve y vuelve a la que quiera (la actual queda también guardada).
      m = /^\/item\/([a-z0-9]+)\/ver(?:\/(\d{10,16}))?$/.exec(p);
      if (m) {
        if (r !== "admin") return fail(403, "permiso", H);
        if (!ID.test(m[1])) return fail(400, "id", H);
        const key = "m/" + m[1] + ".json", meta = await getJSON(env, key);
        if (!meta || meta.kind !== "s") return fail(404, "no existe", H);
        if (!m[2]) {
          if (req.method !== "GET") return fail(405, "método", H);
          const l = await Promise.all((await versions(env, m[1])).map((v) => getJSON(env, verKeys(m[1], v)[1])));
          return json({ now: meta.edited || meta.created, items: l.filter(Boolean) }, 200, H);
        }
        const k = verKeys(m[1], +m[2]), f = await env.BUCKET.get(k[0]), d = await getJSON(env, k[1]);
        if (!f || !d) return fail(404, "no existe", H);
        const buf = await f.arrayBuffer();
        if (req.method === "GET") return new Response(buf, { headers: Object.assign({ "Content-Type": "application/octet-stream", "Cache-Control": "no-store" }, H) });
        if (req.method !== "POST") return fail(405, "método", H);
        const was = await keepVersion(env, meta);
        await env.BUCKET.put("f/" + m[1], buf, { httpMetadata: { contentType: "application/octet-stream" } });
        const nx = Object.assign(meta, { box: d.box, size: buf.byteLength, edited: Math.max(Date.now(), (meta.edited || 0) + 1), deleted: undefined });
        await putJSON(env, key, nx);
        await rebuild(env);
        return json(Object.assign({}, nx, { was }), 200, H);
      }

      m = /^\/item\/([a-z0-9]+)$/.exec(p);
      if (m) {
        const id = m[1];
        if (!ID.test(id)) return fail(400, "id", H);
        const key = "m/" + id + ".json";

        if (req.method === "PUT") {                                  // subir (colaborador o administrador)
          if (can[r] < can.collab) return fail(403, "permiso", H);
          const old = await getJSON(env, key), replace = req.headers.get("X-Replace") === "1";
          if (old && !replace) return fail(409, "ya existe", H);
          if (replace && (!old || old.kind !== "s" || old.deleted)) return fail(old ? 403 : 404, "permiso", H);
          let x;
          try { x = JSON.parse(atob(req.headers.get("X-Meta") || "")); } catch (e) { return fail(400, "datos", H); }
          if (!x || !LIMIT[x.kind] || !validBox(x.box) || (replace && x.kind !== "s")) return fail(400, "datos", H);
          const len = +req.headers.get("Content-Length");
          if (!len || len < 28) return fail(411, "tamaño", H);
          if (len > LIMIT[x.kind]) return fail(413, "demasiado grande", H);
          const idx = await index(env);
          if (idx.used + len - (old ? old.size : 0) > QUOTA) return fail(507, "espacio", H);
          if (!replace && r === "collab" && idx.items.filter((i) => i.by === "c" && i.created > Date.now() - 3600000).length >= COLLAB_PER_HOUR) return fail(429, "límite", H);
          // 10: el móvil dice de qué versión partía; si otro la cambió entretanto, no se pisa
          if (old && typeof x.base === "number" && x.base !== (old.edited || old.created)) return fail(409, "conflicto", H);
          const was = old ? await keepVersion(env, old) : 0;
          const o = await env.BUCKET.put("f/" + id, req.body, { httpMetadata: { contentType: "application/octet-stream" } });
          if (!o || o.size !== len) {
            if (was) { const p0 = await env.BUCKET.get(verKeys(id, was)[0]); await env.BUCKET.put("f/" + id, await p0.arrayBuffer()); } else await env.BUCKET.delete("f/" + id);   // la que había no se pierde
            return fail(400, "subida incompleta", H);
          }
          const meta = old ? Object.assign(old, { size: o.size, box: x.box, edited: Math.max(Date.now(), (old.edited || old.created) + 1) })
            : { id, kind: x.kind, size: o.size, created: Date.now(), by: r === "admin" ? "a" : "c", ref: false, box: x.box };
          await putJSON(env, key, meta);
          await rebuild(env);
          return json(old ? Object.assign({}, meta, { was }) : meta, old ? 200 : 201, H);
        }

        const meta = await getJSON(env, key);
        if (!meta) return fail(404, "no existe", H);

        if (req.method === "PATCH") {
          const b = await req.json().catch(() => null);
          if (!b) return fail(400, "datos", H);
          if (r === "read") return fail(403, "permiso", H);
          if (b.box !== undefined) {                                  // editar título/descripción
            if (!validBox(b.box)) return fail(400, "datos", H);
            meta.box = b.box; meta.edited = Date.now();
          }
          if (b.delreq !== undefined) {                               // pedir que se borre (o retirar la petición)
            if (b.delreq !== null && !validBox(b.delreq, 4000)) return fail(400, "datos", H);
            meta.delreq = b.delreq === null ? undefined : { at: Date.now(), box: b.delreq };
          }
          if (b.ref !== undefined) { meta.ref = !!b.ref; }
          if (b.deleted !== undefined) {                              // a la papelera / recuperar
            // 10: los organizadores, cualquier archivo; retirar una canción entera (o una corrección), solo el administrador
            if (r !== "admin" && meta.kind === "s") return fail(403, "permiso", H);
            meta.deleted = b.deleted ? Date.now() : undefined;
            if (b.deleted) meta.delreq = undefined;
          }
          await putJSON(env, key, meta);
          await rebuild(env);
          return json(meta, 200, H);
        }
        if (req.method === "DELETE") {                                // borrar definitivamente (solo desde la papelera)
          if (r !== "admin") return fail(403, "permiso", H);
          if (!meta.deleted) return fail(409, "primero a la papelera", H);
          await env.BUCKET.delete(["f/" + id, key]);
          if (meta.kind === "s") await dropVersions(env, id);
          if (meta.kind === "d") await dropNotes(env, id);
          await rebuild(env);
          return json({ ok: true }, 200, H);
        }
      }
      return fail(404, "ruta", H);
    } catch (e) {
      return fail(500, "error interno", H);
    }
  },
  /* Tarea programada (wrangler.toml): a las 17:00 y 18:00 UTC; solo actúa cuando en Murcia son las 19:00 (verano/invierno). */
  async scheduled(event, env, ctx) {
    const now = event.scheduledTime || Date.now();
    if (madridHour(now) !== 19 && !env.REM_ANY_HOUR) return;
    ctx.waitUntil(reminders(env, now));
    ctx.waitUntil(purgeAsis(env, now));
  },
};
