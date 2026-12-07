# Cancionero · Tuna de Derecho de Murcia

Aplicación instalable (PWA) del cancionero de la tuna. Uso interno.

- **Acceso con clave.** El cancionero se guarda cifrado en `data/vault.json` (AES-GCM 256, clave derivada con PBKDF2-SHA256, 600 000 iteraciones). Sin la clave, el repositorio no contiene ninguna letra, acorde, título ni teléfono.
- **Dos perfiles.** La clave de usuario abre el cancionero; la de administrador además muestra la pestaña *Administración*.
- **Solo el administrador cambia el cancionero.** Publicar requiere su clave **y** un token de GitHub que solo existe, cifrado, en su dispositivo. Los usuarios contactan con el administrador por WhatsApp desde la app.
- **Sin servidor ni base de datos.** Alojamiento en GitHub Pages; funciona sin conexión tras la primera apertura.

## Estructura
```
index.html, app.css, manifest.webmanifest, sw.js   interfaz instalable y caché sin conexión
js/vault.js     cifrado (navegador y Node)
js/render.js    fichas con acordes anclados, diagramas SVG, formato de edición
js/app.js       aplicación (acceso, lector, datos personales, contacto, administración)
data/vault.json cancionero cifrado (lo único que se publica de contenido)
fonts/, icons/  Roboto Condensed y Montserrat (OFL), iconos del logotipo
tools/          vault.mjs (crear/actualizar el cofre), extract_pdf.py, export_docx.py + make_docx.js, import_docx.py
tests/          pruebas automatizadas
private/        datos en claro — EXCLUIDO de git (.gitignore). Guárdalo fuera del repositorio.
```

Documentación: [docs/ADMINISTRACION.md](docs/ADMINISTRACION.md).
