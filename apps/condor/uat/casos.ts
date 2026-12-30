export type CasoUat = {
  id: string;
  titulo: string;
  criterio: string;
};

export const CASOS: readonly CasoUat[] = [
  {
    id: "EU01",
    titulo: "Entrada con pase válido de Técnico de Condor",
    criterio: "Entra con rol tecnico, ve Inicio, su nombre en la cabecera y el menú lateral.",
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
    criterio: "Muestra aviso de falta de acceso a Condor y enlace a la Lanzadera.",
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
    titulo: "Entrada de Administrador general y Calidad",
    criterio: "admin_general entra como Administrador y EsUsuarioCalidad entra como Calidad.",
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
    criterio: "Abre el panel, marca Condor como actual y permite navegar a otra aplicación.",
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
    criterio: "Muestra la marca de Condor y el enlace Volver a la Lanzadera sin alertas de error.",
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
    titulo: "Menú lateral y tarjetas por perfil (Administrador, Calidad y Técnico)",
    criterio:
      "Muestra Inicio y el enlace Solicitudes, secciones Próximamente según el perfil (Administración solo para Admin, Peticiones a subcontratistas para Admin y Calidad), Ayuda y módulos comunes.",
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
    criterio: "Navegan a /desarrollo/catalogo/condor y /desarrollo/tareas/condor.",
  },
  {
    id: "CA01",
    titulo: "Captura de ayuda de la pantalla Inicio",
    criterio: "Genera la captura inicio.webp para el catálogo de ayuda.",
  },
  {
    id: "SO01",
    titulo: "Buscador de solicitudes con filtros, lista y vista previa",
    criterio:
      "Calidad ve 4 solicitudes pendientes, la primera seleccionada y la vista previa con expediente, suministrador, adjuntos, NC y siguiente hito.",
  },
  {
    id: "SO02",
    titulo: "Filtros de tipo y selección de otra solicitud",
    criterio:
      "Al elegir Todas y filtrar PC_SUB aparece solo PCSUB-2026-0031 y su vista previa al seleccionarla.",
  },
  {
    id: "SO03",
    titulo: "Búsqueda sin resultados y limpiar filtros",
    criterio:
      "Una búsqueda inexistente conserva el filtro, muestra el estado vacío y Limpiar filtros restaura la lista.",
  },
  {
    id: "SO04",
    titulo: "El Técnico solo ve solicitudes de sus expedientes",
    criterio:
      "En Todas ve 4 solicitudes de sus expedientes y no ve las de expedientes ajenos; en pendientes solo PCSUB-2026-0031.",
  },
  {
    id: "SO05",
    titulo: "Exportación Excel de las solicitudes filtradas",
    criterio: "Pulse Exportar Excel descarga un libro xlsx con nombre solicitudes-condor.",
  },
  {
    id: "SO06",
    titulo: "Modo «Ver como» en solo lectura con franja de suplantación",
    criterio:
      "Viendo como otra persona muestra la franja de suplantación, la lista de solicitudes y no permite escrituras.",
  },
];
