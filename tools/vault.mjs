#!/usr/bin/env node
// Gestión del cofre cifrado desde el ordenador (las mismas funciones que usa la app).
//   DM_USER_PW=… DM_ADMIN_PW=… node tools/vault.mjs create  [privado]   -> data/vault.json nuevo (clave nueva)
//   DM_ADMIN_PW=…              node tools/vault.mjs update  [privado]   -> mismo cofre, contenido nuevo
//   DM_PW=…                    node tools/vault.mjs check               -> abre el cofre e informa del rol y contenido
//   DM_ADMIN_PW=…              node tools/vault.mjs adm                 -> añade la huella de la contraseña de administrador (sin tocar el contenido)
//   DM_ADMIN_PW=…              node tools/vault.mjs export  [salida]    -> vuelca el contenido en claro (copia privada)
// [privado] = carpeta con catalog.json, chords.json, config.json y songs/*.json (por defecto ./private, nunca en git).
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const V = require("../js/vault.js"), R = require("../js/render.js");
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const VAULT = path.join(ROOT, "data", "vault.json");
const [cmd, dirArg] = process.argv.slice(2);
const env = (k) => { const v = process.env[k]; if (!v) { console.error("Falta " + k); process.exit(2); } return v; };

function content(dir) {
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const cat = rd("catalog.json"), ch = rd("chords.json"), cfg = rd("config.json");
  const songs = {};
  for (const f of fs.readdirSync(path.join(dir, "songs"))) if (f.endsWith(".json")) { const s = rd("songs/" + f); songs[s.id] = s; }
  for (const id of Object.keys(songs)) if (!cat.songs.some((m) => m.id === id)) throw new Error("canción sin catálogo: " + id);
  const chords = {}; ch.chords.forEach((c) => (chords[c.id] = c));
  const db = { chords, aliases: ch.aliases }, unknown = new Set();
  Object.values(songs).forEach((s) => R.chordIds(s, db).forEach((c) => { if (!chords[c]) unknown.add(c); }));
  if (unknown.size) console.warn("Aviso: símbolos sin digitación:", [...unknown].join(", "));
  return { schema: 1, groups: cat.groups, catalog: cat.songs, songs, chords, aliases: ch.aliases, contact: cfg.contact, built: new Date().toISOString() };
}
const dir = path.resolve(dirArg || path.join(ROOT, "private"));
if (cmd === "create") {
  const { vault } = await V.create(content(dir), env("DM_USER_PW"), env("DM_ADMIN_PW"), 1);
  fs.writeFileSync(VAULT, JSON.stringify(vault)); console.log("OK cofre nuevo rev", vault.rev, (fs.statSync(VAULT).size / 1024).toFixed(0) + " KB");
} else if (cmd === "update") {
  const v = JSON.parse(fs.readFileSync(VAULT, "utf8")), u = await V.unlock(v, env("DM_ADMIN_PW"));
  if (u.role !== "admin") throw new Error("hace falta la contraseña de administrador");
  const nv = await V.update(v, u.key, content(dir)); nv.adm = await V.adminHash(env("DM_ADMIN_PW")); fs.writeFileSync(VAULT, JSON.stringify(nv)); console.log("OK cofre actualizado rev", nv.rev);
} else if (cmd === "adm") {   // añade (o renueva) la huella de la contraseña de administrador sin tocar el contenido
  const v = JSON.parse(fs.readFileSync(VAULT, "utf8")), u = await V.unlock(v, env("DM_ADMIN_PW"));
  if (u.role !== "admin") throw new Error("hace falta la contraseña de administrador");
  v.adm = await V.adminHash(env("DM_ADMIN_PW")); fs.writeFileSync(VAULT, JSON.stringify(v)); console.log("OK huella de administrador en el cofre rev", v.rev);
} else if (cmd === "check") {
  const v = JSON.parse(fs.readFileSync(VAULT, "utf8")), u = await V.unlock(v, env("DM_PW")), c = await V.readData(v, u.key);
  console.log("OK rol:", u.role, "· rev", v.rev, "· canciones con ficha:", Object.keys(c.songs).length, "· catálogo:", c.catalog.length);
} else if (cmd === "export") {
  const v = JSON.parse(fs.readFileSync(VAULT, "utf8")), u = await V.unlock(v, env("DM_ADMIN_PW"));
  if (u.role !== "admin") throw new Error("hace falta la contraseña de administrador");
  const c = await V.readData(v, u.key), out = path.resolve(dirArg || "export.plain.json");
  fs.writeFileSync(out, JSON.stringify(c, null, 1)); console.log("OK", out);
} else { console.log("uso: create | update | adm | check | export"); process.exit(1); }
