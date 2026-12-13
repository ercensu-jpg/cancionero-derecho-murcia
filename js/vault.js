/* Cofre cifrado del cancionero (Web Crypto, navegador y Node ≥ 20).
 *
 * data/vault.json = {
 *   format: "dm-vault", v: 1, rev, updated,
 *   kdf:   { name: "PBKDF2", hash: "SHA-256", iterations, salt },
 *   wraps: { user: {iv, ct}, admin: {iv, ct} },   // clave de contenido K cifrada con cada contraseña
 *   data:  { iv, ct }                              // contenido (JSON) cifrado con K, AES-GCM 256
 * }
 * Cada contraseña deriva una clave (PBKDF2) que solo descifra su propio envoltorio; el rol
 * va como dato autenticado, así que un envoltorio no puede hacerse pasar por el otro.
 * El repositorio público solo contiene este archivo: sin la contraseña no se lee nada.
 */
(function (root) {
  "use strict";
  var C = (typeof globalThis !== "undefined" ? globalThis : root).crypto, S = C.subtle;
  var ITER = 600000;
  var te = new TextEncoder(), td = new TextDecoder();
  function b64(buf) {
    var u = new Uint8Array(buf), s = "";
    for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function rnd(n) { return C.getRandomValues(new Uint8Array(n)); }

  function kek(password, kdf) {
    return S.importKey("raw", te.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return S.deriveKey({ name: "PBKDF2", hash: kdf.hash, iterations: kdf.iterations, salt: unb64(kdf.salt) }, base,
        { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function importK(raw) { return S.importKey("raw", raw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]); }
  function seal(key, bytes, ad) {
    var iv = rnd(12), p = { name: "AES-GCM", iv: iv }; if (ad) p.additionalData = te.encode(ad);
    return S.encrypt(p, key, bytes).then(function (ct) { return { iv: b64(iv), ct: b64(ct) }; });
  }
  function open(key, box, ad) {
    var p = { name: "AES-GCM", iv: unb64(box.iv) }; if (ad) p.additionalData = te.encode(ad);
    return S.decrypt(p, key, unb64(box.ct));
  }

  /* Abre con una contraseña: prueba ambos envoltorios con la misma derivación. -> {role, key, raw} */
  function unlock(vault, password) {
    return kek(password, vault.kdf).then(function (k) {
      var tryRole = function (role) {
        return open(k, vault.wraps[role], role).then(function (raw) { return { role: role, raw: new Uint8Array(raw) }; }, function () { return null; });
      };
      return Promise.all([tryRole("admin"), tryRole("user")]).then(function (r) {
        var hit = r[0] || r[1];
        if (!hit) throw new Error("clave");
        return importK(hit.raw).then(function (key) { hit.key = key; return hit; });
      });
    });
  }
  /* Credencial de administrador para el servidor de audios y agenda: derivada de la contraseña de administrador.
     En el cofre solo va su SHA-256 («adm»), que el servidor compara; así la contraseña de administrador basta para editar. */
  function adminCred(password) {
    return S.importKey("raw", te.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return S.deriveBits({ name: "PBKDF2", hash: "SHA-256", iterations: 200000, salt: te.encode("dm-r2-admin-v1") }, k, 256);
    }).then(function (b) { return b64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); });
  }
  function hex(s) { return S.digest("SHA-256", te.encode(s)).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }); }
  function adminHash(password) { return adminCred(password).then(hex); }
  function readData(vault, key) { return open(key, vault.data).then(function (b) { return JSON.parse(td.decode(b)); }); }
  function keyFromRaw(rawB64) { return importK(unb64(rawB64)); }

  /* Crea un cofre nuevo (clave de contenido nueva). */
  function create(content, userPw, adminPw, rev) {
    var raw = rnd(32), kdf = { name: "PBKDF2", hash: "SHA-256", iterations: ITER, salt: b64(rnd(16)) };
    return importK(raw).then(function (K) {
      return Promise.all([kek(userPw, kdf), kek(adminPw, kdf)]).then(function (keks) {
        return Promise.all([seal(keks[0], raw, "user"), seal(keks[1], raw, "admin"), seal(K, te.encode(JSON.stringify(content))), adminHash(adminPw)]);
      }).then(function (r) {
        return { vault: { format: "dm-vault", v: 1, rev: rev || 1, updated: new Date().toISOString(), kdf: kdf, wraps: { user: r[0], admin: r[1] }, adm: r[3], data: r[2] }, raw: b64(raw) };
      });
    });
  }
  /* Sustituye el contenido manteniendo clave y contraseñas. */
  function update(vault, key, content) {
    return seal(key, te.encode(JSON.stringify(content))).then(function (d) {
      return Object.assign({}, vault, { data: d, rev: (vault.rev || 0) + 1, updated: new Date().toISOString() });
    });
  }
  /* Cambia la contraseña de un rol (no expulsa a quien ya tiene la clave guardada). */
  function rewrap(vault, rawB64, role, newPw) {
    return kek(newPw, vault.kdf).then(function (k) { return seal(k, unb64(rawB64), role); }).then(function (w) {
      return (role === "admin" ? adminHash(newPw) : Promise.resolve(vault.adm)).then(function (adm) {
        var wraps = Object.assign({}, vault.wraps); wraps[role] = w;
        var out = Object.assign({}, vault, { wraps: wraps, rev: (vault.rev || 0) + 1, updated: new Date().toISOString() });
        if (adm) out.adm = adm;
        return out;
      });
    });
  }
  /* Cifrado auxiliar con una contraseña (token de GitHub guardado solo en el dispositivo del administrador). */
  function sealWithPassword(vault, password, text) { return kek(password, vault.kdf).then(function (k) { return seal(k, te.encode(text), "local"); }); }
  function openWithPassword(vault, password, box) { return kek(password, vault.kdf).then(function (k) { return open(k, box, "local"); }).then(function (b) { return td.decode(b); }); }

  /* Cifrado con una clave en bruto (llave del dispositivo del administrador). */
  function sealRaw(rawB64, text, ad) { return importK(unb64(rawB64)).then(function (k) { return seal(k, te.encode(text), ad); }); }
  function openRaw(rawB64, box, ad) { return importK(unb64(rawB64)).then(function (k) { return open(k, box, ad); }).then(function (b) { return td.decode(b); }); }
  function randomKey() { return b64(rnd(32)); }

  var api = { sealRaw: sealRaw, openRaw: openRaw, randomKey: randomKey, unlock: unlock, readData: readData, keyFromRaw: keyFromRaw, create: create, update: update, rewrap: rewrap,
    sealWithPassword: sealWithPassword, adminCred: adminCred, adminHash: adminHash, openWithPassword: openWithPassword, b64: b64, ITER: ITER };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Vault = api;
})(this);
