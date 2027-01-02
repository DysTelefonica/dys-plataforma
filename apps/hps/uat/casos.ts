export type CasoUat = {
  id: string;
  titulo: string;
  criterio: string;
};

export const CASOS: readonly CasoUat[] = [
  {
    id: "EU01",
    titulo: "Entrada con pase válido de Calidad (solo lectura)",
    criterio:
      "Entra con rol calidad, ve el aviso de solo lectura, Inicio, su nombre en la cabecera y el menú lateral.",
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
    criterio: "Muestra aviso de falta de acceso a HPS y enlace a la Lanzadera.",
  },
  {
    id: "EU04",
    titulo: "Entrada con EsUsuarioSinAcceso rechazada con 403",
    criterio: "EsUsuarioSinAcceso bloquea la entrada incluso con permiso Calidad.",
  },
  {
    id: "EU04b",
    titulo: "Entrada con perfil Técnico rechazada con 403",
    criterio: "El perfil EsUsuarioTecnico no tiene acceso a HPS (solo Administrador y Calidad).",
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
    criterio:
      "admin_general entra como Administrador aunque no tenga permisos propios y sin aviso de solo lectura.",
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
    criterio: "Abre el panel, marca HPS como actual y permite navegar a otra aplicación.",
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
    criterio: "Muestra la marca de HPS y el enlace Volver a la Lanzadera sin alertas de error.",
  },
  {
    id: "MA05",
    titulo: "Distintivo de despliegue (APP_DESPLIEGUE) en cabecera y selector",
    criterio: "Muestra la fecha/hora de despliegue leída de /api/healthz.",
  },
  {
    id: "MA07",
    titulo: "Aviso de entorno de pruebas en todas las páginas",
    criterio:
      "Con ENTORNO_PRUEBAS=1, Inicio, Consultas y Ayuda dicen que los datos no son reales, también al bajar, a 390 y a 1366; sin la variable no aparece.",
  },
  {
    id: "MA06",
    titulo: "Selector de modo oscuro compartido",
    criterio: "Cambia el tema a oscuro y persiste tras recargar la página.",
  },
  {
    id: "MU01",
    titulo: "Conmutador lateral HPS / Solicitudes y paneles de Inicio",
    criterio:
      "Alterna entre las secciones de HPS y Solicitudes en el menú, muestra los ámbitos del buscador y enlaces comunes.",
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
    criterio: "Navegan a /desarrollo/catalogo/hps y /desarrollo/tareas/hps.",
  },
  {
    id: "PD01",
    titulo: "Todo lo que falta se ve donde se buscaría",
    criterio:
      "Cada acción pendiente está en su menú, inicio, consulta o pantalla de sección y dice «Próximamente». La que tiene pantalla pintada lleva a ella; la que no, recibe el foco y al pulsarla no pide nada al servidor. Caben en 390.",
  },
  {
    id: "PD02",
    titulo: "Calidad no ve las altas, bajas ni cambios pendientes",
    criterio: "Con Calidad, cada pantalla enseña solo las acciones de consulta.",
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
    titulo: "Calidad solo ve pintado lo que puede consultar",
    criterio:
      "Con Calidad no se abren las pantallas de altas y cambios, y las demás no enseñan esos botones.",
  },
  {
    id: "CO01",
    titulo: "Rail de consultas especializadas, ejecución y tabla de resultados",
    criterio:
      "Navega a /consultas, muestra el selector de consultas, ejecuta consultas con parámetros y presenta filas, contador y distintivos.",
  },
  {
    id: "CO02",
    titulo: "Validación de parámetros, error de API y diseño adaptable en /consultas",
    criterio:
      "Avisa si faltan parámetros obligatorios, muestra error si la API falla y cabe sin scroll horizontal en 390 y 1366.",
  },
  {
    id: "CO03",
    titulo: "Población elegida y enlace de filtros en /consultas",
    criterio:
      "Por nombre y DNI envía la población elegida con un único selector y el enlace copiado restaura formulario y resultado.",
  },
  {
    id: "CO04",
    titulo: "Caducidades próximas y caducadas en /consultas",
    criterio:
      "Envía 9 meses por defecto y la situación elegida; el enlace de «Caducadas» restaura el formulario y la petición.",
  },
  {
    id: "CO05",
    titulo: "Personal activo por estado combinado con otro filtro en /consultas",
    criterio:
      "Envía solo los filtros elegidos, el enlace copiado restaura formulario y petición, y la tabla ancha no desplaza la página en 390 ni en 1366.",
  },
  {
    id: "CA01",
    titulo: "Captura de ayuda de la pantalla Inicio",
    criterio: "Genera la captura inicio.webp para el catálogo de ayuda.",
  },
  {
    id: "CA02",
    titulo: "Captura de ayuda de la pantalla Consultas",
    criterio: "Genera la captura consultas.webp para el catálogo de ayuda.",
  },
];
