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
];
