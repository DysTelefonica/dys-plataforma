import { CLAVE_APLICACION, REPOSITORIO } from "../shared/tablero.js";
import type { Arg, Orden } from "./tipos.js";

/*
 * Cada orden se define UNA vez, aquí. El análisis de argumentos (analizar.ts), la ayuda y la guía (guia.ts) y la
 * prueba de cobertura de la API leen estos datos y nada más: si una orden cambia, cambia aquí y solo aquí.
 */

const tarea: Arg = {
  nombre: "tarea",
  tipo: "tarea",
  obligatorio: true,
  ayuda: "La tarea: DES-0012, des-12 o 12.",
  ejemplo: "DES-0012",
};
const aplicacion = (obligatorio = false): Arg => ({
  nombre: "aplicacion",
  tipo: "texto",
  obligatorio,
  ayuda: "Clave de la aplicación (mírala con `desarrollo aplicaciones`).",
  ejemplo: "alfa",
  alias: ["app"],
  formato: {
    patron: CLAVE_APLICACION,
    mensaje:
      "no es una clave de aplicación: son minúsculas, cifras y guiones, sin espacios (alfa, beta). Mírala con `desarrollo aplicaciones`.",
  },
});
const motivo: Arg = {
  nombre: "motivo",
  tipo: "texto",
  obligatorio: true,
  ayuda: "Por qué se hace. Queda escrito en el historial.",
  ejemplo: "Cambia la entrega",
  alias: ["razon"],
};
const repositorio: Arg = {
  nombre: "repositorio",
  tipo: "texto",
  ayuda: "propietario/repo. Sin él se usa el de la aplicación de la tarea.",
  ejemplo: "org-ejemplo/repo-alfa",
  alias: ["repo"],
  formato: {
    patron: REPOSITORIO,
    mensaje: "no tiene la forma propietario/repo (por ejemplo org-ejemplo/repo-alfa).",
  },
};
const desde: Arg = {
  nombre: "desde",
  tipo: "fecha",
  ayuda: "Primer día del periodo (2026-12-01). Por defecto, hace 30 días.",
  ejemplo: "2026-12-01",
};
const hasta: Arg = {
  nombre: "hasta",
  tipo: "fecha",
  ayuda: "Último día del periodo. Por defecto, hoy.",
  ejemplo: "2026-12-31",
};
const aplicaciones: Arg = {
  nombre: "aplicacion",
  tipo: "texto",
  repetible: true,
  ayuda: "Claves de aplicación, separadas por comas. Por defecto, todas.",
  ejemplo: "alfa,beta",
  alias: ["aplicaciones"],
};
const pantallazo: Arg = {
  nombre: "pantallazo",
  tipo: "ruta",
  repetible: true,
  ayuda: "Fichero PNG o JPEG (5 MB como mucho). Repite la opción para varios (hasta 10).",
  ejemplo: "C:\\capturas\\pantalla1.png",
  alias: ["imagen"],
};

export const ORDENES: Orden[] = [
  {
    nombre: "aplicaciones",
    grupo: "consultar",
    resumen: "Lista las aplicaciones y lo que puede hacer tu cliente.",
    cuando: "Para saber qué claves de aplicación existen. Es lo primero que se mira.",
    alcance: null,
    escribe: false,
    posicionales: [],
    opciones: [],
    ejemplos: [{ orden: "desarrollo aplicaciones" }],
    errores: [
      {
        cuando: "Dice que no hay conexión o credenciales.",
        solucion: "Ejecuta `desarrollo comprobar`: te dice qué falta, paso a paso.",
      },
    ],
    sinonimos: ["apps", "aplicacion", "app", "proyectos"],
    rutas: ["GET /api/yo-maquina"],
  },
  {
    nombre: "resumen",
    grupo: "consultar",
    resumen: "Cuenta cuántas tareas hay en cada columna.",
    cuando: "Para tener una idea general antes de pedir la lista.",
    alcance: "leer",
    escribe: false,
    posicionales: [],
    opciones: [aplicacion()],
    ejemplos: [{ orden: "desarrollo resumen" }],
    errores: [
      { cuando: "403 No tienes permiso.", solucion: "Tu cliente no tiene el alcance «leer»." },
    ],
    sinonimos: ["estado", "cuantas", "contar", "estadisticas"],
    rutas: [],
  },
  {
    nombre: "listar",
    grupo: "consultar",
    resumen: "Lista tareas, por aplicación, columna, solicitante o resolutor.",
    cuando: "Para ver qué tareas hay. Se puede filtrar con varias opciones a la vez.",
    alcance: "leer",
    escribe: false,
    posicionales: [],
    opciones: [
      aplicacion(),
      {
        nombre: "columna",
        tipo: "columna",
        repetible: true,
        ayuda:
          "Columna por clave o etiqueta: backlog, planificada, desarrollo, prueba, rechazada, aprobada, descartada. Varias separadas por comas.",
        ejemplo: "desarrollo,prueba",
        alias: ["estado", "columnas", "status"],
      },
      {
        nombre: "solicitante",
        tipo: "texto",
        ayuda: "Nombre exacto de quien pide (sin distinguir mayúsculas).",
        ejemplo: "Persona Prueba01",
      },
      {
        nombre: "resolutor",
        tipo: "texto",
        ayuda: "Nombre exacto de quien lo resuelve (sin distinguir mayúsculas).",
        ejemplo: "Persona Prueba02",
      },
      {
        nombre: "sin-pr",
        tipo: "bandera",
        ayuda: "Solo las tareas en desarrollo que aún no tienen ninguna PR.",
        alias: ["sinpr"],
      },
      {
        nombre: "limite",
        tipo: "entero",
        ayuda: "Cuántas tareas enseñar como mucho (por defecto 40). Con --json salen todas.",
        ejemplo: "100",
      },
    ],
    ejemplos: [
      { orden: "desarrollo listar --columna desarrollo,prueba" },
      { orden: "desarrollo listar --aplicacion alfa --sin-pr" },
    ],
    errores: [
      {
        cuando: "La columna no existe.",
        solucion: "Te propone la más parecida. Las válidas están en `desarrollo guia columnas`.",
      },
    ],
    sinonimos: ["lista", "ls", "tareas", "todas", "mostrar", "filtrar"],
    rutas: [],
  },
  {
    nombre: "ver",
    grupo: "consultar",
    resumen: "Enseña una tarea entera: rondas, comentarios e historial.",
    cuando:
      "Para conocer el estado exacto de una tarea. Con --descargar baja sus pantallazos (los retirados se saltan y se dice cuántos).",
    alcance: "leer",
    escribe: false,
    posicionales: [tarea],
    opciones: [
      {
        nombre: "descargar",
        tipo: "ruta",
        ayuda:
          "Carpeta donde guardar los pantallazos de la tarea (se crea si no existe). Los retirados no se bajan: se dice cuántos se omitieron.",
        ejemplo: "pantallazos",
      },
      { nombre: "todo", tipo: "bandera", ayuda: "Todo el historial, no solo lo último." },
    ],
    ejemplos: [{ orden: "desarrollo ver DES-0001" }],
    errores: [
      {
        cuando: "404 La tarea no existe.",
        solucion:
          "Busca el número con `desarrollo listar`. Tampoco existe si es de otra aplicación.",
      },
    ],
    sinonimos: ["detalle", "mostrar", "abrir", "get", "leer", "info"],
    rutas: ["GET /api/tareas/:id/pantallazos/:pid"],
  },
  {
    nombre: "traza",
    grupo: "consultar",
    resumen: "Cuenta la historia completa de una tarea: propuesta, rondas, issues, PR y versiones.",
    cuando: "Para saber qué código cubre una tarea y cómo terminó cada ronda.",
    alcance: "leer",
    escribe: false,
    posicionales: [tarea],
    opciones: [],
    ejemplos: [{ orden: "desarrollo traza DES-0007" }],
    errores: [{ cuando: "404 La tarea no existe.", solucion: "Mira `desarrollo listar`." }],
    sinonimos: ["historia", "historial", "trazabilidad", "log"],
    rutas: [],
  },
  {
    nombre: "buscar",
    grupo: "consultar",
    resumen: "Busca qué tareas cubre una issue o una PR.",
    cuando: "Cuando tienes el número de una issue o PR y quieres saber de qué tarea es.",
    alcance: "leer",
    escribe: false,
    posicionales: [
      {
        nombre: "referencia",
        tipo: "texto",
        ayuda:
          "Atajo `propietario/repo#número` (issue; con --pr, una PR), o solo el número (`20` o `#20`) con --aplicacion.",
        ejemplo: "org-ejemplo/repo-alfa#20",
      },
    ],
    opciones: [
      { nombre: "issue", tipo: "entero", ayuda: "Número de la issue.", ejemplo: "20" },
      { nombre: "pr", tipo: "entero", ayuda: "Número de la PR.", ejemplo: "21" },
      {
        ...repositorio,
        ayuda:
          "propietario/repo de la issue o PR. Sin él ni el atajo, el de la aplicación elegida o el único que usen todas.",
      },
      {
        ...aplicacion(),
        ayuda:
          "Aplicación cuyo repositorio se usa para un número suelto (mírala con `desarrollo aplicaciones`).",
      },
    ],
    ejemplos: [
      { orden: "desarrollo buscar --issue 20 --repositorio org-ejemplo/repo-alfa" },
      { orden: "desarrollo buscar org-ejemplo/repo-alfa#21 --pr 21" },
      { orden: "desarrollo buscar 20 --aplicacion alfa" },
    ],
    errores: [
      {
        cuando: "Falta el repositorio.",
        solucion:
          "Pon --aplicacion <clave> (un número suelto usa el repositorio de esa aplicación) o mira `desarrollo ver <tarea>`: cada issue y PR sale con su repositorio.",
      },
    ],
    sinonimos: ["encontrar", "buscar-issue", "issue", "pr", "cubre"],
    rutas: ["GET /api/vinculos"],
  },
  {
    nombre: "crear",
    grupo: "escribir",
    resumen: "Crea una tarea nueva en «Propuestas», con pantallazos si los hay.",
    cuando: "Cuando alguien pide un cambio. Hace falta decir quién lo pide.",
    alcance: "administrar",
    escribe: true,
    posicionales: [],
    opciones: [
      { ...aplicacion(true) },
      {
        nombre: "titulo",
        tipo: "texto",
        obligatorio: true,
        ayuda: "Título corto (hasta 200 caracteres).",
        ejemplo: "Filtro por estado en la bandeja",
        alias: ["nombre"],
      },
      {
        nombre: "descripcion",
        tipo: "texto",
        obligatorio: true,
        ayuda: "Qué se quiere cambiar y por qué (hasta 5000 caracteres).",
        ejemplo: "Quiero poder filtrar la bandeja por estado.",
        alias: ["detalle"],
      },
      {
        nombre: "solicitante",
        tipo: "texto",
        obligatorio: true,
        repetible: true,
        ayuda:
          "Quién pide el cambio (de 1 a 10 nombres). Separados por comas o repitiendo la opción.",
        ejemplo: "Persona Prueba01",
        alias: ["solicitantes"],
      },
      {
        nombre: "pantalla",
        tipo: "texto",
        ayuda: "Nombre de la pantalla afectada, si la hay.",
        ejemplo: "Bandeja",
      },
      pantallazo,
    ],
    ejemplos: [
      {
        orden:
          'desarrollo crear --aplicacion alfa --titulo "Filtro por estado" --descripcion "Quiero filtrar la bandeja por estado." --solicitante "Persona Prueba01"',
      },
    ],
    errores: [
      { cuando: "403 No tienes permiso.", solucion: "Crear exige el alcance «administrar»." },
      {
        cuando: "Falla la subida de un pantallazo.",
        solucion:
          "La tarea y los pantallazos ya subidos se conservan. Repite solo el que falta con `desarrollo adjuntar`.",
      },
    ],
    sinonimos: [
      "nueva",
      "nuevo",
      "alta",
      "añadir",
      "anadir",
      "add",
      "proponer",
      "crea",
      "abrir-tarea",
    ],
    rutas: ["POST /api/tareas", "POST /api/tareas/:id/pantallazos"],
  },
  {
    nombre: "comentar",
    grupo: "escribir",
    resumen: "Añade un comentario a una tarea.",
    cuando: "Para dejar escrito un avance o una duda, en cualquier columna.",
    alcance: "actualizar",
    escribe: true,
    posicionales: [tarea],
    opciones: [
      {
        nombre: "texto",
        tipo: "texto",
        obligatorio: true,
        ayuda: "El comentario (hasta 5000 caracteres).",
        ejemplo: "Terminada la parte del filtro; falta probarla.",
        alias: ["comentario", "mensaje"],
      },
    ],
    ejemplos: [
      {
        orden:
          'desarrollo comentar DES-0001 --texto "Terminada la parte del filtro; falta probarla."',
      },
    ],
    errores: [{ cuando: "404 La tarea no existe.", solucion: "Mira `desarrollo listar`." }],
    sinonimos: ["comentario", "nota", "escribir", "responder"],
    rutas: ["POST /api/tareas/:id/comentarios"],
  },
  {
    nombre: "adjuntar",
    grupo: "escribir",
    resumen: "Sube pantallazos a una tarea que ya existe.",
    cuando: "Para añadir imágenes después de crear la tarea, o para repetir una subida que falló.",
    alcance: "actualizar",
    escribe: true,
    posicionales: [tarea],
    opciones: [{ ...pantallazo, obligatorio: true }],
    ejemplos: [{ orden: "desarrollo adjuntar DES-0001 --pantallazo pantalla1.png" }],
    errores: [
      {
        cuando: "409 Ya tiene 10 pantallazos.",
        solucion: "Hasta 10 en la propuesta y 10 más en cada ronda de prueba.",
      },
      { cuando: "415 Solo PNG o JPEG.", solucion: "Guarda la imagen como PNG o JPEG." },
    ],
    sinonimos: ["subir", "imagen", "captura", "pantallazo", "foto", "adjunto"],
    rutas: ["POST /api/tareas/:id/pantallazos"],
  },
  {
    nombre: "planificar",
    grupo: "escribir",
    resumen: "Pasa una propuesta a «Planificadas» con una fecha prevista.",
    cuando: "Cuando se decide hacer una propuesta y se sabe para cuándo.",
    alcance: "administrar",
    escribe: true,
    posicionales: [tarea],
    opciones: [
      {
        nombre: "fecha",
        tipo: "fecha",
        obligatorio: true,
        ayuda: "Fecha prevista: 2027-01-15 (también se admite 15/01/2027).",
        ejemplo: "2027-01-15",
        alias: ["prevista", "fecha-prevista"],
      },
      motivo,
    ],
    ejemplos: [
      {
        orden:
          'desarrollo planificar DES-0002 --fecha 2027-01-15 --motivo "Entra en la siguiente entrega"',
      },
    ],
    errores: [
      {
        cuando: "409 No se puede pasar de X a Planificadas.",
        solucion: "Solo se planifica desde «Propuestas». Mira la columna con `desarrollo ver`.",
      },
    ],
    sinonimos: ["planificada", "agendar", "programar", "fecha"],
    rutas: ["POST /api/tareas/:id/planificar"],
  },
  {
    nombre: "fechas",
    grupo: "escribir",
    resumen: "Cambia la fecha prevista o la de realización de una tarea.",
    cuando: "Cuando una fecha cambia. Siempre hay que decir por qué.",
    alcance: "administrar",
    escribe: true,
    posicionales: [tarea],
    opciones: [
      {
        nombre: "prevista",
        tipo: "texto",
        ayuda: "Nueva fecha prevista, o `ninguna` para borrarla.",
        ejemplo: "2027-02-01",
      },
      {
        nombre: "realizacion",
        tipo: "texto",
        ayuda: "Nueva fecha de realización, o `ninguna` para borrarla.",
        ejemplo: "2027-01-20",
        alias: ["realización"],
      },
      motivo,
    ],
    ejemplos: [
      {
        orden: 'desarrollo fechas DES-0005 --prevista 2027-02-01 --motivo "Se retrasa la entrega"',
      },
    ],
    errores: [
      {
        cuando: "Falta --prevista o --realizacion.",
        solucion: "Pon al menos una de las dos fechas.",
      },
    ],
    sinonimos: ["fecha", "retrasar", "aplazar", "cambiar-fecha"],
    rutas: ["PUT /api/tareas/:id/fechas"],
  },
  {
    nombre: "descartar",
    grupo: "escribir",
    resumen: "Descarta una propuesta: no se hará.",
    cuando: "Cuando una propuesta se rechaza antes de planificarla. No se puede deshacer.",
    alcance: "administrar",
    escribe: true,
    posicionales: [tarea],
    opciones: [motivo],
    ejemplos: [{ orden: 'desarrollo descartar DES-0003 --motivo "Duplicada de otra tarea"' }],
    errores: [
      {
        cuando: "409 No se puede pasar de X a Descartadas.",
        solucion: "Solo se descarta desde «Propuestas».",
      },
    ],
    sinonimos: ["rechazar-propuesta", "cancelar", "anular", "cerrar", "no-hacer"],
    rutas: ["POST /api/tareas/:id/descartar"],
    noHace: ["No borra la tarea: queda en «Descartadas» con su motivo."],
  },
  {
    nombre: "vincular",
    grupo: "escribir",
    resumen: "Vincula issues y PR a la ronda en curso de una tarea.",
    cuando:
      "Para dejar rastro del código. La primera issue de una tarea planificada la pone «En desarrollo».",
    noHace: [
      "No añade ni quita nada en una ronda cerrada (con la ficha de prueba enviada). Si faltó una issue o PR de una ronda ya cerrada, solo una persona administradora general puede añadirla, desde la pantalla y con un motivo; las máquinas, con cualquier alcance, reciben 403.",
    ],
    alcance: "actualizar",
    escribe: true,
    posicionales: [tarea],
    opciones: [
      {
        nombre: "issue",
        tipo: "entero",
        repetible: true,
        ayuda: "Número de issue. Varias separadas por comas.",
        ejemplo: "31",
        alias: ["issues"],
      },
      {
        nombre: "pr",
        tipo: "entero",
        repetible: true,
        ayuda: "Número de PR. Varias separadas por comas.",
        ejemplo: "32",
        alias: ["prs"],
      },
      repositorio,
    ],
    ejemplos: [
      { orden: "desarrollo vincular DES-0012 --issue 31" },
      { orden: "desarrollo vincular DES-0012 --pr 32" },
    ],
    errores: [
      {
        cuando: "409 La ronda empieza con una issue.",
        solucion: "Vincula primero una issue, después las PR.",
      },
      {
        cuando: "422 Esa issue ya se usó en una ronda anterior.",
        solucion: "Tras un rechazo, la ronda nueva necesita una issue nueva.",
      },
    ],
    sinonimos: ["enlazar", "asociar", "linkar", "pr", "issue", "unir"],
    rutas: ["POST /api/tareas/:id/vinculos"],
  },
  {
    nombre: "desvincular",
    grupo: "escribir",
    resumen: "Quita una issue o PR de la ronda en curso, con motivo.",
    cuando: "Cuando se vinculó una por error. La ronda no puede quedarse sin issue.",
    alcance: "actualizar",
    escribe: true,
    posicionales: [tarea],
    opciones: [
      { nombre: "issue", tipo: "entero", ayuda: "Número de la issue a quitar.", ejemplo: "31" },
      { nombre: "pr", tipo: "entero", ayuda: "Número de la PR a quitar.", ejemplo: "32" },
      {
        ...repositorio,
        ayuda: "propietario/repo. Solo hace falta si el número está en dos repositorios.",
      },
      motivo,
    ],
    ejemplos: [
      {
        orden: 'desarrollo desvincular DES-0006 --pr 99 --motivo "Era de otra tarea"',
      },
    ],
    errores: [
      {
        cuando: "422 La ronda no se puede quedar sin issue.",
        solucion: "Vincula otra issue antes de quitar la última.",
      },
      {
        cuando: "409 La ronda está cerrada.",
        solucion: "Tras enviar la ficha de prueba ya no se quita nada.",
      },
    ],
    sinonimos: ["quitar", "desenlazar", "borrar-vinculo", "unlink"],
    rutas: ["POST /api/tareas/:id/vinculos/:vid/quitar"],
  },
  {
    nombre: "mover",
    grupo: "escribir",
    resumen: "Pasa una tarea de «En desarrollo» a «Para prueba».",
    cuando: "Cuando el código está terminado y desplegado. Necesita al menos una PR vinculada.",
    alcance: "actualizar",
    escribe: true,
    posicionales: [tarea],
    opciones: [
      {
        nombre: "a",
        tipo: "columna",
        ayuda: "Columna de destino. Solo existe «prueba» (el valor por defecto).",
        ejemplo: "prueba",
      },
    ],
    ejemplos: [{ orden: "desarrollo mover DES-0006 --a prueba" }],
    errores: [
      {
        cuando: "422 Hace falta al menos una PR vinculada.",
        solucion: "Vincúlala: `desarrollo vincular <tarea> --pr <número>`.",
      },
      {
        cuando: "422 No se pudo leer la versión desplegada.",
        solucion:
          "La aplicación no responde o no tiene configurada su dirección: avisa a quien opera el servidor.",
      },
    ],
    sinonimos: ["pasar", "prueba", "terminar", "acabar", "finalizar", "cerrar-tarea", "listo"],
    rutas: ["POST /api/tareas/:id/mover"],
    noHace: [
      "No aprueba ni rechaza: eso lo hace una persona al enviar la ficha de prueba.",
      "Solo pasa de «En desarrollo» a «Para prueba».",
    ],
  },
  {
    nombre: "personas",
    grupo: "escribir",
    resumen: "Lista los nombres en uso o cambia quién pide y quién resuelve una tarea.",
    cuando:
      "Sin tarea: los nombres ya usados, para escribirlos igual. Con tarea y opciones: cambia las listas.",
    alcance: "actualizar",
    escribe: true,
    posicionales: [{ ...tarea, obligatorio: false }],
    opciones: [
      aplicacion(),
      {
        nombre: "solicitantes",
        tipo: "texto",
        repetible: true,
        ayuda: "Quién pide el cambio (sustituye a la lista anterior). Exige «administrar».",
        ejemplo: "Persona Prueba01,Persona Prueba03",
        alias: ["solicitante"],
      },
      {
        nombre: "resolutores",
        tipo: "texto",
        repetible: true,
        ayuda: "Quién lo resuelve (sustituye a la anterior; vacío con `ninguno`).",
        ejemplo: "Persona Prueba02",
        alias: ["resolutor"],
      },
    ],
    ejemplos: [
      { orden: "desarrollo personas" },
      { orden: 'desarrollo personas DES-0004 --resolutores "Persona Prueba02"' },
    ],
    errores: [
      {
        cuando: "400 Petición no válida.",
        solucion:
          "Máximo 10 nombres de hasta 100 caracteres, sin repetir. Los solicitantes no pueden quedar vacíos.",
      },
    ],
    sinonimos: ["asignar", "resolutor", "solicitante", "responsable", "quien", "nombres"],
    rutas: ["PUT /api/tareas/:id/personas"],
  },
  {
    nombre: "informe",
    grupo: "informar",
    resumen: "Informe para la dirección: lo hecho, lo que se hace y lo que falta.",
    cuando: "Para preparar una reunión. Lo calcula el servidor: todos ven las mismas cifras.",
    alcance: "leer",
    escribe: false,
    posicionales: [],
    opciones: [
      desde,
      hasta,
      aplicaciones,
      {
        nombre: "nombres",
        tipo: "bandera",
        ayuda: "Incluye los nombres de solicitantes y resolutores (sin esto, ninguno).",
      },
    ],
    ejemplos: [{ orden: "desarrollo informe --desde 2026-12-01 --hasta 2026-12-15" }],
    errores: [
      {
        cuando: "400 Petición no válida: desde, hasta.",
        solucion: "`--desde` no puede ser posterior a `--hasta`; el periodo, como mucho 731 días.",
      },
    ],
    sinonimos: ["reporte", "informes", "direccion", "reunion", "report"],
    rutas: ["GET /api/informe"],
  },
  {
    nombre: "panel",
    grupo: "informar",
    resumen: "Genera un HTML con gráficos y filtros para una reunión.",
    cuando: "Para proyectar o imprimir el estado. Se abre sin conexión y sin servidor.",
    alcance: "leer",
    escribe: false,
    posicionales: [],
    opciones: [
      {
        nombre: "salida",
        tipo: "ruta",
        obligatorio: true,
        ayuda: "Fichero HTML que se escribe.",
        ejemplo: "reunion.html",
      },
      {
        nombre: "titulo",
        tipo: "texto",
        ayuda: "Título del panel.",
        ejemplo: "Reunión de seguimiento",
      },
      desde,
      hasta,
      aplicaciones,
      {
        nombre: "secciones",
        tipo: "texto",
        ayuda:
          "Secciones y orden: resumen, hecho, encurso, falta, retrasadas, evolucion, aplicaciones, personas.",
        ejemplo: "resumen,hecho,retrasadas",
      },
      {
        nombre: "config",
        tipo: "ruta",
        ayuda: "Fichero JSON con las mismas opciones, para repetir un panel en cada reunión.",
        ejemplo: "panel.json",
      },
      { nombre: "trazabilidad", tipo: "bandera", ayuda: "Incluye las issues y PR de cada tarea." },
      {
        nombre: "nombres",
        tipo: "bandera",
        ayuda: "Incluye nombres de solicitantes y resolutores.",
      },
    ],
    ejemplos: [{ orden: "desarrollo panel --salida reunion.html --titulo Seguimiento" }],
    errores: [
      {
        cuando: "No se puede escribir el fichero.",
        solucion:
          "Comprueba que la carpeta existe y que el fichero no está abierto en otro programa.",
      },
    ],
    sinonimos: ["cuadro", "dashboard", "html", "presentacion", "cuadro-de-mando"],
    rutas: [],
  },
  {
    nombre: "exportar",
    grupo: "informar",
    resumen: "Escribe todos los datos en JSON (informe y tareas con detalle).",
    cuando: "Para montar otra cosa con los datos, por ejemplo otro HTML.",
    alcance: "leer",
    escribe: false,
    posicionales: [],
    opciones: [
      aplicaciones,
      {
        nombre: "salida",
        tipo: "ruta",
        ayuda: "Fichero JSON donde guardarlo; sin él, se escribe en la salida.",
        ejemplo: "datos.json",
      },
    ],
    ejemplos: [{ orden: "desarrollo exportar --salida datos.json" }],
    errores: [{ cuando: "403 No tienes permiso.", solucion: "Necesita el alcance «leer»." }],
    sinonimos: ["descargar", "volcar", "datos", "backup", "dump"],
    rutas: [],
  },
  {
    nombre: "contexto",
    grupo: "ayuda",
    resumen: "Escribe un texto corto (guía y estado) para pegarlo en un chat.",
    cuando:
      "Si la IA no puede ejecutar órdenes: pegas esto en su chat y ella te dice qué ejecutar.",
    alcance: "leer",
    escribe: false,
    posicionales: [],
    opciones: [
      aplicacion(),
      {
        nombre: "max",
        tipo: "entero",
        ayuda: "Tamaño máximo en caracteres (por defecto 12000; mínimo 3000).",
        ejemplo: "8000",
      },
    ],
    ejemplos: [{ orden: "desarrollo contexto --max 8000" }],
    errores: [
      {
        cuando: "No hay conexión.",
        solucion: "Sale solo la guía corta, avisando de que falta el estado.",
      },
    ],
    sinonimos: ["chat", "pegar", "copiar", "prompt", "copilot"],
    rutas: [],
  },
  {
    nombre: "guia",
    grupo: "ayuda",
    resumen: "La guía de uso: recetas, órdenes, columnas y errores.",
    cuando: "Para aprender a usar el CLI. `--corta` cabe en una página para pegar en un chat.",
    alcance: null,
    escribe: false,
    posicionales: [
      {
        nombre: "tema",
        tipo: "texto",
        ayuda:
          "Un tema (recetas, columnas, errores, noexiste, entorno, seguridad, informe, panel) o el nombre de una orden.",
        ejemplo: "columnas",
      },
    ],
    opciones: [{ nombre: "corta", tipo: "bandera", ayuda: "Una página, lo esencial." }],
    ejemplos: [{ orden: "desarrollo guia --corta" }, { orden: "desarrollo guia columnas" }],
    errores: [
      { cuando: "El tema no existe.", solucion: "Te propone el más parecido y lista los temas." },
    ],
    sinonimos: ["manual", "documentacion", "docs", "tutorial", "como"],
    rutas: [],
  },
  {
    nombre: "ayuda",
    grupo: "ayuda",
    resumen: "Ayuda de una orden: qué acepta, ejemplos y errores.",
    cuando: "Antes de usar una orden que no conoces. Sin orden, lista todas.",
    alcance: null,
    escribe: false,
    posicionales: [{ nombre: "orden", tipo: "texto", ayuda: "La orden.", ejemplo: "vincular" }],
    opciones: [],
    ejemplos: [{ orden: "desarrollo ayuda vincular" }],
    errores: [{ cuando: "La orden no existe.", solucion: "Te propone la más parecida." }],
    sinonimos: ["help", "ayudame", "uso", "-h", "--help"],
    rutas: [],
  },
  {
    nombre: "comprobar",
    grupo: "ayuda",
    resumen: "Comprueba la configuración y la conexión, paso a paso.",
    cuando: "La primera vez, o cuando algo falla sin explicación.",
    alcance: null,
    escribe: false,
    posicionales: [],
    opciones: [],
    ejemplos: [{ orden: "desarrollo comprobar" }],
    errores: [
      {
        cuando: "Algún paso sale con FALLA.",
        solucion: "Cada FALLA dice qué variable o qué dato revisar. Corrige y repite.",
      },
    ],
    sinonimos: ["probar", "test", "diagnostico", "conexion", "estado-conexion", "doctor"],
    rutas: ["GET /api/healthz"],
  },
];

export const ORDEN_POR_NOMBRE = new Map(ORDENES.map((o) => [o.nombre, o]));

/** Opciones que aceptan todas las órdenes (la segunda, solo las que escriben). */
export const OPCIONES_GLOBALES: Arg[] = [
  {
    nombre: "json",
    tipo: "bandera",
    ayuda: "La salida es JSON limpio en la salida estándar; todo lo demás va al error estándar.",
  },
  {
    nombre: "ayuda",
    tipo: "bandera",
    ayuda: "Enseña la ayuda de la orden en vez de ejecutarla.",
    alias: ["h", "help"],
  },
];
export const OPCION_SIMULAR: Arg = {
  nombre: "simular",
  tipo: "bandera",
  ayuda: "No cambia nada: enseña qué haría. Úsala antes de escribir.",
  alias: ["simulacion", "dry-run", "dryrun"],
};

/** Rutas de escritura de la API que ninguna orden cubre, y por qué. La prueba de cobertura las lee. */
export const RUTAS_EXCLUIDAS: Record<string, string> = {
  "PUT /api/catalogos/:aplicacion/respuestas/:funcionId":
    "El catálogo de funciones solo lo responden personas.",
  "PUT /api/catalogos/:aplicacion/terminado":
    "El catálogo de funciones solo lo responden personas.",
  "POST /api/confirmaciones/:id/confirmar":
    "Confirmar una operación delicada es solo de la persona desde su sesión web: la API lo rechaza con 403 para cualquier máquina o token.",
  "POST /api/confirmaciones/:id/rechazar":
    "Rechazar una operación delicada es solo de la persona desde su sesión web: la API lo rechaza con 403 para cualquier máquina o token.",
  "POST /api/tareas/:id/ficha":
    "Aprobar y rechazar es solo de personas (regla del producto): la API lo rechaza con 403 para cualquier máquina.",
  "POST /api/tareas/:id/pantallazos/:pid/retirar":
    "Retirar un pantallazo es solo de personas (administración general, desde la pantalla y con motivo): la API lo rechaza con 403 para cualquier máquina.",
  "POST /api/tareas/:id/recolocar":
    "Mover una tarea a una columna cualquiera es solo de personas (administración general, desde la pantalla): la API lo rechaza con 403 para cualquier máquina.",
  "PUT /api/tareas/:id":
    "Editar el título, la descripción y la pantalla es solo de personas (quien propuso la tarea o la administración general, desde la pantalla): la API lo rechaza con 403 para cualquier máquina.",
  "PATCH /api/tareas/:id/vinculos/:vid":
    "Completar el commit y la fecha de unión de una PR se hace desde `dys sincronizar` o directamente contra la API.",
  "POST /api/token":
    "Lo usa el CLI por dentro, en cada orden, para pedir su token; no es una orden.",
};

/** Cosas que alguien puede intentar y que el CLI no hace, con la explicación. */
export const NO_EXISTE: Record<string, string> = {
  aprobar:
    "Aprobar y rechazar tareas solo lo hacen personas, al enviar la ficha de prueba en la pantalla. Una IA no puede, aunque tenga todos los alcances.",
  rechazar:
    "Aprobar y rechazar tareas solo lo hacen personas, al enviar la ficha de prueba en la pantalla. Una IA no puede, aunque tenga todos los alcances.",
  ficha:
    "La ficha de prueba (aprobar o rechazar) solo la envían personas, desde la pantalla. El CLI no la ofrece.",
  retirar:
    "Retirar un pantallazo subido por error solo lo hace una persona administradora general, desde la pantalla y con motivo. El CLI no lo ofrece.",
  recolocar:
    "Mover una tarea a una columna cualquiera solo lo hace una persona administradora general, desde la pantalla. El CLI no lo ofrece.",
  borrar:
    'No se borra nada. Una propuesta que no se hará se descarta: `desarrollo descartar <tarea> --motivo "..."`.',
  eliminar:
    'No se borra nada. Una propuesta que no se hará se descarta: `desarrollo descartar <tarea> --motivo "..."`.',
  editar:
    "Editar el título, la descripción o la pantalla de una tarea solo lo hace una persona, desde la pantalla: quien la propuso mientras está en «Propuestas», o la administración general. El CLI no lo ofrece. Lo que sí cambia: fechas (`fechas`), personas (`personas`), vínculos (`vincular`, `desvincular`) y comentarios (`comentar`).",
  actualizar:
    "No hay una orden «actualizar». Mira `desarrollo ayuda` para las órdenes que escriben: comentar, vincular, mover, fechas, personas.",
};
