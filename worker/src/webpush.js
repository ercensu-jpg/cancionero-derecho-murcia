/* Notificaciones al móvil (Web Push) sin librerías: cifrado RFC 8291 (aes128gcm) y firma VAPID (RFC 8292) con WebCrypto.
 * Las claves VAPID las genera el propio Worker la primera vez y las guarda en su almacenamiento privado (R2, sys/vapid.json):
 * la privada no sale nunca de Cloudflare. */
const te = new TextEncoder();
export function b64u(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64u(s) {
  s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function cat(...a) { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}

/* Cifra el mensaje para una suscripción (p256dh y auth del navegador). Devuelve el cuerpo listo para enviar. */
export async function encrypt(sub, text) {
  const uaPub = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, cat(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(te.encode(text), new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = asPub.length;
  return cat(head, asPub, ct);
}

const jwtCache = new Map();
let KEYS = null;
export async function keys(env) {
  if (KEYS) return KEYS;
  let k = await env.BUCKET.get("sys/vapid.json").then((o) => (o ? o.json() : null));
  if (!k) {
    const g = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    k = { pub: b64u(await crypto.subtle.exportKey("raw", g.publicKey)), jwk: await crypto.subtle.exportKey("jwk", g.privateKey), at: Date.now() };
    // solo se crea si no existe (dos peticiones a la vez no se pisan)
    const put = await env.BUCKET.put("sys/vapid.json", JSON.stringify(k), { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
    if (!put) k = await env.BUCKET.get("sys/vapid.json").then((o) => o.json());
  }
  KEYS = k;
  return k;
}
async function vapid(env, endpoint) {
  const aud = new URL(endpoint).origin, now = Math.floor(Date.now() / 1000), hit = jwtCache.get(aud);
  if (hit && hit.exp - now > 3600) return hit.jwt;
  const key = await crypto.subtle.importKey("jwk", (await keys(env)).jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const exp = now + 12 * 3600;
  const body = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + b64u(te.encode(JSON.stringify({ aud, exp, sub: env.VAPID_SUB || "mailto:ercensu" + "@gmail.com" })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(body));
  const jwt = body + "." + b64u(sig);
  jwtCache.set(aud, { jwt, exp });
  return jwt;
}

/* Envía un mensaje. Devuelve el código de respuesta del servicio de notificaciones (201 = entregado al servicio;
   404/410 = suscripción caducada, hay que borrarla). */
export async function send(env, sub, payload, ttl) {
  const body = await encrypt(sub, JSON.stringify(payload));
  const jwt = await vapid(env, sub.endpoint);
  const r = await fetch(sub.endpoint, {
    method: "POST",
    headers: { Authorization: "vapid t=" + jwt + ", k=" + (await keys(env)).pub, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(ttl || 86400), Urgency: "high" },
    body,
  }).catch(() => null);
  return r ? r.status : 0;
}
