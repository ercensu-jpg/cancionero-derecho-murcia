/* Ayuda dentro de la app: ayuda de cada pantalla (botón «?»), novedades de cada versión y preguntas frecuentes con buscador.
 * Un solo contenido para todo: la sección «Ayuda», el «?» y la guía imprimible salen de aquí. */
(function () {
  "use strict";
  var SCREENS = {
    inicio: { t: "Inicio y afinador", items: [
      "Elige tu instrumento en la fila de arriba: bandurria, laúd, guitarra, contrabajo, cuatro o cromático (cualquier nota).",
      "Pulsa «Empezar a afinar» y toca una cuerda. El micrófono solo se usa mientras pone «Escuchando».",
      "La nota sale en grande (en inglés, con el nombre en español debajo) y, a su lado, el número de cuerda. Verde: afinada. Ámbar o rojo: «Alta: afloja» o «Baja: aprieta».",
      "«Asentándose…»: tras un golpe fuerte la cuerda suena un poco alta y va bajando. Espera un segundo, o pulsa más suave.",
      "Automático reconoce la cuerda que tocas. Manual: toca un recuadro de cuerda para afinar solo esa.",
      "«♪ Oír…» hace sonar la nota de referencia por el altavoz. Mientras suena, el afinador no escucha.",
      "Bandurria y laúd tienen órdenes dobles: pulsa una cuerda cada vez.",
      "Debajo del afinador, los 4 próximos ensayos o eventos: toca uno para ver su ficha.",
      "Abajo: «Ensayos», «Eventos» y «Cancionero». Los organizadores ven además «Organizar»."
    ] },
    cancionero: { t: "Cancionero", items: [
      "Busca por título o recorre «Todas A–Z», «Grupos» (el orden para aprender), «Favoritas» o «Repertorios».",
      "«Continuar» te lleva a la última canción que abriste.",
      "En «Repertorios» haces listas para un ensayo o una actuación, y puedes imprimirlas.",
      "«Acordes» es la biblioteca de digitaciones; «Contactar» abre WhatsApp con el administrador.",
      "En «Ajustes» eliges el tamaño de letra, el modo de lectura, los nombres de las notas del afinador y la copia de seguridad.",
      "«‹ Inicio» (arriba a la derecha) vuelve al afinador."
    ] },
    ficha: { t: "Ficha de una canción", items: [
      "Cada acorde va encima de la sílaba exacta donde cambia. Los diagramas de guitarra están arriba.",
      "Aa abre las opciones: modo Aprendizaje, Actuación (sin diagramas) o Cantante (solo letra), tamaño de letra, nocturno y pantalla encendida.",
      "Desde Aa también: metrónomo, afinador, imprimir, añadir a un repertorio, marcar si la estás aprendiendo y sugerir un cambio.",
      "Al final de la ficha, «‹ Anterior» y «Siguiente ›» pasan a la canción anterior o siguiente del grupo o del repertorio.",
      "☆ la guarda en Favoritas. El botón grande «🎧 Audios y partituras» (o «♪ Estudio» arriba) abre los audios y las partituras de la canción.", "El botón rojo «⌂ Inicio», arriba a la izquierda, vuelve siempre al inicio."
    ] },
    estudio: { t: "Modo estudio", items: [
      "Arriba, «Ver» elige qué mirar: la ficha de guitarra o la partitura de tu instrumento.",
      "− y + (o pellizcar) cambian el tamaño. ⋯ › «Página entera» o «Ajustar al ancho» lo encajan solo.",
      "▲ ▼ pasan de página dejando a la vista el último pentagrama. En Ajustes puedes activar pasar página tocando la partitura.",
      "Reproductor: ▶, ±10 s y la barra. ⋯ abre el audio, la velocidad (0,5× a 1,25× sin cambiar el tono) y la repetición A–B de un pasaje.",
      "Encima de la partitura, «Anotaciones de la tuna» avisa de que los organizadores han escrito en ella; «Ocultar» las quita de tu vista.",
      "Sigue sonando con la pantalla bloqueada. En horizontal, ⌄ esconde el reproductor en un botón ▶.",
      "⋯ › «Imprimir» imprime la partitura que estás viendo. Los organizadores suben audios y partituras con ⋯ › «Subir»."
    ] },
    organizar: { t: "Organizar", items: [
      "Esta pantalla es para los organizadores: aquí está junto todo lo que hace falta para llevar la agenda y las canciones.",
      "«Próximas citas»: cuántos van, quién falta por contestar («Ver nombres») y «Cambiar» para corregir hora, lugar, canciones o cancelar.",
      "«Crear»: un aviso para toda la tuna, un ensayo extra, un evento o el horario fijo de los ensayos.",
      "«Canciones»: añadir una nueva, corregir letra y acordes, o subir audios y partituras. Lo que guardes lo ve toda la tuna al momento, sin que nadie tenga que aprobarlo.",
      "«Papelera»: los audios y partituras borrados se recuperan durante 30 días.",
      "Si te equivocas, no pasa nada: queda guardada la versión anterior y el administrador puede volver a ella.",
      "También puedes hacerlo desde la propia canción o desde la ficha del ensayo: es lo mismo."
    ] },
    admin: { t: "Administrar", items: [
      "Solo la ve el administrador. Arriba, «Para revisar» dice si hay algo pendiente; si no, «Todo al día».",
      "«Tunos»: quién está apuntado, última entrada, nombrar o quitar organizadores.",
      "«Últimos cambios»: quién ha hecho qué en canciones, agenda, avisos y archivos, con «Deshacer» en cada cambio.",
      "«Cancionero»: lo añadido y corregido por los organizadores (con sus versiones), editar, grupos, retirar canciones y publicar tus cambios. Lo de los organizadores ya vale: no hace falta que lo apruebes.",
      "«Accesos»: contraseñas, clave común de organizador y enlace del calendario.",
      "«Mantenimiento»: conexión con GitHub, copias y papelera (30 días)."
    ] },
    ensayos: { t: "Ensayos", items: [
      "Los ensayos de las próximas semanas, por fecha. El horario habitual (jueves 21:15 en el Centro Cultural de El Palmar) genera solo los ensayos: cada semana aparece el siguiente.",
      "Toca un ensayo para ver día, hora, lugar (con «Abrir en Mapas»), las canciones que se van a ver y los comentarios. Cada canción abre su ficha con letra, acordes, audios y partituras.",
      "Un ensayo cancelado aparece marcado «Cancelado».",
      "Los ensayos ya pasados están al final, en «Ver pasados».",
      "Organizadores y administradores: «Editar» un ensayo concreto (hora, lugar, canciones, comentarios), «Cancelar este ensayo», «+ Ensayo extra» o «Cambiar el horario habitual»."
    ] },
    eventos: { t: "Eventos", items: [
      "Actuaciones, certámenes, rondas, embarques, contratos y otros, ordenados por fecha y hora. Filtra con los botones de arriba (actuaciones y certámenes van juntos).",
      "Actuaciones y certámenes llevan su repertorio: las canciones se eligen igual que en los ensayos y cada una abre su ficha.",
      "Toca un evento para ver su ficha: fecha, hora, lugar (con «Abrir en Mapas»), descripción, canciones y comentarios.", "En la ficha, «Compartir por WhatsApp» manda al grupo la fecha, la hora, el lugar y el enlace directo; «Copiar enlace» copia solo el enlace.",
      "Los eventos pasados están al final, en «Ver pasados».",
      "Organizadores y administradores: «+ Nuevo evento», y «Editar» o «Borrar» desde su ficha."
    ] }
  };
  var FAQ = [
    { q: "¿Cómo instalo TunApp en el iPhone?", a: "Ábrela en Safari, pulsa Compartir (el cuadrado con la flecha) › «Añadir a pantalla de inicio». Desde entonces se abre como una app, sin barras del navegador. Si ya la tenías instalada con el nombre antiguo, bórrala de la pantalla de inicio y vuelve a añadirla: tus favoritas y ajustes se conservan." },
    { q: "¿Y en Android?", a: "Ábrela en Chrome, menú ⋮ › «Instalar aplicación» (o «Añadir a pantalla de inicio»). Mejor Chrome que Edge u otros navegadores: con ellos algunos audios pueden no sonar." },
    { q: "¿Funciona sin conexión?", a: "Sí: tras abrirla una vez con conexión, el afinador y todas las fichas funcionan sin internet. Los audios y las partituras se descargan al abrirlos, así que necesitan conexión (los que ya hayas abierto siguen disponibles mientras no cierres la app)." },
    { q: "¿Por qué me vuelve a pedir la contraseña?", a: "Solo la pide la primera vez en cada dispositivo, o si la contraseña ha cambiado, si cerraste sesión en Ajustes o si se borraron los datos del navegador." },
    { q: "El afinador no me escucha", a: "Mira la barrita verde bajo la nota: si no se mueve al hablar, el micrófono no llega. Pulsa «Empezar a afinar» y acepta el permiso del micrófono; cierra otras apps que lo usen (grabadora, llamadas). Si lo denegaste: en el iPhone, Ajustes › Safari › Micrófono (o mantén pulsada la web en Safari › Ajustes del sitio web); en Android, en los permisos de la web en Chrome." },
    { q: "¿Qué significa «Asentándose…»?", a: "Justo después de pulsar fuerte, las cuerdas (sobre todo las graves) suenan un poco altas y van bajando durante uno o dos segundos. El afinador espera a que la nota se estabilice para no decirte que aflojes de más. Pulsando más suave se asienta antes." },
    { q: "¿Automático o Manual en el afinador?", a: "Automático reconoce qué cuerda estás tocando. Manual escucha solo la cuerda que elijas tocando su recuadro: útil si la cuerda está muy desafinada y el automático la confunde con otra." },
    { q: "¿Puedo ver las notas solo como Mi, o solo como E?", a: "Sí: en el cancionero, ⋯ Más › Ajustes › Afinador › «Nombres de las notas»: inglés y español, solo español o solo inglés." },
    { q: "¿Cómo practico un pasaje difícil?", a: "En el modo estudio, abre ⋯ en el reproductor: marca A al principio del pasaje y B al final, activa «Repetir» y baja la velocidad si hace falta. El tono no cambia al ir más lento." },
    { q: "¿Cómo escribo notas en una partitura?", a: "En el modo estudio, abre una partitura (PDF o imagen) y toca el botón redondo ✏️. Arriba salen el lápiz, el subrayador, los sellos (p, mf, f, reguladores, respiración, entrada, ¡ojo!) y la goma, con deshacer y rehacer. Un sello se pone con un toque y se mueve arrastrándolo. La goma borra entero el trazo que toca. Con lápiz óptico (Apple Pencil, S Pen, Surface Pen), el lápiz escribe y el dedo mueve la página; sin lápiz, escribe con un dedo y mueve con dos. El botón del dedo cambia de una forma a otra. Al acabar, «Listo»: se guarda solo." },
    { q: "¿Cómo tengo mis notas y favoritas en el móvil, la tablet y el ordenador?", a: "Con «Mi código» (⋯ Más › Ajustes). En el primer dispositivo, «Crear mi código» y guárdalo. En los demás, escanea el QR o escribe el código. Desde entonces tus notas en las partituras, favoritas, progreso y repertorios son los mismos en todos: se envían solos a los pocos segundos y, si no hay conexión, al recuperarla. Si cambias cosas en dos dispositivos a la vez, se juntan." },
    { q: "¿Quién ve mis notas? ¿Se pueden perder?", a: "Solo tú. Sin código, se guardan solo en ese dispositivo: si borras la app o los datos del navegador, se pierden. Con «Mi código» se guarda además una copia cifrada en internet que nadie puede leer sin el código, ni el administrador. No lo compartas y apúntalo: si lo pierdes en todos tus dispositivos, no se puede recuperar. En ⋯ › «Notas…» también puedes guardar una copia en un archivo. Las que un organizador escribe «Para toda la tuna» sí las ve todo el mundo." },
    { q: "¿Qué son las «Anotaciones de la tuna»?", a: "Matices, respiraciones o entradas que los organizadores escriben en una partitura para todos. Las ves al abrirla, junto con las tuyas, y salen al imprimir. No puedes cambiarlas ni borrarlas, pero sí ocultarlas con «Ocultar», encima de la partitura. Si hay alguna que no has visto, la canción lo avisa con «✏️ anotaciones nuevas». No llega notificación al móvil." },
    { q: "Soy organizador, ¿cómo anoto una partitura para todos?", a: "Abre la partitura en el modo estudio, toca ✏️ y elige «Para toda la tuna» (siempre empieza en «Solo para mí»). La barra se pone roja. Escribe y pulsa «Listo»: en ese momento se publica. Hay una sola capa común: cualquier organizador puede completarla o corregirla. La goma y «deshacer» solo tocan la capa en la que estás. Si te equivocas, el administrador puede volver a la versión anterior." },
    { q: "¿Cómo paso de página en la partitura?", a: "Con ▲ ▼ a la derecha: el último pentagrama queda arriba para no perder el hilo. También puedes activar en Ajustes que tocar la partitura pase la página." },
    { q: "¿Cómo imprimo una canción, una partitura o un repertorio?", a: "Ficha: Aa › «Imprimir». Partitura: en el modo estudio, ⋯ › «Imprimir». Repertorio: en «Repertorios», «Imprimir la lista» (cada canción en su página). Se abre el diálogo del dispositivo para elegir la impresora wifi (AirPrint en el iPhone) o guardarlo como PDF." },
    { q: "¿Cómo subo un audio o una partitura?", a: "Tienes que ser organizador (te nombra el administrador, por tu mote). Entonces, en la canción, «🎧 Audios y partituras» › ⋯ › «Subir». Puedes elegir varios archivos a la vez (o arrastrarlos desde la carpeta en el ordenador): se revisan en una lista (tipo, instrumento, título; «Aplicar a todos» para no repetir) y se suben juntos. Lo que subas se ve al momento. Cualquier organizador puede editarlo o mandarlo a la papelera, de donde se recupera durante 30 días." },
    { q: "¿Puedo dictar en vez de escribir?", a: "Sí. En cualquier campo, el 🎤 del teclado del móvil escribe lo que dices (en el iPhone, abajo a la derecha del teclado; en Android, en la barra de arriba del teclado). Además, donde el navegador lo permite, el buscador del cancionero y los campos de «Nuevo evento» llevan su propio 🎤: tócalo, habla y revisa el texto antes de guardar." },
    { q: "¿Cómo aviso a la tuna de un ensayo o un evento?", a: "Abre su ficha y pulsa «Compartir por WhatsApp»: se prepara un mensaje con la fecha, la hora, el lugar y el enlace directo para mandarlo al grupo. Quien lo toque va directo a esa ficha (en el iPhone se abre en Safari; si no había entrado antes allí, pedirá la contraseña la primera vez)." },
    { q: "¿Cómo digo si voy a un ensayo o a una actuación?", a: "En el inicio, debajo de cada cita: «Voy», «No voy» o «No lo sé». Puedes cambiarlo cuando quieras. Hace falta conexión. En los ensayos, tu respuesta solo la ven los organizadores, que son quienes los organizan. En actuaciones, rondas y demás eventos, toda la tuna ve quién va." },
    { q: "¿Qué ve de mí el administrador?", a: "Tu mote, el día que te apuntaste, el último día que entraste (solo el día, sin hora ni qué miraste), tus respuestas de asistencia y, si eres organizador, los cambios que haces en canciones, agenda, avisos y archivos. Tus notas, favoritas y repertorios no los puede ver nadie." },
    { q: "¿Cómo me hago organizador?", a: "Te nombra el administrador, por tu mote. Al abrir la app te lo dice y ya puedes organizar ensayos y eventos, ver quién va, publicar avisos, subir archivos, y añadir o corregir canciones. Lo tienes todo junto en «Organizar», en el inicio. No hace falta ninguna clave." },
    { q: "¿Para qué me pide el mote? ¿Y en otro dispositivo?", a: "Para saber quién eres: contestar si vienes y firmar lo que publicas. Solo se pide una vez por dispositivo. En el segundo (tablet, ordenador), pulsa «Ya uso mi mote en otro dispositivo» y escanea o escribe tu código, que está en ⋯ Más › Ajustes › «Mi código» del primero. Así nadie puede usar el mote de otro. Para cambiarlo: ⋯ Más › Ajustes › «Mi mote». Si pierdes el código en todos tus dispositivos, pide al administrador que borre tu mote y vuelve a apuntarte." },
    { q: "¿Cómo sé si tengo la última versión?", a: "En ⋯ Más › Ajustes, al final: «Buscar actualización». La app se actualiza sola al abrirla con conexión, así que casi nunca hace falta." },
    { q: "¿Cómo pongo los ensayos en el calendario del móvil?", a: "En el inicio, en Ensayos y Eventos o en ⋯ Más › Ajustes, toca «📅 Suscribirme al calendario de la tuna». En el iPhone: «Suscribirme» y aceptar. Con Google Calendar hay que hacerlo una vez desde su web, mejor en un ordenador, pegando el enlace. Desde entonces los ensayos y eventos salen solos, también con sus cambios. Si un evento no tiene hora de fin, en el calendario ocupa 2 horas." },
    { q: "Ha cambiado un ensayo y mi calendario no", a: "Si estás suscrito, se corrige solo, pero no al momento: el calendario de Apple suele tardar horas y el de Google, un día o más. TunApp siempre tiene el dato bueno. Si guardaste el evento suelto con «Guardar en mi calendario», esa copia no se actualiza: cámbiala a mano. Para enterarte de los cambios de última hora, activa los avisos en el inicio." },
    { q: "¿Cómo aviso de que un ensayo o un evento cambia?", a: "Organizadores y administradores: cambia la hora, la fecha o el lugar, o cancélalo, desde su ficha. Al guardar, TunApp pregunta «¿Avisar a la tuna de este cambio?» y te enseña el mensaje. Con «Sí, avisar» llega a los móviles con los avisos activados; con «No avisar», el cambio queda guardado sin molestar a nadie." },
    { q: "¿Cómo recibo los avisos en el móvil?", a: "En el inicio, o en ⋯ Más › Ajustes, toca «🔔 Activar avisos en este móvil» y acepta las notificaciones. Te llegarán los avisos importantes de la tuna y, la víspera de cada ensayo o evento a las 19:00, un recordatorio con la hora y el lugar. En el iPhone solo funciona con TunApp instalada en la pantalla de inicio y abierta desde allí (Compartir › «Añadir a pantalla de inicio»). Con «Probar» compruebas que llegan; con «Desactivar» dejan de llegar." },
    { q: "Activé los avisos pero no me llegan", a: "Toca «Probar» en ⋯ Más › Ajustes › Avisos. Si no llega: revisa que las notificaciones de TunApp estén permitidas (iPhone: Ajustes › Notificaciones › TunApp) y que el modo Concentración o No molestar no las oculte. Si borraste TunApp de la pantalla de inicio, al volver a instalarla hay que activarlos otra vez." },
    { q: "¿Cómo publico un aviso?", a: "Los organizadores y el administrador ven «+ Nuevo aviso» en el inicio (y «Aviso» en «Organizar»). Escribe el texto, elige hasta qué día se ve y marca «Enviar también como notificación» solo si es importante: llega a todos los que tienen los avisos activados. Cualquier organizador puede borrar un aviso con «Borrar»." },
    { q: "¿Cómo marco el tempo con el metrónomo?", a: "Abre el metrónomo (Aa › Metrónomo, o en el modo estudio) y toca «👆 Toca el ritmo» siguiendo el pulso de la canción: a partir del tercer toque fija el tempo." },
    { q: "¿Cómo sugiero una corrección en una canción?", a: "En la ficha, Aa › «Sugerir cambio»: escribes qué habría que corregir y se envía por WhatsApp al administrador, con el nombre de la canción." },
    { q: "Voy a cambiar de móvil, ¿pierdo mis favoritas?", a: "Lo más cómodo es «Mi código» (⋯ Más › Ajustes): lo pones en el móvil nuevo y aparece todo. También puedes hacer una copia: ⋯ Más › Ajustes › Copia de seguridad › «Exportar archivo» (o copiar el texto) y en el móvil nuevo «Importar archivo». Incluye ajustes, favoritas, progreso y repertorios." },
    { q: "¿Cuándo es el próximo ensayo?", a: "En el inicio, debajo del afinador, salen los 4 próximos ensayos o eventos. «Ensayos» tiene la lista completa de las próximas semanas, con las canciones de cada ensayo." },
    { q: "¿Quién puede añadir o cambiar ensayos y eventos?", a: "Los organizadores, que nombra el administrador, y los administradores. El administrador no necesita la clave de organizador: basta con su contraseña de administrador (si entró con la sesión ya guardada, se le pide una vez con «Activar la edición»). Los cambios los ve toda la tuna al momento." },
    { q: "¿Cómo cierro sesión?", a: "Cancionero › ⋯ Más › Ajustes › al final, «Sesión» › «Cerrar sesión en este dispositivo». Tus favoritas y ajustes se conservan." },
    { q: "¿Dónde están Acordes, Ajustes, Contactar y Ayuda?", a: "En el cancionero, en el botón «⋯ Más» al final de la fila de pestañas (A–Z · Grupos · Repertorios · Favoritas · Aprendizaje)." },
    { q: "¿Dónde veo las canciones de un certamen o una actuación?", a: "Arriba del cancionero salen las tarjetas de los próximos eventos que ya tienen repertorio: toca una y verás las canciones en el orden en que se tocan, con «▶ Recorrer en orden». También en la pestaña «Repertorios». El repertorio se elige en la ficha del evento (Eventos › evento › Editar › Elegir canciones), y se puede copiar el de otro evento y ordenar con ↑ ↓." },
    { q: "Soy organizador y un acorde está mal colocado, ¿lo puedo corregir?", a: "Sí, y también la letra. Abre la canción y pulsa «Corregir letra y acordes»: mueve el acorde con espacios hasta la sílaba donde entra o cambia su nombre, mira la «Vista previa» y pulsa «Guardar para toda la tuna». Vale al momento para todos. La versión anterior queda guardada y el administrador puede volver a ella." },
    { q: "¿Se puede borrar un ensayo?", a: "Sí, organizadores y administradores: en la ficha del ensayo, «Borrar». Si ese día simplemente no hay ensayo, es mejor «Cancelar este ensayo», que sigue saliendo tachado y la tuna se entera. Los borrados se pueden recuperar al final de la lista de Ensayos." },
    { q: "¿Cómo actualizo la app?", a: "Se actualiza sola: al abrirla con conexión, si hay versión nueva se pone en marcha en unos segundos. Si estabas escuchando un audio, afinando o editando, espera a que termines y mientras tanto verás arriba «Hay una versión nueva»: puedes tocarlo para hacerlo ya. Si alguna vez ves una versión antigua, cierra la app (o la pestaña) del todo y vuelve a abrirla." },
    { q: "El audio no suena", a: "Sube el volumen y comprueba que no esté conectado a unos auriculares o un altavoz Bluetooth. Los audios necesitan conexión. Si debajo del reproductor pone «No se pudo abrir», tu navegador no admite ese audio: en Android usa la app desde Chrome (con Edge falla) y en el iPhone desde Safari; mientras tanto, «Descargar el audio» lo abre con el reproductor del dispositivo." }
  ];
  var NEWS = [
    { v: "2.10", items: ["Anotaciones de la tuna: los organizadores pueden escribir en las partituras (PDF o imagen) matices, respiraciones y entradas para todos. Se ven al abrir la partitura y se pueden ocultar.",
      "Las canciones con anotaciones que no has visto llevan la marca «✏️ anotaciones nuevas».",
      "Tus notas personales siguen igual: solo las ves tú.",
      "Organizadores: en ✏️, elegid «Solo para mí» o «Para toda la tuna». Se publica al pulsar «Listo»."] },
    { v: "2.9", items: ["Organizadores: lo que añadís o corregís vale al momento para toda la tuna, sin «sin revisar» ni esperar a nadie. Podéis corregir letra y acordes de cualquier canción y mandar archivos a la papelera (30 días para recuperarlos, en «Organizar»).",
      "Las canciones añadidas y corregidas se ven también sin conexión.",
      "Administrador: «Últimos cambios» permite deshacer cada cambio, y cada canción guarda sus 15 versiones anteriores."] },
    { v: "2.8", items: ["Los colaboradores se llaman ahora organizadores.",
      "Organizadores: nuevo botón «Organizar» en el inicio, con las próximas citas y quién va, crear avisos, ensayos y eventos, y añadir o corregir canciones.",
      "Administrador: nuevo botón «Administrar», ordenado por apartados y con lo pendiente arriba.",
      "Cada uno ve solo lo suyo: Ajustes queda para las cosas personales."] },
    { v: "2.7", items: ["En los ensayos, quién va solo lo ven los organizadores; cada tuno ve su respuesta. En actuaciones, rondas y demás eventos lo ve toda la tuna.",
      "Los organizadores los nombra el administrador por su mote, sin clave común.",
      "Administrar › Tunos: cuántos hay, última entrada de cada uno (solo el día) y los últimos cambios."] },
    { v: "2.6.1", items: ["Los avisos y el calendario, una vez activados, dejan de ocupar sitio en el inicio: están en ⋯ Más › Ajustes.",
      "Actualizaciones más seguras: la app también las busca al volver a ella. En Ajustes, «Buscar actualización»."] },
    { v: "2.6", items: ["Cada tuno con su mote: la app te lo pregunta una vez y desde entonces sabe quién eres. Lo que publiques va firmado.",
      "Asistencia: di «Voy», «No voy» o «No lo sé» en cada ensayo y evento, desde el inicio o su ficha, y mira quién va."] },
    { v: "2.5", items: ["«Mi código»: tus notas en las partituras, favoritas, progreso y repertorios, iguales en el móvil, la tablet y el ordenador. Se crea en ⋯ Más › Ajustes y se pone una vez en cada dispositivo, con un QR o escribiéndolo."] },
    { v: "2.4", items: ["✏️ Anota en las partituras: lápiz, subrayador, goma y sellos (p, mf, f, reguladores, respiración, entrada, ¡ojo!). Con lápiz óptico, el lápiz escribe y el dedo mueve la página.",
      "Tus notas solo las ves tú, se guardan en tu dispositivo y salen al imprimir. En ⋯ › «Mis notas…»: ocultarlas, guardar una copia y pasarlas a otro dispositivo."] },
    { v: "2.3", items: ["📅 Calendario de la tuna: suscríbete una vez y los ensayos y eventos salen en el calendario del móvil; los cambios y cancelaciones se actualizan solos.",
      "Aviso de cambios: al cambiar la hora, la fecha o el lugar de un ensayo o evento, o al cancelarlo, quien lo cambia puede avisar a los móviles con los avisos activados.",
      "«Guardar en mi calendario» en cada ensayo y evento, y «Cancelar este evento» para organizadores."] },
    { v: "2.2", items: ["Avisos de la tuna: tablón en el inicio. Los organizadores y el administrador publican y borran avisos; al publicarlos pueden enviarlos también como notificación al móvil.",
      "🔔 Activar avisos en este móvil (en el inicio): te llegan los avisos importantes y un recordatorio la víspera de cada ensayo o evento, a las 19:00. En el iPhone, con TunApp instalada en la pantalla de inicio.",
      "La barra de arriba de la canción se ve nítida en el iPhone."] },
    { v: "2.1.6", items: ["La luz del metrónomo coincide con el clic: se enciende de golpe en el instante del sonido y se apaga suavemente."] },
    { v: "2.1.5", items: ["Metrónomo en el iPhone: la pista se prepara al abrir el metrónomo y el toque en ♩ ▶ la arranca al instante, como una canción. Si el iPhone la bloquea, lo dice debajo con el motivo."] },
    { v: "2.1.4", items: ["Metrónomo en el iPhone: ahora es una pista de audio que la app fabrica con tu tempo, compás y volumen, y suena como una canción, solo o a la vez que un audio. Al cambiar el tempo tarda un instante en rehacerse.", "Arreglado: tras una pausa del sistema el metrónomo soltaba de golpe muchos golpes seguidos («trémolo»)."] },
    { v: "2.1.3", items: ["Metrónomo en el iPhone: el clic sale ahora por un reproductor propio, como las canciones, para que suene solo, sin poner ningún audio.", "Luz del metrónomo más grande y luminosa."] },
    { v: "2.1.2", items: ["Metrónomo independiente en el iPhone: suena solo, sin tener que poner un audio, también con el interruptor de silencio. Audio y metrónomo se pueden usar por separado o a la vez.", "Las tarjetas de los repertorios muestran los nombres largos en dos líneas, dentro del recuadro."] },
    { v: "2.1.1", items: ["Arreglado: en algunos navegadores (Safari), el botón de pausa del modo estudio a veces no paraba el audio y seguía mostrando ▶."] },
    { v: "2.1", items: ["Repertorios por evento: arriba del cancionero, los de los próximos certámenes y actuaciones; al tocarlos, las canciones en orden con «▶ Recorrer en orden». Al editar un evento se puede copiar el repertorio de otro y ordenar con ↑ ↓.", "Pestañas más limpias: A–Z · Grupos · Repertorios · Favoritas · Aprendizaje; el resto en «⋯ Más».", "Los organizadores pueden corregir acordes y anclajes («Corregir acordes» en la ficha); el administrador lo revisa antes de que quede definitivo.", "Se pueden borrar ensayos.", "Administración ordenada: publicar, importar canciones, editar canciones, grupos y el resto."] },
    { v: "2.0.3", items: ["«Nueva canción» reconoce los acordes en notación inglesa (G, Am, D7, F#m, Bb, D/A, G/C/D…), los pasa a la española (Sol, Lam, Re7…) y los coloca sobre la sílaba donde están en el PDF.", "Una canción en la que no se reconoce ningún acorde ya no se mete sola en el primer grupo: queda en el último y avisa para que elijas."] },
    { v: "2.0.2", items: ["Arreglado: al subir muchos archivos a la vez, la ventana no se podía desplazar y no se veían los últimos ni el botón «Subir». Ahora se desplaza y «Subir» queda siempre a la vista, abajo.", "Instrumentos: «Flauta» sustituye a «Pandereta» y hay una opción nueva, «Otros». Lo que estuviera como Pandereta sale como Otros al editarlo.", "Al subir, «Barítono», «Tenor» y similares se proponen como Voz, y «Flauta» como Flauta; si el nombre del archivo no dice el instrumento, se deja en blanco para que lo elijas."] },
    { v: "2.0.1", items: ["Arreglado: en «Nuevo evento», el botón 🎤 de dictar salía como un botón rojo grande encima de los campos.", "Arreglado: al editar un ensayo o evento, la lista de canciones elegidas salía en negro sobre negro y no se leía."] },
    { v: "2.0", items: ["Subir varios audios y partituras a la vez: elígelos juntos (o arrástralos desde la carpeta en el ordenador), revisa tipo, instrumento y título en una lista y súbelos de una vez.", "Botón rojo «⌂ Inicio», siempre arriba a la izquierda.", "Ficha de canción más limpia: sin etiquetas arriba y con un botón grande «Audios y partituras».", "Ensayos y eventos: «Compartir por WhatsApp» y «Copiar enlace»; el lugar se elige de una lista (Centro Cultural de El Palmar, Plaza de la Universidad u otro).", "En el inicio, 4 próximos ensayos o eventos.", "Metrónomo: «👆 Toca el ritmo» para marcar el tempo.", "Dictado: 🎤 en el buscador y en «Nuevo evento»."] },
    { v: "1.9.2", items: ["La app se actualiza sola: en cuanto llega una versión nueva se pone en marcha, sin tener que tocar ningún aviso. Si en ese momento estás escuchando un audio, afinando o editando algo, espera a que termines (y te deja el aviso por si quieres hacerlo antes)."] },
    { v: "1.9.1", items: ["El aviso de «versión nueva» sale ahora lo primero, en el inicio (y en la pantalla de la contraseña), sin tener que entrar al cancionero.", "El administrador puede hacer todo lo que hace un organizador (crear eventos, subir audios…) solo con su contraseña de administrador, sin token de GitHub. Si ya tenías la sesión abierta, en «Ensayos», «Eventos» o Ajustes pulsa «Activar la edición» y escribe la contraseña una vez."] },
    { v: "1.9", items: ["Agenda: en el inicio, los 3 próximos ensayos o eventos; botones «Ensayos» y «Eventos».", "Cada ensayo con su día, hora, lugar y las canciones que se van a ver, con acceso directo a su ficha y audios.", "Organizadores y administradores pueden crear, editar y cancelar ensayos y eventos."] },
    { v: "1.8.2", items: ["Afinador en Android con Chrome: ahora funciona aunque el micrófono llegue muy flojo (se adapta al ruido de fondo).", "Con Edge en Android, si un audio no suena, la app lo dice claro: instálala con Chrome."] },
    { v: "1.8.1", items: ["Audios del modo estudio en Android con Edge: si el navegador no abre un audio, la app lo intenta en un modo compatible; si aun así no puede, lo explica y deja descargarlo.", "Afinador en Android con Chrome: si no le llega sonido del micrófono, lo reintenta solo y, si sigue sin sonido, lo avisa. Nueva barrita de nivel para ver que el micrófono te oye."] },
    { v: "1.8", items: ["Imprimir fichas, partituras y repertorios en tu impresora (AirPrint en el iPhone).", "Ayuda en cada pantalla con el botón «?», estas novedades y preguntas frecuentes."] },
    { v: "1.7", items: ["Afinador renovado: nota grande en inglés con el nombre en español, número de cuerda y aguja en arco.", "Ajustes › Afinador: elige ver las notas en inglés y español, solo en español o solo en inglés.", "El cancionero luce la capa de fondo."] },
    { v: "1.6.1", items: ["Afinador más fiable (probado con una guitarra real): no marca notas al hablar, no salta de cuerda al apagarse la nota y avisa «Asentándose…» tras un golpe fuerte.", "Nuevo instrumento: cuatro venezolano."] },
    { v: "1.6", items: ["La app pasa a llamarse TunApp: se entra por el afinador y desde ahí al cancionero.", "En el móvil en horizontal, más espacio para la partitura."] }
  ];
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function screenHTML(k, h) {
    var S = SCREENS[k]; if (!S) return "";
    return "<" + (h || "h3") + ">" + esc(S.t) + "</" + (h || "h3") + '><ul class="hlist">' + S.items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
  }
  function faqHTML(q) {
    var n = norm(q || ""), list = FAQ.filter(function (f) { return !n || norm(f.q + " " + f.a).indexOf(n) >= 0; });
    if (!list.length) return '<p class="empty">No hay preguntas con «' + esc(q) + '». Prueba con otra palabra o pregunta por WhatsApp en «Contactar».</p>';
    return list.map(function (f) { return '<details class="faq"><summary>' + esc(f.q) + "</summary><p>" + esc(f.a) + "</p></details>"; }).join("");
  }
  function norm(s) { return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
  function newsHTML(from) {
    return NEWS.filter(function (n) { return !from || cmp(n.v, from) > 0; }).map(function (n) {
      return "<h3>Versión " + esc(n.v) + '</h3><ul class="hlist">' + n.items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
    }).join("");
  }
  function cmp(a, b) { var x = a.split(".").map(Number), y = b.split(".").map(Number); for (var i = 0; i < 3; i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; }
  /* Guía completa (para la sección Ayuda y para imprimir). */
  function guideHTML() {
    return '<section class="hguide"><h2>Guía rápida de TunApp</h2>' + ["inicio", "ensayos", "eventos", "cancionero", "ficha", "estudio"].map(function (k) { return screenHTML(k); }).join("") +
      "<h2>Preguntas frecuentes</h2>" + FAQ.map(function (f) { return '<p class="pq"><b>' + esc(f.q) + "</b><br>" + esc(f.a) + "</p>"; }).join("") + "</section>";
  }
  window.Help = { screen: screenHTML, faq: faqHTML, news: newsHTML, guide: guideHTML, latest: NEWS[0].v, cmp: cmp, has: function (k) { return !!SCREENS[k]; } };
})();
