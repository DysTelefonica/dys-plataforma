export type CasoUat = {
  id: string;
  titulo: string;
  criterio: string;
};

export const CASOS: readonly CasoUat[] = [
  {
    id: "EU01",
    titulo: "Entrada con pase válido de Técnico de AGEDYS",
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
    criterio: "Muestra aviso de falta de acceso a AGEDYS y enlace a la Lanzadera.",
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
    titulo: "Entrada con pases agedys-eco (2) y agedys-tec (3) y roles unificados",
    criterio:
      "Admite pases agedys-eco y agedys-tec y muestra Administrador, Calidad, Economía y Secretaría.",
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
    criterio: "Abre el panel, marca AGEDYS como actual y permite navegar a otra aplicación.",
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
      "Muestra la marca de AGEDYS y el enlace Volver a la Lanzadera sin alertas de error; el nombre se lee entero a 360, 390 y 1366.",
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
    id: "MA07",
    titulo: "Aviso de entorno de pruebas en todas las páginas",
    criterio:
      "Con el entorno marcado como de pruebas, Inicio y Ayuda dicen que los datos no son reales, también al bajar, a 390 y a 1366; sin la marca no aparece.",
  },
  {
    id: "IN01",
    titulo: "Inicio con una tarjeta por apartado",
    criterio:
      "Cada perfil ve una tarjeta «Próximamente» por cada apartado de su menú, sin desplazamiento horizontal.",
  },
  {
    id: "MU01",
    titulo: "Menú lateral ordenado por lo que se hace",
    criterio:
      "Muestra Inicio, los grupos Trabajo y Consulta y datos con sus apartados y el grupo Plataforma.",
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
    criterio: "Navegan a /desarrollo/catalogo/apgedys y /desarrollo/tareas/apgedys.",
  },
  {
    id: "PD01",
    titulo: "Todo lo que falta, a la vista en su apartado",
    criterio:
      "El Administrador recorre por el menú todas las páginas y encuentra cada acción en su sección, marcada «Próximamente». La que tiene pantalla pintada lleva a ella; la que no, no pide nada al servidor. Sin textos cortados a 360 y 1366.",
  },
  {
    id: "PD02",
    titulo: "Cada perfil ve lo suyo",
    criterio:
      "El visado de Calidad, el visado técnico, las provisiones y los datos de la solicitud de oferta aparecen solo a los perfiles que pueden usarlos.",
  },
  {
    id: "PD03",
    titulo: "Todas las pantallas pendientes se ven pintadas",
    criterio:
      "Cada pantalla pendiente enseña su título, un solo aviso «Próximamente», sus pestañas y sus listas vacías; no deja escribir, no pide datos al servidor y cabe en 1366 y en 390.",
  },
  {
    id: "PD04",
    titulo: "Cada acción pendiente lleva a su pantalla y la señala",
    criterio:
      "La pantalla nombra la acción y la señala. Por el menú y los botones se llega a las pantallas hijas; las pestañas y las ventanas se manejan con el teclado, y cerrar o volver lleva a la pantalla de la que se venía. El botón de ayuda abre la de esa pantalla.",
  },
  {
    id: "PD05",
    titulo: "Cada perfil solo ve pintado lo que puede usar",
    criterio:
      "Con Calidad, Economía y Técnico no se abren las pantallas de otros perfiles, y las demás no enseñan los botones que no pueden usar.",
  },
  {
    id: "CA01",
    titulo: "Captura de ayuda de la pantalla Inicio",
    criterio: "Genera la captura inicio.webp para el catálogo de ayuda.",
  },
];
