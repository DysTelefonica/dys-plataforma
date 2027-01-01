export type Caso = { id: string; titulo: string; criterio: string };

/** Los criterios de aceptación del tablero. Cada prueba lleva su `id` en el título y en sus capturas. */
export const CASOS: readonly Caso[] = [
  {
    id: "UAT-01",
    titulo: "Crear una tarea pegando varios pantallazos",
    criterio:
      "DADO el formulario de nueva tarea, CUANDO se pegan dos capturas con Ctrl+V y se crea, ENTONCES la tarea queda en «Propuestas» con los dos pantallazos guardados y visibles en el detalle.",
  },
  {
    id: "UAT-02",
    titulo: "Pantallazos que no valen",
    criterio:
      "DADO el formulario, CUANDO se añade un fichero que no es una imagen y se quita una captura ya pegada, ENTONCES se explica el rechazo, solo queda lo válido y el aviso de datos ficticios está a la vista.",
  },
  {
    id: "UAT-03",
    titulo: "Quién lo pide y quién lo resuelve, varias personas",
    criterio:
      "DADA una tarea, CUANDO se ponen varias personas que la piden y varias que la resuelven, ENTONCES todas se ven en su tarjeta.",
  },
  {
    id: "UAT-04",
    titulo: "Planificar exige fecha y motivo",
    criterio:
      "DADA una propuesta, CUANDO se planifica sin motivo, ENTONCES se pide y nada cambia; con fecha y motivo, pasa a «Planificadas».",
  },
  {
    id: "UAT-05",
    titulo: "Vincular la issue empieza el desarrollo",
    criterio:
      "DADA una tarea planificada, CUANDO se vincula su issue, ENTONCES pasa a «En desarrollo», ronda 1, con la marca «Sin PR».",
  },
  {
    id: "UAT-06",
    titulo: "Pasar a prueba guarda la versión",
    criterio:
      "DADA una tarea en desarrollo con dos PR de repositorios distintos, CUANDO pasa a prueba, ENTONCES el detalle muestra las PR y la versión publicada.",
  },
  {
    id: "UAT-07",
    titulo: "La ficha no se aprueba sin querer",
    criterio:
      "DADA una tarea en prueba, CUANDO se abre su ficha, ENTONCES no hay nada elegido; y rechazar sin decir qué está mal no se admite.",
  },
  {
    id: "UAT-08",
    titulo: "Rechazar con pantallazo",
    criterio:
      "DADA la ficha, CUANDO la tramitadora rechaza, explica qué está mal y pega una captura, ENTONCES la tarea pasa a «Rechazadas» y la tarjeta muestra el motivo.",
  },
  {
    id: "UAT-09",
    titulo: "Segunda ronda con una issue nueva",
    criterio:
      "DADA una tarea rechazada, CUANDO se vincula la misma issue, ENTONCES se rechaza; con una nueva, empieza la ronda 2 y la ronda 1 no cambia.",
  },
  {
    id: "UAT-10",
    titulo: "Aprobar y ver toda la historia",
    criterio:
      "DADA la ronda 2 en prueba, CUANDO la tramitadora aprueba, ENTONCES la tarea pasa a «Aprobadas» y el detalle cuenta las dos rondas, quién decidió y con qué versión.",
  },
  {
    id: "UAT-11",
    titulo: "Añadir un enlace olvidado",
    criterio:
      "DADA una ronda cerrada, CUANDO el administrador añade una PR olvidada con su motivo, ENTONCES queda marcada como añadida después y la tarea no se mueve.",
  },
  {
    id: "UAT-12",
    titulo: "Cada tramitador ve solo lo suyo",
    criterio:
      "DADA una tarea de otra aplicación, CUANDO entra una tramitadora que no la gestiona, ENTONCES no la ve, no hay selector de aplicación ni «Mover a…».",
  },
  {
    id: "UAT-13",
    titulo: "Buscar por issue, PR o persona",
    criterio:
      "DADO el tablero, CUANDO se busca el número de una PR o el nombre de quien resuelve, ENTONCES aparece solo la tarea que corresponde.",
  },
  {
    id: "UAT-14",
    titulo: "Sin permiso y en suplantación",
    criterio:
      "DADA una persona sin permisos, ENTONCES se le explica que no tiene acceso; y en una suplantación de solo lectura no se puede crear nada.",
  },
  {
    id: "UAT-15",
    titulo: "Una IA escribe, pero no aprueba",
    criterio:
      "DADA una IA con su clave, CUANDO comenta con el CLI a través de la puerta, ENTONCES el comentario se ve con su nombre; y si intenta aprobar, se le niega.",
  },
  {
    id: "UAT-16",
    titulo: "Panel para la reunión",
    criterio:
      "DADO el tablero, CUANDO el CLI genera el panel, ENTONCES el HTML se abre sin conexión con lo hecho y lo que falta, y sin nombres de personas.",
  },
  {
    id: "UAT-17",
    titulo: "Una ficha de otra ronda no vale",
    criterio:
      "DADA una ficha abierta en la ronda 1, CUANDO otra persona la rechaza y la tarea vuelve a prueba en la ronda 2, ENTONCES el envío se rechaza, la ronda 2 no cambia ni recibe pantallazos y lo escrito sigue en pantalla.",
  },
  {
    id: "UAT-18",
    titulo: "Reintentar una subida sin duplicarla",
    criterio:
      "DADA una tarea creada cuyo pantallazo no se subió, CUANDO se hace doble clic en «Reintentar la subida», ENTONCES el pantallazo se guarda una sola vez.",
  },
  {
    id: "UAT-19",
    titulo: "La sesión caduca con la ficha a medias",
    criterio:
      "DADA una ficha a medias, CUANDO la sesión caduca y se vuelve a la pestaña, ENTONCES se avisa y lo escrito sigue en pantalla.",
  },
  {
    id: "UAT-20",
    titulo: "Abrir la ficha desde el detalle",
    criterio:
      "DADO el detalle de una tarea en prueba, CUANDO el administrador pulsa «Mover a…» y «Abrir la ficha de prueba», ENTONCES se abre la ficha.",
  },
  {
    id: "UAT-21",
    titulo: "Responder el catálogo sin pulsar «Guardar»",
    criterio:
      "DADA una persona que entra en la aplicación y no tiene papel en el tablero, CUANDO elige una respuesta y escribe un comentario, ENTONCES se guardan solos y siguen ahí al recargar.",
  },
  {
    id: "UAT-22",
    titulo: "Salir con un comentario a medio guardar",
    criterio:
      "DADO un comentario recién escrito, CUANDO se sale de la página antes de que se guarde, ENTONCES no se pierde.",
  },
  {
    id: "UAT-23",
    titulo: "Filtrar y ver el avance",
    criterio:
      "DADO un catálogo con respuestas, CUANDO se filtra por estado y por texto, ENTONCES solo se ven las funciones que cumplen y el avance cuenta las respondidas.",
  },
  {
    id: "UAT-24",
    titulo: "He terminado",
    criterio:
      "DADO un catálogo, CUANDO se pulsa «He terminado» y después «Seguir respondiendo», ENTONCES se marca y se desmarca sin perder las respuestas.",
  },
  {
    id: "UAT-25",
    titulo: "Ver el catálogo como otra persona",
    criterio:
      "DADA una suplantación de solo lectura, CUANDO se abre el catálogo, ENTONCES se ven las respuestas de esa persona y no se pueden cambiar.",
  },
  {
    id: "UAT-26",
    titulo: "Responder en nombre de otra persona",
    criterio:
      "DADA una suplantación de «actuar», CUANDO se responde, ENTONCES se avisa, se guarda en su nombre y quedan registradas las dos personas.",
  },
  {
    id: "UAT-27",
    titulo: "Catálogo de una aplicación a la que no se entra",
    criterio:
      "DADA una persona sin acceso a la aplicación, CUANDO abre su catálogo, ENTONCES se le dice que no existe y su lista sale vacía.",
  },
  {
    id: "UAT-28",
    titulo: "Elegir entre varias aplicaciones",
    criterio:
      "DADA una persona con varios catálogos, CUANDO abre el catálogo, ENTONCES elige la aplicación y ve cuánto lleva respondido en cada una, también en una pantalla estrecha.",
  },
  {
    id: "UAT-29",
    titulo: "La sesión caduca mientras se responde",
    criterio:
      "DADO un comentario escrito, CUANDO la sesión ha caducado, ENTONCES se avisa junto a la función y el texto sigue en pantalla.",
  },
  {
    id: "UAT-30",
    titulo: "Resultados del catálogo y Excel",
    criterio:
      "DADAS varias personas que han respondido, CUANDO el administrador general abre los resultados, ENTONCES ve el progreso, las cuentas y las discrepancias, y descarga el Excel.",
  },
  {
    id: "UAT-31",
    titulo: "Los resultados son solo de la administración general",
    criterio:
      "DADA una persona que responde el catálogo, CUANDO abre la dirección de los resultados, ENTONCES no los ve y su cuestionario no enlaza a ellos.",
  },
  {
    id: "UAT-32",
    titulo: "Llegar al tablero de una aplicación por su enlace",
    criterio:
      "DADO un enlace al tablero de una aplicación, CUANDO lo abre quien la tramita, ENTONCES ve solo esa sin perder su elección recordada; quien no la tramita ve que no tiene acceso, y no otra aplicación.",
  },
  {
    id: "UAT-33",
    titulo: "Retirar un pantallazo subido por error",
    criterio:
      "DADA una tarea con dos pantallazos, CUANDO el administrador general retira uno con su motivo, ENTONCES en su sitio se ve «Pantallazo retirado» con la fecha, el otro sigue, el historial dice quién y por qué, y su dirección ya no lo sirve.",
  },
  {
    id: "UAT-34",
    titulo: "Retirar es solo de la administración general",
    criterio:
      "DADO un pantallazo, CUANDO lo amplía quien tramita la aplicación, o el administrador general actuando como otra persona, ENTONCES no se ofrece retirarlo.",
  },
  {
    id: "UAT-35",
    titulo: "Retirar uno que otra persona ya ha retirado",
    criterio:
      "DADO un pantallazo ampliado para retirarlo, CUANDO otra persona lo retira antes, ENTONCES se avisa de que ya está retirado y la pantalla se refresca sola, sin repetirlo en el historial.",
  },
  {
    id: "UAT-36",
    titulo: "Cambiar o quitar una respuesta no pierde la anterior",
    criterio:
      "DADA una función respondida con su comentario, CUANDO la persona cambia la decisión y después quita la respuesta, ENTONCES la pantalla muestra solo lo último y las dos respuestas anteriores quedan guardadas.",
  },
  {
    id: "UAT-37",
    titulo: "Cambiar de aplicación desde la cabecera",
    criterio:
      "DADA una persona con varias aplicaciones, CUANDO abre el botón de la cabecera, también con el teclado, ENTONCES ve el inicio de la Lanzadera y sus aplicaciones, las que están solo en Access sin enlace, y al elegir otra la página cambia a ella; Escape cierra el panel y devuelve el foco al botón.",
  },
  {
    id: "UAT-38",
    titulo: "Si la Lanzadera no contesta, la página sigue sirviendo",
    criterio:
      "DADA una Lanzadera que no está, falla, contesta algo inválido o tarda más de lo debido, CUANDO se abre la página, ENTONCES la cabecera enseña «Volver a la Lanzadera», el menú sigue con las secciones de la persona, no sale ningún aviso y el tablero se usa sin esperar.",
  },
  {
    id: "UAT-39",
    titulo: "Cada persona ve sus secciones",
    criterio:
      "DADAS el administrador general, quien tramita una aplicación, quien solo responde el catálogo y quien no tiene nada, CUANDO abren la aplicación, ENTONCES ven, en ese orden, «Tareas» y «Catálogo de funciones»; solo «Tareas»; solo «Catálogo de funciones»; y ninguna, con la explicación de que no tienen acceso. La sección abierta está marcada y los resultados no son una sección.",
  },
  {
    id: "UAT-40",
    titulo: "Ver o actuar como otra persona, en la cabecera",
    criterio:
      "DADA una suplantación, CUANDO se abre el tablero, ENTONCES la franja común dice a quién se ve o como quién se actúa y lleva a la Lanzadera; la cabecera y el botón de aplicaciones son los de la persona vista; quien ha entrado sigue a la vista, la nota del tablero conserva sus reglas y no aparece ningún correo.",
  },
  {
    id: "UAT-41",
    titulo: "La cabecera no tapa nada, en pantalla ancha y estrecha",
    criterio:
      "DADAS una pantalla de 1366x768 y otra de 390x844, CUANDO se abren el tablero, el panel de una tarea y el catálogo, con y sin suplantación, ENTONCES la cabecera (y la franja) quedan arriba sin tapar ni cortar nada, el panel de la tarea y el lateral del catálogo empiezan debajo de ellas y no hay desbordamiento horizontal.",
  },
  {
    id: "UAT-42",
    titulo: "Mover una tarjeta arrastrándola con el ratón, y en el móvil con «Mover a…»",
    criterio:
      "Con una sola tarjeta a la vista, soltarla en la parte vacía de la columna, lejos de la cabecera, abre su diálogo, también en una columna a la que no se llega por el paso normal (movimiento libre). En el móvil, el aviso de lo hecho cabe en una línea.",
  },
  {
    id: "UAT-43",
    titulo: "Mover una tarjeta con el dedo, en el móvil",
    criterio:
      "En un móvil de 390x844, mantener el dedo quieto sobre una tarjeta la levanta y se sigue con él; en el borde del tablero este se desplaza y se llega a una columna que no se veía. Soltar en un paso permitido abre el diálogo y se confirma; en uno fuera del paso normal se abre el diálogo del movimiento libre, entero dentro de la pantalla, y la tarea sigue en su columna hasta que se confirme. Un deslizamiento rápido solo desplaza, tocar abre la tarjeta y soltar fuera de una columna no cambia nada.",
  },
  {
    id: "UAT-44",
    titulo: "La administración mueve una tarjeta a cualquier columna y se le avisa de lo que falta",
    criterio:
      "DADA la administración general en nombre propio, CUANDO suelta con el ratón una tarjeta en una columna a la que no se llega por el paso normal, ENTONCES el diálogo enseña de dónde a dónde y lo que falta, y con el botón «Mover sin esos datos» la tarea se mueve y el historial lo cuenta; sin ficha pasa a «Aprobadas» como «Aprobada por administración, sin ficha» (en la tarjeta y en el panel, con la ronda cerrada a la vista); desde Aprobadas vuelve a «Para prueba» y su ficha se envía con normalidad; si otra persona la movió antes, se enseña su motivo, se refresca el tablero y no cambia nada; quien tramita no ve «Mover a…» ni puede arrastrar; y con el dedo en el móvil se llega al mismo diálogo.",
  },
  {
    id: "UAT-45",
    titulo: "Solo quien propuso la tarea, o la administración, envía su ficha de prueba",
    criterio:
      "DADAS dos personas que tramitan la misma aplicación y una tarea en «Para prueba» que propuso la primera, CUANDO las dos miran el tablero, ENTONCES la primera ve el botón «Probar» y la segunda, en su lugar y en el panel, «La prueba quien la propuso: <nombre de quien la propuso>.»; una llamada directa de la segunda a la ficha es 403 con «Solo puede aprobarla o rechazarla quien la propuso o la administración general.» y no cambia nada; la administración general ve el botón en esa tarjeta y en cualquier otra; en una tarea de la que no consta quién la propuso (anterior a la regla o dada de alta por una IA), nadie que tramite ve el botón, se les dice que la prueba la hace la administración general, su llamada directa también es 403 y la administración la aprueba con normalidad.",
  },
  {
    id: "UAT-46",
    titulo: "Quien propuso la tarea, o la administración, edita su título, descripción y pantalla",
    criterio:
      "DADAS dos personas que tramitan la misma aplicación y una propuesta de la primera, CUANDO la primera abre su panel, ENTONCES ve «Editar la propuesta…», el cuadro trae los tres campos rellenos con las mismas ayudas que al crear, y al guardar la tarjeta y el panel enseñan lo nuevo y el historial dice quién la editó y, en texto plano con sus saltos de línea y desplazable si es largo, lo que había antes; la segunda no ve el botón y su llamada directa es 403 con «Solo puede editarla quien la propuso o la administración general.» sin cambiar nada; si otra persona cambió entretanto esos textos, el cuadro enseña el motivo, conserva lo escrito, se refresca el tablero y no se pisa nada; la administración edita una tarea de otra persona en «En desarrollo» pero no en «Aprobadas», y quien la propuso ya no puede ni ver el botón (409, con la invitación a comentar); y en un móvil de 390x844 el cuadro y el historial caben sin desbordar.",
  },
  {
    id: "UAT-47",
    titulo: "La interrogación de la cabecera abre y cierra la ayuda de la pantalla",
    criterio:
      "DADA la pantalla de las tareas, CUANDO se pulsa el botón de la interrogación o la tecla «?», ENTONCES se abre el panel «Ayuda de esta pantalla» con los artículos de esa pantalla y el perfil de la persona; se cierra con el botón, con «Cerrar ayuda», con Escape, con un clic fuera o con «?», el foco vuelve al botón, y «Abrir Centro de Ayuda completo» lleva a la página de ayuda diciendo desde qué pantalla se llegó.",
  },
  {
    id: "UAT-48",
    titulo: "«?» no actúa al escribir ni con un cuadro abierto, y Escape cierra solo lo de encima",
    criterio:
      "DADAS las tareas, CUANDO se escribe «?» en un campo o hay abierto un cuadro de diálogo o el detalle de una tarea, ENTONCES la ayuda no se abre y Escape cierra solo el cuadro; con la ayuda abierta y encima un cuadro, Escape cierra primero el cuadro y después la ayuda; con la ayuda abierta y una tira de columna o el selector de aplicación abiertos, cada Escape cierra una sola cosa; y el panel de ayuda cabe en la pantalla, sin desplazarse él entero, a 360, 390 y 1366 px.",
  },
  {
    id: "UAT-49",
    titulo: "La página de ayuda: menú, búsqueda sin tildes, novedades y soporte, sin desbordar",
    criterio:
      "DADA cualquier persona que entre, CUANDO abre «Ayuda» en el menú, ENTONCES ve la página de ayuda con la entrada marcada, busca sin tildes ni mayúsculas, ve las novedades fechadas y el bloque de soporte (con el enlace al tablero solo si tiene acceso a él) y la página no se desplaza a lo ancho a 360, 390 y 1366 px, ni con el panel abierto.",
  },
  {
    id: "UAT-50",
    titulo: "Cada perfil ve solo la ayuda de lo que puede abrir, también al ver como otra persona",
    criterio:
      "DADAS la administración, quien tramita, quien no tiene papel en el tablero y una suplantación, CUANDO abren la ayuda de su pantalla o la página, ENTONCES la administración ve los artículos de administración, quien tramita solo los del tablero, quien no tiene papel solo los generales y los del catálogo, y en una suplantación se ve la ayuda de la persona vista.",
  },
  {
    id: "UAT-51",
    titulo: "No se aprueba una tarea cuya ronda no tiene ninguna PR registrada",
    criterio:
      "DADA una tarea en «Para prueba» cuya ronda no tiene ninguna PR, CUANDO quien la propuso abre la ficha, ENTONCES antes de escribir lee que la ronda no tiene PR y que la administración tiene que registrarla, «Aprobar» no se puede elegir y «Rechazar» sí; la administración lee dónde registrarla («Añadir issue o PR…»); una llamada directa a la ficha con «aprobada» (de quien la propuso o de la administración) es 422 con esa explicación y no cambia nada; si la PR se registra, la ficha se puede aprobar; si la PR se quita mientras se escribía, el envío se rechaza con el motivo del servidor y lo escrito se conserva; rechazarla sin PR funciona; y en un móvil de 390x844 el aviso y la ficha caben sin desbordar.",
  },
  {
    id: "UAT-52",
    titulo: "El historial dice qué se hizo con un asistente, y con cuál",
    criterio:
      "DADA una tarea con un cambio hecho con un token personal y otro hecho por la persona en la web, CUANDO se abre su historial, ENTONCES el primero dice el nombre de la persona seguido de «mediante su asistente» y el nombre del token, como texto aunque lleve etiquetas, y el segundo no menciona ningún asistente; y en un móvil un nombre largo cabe sin desbordar.",
  },
  {
    id: "UAT-53",
    titulo: "Terminar el cuestionario sin conexión avisa y no se envía solo después",
    criterio:
      "DADA una persona que responde el catálogo, CUANDO pulsa «He terminado» sin conexión, ENTONCES se le avisa de que no se ha podido y, al volver la conexión, el cuestionario sigue sin terminar hasta que lo pide de nuevo.",
  },
];
