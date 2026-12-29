import {
  type ArticuloAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";
import { type Capacidades, capacidades } from "../permisos";

/** El perfil de la persona vista, tal como lo decide `permisos.ts`. */
export type RolDesarrollo = Capacidades["papel"];

const TABLERO: readonly RolDesarrollo[] = ["admin", "tramitador"];
const ADMINISTRACION: readonly RolDesarrollo[] = ["admin"];
const EN_TAREAS = ["/", "/tareas/:clave"] as const;
const EN_CATALOGO = ["/catalogo", "/catalogo/:clave"] as const;

export const FUENTE_RUTAS = {
  tipo: "lista",
  archivo: "src/web/rutas.ts",
  nombre: "RUTAS",
} as const;

export const EXCEPCION_PERFILES = {
  motivo:
    "Las rutas están abiertas a todos los perfiles; qué ve cada perfil lo decide src/web/permisos.ts, no una lista de rutas por rol. La prueba src/web/ayuda/catalogo.test.ts compara los artículos con ese fichero: cada perfil ve solo lo suyo, quien tramita no ve la ayuda de administración y los pasos de mover y descartar coinciden con explicarSoltar.",
} as const;

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/main.tsx":
    "Punto de entrada: monta React y la aplicación; no tiene pantalla ni texto propios que explicar.",
};

export const ARTICULOS_DESARROLLO: readonly ArticuloAyuda<RolDesarrollo>[] = [
  {
    id: "primeros-pasos",
    titulo: "Primeros pasos en Desarrollo",
    resumen: "Para qué sirve la aplicación y cómo moverse por ella.",
    categoria: "primeros-pasos",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "inicio",
      "menu lateral",
      "navegacion",
      "atajo",
      "interrogacion",
      "aplicaciones",
    ],
    pasos: [
      "Use el menú lateral. Solo verá las secciones que puede abrir: «Tareas», «Catálogo de funciones» y «Ayuda».",
      "En «Tareas» están las propuestas de mejora de las aplicaciones y su estado, repartidas en columnas.",
      "En «Catálogo de funciones» se responde, función por función, si se queda o se depreca.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para ver la ayuda de la pantalla abierta.",
      "Para ir a otra aplicación, use el botón de la cabecera con el nombre «Desarrollo». Si no aparece, use «Volver a la Lanzadera».",
    ],
    contenido: [
      "Lo que ve depende de su perfil. Quien no tiene acceso al tablero ve «Sin acceso a las tareas de desarrollo» y puede responder el catálogo de funciones si entra en una aplicación que lo tenga.",
    ],
    revisado: {
      "src/web/marco.tsx": "97c6b052395c",
      "src/web/App.tsx": "6db3b46e0a87",
      "src/web/permisos.ts": "c5a63a6a494f",
    },
  },
  {
    id: "perfiles-y-permisos",
    titulo: "Perfiles y permisos",
    resumen:
      "Qué puede hacer la administración general, quien tramita una aplicación y quien no tiene papel en el tablero.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "administrador", "tramitador", "tramitacion"],
    contenido: [
      "Administración general. Ve las tareas de todas las aplicaciones. Solo ella planifica, mueve tareas, cambia fechas y personas, vincula issues y PR, descarta propuestas, retira pantallazos y ve los resultados del catálogo.",
      "Tramitación. Quien tramita una aplicación ve y trabaja con las tareas de esa aplicación. Propone tareas, las comenta y añade pantallazos a las propuestas. Edita las propuestas que ha hecho y envía la ficha de prueba de las tareas que ha propuesto. Al enviarla, la tarea pasa a «Aprobadas» o a «Rechazadas». No planifica, no mueve otras tareas ni cambia fechas.",
      "Sin papel en el tablero. Quien no administra ni tramita ninguna aplicación no abre el tablero: ve «Sin acceso a las tareas de desarrollo». Si entra en una aplicación con catálogo de funciones, puede responderlo.",
      "Su perfil se ve junto a su nombre, en la cabecera: «Administración general», «Tramitación» o «Sin papel en el tablero».",
      "Que un botón se vea no basta: el sistema vuelve a comprobar cada acción. Si no la permite, el mensaje dice por qué y no se cambia nada.",
      "Una aplicación retirada de la configuración solo se lee. Sus tareas solo las ve la administración general, en «Aplicaciones retiradas».",
    ],
    revisado: {
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/web/marco.tsx": "97c6b052395c",
      "src/web/App.tsx": "6db3b46e0a87",
      "src/web/tablero.tsx": "2a30ce75d1e6",
      "src/web/catalogo.tsx": "9b1dd515b664",
      "src/server/reglas.ts": "6e577fc84d8e",
    },
  },
  {
    id: "suplantacion",
    titulo: "Ver o actuar como otra persona",
    resumen: "Qué cambia cuando alguien ve la pantalla como otra persona o actúa como ella.",
    categoria: "explicacion",
    rutas: [...EN_TAREAS, ...EN_CATALOGO],
    palabrasClave: ["suplantacion", "ver como", "actuar como", "solo lectura", "franja"],
    contenido: [
      "Cuando alguien entra como otra persona, una franja en lo alto lo dice. Esta ayuda, y todo lo que se ve, es lo de la persona vista, no lo de quien ha entrado.",
      "Modo «ver»: es de solo lectura. No se puede crear tareas, comentar, mover ni enviar fichas, y el botón «Nueva tarea» está desactivado. En el catálogo se ven las respuestas, pero no se pueden cambiar.",
      "Modo «actuar»: cada cambio pide confirmación en «Confirme la acción» y solo se hace con «Confirmar y hacer el cambio». Se hace en nombre de la persona vista y queda registrado con el nombre de las dos. En el catálogo, cada respuesta se guarda al momento en su nombre; «He terminado» y «Seguir respondiendo» sí piden confirmación.",
      "En ninguno de los dos modos se envía la ficha de prueba, ni se retira un pantallazo, ni se mueve una tarea fuera del recorrido normal.",
      "Para salir, o para cambiar de modo, use el enlace de la franja hacia la Lanzadera: «Salir o actuar desde la Lanzadera» o «Salir desde la Lanzadera».",
    ],
    revisado: {
      "src/web/sesion.tsx": "d180abe82921",
      "src/web/marco.tsx": "97c6b052395c",
      "src/web/contexto.tsx": "00ab88071566",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/web/tablero.tsx": "2a30ce75d1e6",
      "src/web/catalogo.tsx": "9b1dd515b664",
    },
  },
  {
    id: "usar-la-ayuda",
    titulo: "Usar la ayuda",
    resumen: "Cómo abrir la ayuda de una pantalla y cómo buscar en toda la ayuda.",
    categoria: "como-hacer",
    rutas: ["/ayuda"],
    palabrasClave: ["ayuda", "buscar", "interrogacion", "guias", "novedades", "soporte"],
    pasos: [
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir «Ayuda de esta pantalla».",
      "Pulse el título de un artículo para leerlo.",
      "Pulse «Abrir Centro de Ayuda completo» para ver todos los artículos.",
      "En la página de ayuda, escriba en «Buscar en la ayuda». La búsqueda no distingue tildes ni mayúsculas.",
      "Filtre por «Todas», «Primeros pasos», «Cómo hacer…», «Referencia» o «Explicación».",
      "Si no sale nada, pulse «Limpiar búsqueda y filtros».",
    ],
    contenido: [
      "La tecla «?» no hace nada mientras el cursor está en un campo de texto o en una lista desplegable, ni con un cuadro de diálogo abierto. Desde un botón o una casilla sí funciona. Escape cierra el panel.",
      "Al pie del panel, la casilla «Activar atajo de teclado» activa o desactiva la tecla «?», y el navegador recuerda su elección. Con el atajo desactivado, la interrogación de la cabecera sigue abriendo la ayuda.",
      "Al pie de la página, «Novedades» cuenta lo último que se ha añadido y «Soporte e incidencias» dice cómo avisar de un fallo o proponer una mejora. Si tiene acceso al tablero, lleva un enlace a él.",
      "Cada artículo solo aparece si usted puede usar lo que explica.",
    ],
    revisado: {
      "src/web/PaginaAyuda.tsx": "0d0d153f38f7",
      "src/web/marco.tsx": "97c6b052395c",
      "src/web/dialogo.tsx": "f9263a796518",
      "src/web/permisos.ts": "c5a63a6a494f",
    },
  },
  {
    id: "tablero-y-columnas",
    titulo: "El tablero y sus columnas",
    resumen: "Qué significa cada columna y qué cuenta una tarjeta.",
    categoria: "referencia",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["tablero", "columnas", "tarjeta", "ronda", "estado", "propuestas"],
    contenido: [
      "El tablero tiene siete columnas, de izquierda a derecha: «Propuestas», «Planificadas», «En desarrollo», «Para prueba», «Rechazadas», «Aprobadas» y «Descartadas».",
      "«Propuestas»: tareas nuevas, a la espera de revisar.",
      "«Planificadas»: tareas con fecha prevista.",
      "«En desarrollo»: tareas con una issue vinculada, que se están haciendo.",
      "«Para prueba»: tareas que esperan a que alguien las pruebe.",
      "«Rechazadas»: tareas que no pasaron la prueba y esperan una nueva entrega.",
      "«Aprobadas»: tareas que pasaron la prueba.",
      "«Descartadas»: propuestas que no se van a hacer.",
      "La administración general puede mover una tarea a cualquier columna aunque le falte algo de lo anterior. Queda en el historial.",
      "Una tarjeta muestra el código, por ejemplo «DES-0012», el título, quién solicita y quién resuelve, la fecha prevista y la ronda: «Ronda» con su número, o «Sin ronda».",
      "La marca «Sin PR» avisa de que una tarea «En desarrollo» todavía no tiene ninguna PR en su ronda.",
      "En «Rechazadas», «En desarrollo» y «Para prueba», la tarjeta muestra «Último rechazo:» con su motivo.",
      "Pulse el título de una tarjeta para abrir su detalle: descripción, pantallazos, rondas, comentarios e historial.",
      "«Aprobadas» y «Descartadas» se pliegan en una tira si la pantalla no es muy ancha. Pulse su nombre para mostrar u ocultar la lista; Escape la cierra.",
      "Si el tablero no cabe en la pantalla, se desplaza hacia los lados.",
    ],
    revisado: {
      "src/web/tablero.tsx": "2a30ce75d1e6",
      "src/web/tarjeta.tsx": "7d0da7a5dbf2",
      "src/web/lista-personas.tsx": "6e488b67cf1e",
      "src/web/columnas.ts": "90a06a23af97",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
    },
  },
  {
    id: "buscar-tareas",
    titulo: "Buscar tareas y elegir aplicación",
    resumen: "Cómo encontrar una tarea por palabras, por su código o por una issue o PR.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["buscar", "filtrar", "codigo", "issue", "pr", "aplicacion", "selector"],
    pasos: [
      "Escriba en «Buscar tareas» una o varias palabras. La tarea tiene que contenerlas todas, en el título, el nombre de una persona, la pantalla, la aplicación o el código.",
      "Para ir a una tarea concreta, escriba su código, por ejemplo «DES-0012».",
      "Para buscar por issue o PR, escriba su repositorio y su número, por ejemplo «propietario/repo#123». Con una aplicación elegida basta «#123».",
      "Si ve varias aplicaciones, pulse el botón «Aplicación:» y elija una, o «Todas mis aplicaciones».",
      "Pulse «Quitar la búsqueda» para volver a ver todas las tareas.",
    ],
    contenido: [
      "La búsqueda no distingue tildes ni mayúsculas.",
      "El tablero recuerda la aplicación que eligió la última vez. Si solo tiene una aplicación, no hay selector y el título dice cuál es.",
      "En ese mismo selector, la administración general tiene además «Aplicaciones retiradas», que solo se leen.",
    ],
    revisado: {
      "src/web/tablero.tsx": "2a30ce75d1e6",
      "src/web/busqueda.ts": "5a08281263bf",
      "src/web/aplicacionElegida.ts": "0c71c8e6a648",
      "src/shared/tablero.ts": "b9e4ff73488f",
    },
  },
  {
    id: "crear-propuesta",
    titulo: "Proponer una tarea nueva",
    resumen: "Cómo dar de alta una propuesta, con pantallazos de lo que quiere cambiar.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: [
      "nueva tarea",
      "proponer",
      "alta",
      "pantallazos",
      "captura",
      "pegar",
      "propuesta",
    ],
    pasos: [
      "Pulse «Nueva tarea», o «Proponer una tarea» en la columna «Propuestas» si está vacía.",
      "Si ve varias aplicaciones, elija la «Aplicación». Si solo gestiona una, ya viene puesta.",
      "En «Quién lo solicita» viene usted. Cámbielo o añada hasta 10 personas si apunta la tarea en nombre de otras.",
      "Haga la captura de lo que quiere cambiar y pegue con Ctrl+V. También puede arrastrarla hasta la zona o pulsar «Elegir ficheros». Valen PNG o JPEG de hasta 5 MB, hasta 10 en total.",
      "Si se equivoca de captura, pulse «Quitar» junto a ella antes de enviar.",
      "Escriba el «Título» y la «Descripción». Explique qué necesita y para qué.",
      "Pulse «Crear la tarea».",
    ],
    contenido: [
      "La tarea queda en «Propuestas», dada de alta a su nombre. Solo usted, o la administración general, podrá aprobar o rechazar su prueba.",
      "No incluya datos personales reales. Mientras vea el aviso «Solo datos ficticios.», use solo datos inventados en los textos y en los pantallazos.",
      "Si algún pantallazo no se sube, la tarea se crea igualmente. Pulse «Reintentar la subida»: solo se sube lo que falta y no se crea otra tarea.",
      "El botón «Nueva tarea» está desactivado si no puede escribir, por ejemplo al ver como otra persona.",
    ],
    revisado: {
      "src/web/tablero.tsx": "2a30ce75d1e6",
      "src/web/dialogo-nueva.tsx": "454e4cb9d57a",
      "src/web/zona-pantallazos.tsx": "caceda48c2ee",
      "src/web/entrada-personas.tsx": "3ef2a9d442ec",
      "src/web/contexto.tsx": "00ab88071566",
      "src/web/pantallazos.ts": "fd239b5b5142",
      "src/web/subidas.ts": "96b17c4751bc",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
    },
  },
  {
    id: "anadir-pantallazos",
    titulo: "Añadir pantallazos a una propuesta",
    resumen: "Cómo subir más capturas a una tarea que ya existe.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["pantallazo", "captura", "imagen", "subir", "adjuntar"],
    pasos: [
      "Pulse el título de la tarea para abrir su detalle.",
      "En «Descripción y pantallazos», pulse «Añadir pantallazos…».",
      "Pegue las capturas con Ctrl+V, arrástrelas hasta la zona o pulse «Elegir ficheros».",
      "Pulse «Subir los pantallazos».",
    ],
    contenido: [
      "Valen PNG o JPEG de hasta 5 MB. En la propuesta caben 10 pantallazos; los retirados no cuentan.",
      "Se añaden a la propuesta mientras la tarea está en «Propuestas», «Planificadas», «En desarrollo» o «Rechazadas». En «Para prueba» los pantallazos van con la ficha de prueba, y en «Aprobadas» y «Descartadas» ya no caben.",
      "Si uno no se sube, los demás ya están subidos. Pulse de nuevo «Subir los pantallazos» y solo se reintentan los que faltan.",
      "Cuando la propuesta ya tiene los 10, el detalle lo dice y no ofrece añadir más.",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/zona-pantallazos.tsx": "caceda48c2ee",
      "src/web/pantallazos.ts": "fd239b5b5142",
      "src/web/subidas.ts": "96b17c4751bc",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
    },
  },
  {
    id: "editar-propuesta",
    titulo: "Editar una propuesta",
    resumen: "Quién puede cambiar el título, la descripción y la pantalla, y hasta cuándo.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["editar", "cambiar", "titulo", "descripcion", "pantalla", "corregir"],
    pasos: [
      "Pulse el título de la tarea para abrir su detalle.",
      "Pulse «Editar la propuesta…».",
      "Cambie el «Título», la «Descripción» o la «Pantalla». La pantalla es el nombre de la pantalla a la que se refiere; puede dejarse vacía.",
      "Pulse «Guardar los cambios».",
    ],
    contenido: [
      "Pueden editarla quien propuso la tarea con su cuenta, solo mientras está en «Propuestas», y la administración general, en cualquier columna menos «Aprobadas» y «Descartadas».",
      "El botón «Editar la propuesta…» solo lo ve quien puede usarlo.",
      "Lo que había antes queda en el «Historial», con quién editó y cuándo.",
      "Si no consta quién propuso la tarea, porque es anterior o la creó una IA, solo la edita la administración general.",
      "Si otra persona cambió esos textos mientras usted editaba, no se guarda nada: el cuadro enseña el motivo y conserva lo que usted escribió.",
      "Si no ha cambiado nada, el cuadro lo dice y no guarda.",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/dialogos-panel.tsx": "507b4976bfaa",
      "src/web/accion.tsx": "d28cbc4053f5",
      "src/web/historial.ts": "d1d67d843b56",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/server/reglas.ts": "6e577fc84d8e",
    },
  },
  {
    id: "comentarios-e-historial",
    titulo: "Comentarios e historial",
    resumen: "Cómo comentar una tarea y cómo ver todo lo que le ha pasado.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["comentar", "comentario", "historial", "registro", "cambios", "asistente"],
    pasos: [
      "Pulse el título de la tarea para abrir su detalle.",
      "En «Comentarios», escriba en «Añadir un comentario».",
      "Pulse «Publicar comentario».",
      "Para ver todo lo ocurrido, abra «Historial».",
    ],
    contenido: [
      "Cada comentario lleva el nombre de quien lo escribió y la fecha.",
      "El «Historial» lista, de lo más reciente a lo más antiguo, cada cambio de la tarea con quién lo hizo y cuándo. Si una persona actuaba como otra, lo dice: «actuando». Si lo hizo con un asistente suyo (un token personal que creó en la Lanzadera), lo dice con el nombre que le puso: «mediante su asistente».",
      "Se puede comentar en cualquier columna. No se puede si la aplicación está retirada ni al ver como otra persona.",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/historial.ts": "d1d67d843b56",
      "src/web/permisos.ts": "c5a63a6a494f",
    },
  },
  {
    id: "rondas",
    titulo: "Rondas",
    resumen: "Qué es una ronda y qué guarda.",
    categoria: "explicacion",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["ronda", "entrega", "version", "ficha", "issue", "pr"],
    contenido: [
      "Una ronda es un intento de entregar la tarea: se hace, se prueba y se aprueba o se rechaza.",
      "Lo normal es que la ronda 1 empiece al vincular la primera issue. Si la prueba se rechaza, la tarea pasa a «Rechazadas»; al vincular una issue nueva empieza la ronda siguiente.",
      "Cada ronda guarda sus issues y PR, la versión que se probó, su ficha y los pantallazos de la prueba.",
      "El resultado de cada ronda se lee en su cabecera: «Aprobada», «Rechazada», «Pendiente de prueba», «En desarrollo», «Cerrada sin ficha» o «Sin ficha».",
      "Una ficha enviada no se edita. Si faltó un enlace en una ronda cuya ficha ya se envió, la administración general puede añadirlo después, con un motivo.",
      "«Cerrada sin ficha» quiere decir que la administración sacó la tarea de «En desarrollo» o de «Para prueba» hacia otra columna con un movimiento libre.",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
      "src/server/rutas-tareas.ts": "f767f8050c25",
    },
  },
  {
    id: "probar-tarea",
    titulo: "Probar una tarea: aprobar o rechazar",
    resumen: "Cómo enviar la ficha de prueba y quién puede hacerlo.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: TABLERO,
    palabrasClave: ["probar", "prueba", "ficha", "aprobar", "rechazar", "version"],
    pasos: [
      "Busque la tarea en «Para prueba» y pulse «Probar». También puede abrir su detalle y pulsar «Probar: enviar la ficha».",
      "En «Resultado de la prueba», elija «Aprobar» o «Rechazar». Nada viene elegido.",
      "Escriba en «¿Qué ha probado?». Es obligatorio.",
      "Si rechaza, escriba también en «¿Qué está mal?». Es obligatorio al rechazar.",
      "Si quiere, añada pantallazos de la prueba. Son opcionales y se guardan en esta ronda.",
      "Pulse «Enviar la ficha».",
    ],
    contenido: [
      "Pueden probar la tarea quien la propuso con su cuenta y la administración general. A los demás, la tarjeta les dice quién: «La prueba quien la propuso:» seguido de su nombre.",
      "Si no consta quién propuso la tarea, porque es anterior o la creó una IA, solo la prueba la administración general. La tarjeta dice «La prueba la hace la administración general.»",
      "Al aprobar, la tarea pasa a «Aprobadas». Al rechazar, pasa a «Rechazadas».",
      "Para aprobar, la ronda que se prueba tiene que tener al menos una PR registrada. Si no la tiene, la ficha lo dice antes de escribir, «Aprobar» no se puede elegir y «Rechazar» sigue disponible. La administración registra la PR en el detalle de la tarea, con «Añadir issue o PR…»; las PR de rondas anteriores no cuentan.",
      "Al enviar la ficha se vuelve a leer la versión desplegada. Si es otra que la de la prueba, se guardan las dos y se le avisa; no impide enviarla.",
      "Nadie envía la ficha mientras ve o actúa como otra persona.",
      "Si otra persona envió antes la ficha, o la tarea ya no está en «Para prueba», se avisa, se recarga la tarea y lo que usted escribió se conserva sin enviar. Si la ronda ya no admite ficha, el aviso dice «Esta ronda ya no admite ficha.»",
    ],
    revisado: {
      "src/web/ficha.tsx": "1430600cc17e",
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/tarjeta.tsx": "7d0da7a5dbf2",
      "src/web/zona-pantallazos.tsx": "caceda48c2ee",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/web/version.ts": "03436cdef100",
      "src/web/errores.ts": "71838f9ae706",
      "src/shared/pasos.ts": "a1c4377717e1",
      "src/server/reglas.ts": "6e577fc84d8e",
    },
  },
  {
    id: "quien-pide-y-resuelve",
    titulo: "Cambiar quién solicita y quién resuelve",
    resumen: "Cómo poner o cambiar las personas de una tarea.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: ["personas", "solicita", "resuelve", "asignar", "responsable"],
    pasos: [
      "Abra el detalle de la tarea y, en «Solo administración», pulse «Cambiar personas…».",
      "En «Quién lo solicita» y en «Quién lo resuelve», escriba un nombre y pulse Intro, coma o «Añadir». Para quitar uno, pulse la «×» de su etiqueta.",
      "Pulse «Guardar las personas».",
    ],
    contenido: [
      "Tiene que haber al menos una persona que solicita. Quien resuelve puede quedarse vacío: la tarjeta dice «Sin asignar».",
      "Caben hasta 10 nombres en cada lista, sin repetir aunque cambien las mayúsculas. Vale el nombre de una persona o de una IA.",
      "El cambio queda en el historial, con lo que había antes y lo que hay después.",
      "Se puede en cualquier columna, salvo en una aplicación retirada.",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/dialogos-panel.tsx": "507b4976bfaa",
      "src/web/entrada-personas.tsx": "3ef2a9d442ec",
      "src/web/lista-personas.tsx": "6e488b67cf1e",
      "src/web/personas.ts": "02cfeae81c18",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
    },
  },
  {
    id: "planificar-y-fechas",
    titulo: "Planificar una tarea y cambiar su fecha",
    resumen: "Cómo pasar una propuesta a «Planificadas» y cómo cambiar después la fecha prevista.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: ["planificar", "planificacion", "fecha", "prevista", "motivo", "planificada"],
    pasos: [
      "En «Propuestas», pulse «Mover a…» en la tarjeta de la tarea.",
      "En «Mover a», elija «Planificadas».",
      "Escriba la «Fecha prevista» y el «Motivo».",
      "Pulse «Confirmar el movimiento».",
    ],
    contenido: [
      "Si escribe la fecha, el motivo es obligatorio: sin él, el cuadro lo pide y no cambia nada. En nombre propio, si deja la fecha vacía, el motivo es opcional: el cuadro lo trata como un movimiento libre y avisa de que falta «La fecha prevista.» Si actúa como otra persona, la fecha también es obligatoria.",
      "Para cambiar la fecha más tarde, abra el detalle de la tarea y pulse «Cambiar fecha…». Escriba la nueva «Fecha prevista» y el «Motivo», y pulse «Guardar la fecha».",
      "«Cambiar fecha…» está desactivado en «Propuestas», porque la fecha se pone al planificar, en «Aprobadas» y «Descartadas», y en una aplicación retirada.",
      "Cada cambio de fecha pide un motivo y queda en el historial. La tarjeta muestra «Prevista:» y la fecha, o «Sin fecha prevista».",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/dialogo-mover.tsx": "b329114d6da9",
      "src/web/dialogos-panel.tsx": "507b4976bfaa",
      "src/web/tarjeta.tsx": "7d0da7a5dbf2",
      "src/web/pasos.ts": "900b06932f58",
      "src/web/formularios.ts": "3bc6a0f02889",
      "src/web/permisos.ts": "c5a63a6a494f",
    },
  },
  {
    id: "enlazar-issues-y-pr",
    titulo: "Vincular issues y PR",
    resumen: "Cómo empezar el desarrollo con una issue y cómo añadir o quitar enlaces.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: ["issue", "pr", "vincular", "enlace", "repositorio", "desarrollo", "ronda"],
    pasos: [
      "Para empezar el desarrollo, pulse «Mover a…» en una tarea de «Planificadas» o de «Rechazadas» y elija «En desarrollo».",
      "Escriba el número de la issue, en «Issue de la ronda 1» o, si viene de «Rechazadas», en «Issue nueva para la ronda» con el número de la ronda siguiente. El «Repositorio» es opcional: sin él se usa el de la aplicación.",
      "Pulse «Confirmar el movimiento». Al vincular la issue, la tarea pasa a «En desarrollo» y empieza la ronda.",
      "Para añadir más issues o PR, abra el detalle y pulse «Añadir issue o PR…». Elija el «Tipo», escriba el «Número» y, si es de otro repositorio, el «Repositorio».",
      "Pulse «Añadir».",
    ],
    contenido: [
      "«Añadir issue o PR…» solo se activa en «En desarrollo» y en «Para prueba».",
      "Una issue que ya se usó en una ronda anterior de la tarea no vale para una ronda nueva.",
      "Para aprobar la tarea en la ficha de prueba también hace falta una PR en la ronda que se prueba, aunque la tarea ya esté en «Para prueba» sin ella: la ficha avisa y no deja elegir «Aprobar» hasta que se añada.",
      "Para pasar a «Para prueba», la ronda necesita al menos una PR: la tarjeta lo avisa con «Sin PR». Al pasar, se lee la versión desplegada de la aplicación y queda guardada como la que se prueba. Si falta la PR o no se puede leer la versión, el cuadro avisa y, en nombre propio, ofrece «Mover sin esos datos».",
      "Para quitar un enlace de la ronda en curso, pulse «Quitar» junto a él, escriba el «Motivo» y pulse «Quitar el enlace». La ronda no puede quedarse sin issue ni, en «Para prueba», sin PR.",
      "Si faltó un enlace en una ronda cuya ficha ya se envió, pulse «Añadir un enlace olvidado…» y escriba el motivo. Queda marcado como «Añadido después»: nada de lo que ya tiene se cambia ni se quita.",
    ],
    revisado: {
      "src/web/dialogo-mover.tsx": "b329114d6da9",
      "src/web/dialogos-panel.tsx": "507b4976bfaa",
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/tarjeta.tsx": "7d0da7a5dbf2",
      "src/web/ficha.tsx": "1430600cc17e",
      "src/web/pasos.ts": "900b06932f58",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/pasos.ts": "a1c4377717e1",
      "src/server/rutas-tareas.ts": "f767f8050c25",
    },
  },
  {
    id: "mover-una-tarjeta",
    titulo: "Mover una tarjeta: ratón, dedo y «Mover a…»",
    resumen: "Las tres formas de mover una tarea de columna y los pasos que existen.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: ["mover", "arrastrar", "soltar", "tactil", "movil", "dedo", "raton", "columna"],
    pasos: [
      "Con el ratón: arrastre la tarjeta hasta la columna de destino y suéltela.",
      "Con el dedo, en el móvil o la tableta: mantenga el dedo quieto sobre la tarjeta hasta que se levante. Sin soltar, llévela a la columna de destino y suelte.",
      "Con el botón: pulse «Mover a…» en la tarjeta, o en el detalle de la tarea, y elija el destino en «Mover a».",
      "En el cuadro que se abre, rellene lo que pida el paso y pulse «Confirmar el movimiento».",
    ],
    contenido: [
      "Soltar la tarjeta no la mueve todavía: abre el cuadro del movimiento con el destino puesto y hay que confirmarlo. Con «Cancelar» no cambia nada.",
      "Con el dedo, al acercar la tarjeta al borde del tablero, este se desplaza solo para llegar a otra columna.",
      "Con el dedo, un deslizamiento rápido solo desplaza la pantalla, tocar abre la tarjeta y soltar fuera de una columna no cambia nada. Un segundo dedo, o Escape, cancela.",
      "Los pasos normales son: de «Propuestas» a «Planificadas» o «Descartadas»; de «Planificadas» a «En desarrollo»; de «Rechazadas» a «En desarrollo»; y de «En desarrollo» a «Para prueba». Lo normal en «Para prueba» es enviar la ficha, que aprueba o rechaza la tarea.",
      "En nombre propio puede llevarla también a cualquier otra columna: el cuadro se abre igual y avisa de lo que falta antes de moverla. Lo explica el artículo sobre mover una tarea a cualquier columna.",
      "Si actúa como otra persona, solo valen los pasos normales. En otro destino, un aviso dice por qué y el cuadro no se abre.",
      "Solo la administración general mueve tarjetas. Quien tramita no ve «Mover a…» ni puede arrastrar: la tarea que ha propuesto cambia de columna al enviar su ficha de prueba.",
    ],
    revisado: {
      "src/web/tablero.tsx": "2a30ce75d1e6",
      "src/web/tarjeta.tsx": "7d0da7a5dbf2",
      "src/web/dialogo-mover.tsx": "b329114d6da9",
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/arrastre-tactil.ts": "c0ffa6af732d",
      "src/web/pasos.ts": "900b06932f58",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/pasos.ts": "a1c4377717e1",
    },
  },
  {
    id: "mover-libre-administracion",
    titulo: "La administración mueve una tarea a cualquier columna",
    resumen: "Cómo funciona el movimiento libre y qué avisa antes de confirmarlo.",
    categoria: "referencia",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: [
      "movimiento libre",
      "administracion",
      "aviso",
      "sin ficha",
      "aprobada",
      "saltar",
    ],
    contenido: [
      "La administración general, en nombre propio, puede mover una tarea a cualquier otra columna, también desde «Aprobadas» y «Descartadas», aunque no sea un paso normal.",
      "El cuadro lo avisa: «Movimiento de administración», de una columna a otra, y «fuera del recorrido normal» si el paso no existe.",
      "El aviso lista lo que falta del paso normal, por ejemplo «La fecha prevista.», «La issue de la ronda.», «Una PR en la ronda.», «La ficha de prueba aprobada.» o «La ficha de prueba.». Si no falta nada, dice «No se ve que falte nada para este movimiento.»",
      "Si falta algo, el botón dice «Mover sin esos datos». Si no, dice «Confirmar el movimiento». La lista definitiva la calcula el sistema al mover y queda en el historial.",
      "Si deja vacíos los datos del paso normal, el cuadro lo trata como un movimiento libre. Si escribe alguno, es el paso normal y un dato mal puesto es un error.",
      "Una tarea que pasa a «Aprobadas» sin ficha aprobada se lee «Aprobada por administración, sin ficha» en la tarjeta y en el detalle: cuenta como hecha, pero no como una prueba superada.",
      "Entre «En desarrollo» y «Para prueba», la ronda sigue abierta. Al sacarla de esas dos columnas hacia otra, la ronda se cierra sin ficha y no se borra nada. Al pasar a «Para prueba» se intenta leer la versión desplegada; si no se puede, se avisa.",
      "Desde «Para prueba», aprobar o rechazar sigue siendo enviar la ficha: el cuadro ofrece «Abrir la ficha de prueba».",
      "No está disponible mientras se ve o se actúa como otra persona. Si otra persona movió antes la tarea, el cuadro enseña el motivo, se refresca el tablero y no cambia nada.",
    ],
    revisado: {
      "src/web/dialogo-mover.tsx": "b329114d6da9",
      "src/web/accion.tsx": "d28cbc4053f5",
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/tarjeta.tsx": "7d0da7a5dbf2",
      "src/web/columnas.ts": "90a06a23af97",
      "src/web/historial.ts": "d1d67d843b56",
      "src/web/pasos.ts": "900b06932f58",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
      "src/server/rutas-tareas.ts": "f767f8050c25",
    },
  },
  {
    id: "descartar",
    titulo: "Descartar una propuesta",
    resumen: "Cómo retirar del tablero una propuesta que no se va a hacer.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: ["descartar", "descartada", "motivo", "rechazar propuesta"],
    pasos: [
      "Abra el detalle de una tarea que esté en «Propuestas» y pulse «Descartar…». También sirve «Mover a…» y elegir «Descartadas».",
      "Escriba el «Motivo».",
      "Pulse «Confirmar el movimiento».",
    ],
    contenido: [
      "El botón «Descartar…» solo se activa en «Propuestas». En nombre propio puede descartar una tarea de cualquier otra columna: use «Mover a…» y elija «Descartadas».",
      "El motivo queda en el historial. En nombre propio puede dejarlo vacío: el cuadro lo trata como un movimiento libre y la tarea se descarta sin él.",
      "Si actúa como otra persona, solo se descarta desde «Propuestas» y el motivo es obligatorio.",
      "Una tarea descartada no se borra. La administración general puede moverla otra vez con «Mover a…».",
    ],
    revisado: {
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/dialogo-mover.tsx": "b329114d6da9",
      "src/web/pasos.ts": "900b06932f58",
      "src/web/permisos.ts": "c5a63a6a494f",
    },
  },
  {
    id: "retirar-pantallazo",
    titulo: "Retirar un pantallazo",
    resumen: "Cómo borrar un pantallazo subido por error.",
    categoria: "como-hacer",
    rutas: EN_TAREAS,
    roles: ADMINISTRACION,
    palabrasClave: ["retirar", "pantallazo", "borrar", "error", "datos personales"],
    pasos: [
      "Abra el detalle de la tarea y pulse la miniatura del pantallazo para ampliarlo.",
      "Pulse «Retirar pantallazo…».",
      "Escriba el «Motivo». No escriba en él los datos que quiere retirar.",
      "Pulse «Retirar el pantallazo».",
    ],
    contenido: [
      "El fichero se borra y no se puede recuperar desde la aplicación. Las copias de seguridad anteriores lo conservan.",
      "El historial guarda quién lo retiró, cuándo y por qué, sin el nombre del fichero.",
      "El pantallazo retirado conserva su sitio y su número en la lista, con el texto «Pantallazo retirado», y deja de contar para el máximo de 10.",
      "Se puede retirar en cualquier columna, también con la ronda cerrada. Nadie puede hacerlo mientras ve o actúa como otra persona.",
    ],
    revisado: {
      "src/web/miniaturas.tsx": "4323220e15a3",
      "src/web/dialogos-panel.tsx": "507b4976bfaa",
      "src/web/panel.tsx": "feb05c2640c9",
      "src/web/pantallazos.ts": "fd239b5b5142",
      "src/web/historial.ts": "d1d67d843b56",
      "src/web/permisos.ts": "c5a63a6a494f",
      "src/shared/tablero.ts": "b9e4ff73488f",
    },
  },
  {
    id: "catalogo-responder",
    titulo: "Responder el catálogo de funciones",
    resumen: "Cómo decir, función por función, si se queda o se depreca.",
    categoria: "como-hacer",
    rutas: EN_CATALOGO,
    palabrasClave: ["catalogo", "funciones", "responder", "cuestionario", "se queda", "se depreca"],
    pasos: [
      "Entre en «Catálogo de funciones», en el menú lateral. Si tiene varios catálogos, elija la aplicación; si tiene uno, se abre directamente.",
      "Lea cada función: qué hace, «Dónde está:» y «Quién puede usarla:».",
      "Elija «Se queda», «Se depreca» o «No lo sé».",
      "Si quiere, escriba un «Comentario (opcional)».",
      "Para borrar una respuesta, pulse «Quitar respuesta».",
      "Al terminar, pulse «He terminado».",
    ],
    contenido: [
      "Sus respuestas se guardan solas: al elegir, al dejar de escribir un comentario y al salir del campo. Verá «Guardando…» y después «Guardado».",
      "Puede cerrar y volver más tarde: lo respondido se conserva y puede cambiarlo cuando quiera.",
      "El panel «Su participación» cuenta cuántas funciones ha respondido. En «Filtrar», elija qué «Mostrar», un «Área» o «Buscar texto».",
      "Puede responder quien entra en la aplicación de ese catálogo, tenga o no papel en el tablero.",
      "Si no hay ningún catálogo para usted, el aviso dice «Ahora mismo no hay ningún catálogo que pueda responder.»",
      "Al ver como otra persona no se puede responder. Al actuar como otra, cada respuesta se guarda al momento en su nombre y queda registrada con el nombre de ambas personas. «He terminado» y «Seguir respondiendo» piden confirmación antes de cambiar la marca.",
    ],
    revisado: {
      "src/web/catalogo.tsx": "9b1dd515b664",
      "src/web/catalogo-filtros.ts": "ab4dadda0992",
      "src/web/marco.tsx": "97c6b052395c",
      "src/web/sesion.tsx": "d180abe82921",
      "src/web/App.tsx": "6db3b46e0a87",
      "src/shared/catalogo.ts": "149577a3fda8",
      "src/server/rutas-catalogo.ts": "c0758cdd08fb",
    },
  },
  {
    id: "catalogo-terminar",
    titulo: "Terminar el catálogo y qué cambia después",
    resumen: "Qué hace «He terminado» y qué se ve una vez pulsado.",
    categoria: "referencia",
    rutas: EN_CATALOGO,
    palabrasClave: ["terminar", "terminado", "he terminado", "seguir respondiendo", "catalogo"],
    contenido: [
      "«He terminado» avisa de que ya ha respondido lo que quería. Puede pulsarlo aunque queden funciones sin responder: la pantalla dice cuántas, y que «puede terminar igualmente».",
      "Después, el botón pasa a llamarse «Seguir respondiendo» y aparece la marca «Ha marcado el cuestionario como terminado».",
      "Terminar no bloquea nada: puede seguir cambiando sus respuestas y comentarios. Para quitar la marca, pulse «Seguir respondiendo».",
      "En la lista de catálogos, el que ha terminado lleva la marca «Terminado».",
      "La administración general lo ve en los resultados: «Ha terminado» en vez de «En curso».",
      "Al ver como otra persona, el botón está desactivado.",
      "Al actuar como otra persona, «He terminado» y «Seguir respondiendo» abren «Confirme la acción». Pulse «Confirmar y hacer el cambio» para continuar o «Cancelar» para dejar la marca como estaba.",
    ],
    revisado: {
      "src/web/catalogo.tsx": "9b1dd515b664",
      "src/web/catalogo-resultados.tsx": "1158296bf43b",
    },
  },
  {
    id: "resultados-catalogo",
    titulo: "Resultados del catálogo",
    resumen: "Qué ha respondido cada persona y cómo descargarlo.",
    categoria: "referencia",
    rutas: ["/catalogo/:clave/resultados"],
    roles: ADMINISTRACION,
    palabrasClave: ["resultados", "catalogo", "excel", "exportar", "discrepancias", "progreso"],
    contenido: [
      "Solo la administración general los ve. Se abren con «Ver los resultados», en el catálogo de una aplicación.",
      "Arriba se cuenta cuántas personas han participado y cuántas han terminado. Solo cuenta a quien ha participado, que es quien ha respondido algo o ha pulsado «He terminado»: no aparece quien no ha empezado.",
      "«Progreso por persona» dice, de cada una, cuántas funciones ha respondido y si «Ha terminado» o está «En curso».",
      "«Resultados por función» cuenta, función por función, «Se queda», «Se depreca», «No lo sé» y «Sin respuesta», con los comentarios de cada persona.",
      "Elija un «Área», o marque «Solo con discrepancias» para ver las funciones donde unas personas dicen «se queda» y otras «se depreca». Llevan la marca «Discrepan».",
      "«Exportar a Excel» descarga los resultados en un libro de Excel. «Volver al cuestionario» vuelve al catálogo.",
    ],
    revisado: {
      "src/web/catalogo-resultados.tsx": "1158296bf43b",
      "src/web/catalogo.tsx": "9b1dd515b664",
      "src/web/catalogo-filtros.ts": "ab4dadda0992",
      "src/server/resultados-catalogo.ts": "030b9218d649",
      "src/server/rutas-catalogo.ts": "c0758cdd08fb",
    },
  },
];

export const NOVEDADES_DESARROLLO: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12-28",
    titulo: "Ayuda dentro de la aplicación",
    resumen:
      "Pulse la interrogación de la cabecera para ver la ayuda de la pantalla abierta, o entre en «Ayuda» en el menú para verla toda.",
  },
  {
    fecha: "2026-12-28",
    titulo: "Editar una propuesta",
    resumen:
      "Quien propuso una tarea puede cambiar su título, su descripción y su pantalla mientras esté en «Propuestas». Lo que había antes queda en el historial.",
  },
  {
    fecha: "2026-12-28",
    titulo: "Mover una tarjeta con el dedo",
    resumen:
      "En el móvil, mantenga el dedo quieto sobre una tarjeta para levantarla y suéltela en una columna.",
  },
  {
    fecha: "2026-12-28",
    titulo: "La administración mueve una tarea a cualquier columna",
    resumen:
      "El cuadro avisa de lo que falta del paso normal antes de confirmar, y el historial lo cuenta.",
  },
  {
    fecha: "2026-12-28",
    titulo: "La prueba, de quien propuso la tarea",
    resumen:
      "Solo quien propuso una tarea, o la administración general, envía su ficha de prueba. En las tareas de las que no consta quién las propuso, solo la administración.",
  },
];

const CANAL = "Mejoras y propuestas";
const TEXTO_ENLACE = "Abrir el tablero de mejoras y propuestas";

/**
 * Para avisar de un fallo o proponer una mejora, el tablero de esta misma aplicación si está en la configuración
 * (la persona la ve entre las suyas) y, si no, la portada del tablero. Sin acceso al tablero no hay a dónde llevarla.
 */
export function soporteDesarrollo(
  me: Me,
  clave: string,
  base: string = import.meta.env.BASE_URL,
): SoporteAyuda {
  if (capacidades(me).papel === "ninguno") {
    return {
      canal: CANAL,
      indicaciones:
        "Para avisar de un fallo o proponer una mejora hace falta tener acceso al tablero. Pídalo a quien gestione sus permisos.",
    };
  }
  const propia = me.aplicaciones.some((a) => a.clave === clave);
  return {
    canal: CANAL,
    indicaciones: propia
      ? "Para avisar de un fallo o proponer una mejora, propóngala en el tablero de esta aplicación. Diga en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, propóngala en el tablero y elija la aplicación a la que se refiere. Diga en qué pantalla estaba y qué esperaba ver.",
    enlacePropuestas: {
      destino: propia ? `${base}tareas/${clave}` : base,
      texto: TEXTO_ENLACE,
    },
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Tareas de desarrollo"],
  ["/tareas/:clave", "Tareas de desarrollo"],
  ["/catalogo", "Catálogo de funciones"],
  ["/catalogo/:clave", "Catálogo de funciones"],
  ["/catalogo/:clave/resultados", "Resultados del catálogo"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaDesarrollo(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Desarrollo";
}
