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
 */
const MB = 1024 * 1024;
const LIMIT = { a: 20 * MB + 4096, d: 10 * MB + 4096, s: 1 * MB };   // + margen del cifrado; s = canción (JSON)
const QUOTA = 9 * 1000 * MB;                              // ~9 GB: por debajo de los 10 GB gratuitos
const COLLAB_PER_HOUR = 20;
const TRASH_DAYS = 30;
const ID = /^[a-z0-9]{12,32}$/;
const VERSION = "3";
const AGENDA_MAX = 800000;   // tamaño máximo del texto cifrado de la agenda (~600 KB de datos)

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
    "Access-Control-Allow-Methods": "GET,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Meta,X-Replace",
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
  const m = /^Bearer ([rcga]):(.{16,400})$/.exec(a);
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
    if (m.deleted && m.deleted < limit) { await env.BUCKET.delete(["f/" + m.id, "m/" + m.id + ".json"]); continue; }
    keep.push(m);
  }
  keep.sort((a, b) => a.created - b.created);
  const idx = { v: 1, updated: Date.now(), used: keep.reduce((s, m) => s + (m.size || 0), 0), items: keep };
  await putJSON(env, "sys/index.json", idx);
  return idx;
}
async function index(env) { return (await getJSON(env, "sys/index.json")) || rebuild(env); }
function view(idx, r) {
  // Los usuarios no ven la papelera ni las peticiones de borrado.
  const items = r === "admin" ? idx.items : idx.items.filter((m) => !m.deleted).map((m) => (r === "collab" ? m : Object.assign({}, m, { delreq: undefined })));
  return { items, used: idx.used, quota: QUOTA, role: r, version: VERSION };
}
function validBox(b, max) {
  return b && typeof b.iv === "string" && typeof b.ct === "string" && b.iv.length < 40 && b.ct.length < (max || 8000);
}

export default {
  async fetch(req, env) {
    const H = cors(env, req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (p === "/" || p === "/ping") return json({ ok: true, version: VERSION }, 200, H);
      const r = await role(env, req);
      if (!r) return fail(401, "credencial", H);

      if (p === "/me" && req.method === "GET") return json({ role: r }, 200, H);
      if (p === "/index" && req.method === "GET") return json(view(await index(env), r), 200, H);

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

      let m = /^\/f\/([a-z0-9]+)$/.exec(p);
      if (m && req.method === "GET") {
        if (!ID.test(m[1])) return fail(400, "id", H);
        const meta = await getJSON(env, "m/" + m[1] + ".json");
        if (!meta || (meta.deleted && r !== "admin")) return fail(404, "no existe", H);
        const o = await env.BUCKET.get("f/" + m[1]);
        if (!o) return fail(404, "no existe", H);
        return new Response(o.body, { headers: Object.assign({ "Content-Type": "application/octet-stream", "Content-Length": String(o.size), "Cache-Control": "private, max-age=31536000, immutable" }, H) });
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
          if (replace && (!old || old.kind !== "s" || old.deleted || (r === "collab" && old.by !== "c"))) return fail(old ? 403 : 404, "permiso", H);
          let x;
          try { x = JSON.parse(atob(req.headers.get("X-Meta") || "")); } catch (e) { return fail(400, "datos", H); }
          if (!x || !LIMIT[x.kind] || !validBox(x.box) || (replace && x.kind !== "s")) return fail(400, "datos", H);
          const len = +req.headers.get("Content-Length");
          if (!len || len < 28) return fail(411, "tamaño", H);
          if (len > LIMIT[x.kind]) return fail(413, "demasiado grande", H);
          const idx = await index(env);
          if (idx.used + len - (old ? old.size : 0) > QUOTA) return fail(507, "espacio", H);
          if (!replace && r === "collab" && idx.items.filter((i) => i.by === "c" && i.created > Date.now() - 3600000).length >= COLLAB_PER_HOUR) return fail(429, "límite", H);
          const o = await env.BUCKET.put("f/" + id, req.body, { httpMetadata: { contentType: "application/octet-stream" } });
          if (!o || o.size !== len) { await env.BUCKET.delete("f/" + id); return fail(400, "subida incompleta", H); }
          const meta = old ? Object.assign(old, { size: o.size, box: x.box, edited: Date.now() })
            : { id, kind: x.kind, size: o.size, created: Date.now(), by: r === "admin" ? "a" : "c", ref: false, box: x.box };
          await putJSON(env, key, meta);
          await rebuild(env);
          return json(meta, old ? 200 : 201, H);
        }

        const meta = await getJSON(env, key);
        if (!meta) return fail(404, "no existe", H);

        if (req.method === "PATCH") {
          const b = await req.json().catch(() => null);
          if (!b) return fail(400, "datos", H);
          if (r === "read") return fail(403, "permiso", H);
          if (b.box !== undefined) {                                  // editar título/descripción
            if (!validBox(b.box)) return fail(400, "datos", H);
            if (r === "collab" && meta.by !== "c") return fail(403, "permiso", H);
            meta.box = b.box; meta.edited = Date.now();
          }
          if (b.delreq !== undefined) {                               // pedir que se borre (o retirar la petición)
            if (b.delreq !== null && !validBox(b.delreq, 4000)) return fail(400, "datos", H);
            if (b.delreq === null && r !== "admin") return fail(403, "permiso", H);
            meta.delreq = b.delreq === null ? undefined : { at: Date.now(), box: b.delreq };
          }
          if (b.ref !== undefined) { if (r !== "admin") return fail(403, "permiso", H); meta.ref = !!b.ref; }
          if (b.deleted !== undefined) {                              // a la papelera / recuperar
            if (r !== "admin") return fail(403, "permiso", H);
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
          await rebuild(env);
          return json({ ok: true }, 200, H);
        }
      }
      return fail(404, "ruta", H);
    } catch (e) {
      return fail(500, "error interno", H);
    }
  },
};
