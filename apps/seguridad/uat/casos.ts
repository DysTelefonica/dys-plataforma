export type CasoUat = {
  id: string;
  titulo: string;
  criterio: string;
};

export const CASOS: readonly CasoUat[] = [
  {
    id: "EU01",
    titulo: "Entrada con pase válido de miembro de Seguridad",
    criterio: "Entra con rol miembro, ve Inicio, su nombre en la cabecera y el menú lateral.",
  },
  {
    id: "EU02",
    titulo: "Entrada sin pase rechazada con 401",
    criterio:
      "Muestra aviso de sesión no iniciada, sin datos de usuario ni menú, y vuelve a la Lanzadera.",
  },
  {
    id: "EU03",
    titulo: "Entrada sin permisos rechazada con 403",
    criterio: "Muestra aviso de falta de acceso a Seguridad y enlace a la Lanzadera.",
  },
  {
    id: "EU04",
    titulo: "Entrada con EsUsuarioSinAcceso rechazada con 403",
    criterio: "EsUsuarioSinAcceso bloquea la entrada incluso con otros permisos.",
  },
  {
    id: "EU05",
    titulo: "Entrada con audiencia de otra aplicación rechazada con 401",
    criterio: "Un pase de otra aplicación se rechaza con 401.",
  },
  {
    id: "EU06",
    titulo: "Sesión caducada al volver a la pestaña",
    criterio:
      "Conserva la pantalla visible, muestra aviso de sesión caducada y vuelve a la Lanzadera.",
  },
  {
    id: "EU07",
    titulo: "Error de conexión con el servidor y recuperación",
    criterio: "Ante 502 muestra aviso de conexión y el botón Reintentar recupera la aplicación.",
  },
  {
    id: "EU08",
    titulo: "Entrada de administrador general",
    criterio: "admin_general entra como Administrador aunque no tenga permisos propios.",
  },
  {
    id: "EU09",
    titulo: "Recarga en una ruta interna de la SPA",
    criterio: "Recargar una subruta devuelve la aplicación sin 404.",
  },
  {
    id: "EU10",
    titulo: "Nombre largo sin desbordamiento horizontal",
    criterio: "Un nombre de 200 caracteres no genera desplazamiento horizontal en 1366 ni en 360.",
  },
  {
    id: "EU11",
    titulo: "Suplantación (ver y actuar) rechazada con 403 suplantacion",
    criterio: "En T5.1 ambos modos se rechazan con código suplantacion y mensaje específico.",
  },
  {
    id: "ED01",
    titulo: "Petición HTTP/1.1 en forma absoluta sin pase",
    criterio: "Responde 401 sin pasar por la aplicación.",
  },
  {
    id: "MA01",
    titulo: "Selector de aplicaciones en la cabecera",
    criterio: "Abre el panel, marca Seguridad como actual y permite navegar a otra aplicación.",
  },
  {
    id: "MA02",
    titulo: "Manejo por teclado del selector de aplicaciones",
    criterio: "Enter abre, Tab navega, Escape cierra devolviendo foco y clic fuera cierra.",
  },
  {
    id: "MA03",
    titulo: "Selector de aplicaciones adaptable en escritorio y móvil",
    criterio: "El panel cabe dentro del viewport en 1366 y 390 sin desbordamiento horizontal.",
  },
  {
    id: "MA04",
    titulo: "Respaldo si /api/marco falla o no responde",
    criterio:
      "Muestra la marca de Seguridad y el enlace Volver a la Lanzadera sin alertas de error.",
  },
  {
    id: "MA05",
    titulo: "Distintivo de despliegue (APP_DESPLIEGUE) en cabecera y selector",
    criterio: "Muestra la fecha/hora de despliegue leída de /api/healthz.",
  },
  {
    id: "MA06",
    titulo: "Selector de modo oscuro compartido",
    criterio: "Cambia el tema a oscuro y persiste tras recargar la página.",
  },
  {
    id: "MU01",
    titulo: "Menú lateral y tarjetas activas de las cuatro secciones de Consulta",
    criterio:
      "Muestra Inicio, las cuatro secciones de Consulta como enlaces activos sin «Próximamente», Ayuda y módulos comunes.",
  },
  {
    id: "MU02",
    titulo: "Panel de ayuda contextual y atajo «?»",
    criterio:
      "Abre desde el botón y desde la tecla «?», y permite desactivar y reactivar el atajo.",
  },
  {
    id: "MU03",
    titulo: "Centro de Ayuda en /ayuda con búsqueda",
    criterio: "Navega a /ayuda, filtra artículos por palabra clave y muestra el enlace de soporte.",
  },
  {
    id: "MU04",
    titulo: "Diseño adaptable en 360, 390 y 1366 sin desbordamiento horizontal",
    criterio: "Las pantallas principales caben sin scroll horizontal en los tres anchos.",
  },
  {
    id: "MU05",
    titulo: "Enlaces a Catálogo de funciones y Mejoras y propuestas",
    criterio: "Navegan a /desarrollo/catalogo/seguridad y /desarrollo/tareas/seguridad.",
  },
  {
    id: "BU01",
    titulo: "Buscador unificado exige filtro inicial y filtra por texto y jurídicas",
    criterio:
      "Buscador unificado exige al menos un filtro o tipo sin escanear las 21 tablas, y filtra por texto y jurídicas (TdE/TME/TSOL/TIS).",
  },
  {
    id: "BU02",
    titulo: "Búsqueda avanzada por tipo con filtros específicos y desplegables DISTINCT",
    criterio:
      "Búsqueda avanzada por tipo despliega filtros específicos y desplegables DISTINCT (incluidos Correspondencia y Normativas).",
  },
  {
    id: "BU03",
    titulo: "Vista rápida en panel lateral (Opción C) con notas, campos, adjuntos y relaciones",
    criterio:
      "Vista rápida en panel lateral (Opción C) muestra notas, campos específicos, adjuntos y relaciones al seleccionar una fila, y permite ocultar/reabrir el panel.",
  },
  {
    id: "BU04",
    titulo: "Catálogo de los 21 tipos certificados (SEG-011), filtro y exportación a Excel",
    criterio:
      "Catálogo de tipos (SEG-011) muestra los 21 tipos certificados (sin ID 14), filtra por nombre y exporta a Excel.",
  },
  {
    id: "BU05",
    titulo: "Exportación a Excel desde el buscador con resultados filtrados",
    criterio:
      "Exportación a Excel desde el buscador descarga un libro .xlsx válido con los resultados filtrados.",
  },
  {
    id: "BU06",
    titulo: "Buscador en modo oscuro y en pantalla móvil (390 px)",
    criterio: "Buscador en modo oscuro y en pantalla móvil (390 px) sin desbordamiento horizontal.",
  },
  {
    id: "FI01",
    titulo:
      "Ficha tipada desde vista rápida en Opción A (anexos a la izquierda, datos a la derecha)",
    criterio:
      "Ficha tipada desde vista rápida del buscador en Opción A con panel de anexos/contexto a la izquierda y campos tipados a la derecha.",
  },
  {
    id: "FI02",
    titulo:
      "Descarga de adjunto con distintivo «Cifrado» y respuesta controlada si falta el fichero",
    criterio:
      "Descarga de adjunto con distintivo «Cifrado» y respuesta controlada cuando falta el fichero en almacén.",
  },
  {
    id: "FI03",
    titulo: "Navegación bidireccional entre registros relacionados desde la ficha",
    criterio:
      "Navegación bidireccional entre registros relacionados desde el panel lateral de la ficha.",
  },
  {
    id: "FI04",
    titulo: "Descarga de documentación de ayuda contextual del tipo desde la ficha",
    criterio: "Descarga de documentación de ayuda contextual del tipo desde la ficha.",
  },
  {
    id: "FI05",
    titulo: "Ficha tipada en modo oscuro y en pantalla móvil (390 px)",
    criterio:
      "Ficha tipada en modo oscuro y en pantalla móvil (390 px) sin desbordamiento horizontal.",
  },
  {
    id: "RL01",
    titulo: "Registros con relaciones en vista dividida con filtros y detalle lateral",
    criterio:
      "Registros con relaciones (Opción A split view) lista registros vinculados, filtra por tipo y texto, y abre detalle lateral con enlaces a ficha y adjuntos.",
  },
  {
    id: "RL02",
    titulo: "Exportación a Excel de 9 columnas desde Registros con relaciones y su detalle",
    criterio:
      "Exportación a Excel de 9 columnas (IDRegistro..TIS) desde Registros con relaciones y desde los relacionados de un registro.",
  },
  {
    id: "RL03",
    titulo: "Anexos inalcanzables se ejecuta solo bajo demanda con KPIs y enlace a ficha",
    criterio:
      "Anexos inalcanzables no se ejecuta al cargar; tras pulsar «Comprobar anexos ahora» muestra KPIs (4 revisados, 3 accesibles, 1 inalcanzable) y enlace directo a la ficha.",
  },
  {
    id: "RL04",
    titulo: "Exportación a Excel de anexos inalcanzables sin exponer rutas del servidor",
    criterio:
      "Exportación a Excel de anexos inalcanzables genera un libro .xlsx válido sin exponer rutas del servidor.",
  },
  {
    id: "RL05",
    titulo: "Registros con relaciones y Anexos inalcanzables en modo oscuro y móvil (390 px)",
    criterio:
      "Registros con relaciones y Anexos inalcanzables en modo oscuro y móvil (390 px) sin desbordamiento horizontal.",
  },
  {
    id: "CA01",
    titulo: "Captura de ayuda de la pantalla Inicio",
    criterio: "Genera la captura inicio.webp para el catálogo de ayuda.",
  },
  {
    id: "CA02",
    titulo: "Captura de ayuda de la pantalla Buscador unificado",
    criterio: "Genera la captura buscador.webp para el catálogo de ayuda.",
  },
  {
    id: "CA03",
    titulo: "Captura de ayuda de la pantalla Ficha de registro",
    criterio: "Genera la captura ficha.webp para el catálogo de ayuda.",
  },
  {
    id: "CA04",
    titulo: "Captura de ayuda de la pantalla Registros con relaciones",
    criterio: "Genera la captura relaciones.webp para el catálogo de ayuda.",
  },
  {
    id: "CA05",
    titulo: "Captura de ayuda de la pantalla Anexos inalcanzables",
    criterio: "Genera la captura anexos-inalcanzables.webp para el catálogo de ayuda.",
  },
];
