# Guía de administración

## 1. Puesta en marcha (una sola vez)
1. **Alojamiento.** GitHub Pages gratuito exige que el repositorio sea **público** (o un plan de pago para privado). Es seguro hacerlo público: el contenido está cifrado. *Settings › General › Change visibility › Public*.
2. *Settings › Pages › Build and deployment*: **Deploy from a branch**, rama `main`, carpeta `/ (root)`.
3. La app quedará en `https://ercensu-jpg.github.io/cancionero-derecho-murcia/`.

## 2. Instalar en el iPhone
Abrir el enlace en Safari › **Compartir** › **Añadir a pantalla de inicio** (con «Abrir como app web» activado). Entrar con la clave. Desde entonces funciona sin conexión.
En Android: Chrome › menú › **Instalar aplicación**.

## 3. Claves
- **Usuario**: se comparte con los miembros. **Administrador**: solo el responsable.
- *Administración › Claves de acceso*:
  - «Cambiar clave de usuarios»: los nuevos entran con la nueva; quien ya entró sigue dentro.
  - «Cambiar todo»: crea una clave de contenido nueva; todos los dispositivos tendrán que volver a entrar (úsalo si una clave se filtra o alguien se da de baja).
- Usa frases de 4–5 palabras. Como el archivo cifrado es público, una clave corta podría adivinarse por fuerza bruta.

## 4. Token de GitHub (para publicar)
1. GitHub › *Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new token*.
2. *Repository access*: **Only select repositories** › `cancionero-derecho-murcia`.
3. *Permissions › Repository › Contents*: **Read and write**. Caducidad: la que prefieras (p. ej. 1 año).
4. En la app: *Administración › Conexión con GitHub* › pegar › «Guardar token». Se guarda cifrado con una llave propia de ese dispositivo: a partir de ahí el administrador publica sin volver a escribir su clave.
5. **Seguridad:** quien tenga ese dispositivo desbloqueado con la app abierta puede publicar. En ordenadores compartidos usa *Ajustes › Cerrar sesión* (borra el token y la llave). Si pierdes el dispositivo, borra el token en GitHub.

## 5. Editar y publicar
- *Administración › Editar canción* (o botón «Editar (admin)» en la ficha). Formato por columnas:
  ```
  !Introducción: SOL RE La7 RE        ← «!» = indicación
                                       ← línea vacía = nueva estrofa
  |       RE      La7       RE   Re7  ← «|» = línea de acordes
   Si Adelita se fuera con otro        ← espacio = letra
  ```
  Cada acorde se ancla al carácter de la letra que está en su misma columna. `**negrita**`, `__cursiva__` (piano).
- «Vista previa» → «Guardar en borrador» → **«Publicar cambios»** (pide solo una confirmación). Los móviles reciben la nueva versión al abrir la app con conexión.
- Para cambios grandes: flujo Word (`tools/export_docx.py` → corregir → `tools/import_docx.py` → `tools/vault.mjs update`).

## 6. Desde el ordenador
```
DM_USER_PW='…' DM_ADMIN_PW='…' node tools/vault.mjs create   # cofre nuevo desde private/
DM_ADMIN_PW='…' node tools/vault.mjs update                  # contenido nuevo, mismas claves
DM_PW='…' node tools/vault.mjs check                         # comprobar una clave
DM_ADMIN_PW='…' node tools/vault.mjs export copia.plain.json # copia en claro (privada)
```

## 7. Qué protege y qué no
- Protege: nadie sin clave puede leer el cancionero, aunque el repositorio sea público; solo quien tenga la clave de administrador **y** el token puede publicar.
- No protege: quien tenga la clave de usuario puede compartirla o hacer capturas. Un dispositivo desbloqueado con la sesión recordada da acceso.
- Los datos personales (favoritas, repertorios, progreso) se guardan solo en cada dispositivo.

## Audios y documentos (modo estudio)

- **Dónde se guardan:** en Cloudflare R2 (espacio `cancionero-dm`, plan gratuito: 10 GB). La app y las letras siguen en GitHub.
- **Cifrado:** cada archivo y sus datos (título, canción, descripción) se cifran en el móvil con la clave del cancionero antes de subirlos. Cloudflare solo ve datos cifrados.
- **Quién puede qué:**
  - Usuario: ver, escuchar y descargar.
  - Colaborador (clave compartida, se escribe en *Ajustes › Colaborador*): subir; editar lo subido por colaboradores; pedir que se borre algo.
  - Administrador (con el token de GitHub guardado): todo, incluida la papelera (30 días) y la clave de colaborador (*Administración › Audios y documentos*).
- **Límites:** audio hasta 20 MB, documentos hasta 10 MB, 20 subidas por hora de colaboradores, tope total de 9 GB.
- **Montaje:** `.github/workflows/cloudflare.yml` despliega `worker/` con los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` del repositorio y deja el resultado en `cloudflare/estado.json`.
- **Pruebas:** `tests/test_worker.mjs` (permisos del servidor) y `tests/test_media.py` (modo estudio completo en el navegador), ambos contra `wrangler dev` en local.

## Canciones nuevas y grupos

- **Nueva canción** (Administración › Canciones y grupos): desde un PDF, un Word (.docx), un texto o una foto. La app saca letra y acordes al editor; se revisa con «Vista previa» y se guarda en borrador. Nada se publica hasta pulsar «Publicar cambios».
  - PDF con texto: posición real de cada acorde (prueba con las 66 canciones del cancionero original: 99,7 % de versos y 94 % de acordes en su carácter exacto; el resto, a un carácter).
  - Word/texto: columnas tal cual (exacto con letra de ancho fijo; si no, la app avisa de que es aproximado).
  - Foto o PDF escaneado: lectura de texto (OCR) en el propio dispositivo (`vendor/tesseract`, se descarga solo al usarlo); acordes aproximados, siempre a revisar.
- **Grupo automático**: el primer grupo en el que ya han salido todos sus acordes (contando los grupos anteriores); si trae algún acorde que no sale en ninguna otra canción, el último grupo, y la app dice cuáles son. Se puede cambiar a mano (Grupo/Posición › «Aplicar»).
- **Grupos**: añadir, renombrar, reordenar (↑ ↓) y borrar los vacíos.
- **Retirar canción**: deja de verse, pero no se borra; se recupera desde «Canciones y grupos».
- Pruebas: `tests/test_import.py`.
- **Canciones de colaboradores**: con el modo colaborador activo, *Ajustes › Colaborador › Nueva canción* (mismo lector de archivos y vista previa). Se guardan cifradas en Cloudflare (tipo `s`) y la tuna las ve al momento como «Nueva · sin revisar». El colaborador puede editar las suyas; no puede borrar ni tocar el cancionero. El administrador, en *Canciones y grupos › Enviadas por colaboradores*: «Incorporar al cancionero» (pasa al borrador con grupo automático; al publicar, deja de salir como enviada) o «Rechazar» (papelera, 30 días). Pruebas: `tests/test_collab_songs.py`.

## Versión 1.4 (modo estudio y metrónomo)

- Cabecera del modo estudio: «Ver» (ficha o partitura), − / + (zoom de la partitura o tamaño de letra en la ficha) y menú ⋯ (Archivos, Subir, Actualizar, Metrónomo, Página entera, Ajustar al ancho, Pantalla completa, Reproductor al lado, Favorita, Opciones de lectura, Salir).
- Zoom de 0,4× a 3×; por debajo de 1× caben varias páginas a lo ancho. Pellizco en el móvil, ⌘/Ctrl + rueda o gesto del trackpad en el ordenador.
- Pasar página: ▲ ▼, flechas ↑ ↓ o Av/Re Pág (pedal Bluetooth en esas teclas) y, si se activa en Ajustes, tocar abajo/arriba. ▼ deja arriba el último pentagrama que se veía (detecta las líneas del pentagrama); en la ficha salta por estrofas.
- Reproductor compacto (⋯ despliega audio, A–B y velocidad); en pantallas anchas, dos filas; en horizontal, una; opción de reproductor al lado.
- Metrónomo (Aa › Metrónomo o ⋯ › Metrónomo): tempo, compás con acento, «Marcar», pulso visual, volumen, cuenta de entrada antes del audio. Tempo de referencia por canción en Administración › Editar canción › Tempo.
- Pruebas: `tests/test_v14.py`.

## Versión 1.5 (afinador)

- Pestaña «Afinador» en el inicio, y también en Aa y en ⋯ del modo estudio. Escucha por el micrófono y detecta la nota en el propio móvil (YIN), sin conexión.
- Instrumentos: bandurria (1ª La 440: La Mi Si Fa# Do# Sol#), laúd (las mismas, una octava más grave), guitarra, contrabajo y cromático. Modo automático (reconoce la cuerda) o manual (la elegida; corrige armónicos de octava). Afinado = ±5 cents.
- La de referencia ajustable (430–450 Hz) y «Oír la nota». Al abrirlo se pausan el audio y el metrónomo; al cerrarlo se apaga el micrófono.
- Pruebas: `tests/test_tuner.py` (micrófono simulado con cuerdas pulsadas; error medido < 0,5 cents).

## Versión 1.6 (TunApp)

- **Nombre:** la app pasa a llamarse **TunApp**, «el hub de contenidos de la Tuna de Derecho de Murcia». En el iPhone, el nombre bajo el icono solo cambia si se quita la app de la pantalla de inicio y se vuelve a añadir (Compartir › Añadir a pantalla de inicio); los datos guardados se conservan. El icono sigue siendo el escudo.
- **Al abrir:** pantalla de carga con la capa (≈1,8 s) que se funde con la siguiente. La contraseña se pide solo la primera vez en cada dispositivo (o si cambia); después se entra directamente al **inicio**.
- **Inicio:** el afinador, que **no escucha hasta pulsar «Empezar a afinar»** (así no se pide el micrófono a quien solo va al cancionero), y dos botones: **Cancionero** y **Agenda y avisos** (de momento «Próximamente», con la foto de la ronda). En el cancionero, «‹ Inicio» (arriba) o el botón Afinador vuelven al inicio. Un enlace directo a una canción la abre sin pasar por el inicio.
- **Afinador:** pantalla encendida mientras escucha; «♪ Oír Mi (2ª)» dice qué nota suena (la elegida en manual, la última detectada en automático), apaga el micrófono mientras suena para no oírse a sí mismo y la saca por el altavoz; al terminar vuelve a escuchar. Al salir de la app o ir al cancionero deja de escuchar. Desde una canción (Aa o ⋯ › Afinador) se abre como ventana y escucha en el acto.
- **Móvil en horizontal (modo estudio):** cabecera de una fila (título y «Ver» juntos), reproductor de una fila; ⋯ abre audio, A–B y velocidad en un panel flotante que se cierra al tocar fuera y no se recuerda abierto; ⌄ esconde el reproductor en un botón ▶ flotante (con ⌃ para recuperarlo); al bajar por la partitura se esconden cabecera y reproductor, y al subir vuelven.
- Imágenes: `img/capa.webp` (carga, acceso e inicio) e `img/ronda.webp` (agenda).
- Pruebas: `tests/test_v16.py` (carga, acceso, inicio, afinador con pantalla encendida y sesión de audio simuladas, agenda, horizontal).

## Versión 1.6.1 (afinador con grabación real de guitarra)

- Probado con una grabación real de guitarra (6 cuerdas, voz entre medias y ajustes de clavija), guardada fuera del repositorio en `private/grabaciones/` y convertida en prueba permanente (`tests/test_tuner_real.py`).
- **No muestra lecturas mientras se habla:** solo enseña la nota cuando la lectura se asienta (la voz nunca se asienta). Lecturas falsas entre pulsaciones: de 120 a 7.
- **Final de la nota:** cuando la cuerda se apaga (por debajo del 12 % del golpe) se mantiene la última lectura buena; antes, el armónico de la cola podía hacer saltar a otra cuerda (La2 → Mi4).
- **Sin pulsar de nuevo, un salto a la octava, la quinta de la octava o la doble octava se trata como armónico** de la misma cuerda; y si a mitad de periodo hay un mínimo claro, se toma la octava de arriba (evita leer Si2 en lugar de Si3).
- **«Asentándose…»:** tras un golpe fuerte las cuerdas graves suenan hasta +15 cents y van bajando durante 1–2 s; mientras bajan no se aconseja aflojar. Avisos ámbar o rojo con cuerdas afinadas: de 97 a 7.
- Corregido: con una lectura inestable lejos de la nota podía seguir en verde («Afinada»).
- **Cuatro venezolano:** 1ª Si3, 2ª Fa#4, 3ª Re4, 4ª La3 (afinación re-entrante). En el inicio, las cuerdas se reparten en tantas columnas como tenga el instrumento.

## Versión 1.7 (afinador renovado, notación y fondo)

- **Afinador:** recuadro con la nota en grande en inglés («A») y debajo, pequeña, en español («La»); a su lado, el número de cuerda («1ª cuerda»); aguja en arco con la franja verde (±5 cents) y el mensaje con los cents («Afinada · +3 cents»). Todo el recuadro se colorea (verde, ámbar, rojo).
- **Cuerdas:** dentro de cada recuadro, la nota en inglés y el número; encima y fuera, el nombre en español.
- **Ajustes › Afinador › Nombres de las notas:** inglés y español (por defecto), solo español o solo inglés. Se guarda en cada dispositivo.
- **Capa de fondo en el cancionero:** en tablet y ordenador (≥ 900 px), fija detrás de un panel oscuro; en el móvil, una franja arriba que se funde en negro. Nunca dentro de las fichas.

## Versión 1.8 (imprimir y ayuda)

- **Imprimir** (diálogo del sistema: AirPrint en el iPhone, servicio de impresión en Android, «Guardar como PDF» en el ordenador). A4, blanco y negro, sin cortar estrofas:
  - Ficha: Aa › «Imprimir», con o sin diagramas.
  - Partitura: modo estudio › ⋯ › «Imprimir» (todas las páginas del PDF, o la imagen).
  - Repertorio: «Repertorios» › «Imprimir la lista» (cada canción en su página).
  - Guía: Ayuda › «Imprimir la guía».
- **Ayuda** (`js/help.js`, un único contenido para todo):
  - Botón **?** en el inicio, en la cabecera del cancionero y en la ventana del afinador; «Ayuda» en Aa y en ⋯ del modo estudio. Muestra la ayuda de la pantalla en la que se está.
  - Pestaña **Ayuda** del cancionero: preguntas frecuentes con buscador (sin tener en cuenta acentos), guía por pantallas (la de Administración solo para administradores), «Imprimir la guía» y novedades.
  - **Novedades:** tras actualizar, una tarjeta en el inicio con lo nuevo desde la última versión vista en ese dispositivo (`derechoMurcia.news`). Para cada versión nueva hay que añadir su entrada en `NEWS` de `js/help.js`.
- Pruebas: `tests/test_v18.py`.

## Versión 1.8.1 (audios en Android con Edge)

- En una tablet Android con **Edge** los audios no sonaban (se quedaba en «Descargando 100 %»); con Chrome sí. El audio era un .m4a AAC normal.
- Ahora el tipo del archivo se detecta por su contenido (p. ej. `audio/mp4` en lugar de `audio/x-m4a`) y, si el navegador no abre el audio en 6 s, la app pasa sola a un **modo compatible**: el service worker sirve el audio desde una dirección normal de la app (`_audio/…`, con saltos `Range`). La copia temporal (caché `tunapp-media`) se borra al salir del modo estudio o cerrar sesión.
- Si tampoco funciona: «No se pudo abrir», explicación (usar Chrome en Android, Safari en el iPhone) y «Descargar el audio». Ya no sale el engañoso «Toca ▶ de nuevo».
- Para forzar el modo compatible al probar: `localStorage.setItem("derechoMurcia.audioMode", "sw")`.
- Pruebas: `tests/test_v181.py` (simula el fallo en Chromium).
- **Afinador en Chrome para Android** (no se movía la aguja; con Edge, iPhone y Mac sí): el procesador de audio se reanuda después de abrir el micrófono; si durante 2,5 s solo llegan ceros, se rehace una vez y, si sigue igual, se avisa («No llega sonido del micrófono…»). Barrita de nivel bajo la nota para ver que el micrófono recibe sonido.

## Versión 1.8.2

- **Afinador en Chrome para Android:** en una tablet Samsung, Chrome entrega el micrófono muy flojo (la barrita apenas se movía y se quedaba en «Toca una cuerda»). El umbral de «hay sonido» ya no es fijo (0,006): se calcula según el ruido de fondo de los últimos 8 s (entre 0,0002 y 0,006). Probado con la grabación de guitarra a 1/20 y a 1/200 del volumen: sigue reconociendo las cuerdas (`DM_GAIN=0.05 python3 tests/test_tuner_real.py`). La barrita de nivel pasa a escala logarítmica.
- **Edge en Android:** si un audio no se puede abrir, el aviso dice «Edge no reproduce estos archivos. Instala la aplicación utilizando Chrome.» (se detecta Edge por el navegador).

## Versión 1.9 (agenda informativa)

- **Inicio:** bajo el afinador, los **3 próximos** ensayos o eventos (de todos, por fecha y hora, sin límite de días); botones **Ensayos · Eventos · Cancionero**. Mientras no escucha, el afinador queda compacto para que se vean.
- **Ensayos:** horario habitual (por defecto jueves 21:15, Centro Cultural de El Palmar) que genera los ensayos de las **próximas 5 semanas**; no se guarda nada por adelantado. Cada ensayo concreto se puede editar (hora, lugar, mapa, descripción, canciones, comentarios), cancelar o devolver al horario habitual; se pueden añadir ensayos extra.
- **Eventos:** actuación, certamen, ronda, embarque, contrato u otro; tabla por fecha y hora con filtro por grupo (actuaciones y certámenes juntos). Actuaciones y certámenes llevan «Repertorio», elegido con el mismo selector que los ensayos. Ficha con fecha, hora (y fin), lugar con «Abrir en Mapas», descripción, canciones y comentarios. Sin importes.
- **Pasados:** fuera de la vista, en «Ver pasados» al final de cada lista.
- **Quién edita:** colaboradores (clave de colaborador) y administradores con el permiso de GitHub. Los demás solo consultan.
- **Selector de canciones:** todas por orden alfabético, con buscador; se marcan y quedan numeradas en el orden en que se marcan. En la ficha, cada canción abre su ficha del cancionero (letra, acordes, audios).
- **Datos:** un único documento cifrado con la clave del cancionero en el Worker (`/agenda`, `sys/agenda.json`, versión `v`; la anterior en `sys/agenda-prev.json`). Cada cambio parte de la última versión del servidor; si otro guardó entre medias (409) se reintenta sobre la suya. Copia cifrada en el dispositivo (`derechoMurcia.agenda`) para verla sin conexión.
- Código: `js/agenda.js`. Pruebas: `tests/test_v19.py`; Worker: `tests/test_worker.mjs` (65).

## Versión 1.9.1 (el administrador edita con su contraseña)

- **Permisos:** el administrador tiene todos los permisos del colaborador y además los suyos. Ya no necesita la clave de colaborador ni el token de GitHub para crear ensayos y eventos, subir o borrar audios y partituras, ni gestionar la clave de colaborador.
- **Cómo funciona:** al entrar con la contraseña de administrador, la app guarda en ese dispositivo una credencial derivada de ella. En el cofre publicado (`data/vault.json`) solo va su huella (`adm`), y el servidor de audios (Worker versión 3) la compara con esa huella.
- **Sesión ya abierta (recordada):** en «Ensayos», «Eventos» o Ajustes › Administrador aparece **«Activar la edición»**. Pide la contraseña de administrador una sola vez en ese dispositivo.
- **Si cambias la contraseña de administrador** y publicas, la anterior deja de valer en el servidor en unos minutos. El dispositivo desde el que la cambias sigue activo; en los demás se vuelve a pedir.
- **Lo que sigue necesitando el token de GitHub:** publicar cambios del cancionero (fichas, contraseñas, incorporar canciones), porque eso se guarda en GitHub.
- **Cerrar sesión** borra también esta credencial.
- **Aviso de versión nueva:** ahora sale lo primero, arriba del inicio y en la pantalla de la contraseña. También sale si la actualización se descargó con la app cerrada.

## Versión 1.9.2 (actualización automática)

- **La versión nueva se pone en marcha sola** en cuanto termina de descargarse (`skipWaiting` en `sw.js`). Ya no espera a que nadie toque el aviso.
- **Pantallas abiertas con la 1.9.2 o posterior:** el service worker les avisa. Si no se está haciendo nada, la app se recarga sola. Si suena un audio, se está afinando, el metrónomo está en marcha, hay una ventana abierta o se está escribiendo, no se interrumpe: sale el aviso «Hay una versión nueva» y la recarga se hace al tocarlo o al volver a la app.
- **Versiones antiguas** (cualquier anterior, incluidas las de antes de TunApp): no contestan al aviso, así que el service worker nuevo las recarga a los 3 segundos (`client.navigate`). Así se rescata a quien se quedó atascado en una versión vieja. Se conservan la sesión, las favoritas y los ajustes.
- La primera instalación no provoca recargas.
- Prueba: `tests/test_v192.py` (parte de un móvil con la 1.5.1 abierta).

## Versión 2.0

- **Subida múltiple** (`js/media.js`, `uploadForm`): se eligen o arrastran varios archivos. Cada uno es una fila con título, tipo e instrumento deducidos del nombre del archivo (`guessCat`, `guessInst`), con «Aplicar a todos». Se suben uno detrás de otro; si alguno falla (demasiado grande, red), queda en rojo para reintentarlo y los demás ya están publicados.
- **Archivos de canciones de colaborador:** se guardan con el identificador provisional `col-<item>`. Al incorporar la canción, la definitiva muestra también esos archivos (`Media.setAliases`, a partir de `fromItem` en el catálogo). No se mueve nada en el servidor.
- **Botón «⌂ Inicio»** (`.homebtn`): rojo, arriba a la izquierda, en el cancionero y en la agenda.
- **Inicio:** 4 próximos; los botones de abajo llevan fondo opaco. Nota «¿Necesitas una app?» en el inicio y en Ayuda: la dirección se monta en JavaScript (`mailLinks`, `data-u`/`data-d`) y no aparece entera en el HTML.
- **Agenda:** «Compartir por WhatsApp» (`wa.me`, con tipo, fecha, hora, lugar y enlace `#/ev/<clave>`) y «Copiar enlace». El enlace funciona también sin sesión: tras la contraseña lleva al evento. El lugar se elige de una lista (`PLACES` en `js/agenda.js`: Centro Cultural de El Palmar, Plaza de la Universidad, «Otro…»); para añadir lugares fijos, se amplía esa lista.
- **Ficha:** sin etiquetas informativas; botón grande «🎧 Audios y partituras». El administrador ve «N anclajes por revisar», que al tocarlo activa el marcado. En Administración, «Anclajes por revisar» lista las canciones afectadas.
- **Listado:** ya no sale «Pendiente» (solo «Aprendiendo» y «Dominada»).
- **Metrónomo:** «👆 Toca el ritmo» (mediana de los últimos toques, al pulsar).
- **Dictado** (`js/dictado.js`): 🎤 en el buscador y en los campos de «Nuevo evento», con el reconocimiento de voz del navegador. Si no está disponible, no aparece. En Ayuda se explica el 🎤 del teclado.
- Prueba: `tests/test_v20.py`.

## Versión 2.1

- **Administración ordenada:** Estado (publicar) · Importar canciones (nueva canción, enviadas por colaboradores y correcciones de acordes) · Editar canción · Grupos · «Más ajustes» (anclajes por revisar, audios y documentos, importar desde copia .json, contacto, claves, GitHub, copias).
- **Pestañas:** A–Z · Grupos · Repertorios · Favoritas · Aprendizaje · «⋯ Más» (Acordes, Ajustes, Contactar, Ayuda, Administración). En el móvil van en una rejilla de 3 × 2.
- **Grupos vacíos:** el administrador los ve en «Grupos» (marcados «vacío · solo lo ves tú») y los puede borrar con ✕ en Administración › Grupos.
- **Borrar ensayos:** los del horario habitual se marcan en la agenda como `exc[fecha] = {del: true}`; se recuperan al final de la lista de Ensayos.
- **Repertorios por evento:** las tarjetas salen de los eventos próximos (no ensayos, no cancelados) con canciones (`Agenda.reps()`). La vista del repertorio usa la pestaña interna `rep`. «Recorrer en orden» abre la ficha con el contexto `ev:<clave>`, y «Siguiente» sigue el repertorio. En el formulario: «Copiar el repertorio de otro evento» y ↑ ↓ ✕ para ordenar y quitar.
- **Correcciones de acordes de colaboradores:** se guardan en el Worker como canción de colaborador (`kind: "s"`) con `cat: "correccion"`, `fix: <id de la canción>` y `note`; el servidor no cambia. La app las aplica al momento (`FIX`, «Ver original») y el administrador las incorpora (borrador; `fixFrom` en la ficha; tras publicar se borran del servidor) o las rechaza. Las líneas no tocadas se conservan exactamente como estaban (`mergeRows`: medio carácter, marcas de revisión).
- Prueba: `tests/test_v21.py`.

## Versión 2.2 (avisos de la tuna)

- **Tablón en el inicio** (`js/avisos.js`): lo leen todos; publican y borran el administrador y los colaboradores (cualquier aviso). Texto cifrado con la clave del cancionero (`aviso:<id>`), con caducidad (máximo 6 meses) y autor (el nombre de Ajustes). Se guarda en el Worker en `sys/avisos.json`.
- **Notificaciones al móvil (Web Push):** cada tuno pulsa «🔔 Activar avisos en este móvil» (en el iPhone, con la app instalada en la pantalla de inicio). La suscripción se guarda en `push/<hash>.json`. Al publicar un aviso con la casilla «Enviar también como notificación», el Worker cifra el texto para cada móvil (RFC 8291) y lo firma (VAPID). «Probar» manda una prueba solo a ese móvil; «Desactivar» la borra. Las suscripciones caducadas (410) se borran solas. Colaboradores: como mucho 10 notificaciones al día.
- **Claves de las notificaciones:** las genera el propio Worker la primera vez y las guarda en R2 (`sys/vapid.json`). La privada no sale de Cloudflare ni pasa por GitHub. Si se borra ese archivo, se crean otras y todos tienen que volver a activar los avisos.
- **Recordatorios automáticos:** la víspera de cada ensayo o evento (no cancelado), a las 19:00 hora de Murcia. Como la agenda está cifrada, la lista la prepara el móvil de un colaborador o administrador al cargar o cambiar la agenda (ensayos de las próximas 16 semanas y todos los eventos) y la sube a `sys/rem.json` (fecha, hora, lugar y nombre del evento, **en claro** en el almacenamiento privado de Cloudflare). La tarea programada del Worker corre a las 17:00 y 18:00 UTC y solo envía cuando en Murcia son las 19:00. Para que los ensayos fijos sigan teniendo recordatorio, basta con que un colaborador o el administrador abra la app de vez en cuando (la lista se rehace sola si le quedan menos de 60 días).
- **Administración › Estado:** cuántos móviles tienen los avisos activados y cuál es el próximo recordatorio.
- **Límite del plan gratuito:** 50 conexiones salientes por petición; las notificaciones se envían en tandas de 40, cada una en una invocación aparte del Worker (enlace `SELF` en `wrangler.toml`).
- **Barra superior de la canción:** sin efecto de desenfoque (en el iPhone difuminaba los botones).
- Pruebas: `tests/test_push.mjs` (Worker, 40) y `tests/test_v22.py` (app, 39).

## Versión 2.3 (calendario de la tuna y aviso de cambios)

- **Calendario suscrito:** `https://<worker>/cal/<llave>.ics` (`worker/src/ical.js`). Sin contraseña: la llave del enlace (160 bits, `sys/cal.json`) es lo que lo protege. La app lo pide con `GET /cal/link` (cualquiera que haya entrado); el administrador lo renueva en Administración › Estado («Cambiar el enlace del calendario»): el anterior deja de funcionar.
- **Datos:** el móvil de un colaborador o administrador sube, junto con los recordatorios (`PUT /push/rem`, campo `cal`), fecha, hora, lugar y nombre de los ensayos (16 semanas) y eventos (desde hace un año). Quedan **en claro** en `sys/cal-data.json`. No van descripción, comentarios ni canciones. Los ensayos ya pasados se conservan un año. Sin hora de fin, el evento dura 2 horas. Lo cancelado sale como «❌ CANCELADO · …».
- **Aviso de cambios:** al cambiar fecha, hora o lugar, cancelar, recuperar o borrar (también el horario habitual), la app pregunta «¿Avisar a la tuna de este cambio?» (`changeText` en `js/agenda.js`) y llama a `POST /push/change`. Colaboradores: hasta 20 al día en total. Crear un evento o cambiar canciones, descripción o comentarios no pregunta.
- **«Guardar en mi calendario»:** evento suelto, `.ics` del servidor (Apple, Outlook) o enlace de Google Calendar. No se actualiza solo.
- **«Cancelar este evento»** para eventos (antes solo se podían cancelar ensayos).
- Prueba: `tests/test_v23.py` (34; necesita `pip install icalendar`).

## Versión 2.4 (notas personales en las partituras)

- **`js/notas.js`:** capa SVG sobre cada página del modo estudio (PDF o imagen); el archivo original no se toca. Coordenadas relativas al ancho de la página (0–1000). El trazo en curso se pinta en un lienzo aparte (`.ntlive`) y al soltar pasa al SVG.
- **Lápiz, dedo y palma:** lápiz óptico y ratón escriben siempre. Al detectar un lápiz, el dedo pasa a mover la página (`prefs.pen`); el botón del dedo lo cambia (`prefs.finger`). Con el lápiz apoyado o cerca (600 ms) los toques se ignoran. Goma del Surface Pen y botón lateral: borran.
- **Guardado:** solo en el dispositivo, sin cifrar (IndexedDB `tunapp-notas`, un registro por documento con el id del archivo del servidor). No se envía nada. Copia en ⋯ › «Mis notas…» (`tunapp-notas`, JSON): al cargarla se une a lo que haya, sin borrar. La copia de Ajustes no las incluye.
- **Al imprimir** la partitura salen las notas, salvo que estén ocultas.
- Si se borra y se vuelve a subir un archivo, es otro documento: las notas del anterior no pasan al nuevo.
- Prueba: `tests/test_v24.py` (42; necesita `DM_FILES`).

## Versión 2.5 («Mi código»: lo mismo en todos los dispositivos)

- **`js/sync.js`:** cada tuno crea un código de 16 caracteres (75 bits al azar + uno de control) en ⋯ Más › Ajustes o en «Mis notas…» y lo pone en sus otros dispositivos, escribiéndolo o con el QR (lector dentro de la app; `vendor/qr/`: qrcode-generator, MIT, y jsQR, Apache 2.0). Sin cuentas ni nombres.
- **Qué viaja:** notas de las partituras, favoritas, progreso y repertorios propios. No viajan los ajustes de lectura.
- **Servidor (Worker 7):** `sync/<huella>/u` y `sync/<huella>/n-<documento>` en R2, cifrado con una clave que sale del código (PBKDF2, AES-GCM). Ni el administrador ni Cloudflare pueden leerlo ni recuperarlo. Escritura con versión (etag): si otro dispositivo guardó antes, 409 y se vuelve a unir. Hay que haber entrado en la app. Límites: 2 MB por partitura, 25 MB y 400 objetos por código, 900 códigos.
- **Unión:** a tres bandas contra la última versión acordada (IndexedDB `tunapp-sync`). Lo borrado en un sitio se borra en los demás, salvo que allí se haya cambiado.
- **Cuándo:** al abrir la app o volver a ella, al abrir una partitura (como mucho cada 15 s), a los 5 s de un cambio y al recuperar la conexión.
- **«Borrar mi copia de internet»:** el código deja de valer; cada dispositivo conserva lo suyo.
- Prueba: `tests/test_v25.py` (36; necesita `DM_FILES` y ffmpeg).

## Versión 2.6 (motes y asistencia)

- **`js/tunos.js`:** tras la contraseña común (que no se vuelve a pedir a quien ya entró) se pregunta el mote una vez por dispositivo; «Ahora no» lo deja para otro día (3 días). Sin aprobación del administrador.
- **Identidad:** el mote va unido a «Mi código» (si no hay, se crea). Del código sale una llave (cabecera `X-User`); el servidor solo guarda su huella. En otro dispositivo se entra con el código, no con el mote. No puede haber dos motes iguales (sin contar mayúsculas, tildes, espacios ni guiones).
- **Servidor (Worker 8):** `sys/users.json` (motes cifrados con la clave del cancionero) y `asis/<evento>/<tuno>` (s, n, q; un objeto por respuesta, para que puedan contestar todos a la vez; se borran a los 200 días).
- **Asistencia:** en las próximas citas del inicio y en la ficha de cada ensayo o evento; toda la tuna ve quién va, quién no, quién duda y quién no ha contestado. En lo pasado se ve, pero no se cambia. No hay respuestas en lo cancelado. Contestar necesita conexión.
- **Firma:** los avisos (también en la notificación), los avisos de cambios, los archivos y las correcciones llevan el mote.
- **Administración › Tunos:** corregir o borrar motes. Si alguien pierde su código en todos sus dispositivos: borrar su mote y que se vuelva a apuntar (pierde sus respuestas).
- Prueba: `tests/test_v26.py` (36, con `DM_MOTE=1`). Las anteriores usan `PYTHONPATH=tests/compat` para dejar el mote en «Ahora no».

## Versión 2.6.1

- **Avisos y calendario:** en el inicio (y el calendario en Ensayos y Eventos) solo se ofrecen hasta usarlos. Después, y con «Ahora no» / «Ya estoy suscrito», quedan en ⋯ Más › Ajustes. La app no puede saber si alguien está suscrito de verdad: lo da por hecho al tocar «Suscribirme» en el iPhone.
- **Actualización:** (1) también se busca versión nueva al volver a la app (cada 10 s como mucho), no solo al arrancar; (2) el service worker descarga los archivos con `cache: "reload"`: antes, si se publicaba a los pocos minutos de otra actualización, podía guardar archivos viejos con el número de versión nuevo. Ajustes › «Buscar actualización». Prueba: `tests/test_v261_act.py` (con un commit como argumento prueba esa versión; la 2.6 falla las dos).
- **Difuminado de arriba en el iPhone:** es un efecto de iOS 26 y posteriores sobre las apps instaladas con la barra de estado «black-translucent»; la causa apuntada en la 2.2 (`backdrop-filter`) no era la buena. Se cambia a «default», pero iOS solo lo lee al añadir la app a la pantalla de inicio: las instalaciones de antes lo conservan hasta reinstalar. En ellas, el inicio y la agenda bajan un poco lo de arriba. Sin comprobar en un iPhone.

## Versión 2.7 (colaboradores por mote y asistencia privada en los ensayos)

- **Colaboradores:** los nombra el administrador en Administración › Tunos («Hacer colaborador» / «Quitar colaborador»). El tuno entra con la llave de su mote (credencial `u:`), sin clave. Al quitarlo, el servidor deja de aceptarlo al momento.
- **Clave común de colaborador:** sigue valiendo hasta que se retire (botón en Tunos). Quien solo tenga la clave pasa a ser tuno y la app le sigue funcionando.
- **Permisos:** tuno: cancionero, audios, sus notas, contestar. Colaborador: además agenda, avisos, ver quién va a los ensayos, subir archivos, correcciones. Administrador: además publicar el cancionero, nombrar colaboradores, motes, última entrada y registro.
- **Asistencia:** en los ensayos (fijos y extra), el servidor manda a cada tuno solo su respuesta; todas, a colaboradores y administrador. En los demás eventos, a todos. Para distinguirlos, la lista del calendario lleva `ens`; si no consta, se trata como privado hasta que un colaborador o el administrador abra la app.
- **Última entrada** (`seen` en `sys/users.json`): solo el día, y solo la ve el administrador. Se explica en la Ayuda.
- **Registro de cambios** (`sys/log.json`): los últimos 200 cambios de agenda, avisos, subidas y cargos, con mote y texto cifrado. Lo apunta la app de quien hace el cambio; sirve para saber quién hizo qué, no como prueba.
- Prueba: `tests/test_v27.py` (38, con `DM_MOTE=1`).

## Versión 2.8 (Organizar y Administrar)

- **Tres perfiles:** tuno, organizador (antes «colaborador»; lo nombra el administrador) y administrador. Cada uno ve solo sus botones; los permisos los sigue comprobando el servidor (Worker 9, sin cambios).
- **`#/organizar`** (organizadores y administrador): próximas citas con recuento, crear aviso, ensayo extra, evento u horario fijo, y añadir canción, corregir o subir archivos eligiendo la canción.
- **`#/administrar`** (solo administrador): portada con «Para revisar» y cinco apartados: `tunos`, `cambios`, `cancionero`, `accesos` y `mantenimiento`. Son los recuadros de siempre (`adminPanel`), marcados con `data-s`; `#/administrar/todo` los enseña todos juntos (lo usan las pruebas).
- «⋯ Más» ya no tiene Administración. En Ajustes, la clave común solo sale mientras exista.
- En el servidor y en el código se conserva el nombre interno `collab`.
- Prueba: `tests/test_v28.py` (`DM_MOTE=1`).

## Versión 2.9 (autonomía de los organizadores y deshacer) · Worker 10

- **Sin visto bueno:** las canciones añadidas y las correcciones (`cat: correccion`, `fix: <id>`) valen al momento. Hay una sola corrección por canción, que cualquiera puede sustituir. Si el administrador guarda la canción en el editor, `fixFrom` y `fixAt` indican qué corrección ya está dentro del cancionero; una corrección posterior vuelve a mandar.
- **No se pisan:** al sustituir, el móvil manda la versión de la que partía (`base` en `X-Meta`); si no coincide, 409.
- **Versiones:** `h/<id>/<fecha>.bin|.json`, como mucho 15 por canción. `GET /item/<id>/ver`, `GET|POST /item/<id>/ver/<v>` (solo administrador).
- **Organizadores en el servidor:** editan, marcan de referencia, borran y recuperan cualquier archivo; no retiran canciones ni correcciones enteras (`kind s`) ni borran definitivamente. Límite: 100 subidas por hora entre todos.
- **Deshacer:** cada apunte de `/log` lleva, cifrado, cómo deshacerlo (`un`) y, si deshace otro, su fecha (`ref`).
- **Sin conexión:** copia cifrada de lo añadido y corregido en la caché `tunapp-songs`.
- «Descargar contenido en claro» incluye lo corregido y lo añadido (`extra`).
- Pruebas: `tests/test_v29.py` (`DM_MOTE=1`) y `tests/test_worker.mjs`.

## Versión 2.10 (anotaciones de la tuna en las partituras) · Worker 11

- Solo en partituras (PDF e imagen) del modo estudio; la ficha de letra y acordes no tiene anotaciones.
- **Dos capas:** la personal (como desde la 2.4) y una común por partitura. En ✏️, organizadores y administrador eligen «Solo para mí» (siempre al empezar) o «Para toda la tuna». Se publica al pulsar «Listo», al cambiar de capa o al salir: una versión por sesión, no por trazo. Sin conexión queda pendiente y se envía después.
- **Servidor:** `nt/<id>.json` (actual), `nh/<id>/<v>.json` (15 anteriores), `sys/nt.json` (fechas; van en `/index` como `nt`). `GET|PUT /notas/<id>` (escriben organizadores y administrador; `base` = versión de partida, 409 si cambió), `GET /notas/<id>/ver` y `POST /notas/<id>/ver/<v>` (solo administrador). Todo cifrado con la clave del cancionero.
- **Dos a la vez:** se unen (lo nuevo de cada uno y lo que cada uno borró), con la misma unión que «Mi código».
- En el dispositivo, la capa común se guarda en `tunapp-notas` con la clave `T<id>`; no viaja con «Mi código» ni entra en la copia de «Mis notas».
- «✏️ anotaciones nuevas»: versión del servidor posterior a la última vista en ese dispositivo y de menos de 30 días.
- «Deshacer» en Últimos cambios (`k: "nt"`).
- Prueba: `tests/test_v210.py` (`DM_MOTE=1`).
