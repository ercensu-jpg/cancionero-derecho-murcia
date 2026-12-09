#!/bin/sh
# Genera prueba/: copia de la app de la rama indicada (por defecto fase1) para probarla sin tocar la app principal.
# Lee el cancionero publicado (../data/vault.json) y usa el servicio de audios de Cloudflare.
set -e
REF=${1:-fase1}; API=${2:-https://cancionero-dm.tuna-derecho-murcia.workers.dev}
cd "$(dirname "$0")/.."
rm -rf prueba && mkdir prueba
git archive "$REF" index.html app.css sw.js manifest.webmanifest js icons fonts vendor | tar -x -C prueba
sed -i "s|<meta name=\"dm-api\" content=\"\">|<meta name=\"dm-api\" content=\"$API\">|; s|https://api.github.com;|https://api.github.com $API;|; s|<title>Cancionero · Derecho Murcia</title>|<title>Cancionero (PRUEBA)</title>|; s|content=\"Cancionero\">|content=\"Cancionero PRUEBA\">|" prueba/index.html
sed -i 's|fetch("data/vault.json"|fetch("../data/vault.json"|; s|"Cancionero · administrador" : "Cancionero"|"PRUEBA · administrador" : "PRUEBA"|' prueba/js/app.js
sed -i 's|new Request("data/vault.json"|new Request("../data/vault.json"|; s|var DATA = "data-v1"|var DATA = "prueba-data-v1"|; s|k !== VERSION \&\& k !== DATA|k.indexOf("prueba-") === 0 \&\& k !== VERSION \&\& k !== DATA|' prueba/sw.js
sed -i 's|"name": "Cancionero · Tuna de Derecho de Murcia"|"name": "Cancionero PRUEBA · Tuna de Derecho de Murcia"|; s|"short_name": "Cancionero"|"short_name": "Cancionero P"|' prueba/manifest.webmanifest
SHA=$(git rev-parse --short "$REF"); sed -i "s|var VERSION = \"app-|var VERSION = \"prueba-$SHA-|" prueba/sw.js
grep -q "$API" prueba/index.html && grep -q '../data/vault.json' prueba/js/app.js && grep -q '../data/vault.json' prueba/sw.js && grep -q PRUEBA prueba/manifest.webmanifest && grep -q 'k.indexOf("prueba-")' prueba/sw.js && echo "prueba/ lista ($REF)"
