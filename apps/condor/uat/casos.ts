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
    criterio:
      "Sin base de datos, ambos modos se rechazan con código suplantacion y mensaje específico.",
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
    id: "MA07",
    titulo: "Aviso de entorno de pruebas en todas las páginas",
    criterio:
      "Con el entorno marcado como de pruebas, Inicio, Solicitudes y Ayuda dicen que los datos no son reales, también al bajar, a 390 y a 1366; sin la marca no aparece.",
  },
  {
    id: "MU01",
    titulo: "Menú lateral y tarjetas por perfil (Administrador, Calidad y Técnico)",
    criterio:
      "Muestra Inicio, las secciones abiertas (Solicitudes o Mis solicitudes, Tareas pendientes y Peticiones de sub-suministradores) según el perfil, los dos registros y los expedientes de Administración (solo para Administrador), Ayuda y módulos comunes.",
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
    id: "CA02",
    titulo: "Captura de ayuda de la lista de solicitudes",
    criterio: "Genera la captura solicitudes.webp para el catálogo de ayuda.",
  },
  {
    id: "CA03",
    titulo: "Captura de ayuda de la ficha de una solicitud",
    criterio: "Genera la captura ficha.webp para el catálogo de ayuda.",
  },
  {
    id: "CA04",
    titulo: "Captura de ayuda de la lista de peticiones",
    criterio: "Genera la captura peticiones.webp para el catálogo de ayuda.",
  },
  {
    id: "CA05",
    titulo: "Captura de ayuda de la ficha de una petición",
    criterio: "Genera la captura peticion.webp para el catálogo de ayuda.",
  },
  {
    id: "CA06",
    titulo: "Captura de ayuda de la ficha de un expediente",
    criterio: "Genera la captura expediente.webp para el catálogo de ayuda.",
  },
  {
    id: "CA07",
    titulo: "Captura de ayuda del registro de cambios",
    criterio: "Genera la captura registros.webp para el catálogo de ayuda.",
  },
  {
    id: "CA09",
    titulo: "Captura de ayuda de la búsqueda de expedientes",
    criterio: "Genera la captura expedientes.webp para el catálogo de ayuda.",
  },
  {
    id: "SO01",
    titulo: "Columnas del listado y nombre de cada tipo",
    criterio:
      "Calidad ve las seis solicitudes, de la más reciente a la más antigua, con sus columnas, el nombre de cada tipo y «N/A» en lo que falta. El código de cada fila enlaza con su ficha.",
  },
  {
    id: "SO02",
    titulo: "Cada filtro por separado",
    criterio:
      "Texto, solo mis solicitudes, tipo, varios estados, suministrador, responsable técnico y responsable de calidad dejan solo las suyas, y la dirección lleva solo ese filtro.",
  },
  {
    id: "SO03",
    titulo: "Filtros combinados y quitar filtros",
    criterio:
      "Los filtros se suman. «Quitar filtros» deja la lista completa, los controles vacíos y la dirección sin parámetros.",
  },
  {
    id: "SO04",
    titulo: "Solo pendientes quita el estado",
    criterio:
      "Al marcar «Solo tareas pendientes» se quitan los estados y no se pueden elegir. Al desmarcarlo vuelven a estar disponibles.",
  },
  {
    id: "SO05",
    titulo: "Páginas y total",
    criterio:
      "Con 31 solicitudes hay dos páginas de 25 y 6, y al cambiar de página, con teclado o con ratón, el recuento recibe el foco. Al abrir una del final, su fila y su ficha quedan a la vista. Cambiar un filtro vuelve a la primera, y una página que no existe lleva a la última.",
  },
  {
    id: "SO06",
    titulo: "Atrás, recargar y compartir conservan los filtros",
    criterio:
      "Atrás y adelante recuperan filtros y resultados, recargar los mantiene y la misma dirección los abre en otra pestaña.",
  },
  {
    id: "SO07",
    titulo: "Entradas del menú y del inicio para Administrador y Calidad",
    criterio:
      "«Solicitudes» abre la lista completa y «Tareas pendientes» la abre con solo las pendientes. El menú marca una sola entrada.",
  },
  {
    id: "SO08",
    titulo: "Mis solicitudes y tareas pendientes del Técnico",
    criterio:
      "Solo ve las suyas, sin filtros avanzados, también si abre una dirección que los trae. Sus pendientes son las de desarrollo técnico.",
  },
  {
    id: "SO09",
    titulo: "Sin resultados",
    criterio: "Dice que no hay solicitudes con esos filtros, sin tabla ni páginas.",
  },
  {
    id: "SO10",
    titulo: "Fallo del servidor y sesión caducada en la lista",
    criterio:
      "Avisa del fallo y «Reintentar» recupera la lista. Con la sesión caducada ofrece volver a entrar.",
  },
  {
    id: "SO13",
    titulo: "Servidor sin base de datos",
    criterio: "Explica una sola vez que no hay base de datos y ofrece reintentar.",
  },
  {
    id: "SO11",
    titulo: "Manejo solo con teclado",
    criterio: "Intro busca sin perder el foco y Espacio marca dos estados seguidos.",
  },
  {
    id: "SO12",
    titulo: "Tema oscuro y anchos de 1366, 1000, 390 y 360",
    criterio:
      "La lista se lee en los dos temas y no hay desplazamiento horizontal. En estrecho cada fila es una ficha con el nombre de cada dato.",
  },
  {
    id: "FI01",
    titulo: "Abrir y cerrar una solicitud con el ratón",
    criterio:
      "Un clic en cualquier parte de la fila abre la ficha junto a la lista, con su número y los filtros en la dirección, y le da el foco. Los filtros se recogen y, al cerrarla, vuelven como estaban. Al cerrarla o ir atrás, el foco vuelve a la fila.",
  },
  {
    id: "FI02",
    titulo: "Abrir y cerrar una solicitud con el teclado",
    criterio: "Intro abre la ficha y el foco pasa a su título. Al cerrarla vuelve a la fila.",
  },
  {
    id: "FI03",
    titulo: "Enlace directo y pestaña nueva",
    criterio:
      "La fila se abre en otra pestaña. El Técnico abre con su enlace una solicitud que no es suya; al cerrarla, el foco va al recuento.",
  },
  {
    id: "FI04",
    titulo: "Campos del resumen",
    criterio:
      "Salen todos los campos del resumen, «N/A» en lo que falta, el número de una no conformidad que no se encuentra, «Desconocido» en un estado sin nombre y la petición vinculada. Lo guardado sale como texto.",
  },
  {
    id: "FI05",
    titulo: "Aviso de solicitud rechazada",
    criterio:
      "Dice que solo se puede consultar y, si quedó registro, la fecha, la persona y el motivo, con sus saltos de línea.",
  },
  {
    id: "FI06",
    titulo: "Rechazo de Calidad para cada perfil",
    criterio: "Cada perfil ve su recuadro, con cambios y sin ellos, y el motivo del rechazo.",
  },
  {
    id: "FI07",
    titulo: "Requisitos de cada estado",
    criterio:
      "Los nueve estados enseñan los suyos, con la palabra «Cumplido», «Pendiente» o «Manual», o explican que no hay.",
  },
  {
    id: "FI08",
    titulo: "Fallo de una parte de la ficha",
    criterio:
      "Si falla el resumen, los requisitos, el historial o los adjuntos, lo avisa una sola vez, el resto sigue y «Reintentar» lo recupera.",
  },
  {
    id: "FI09",
    titulo: "Solicitud que no existe, carga y sesión caducada",
    criterio:
      "Explica que no existe o que el número no vale, avisa mientras carga y, con la sesión caducada, lo dice una sola vez y conserva la lista.",
  },
  {
    id: "FI10",
    titulo: "Ficha sin base de datos",
    criterio: "Explica una sola vez en la ficha que no hay base de datos.",
  },
  {
    id: "FI11",
    titulo: "Ficha en los dos temas y de 1920 a 360",
    criterio:
      "Desde 1280 la ficha sale junto a la lista, que mide 350, y ocupa el resto, 600 o más; por debajo ocupa la página. No hay desplazamiento horizontal en ningún tema.",
  },
  {
    id: "FI12",
    titulo: "Filtros recogidos junto a la ficha",
    criterio:
      "Con una ficha abierta, los filtros quedan en el botón «Filtros», que dice cuántos hay puestos. Al abrirlos, la ficha no se mueve ni se tapa. Escape los cierra, devuelve el foco y no cambia los filtros, la dirección ni la lista.",
  },
  {
    id: "DE01",
    titulo: "Datos específicos de una propuesta de cambio",
    criterio:
      "Las seis pestañas enseñan todos los datos que da el servidor: los textos, la opción elegida, y «Sí» o «No» en cada casilla. No hay nada que parezca editable.",
  },
  {
    id: "DE02",
    titulo: "Datos específicos de una propuesta de cambio de sub-suministrador",
    criterio:
      "Lo mismo, con sus propios campos. En RAC salen las observaciones del RAC delegador y las importadas de Word, cada una con su nombre.",
  },
  {
    id: "DE03",
    titulo: "Datos específicos de una concesión o desviación",
    criterio:
      "Lo mismo, con sus propios campos. «Aplica» dice «Sí» solo cuando la firma tiene nombre.",
  },
  {
    id: "DE04",
    titulo: "Datos específicos de una concesión o desviación de sub-suministrador",
    criterio:
      "Lo mismo, con sus propios campos. «Aplica» sigue al nombre de la firma, cada RAC tiene sus observaciones y la respuesta sobre la Autoridad de Diseño es la del sub-suministrador.",
  },
  {
    id: "DE05",
    titulo: "Pestaña que se abre en cada estado",
    criterio: "En los nueve estados, los datos se abren en la pestaña que les corresponde.",
  },
  {
    id: "DE06",
    titulo: "Solicitud sin datos específicos guardados",
    criterio:
      "En los cuatro tipos avisa de que no hay nada guardado y de que «General» es una propuesta. Las demás pestañas no enseñan ningún dato.",
  },
  {
    id: "DE07",
    titulo: "Textos largos, vacíos y opciones desconocidas",
    criterio:
      "Los textos conservan sus líneas, no ensanchan la ficha y salen como texto. Lo vacío dice «N/A». Una opción desconocida no marca ninguna y enseña lo guardado.",
  },
  {
    id: "DE08",
    titulo: "Aviso de rechazo de Calidad en los datos",
    criterio:
      "En Modificación, el aviso sale encima de las pestañas; en Desarrollo Técnico, en el estado actual. Nunca salen los dos.",
  },
  {
    id: "DE09",
    titulo: "Fallo de los datos específicos y tipo desconocido",
    criterio:
      "Si fallan, lo avisa, el resto de la ficha sigue y «Reintentar» los recupera. Con un tipo desconocido, lo explica.",
  },
  {
    id: "DE10",
    titulo: "Pestañas con el teclado",
    criterio:
      "El tabulador llega a la pestaña elegida y a su contenido; las flechas, Inicio y Fin cambian de pestaña. Cada solicitud abre la suya. En estrecho, la parte empieza cerrada.",
  },
  {
    id: "DE11",
    titulo: "Datos específicos en los dos temas y de 1920 a 360",
    criterio:
      "Las seis pestañas se ven siempre, en varias líneas si hace falta, y no hay desplazamiento horizontal en ningún tema.",
  },
  {
    id: "FI13",
    titulo: "Línea de fases y panel de la solicitud",
    criterio:
      "Como en el Access: panel con el estado y sus accesos, y las fases unidas por una línea. Solo la actual lleva requisitos y botones, con «RESET FASE» aparte. En estrecho, el panel va encima. Se ve bien en los dos temas y de 1920 a 360.",
  },
  {
    id: "FI14",
    titulo: "Al abrir, la fase actual a la vista",
    criterio:
      "Al abrir una solicitud, su panel se desplaza solo hasta centrar la fase actual, sin mover la página ni quitar el foco del título.",
  },
  {
    id: "HI01",
    titulo: "Fases terminadas y tiempos",
    criterio:
      "La línea de fases las enseña en su orden, diciendo si cada una está terminada, es la actual o no se ha alcanzado. La lupa de las terminadas enseña inicio, fin, total, quién las cerró y los ciclos. «Ver Tiempos» abre el tiempo de cada estado.",
  },
  {
    id: "HI02",
    titulo: "Rechazos de Calidad y sus cambios",
    criterio:
      "Salen todos, del más reciente al más antiguo. El título dice cuántos tienen cambios, cada uno lo dice también, y «Ver cambios» enseña campo, antes, después, persona y fecha. Los ilegibles lo explican.",
  },
  {
    id: "HI03",
    titulo: "Envíos al RAC",
    criterio:
      "De la última vuelta a la primera, con su resultado, fechas, persona y comentarios. Sin envíos ni rechazos, lo dice.",
  },
  {
    id: "HI04",
    titulo: "Historial con el teclado",
    criterio:
      "Cada parte y «Ver cambios» reciben el foco, anuncian si están abiertos y cambian con Intro o Espacio. Lo abierto en una solicitud no queda abierto en otra. En estrecho, las partes empiezan cerradas.",
  },
  {
    id: "HI05",
    titulo: "Historial en los dos temas y de 1920 a 360",
    criterio:
      "Todo abierto y con textos largos, sale en tablas donde caben y, en estrecho, en fichas con el nombre de cada dato. No hay desplazamiento horizontal en ningún tema.",
  },
  {
    id: "PE01",
    titulo: "Columnas de las peticiones",
    criterio:
      "Calidad ve todas las peticiones, de la más reciente a la más antigua, con las ocho columnas del Access y sus nombres. Resultado y vínculo van con palabras, sin solicitud dice «Pendiente» y lo que falta, «N/A». El expediente de cada fila enlaza con su ficha.",
  },
  {
    id: "PE02",
    titulo: "Cada filtro de las peticiones por separado",
    criterio:
      "Sub-suministrador, expediente, alta desde y hasta (con ese día incluido), resultado, vinculación y responsable de calidad dejan solo las suyas, y la dirección lleva solo ese filtro.",
  },
  {
    id: "PE03",
    titulo: "Filtros de peticiones combinados y quitar filtros",
    criterio:
      "Los filtros se suman, también una fecha escrita sin pulsar «Buscar». «Quitar filtros» deja la lista completa, los controles vacíos y la dirección sin parámetros.",
  },
  {
    id: "PE04",
    titulo: "Fechas incorrectas en las peticiones",
    criterio:
      "Un intervalo al revés o una fecha que no existe lo dicen junto a las fechas con el texto del Access, sin borrar lo escrito ni preguntar al servidor. Al corregirlas o quitar los filtros vuelve la lista.",
  },
  {
    id: "PE05",
    titulo: "Páginas y total de las peticiones",
    criterio:
      "Con 31 peticiones hay dos páginas de 25 y 6, y al cambiar de página el recuento recibe el foco. Cambiar un filtro vuelve a la primera, y una página que no existe lleva a la última.",
  },
  {
    id: "PE06",
    titulo: "Atrás, recargar y compartir las peticiones",
    criterio:
      "Atrás y adelante recuperan filtros y resultados, recargar los mantiene y la misma dirección los abre en otra pestaña. Los valores que no valen se descartan.",
  },
  {
    id: "PE07",
    titulo: "Peticiones para Administrador y Calidad",
    criterio:
      "El menú y la tarjeta de inicio abren la lista con todas las peticiones, y el menú marca esa entrada.",
  },
  {
    id: "PE08",
    titulo: "Peticiones para el Técnico",
    criterio:
      "El Técnico las abre desde el menú y el inicio, las ve todas, también las de expedientes ajenos, tiene todos los filtros y no puede crear ninguna.",
  },
  {
    id: "PE09",
    titulo: "Sin peticiones",
    criterio: "Dice que no hay peticiones con esos filtros, sin tabla ni páginas.",
  },
  {
    id: "PE10",
    titulo: "Carga, fallo del servidor y sesión caducada en las peticiones",
    criterio:
      "Avisa mientras busca y si fallan la lista o las opciones, y «Reintentar» las recupera. Con la sesión caducada ofrece volver a entrar.",
  },
  {
    id: "PE11",
    titulo: "Peticiones solo con teclado",
    criterio:
      "Una fecha no busca mientras se escribe: lo hace con Intro, sin perder el foco, o al salir del campo. Los demás filtros también se manejan con el teclado.",
  },
  {
    id: "PE12",
    titulo: "Peticiones en los dos temas y de 1366 a 360",
    criterio:
      "La lista se lee en los dos temas y no hay desplazamiento horizontal. Donde no caben las columnas, cada fila es una ficha con el nombre de cada dato.",
  },
  {
    id: "PE13",
    titulo: "Peticiones sin base de datos",
    criterio: "Explica una sola vez que no hay base de datos y ofrece reintentar.",
  },
  {
    id: "FP01",
    titulo: "Abrir y cerrar una petición con el ratón",
    criterio:
      "Un clic en cualquier parte de la fila abre la ficha junto a la lista, con su número y los filtros en la dirección, y le da el foco. Los filtros se recogen. Al cerrarla o ir atrás, el foco vuelve a la fila.",
  },
  {
    id: "FP02",
    titulo: "Abrir y cerrar una petición con el teclado",
    criterio: "Intro abre la ficha y el foco pasa a su título. Al cerrarla vuelve a la fila.",
  },
  {
    id: "FP03",
    titulo: "Enlace directo a una petición con cada perfil",
    criterio:
      "Los tres perfiles abren la misma ficha con su enlace, también el Técnico la de un expediente ajeno. La fila se abre en otra pestaña. Si la petición no está en la lista, al cerrarla el foco va al recuento.",
  },
  {
    id: "FP04",
    titulo: "Campos de la petición",
    criterio:
      "Salen todos los campos del Access con sus nombres, una cadena de contratación o varias en una lista numerada, el nombre del documento, «N/A» en lo que falta y el aviso de las que no tienen solicitud. Lo guardado sale como texto.",
  },
  {
    id: "FP05",
    titulo: "Solicitud vinculada a la petición",
    criterio:
      "El número lleva a la ficha de la solicitud, con cualquier perfil, y atrás vuelve a la petición. Sin solicitud dice «Pendiente» y no hay enlace.",
  },
  {
    id: "FP06",
    titulo: "Expediente de la petición",
    criterio:
      "«Ver expediente» lo abre con cada perfil, con todos los campos del Access y «N/A» en lo que falta. «Volver a la petición» y atrás vuelven a la misma ficha, con sus filtros.",
  },
  {
    id: "FP07",
    titulo: "Expediente sin permiso, que no existe o con enlace directo",
    criterio:
      "El Técnico no abre uno sin peticiones, y el aviso es el mismo que si no existiera; Administrador y Calidad sí. Con un enlace directo se ofrece ir a las peticiones.",
  },
  {
    id: "FP08",
    titulo: "Fallo de la petición, de la lista o del expediente",
    criterio:
      "Cada parte falla por su cuenta, lo dice una vez y «Reintentar» la recupera. El resto sigue.",
  },
  {
    id: "FP09",
    titulo: "Petición que no se encuentra, carga y sesión caducada",
    criterio:
      "Explica que no existe, que el número no vale o que falta su expediente, avisa mientras carga y, con la sesión caducada, lo dice una sola vez.",
  },
  {
    id: "FP10",
    titulo: "Petición y expediente sin base de datos",
    criterio: "Cada ficha explica que no hay base de datos.",
  },
  {
    id: "FP11",
    titulo: "Petición y expediente en los dos temas y de 1366 a 390",
    criterio:
      "Desde 1280 la petición sale junto a la lista; por debajo ocupa la página. Con varias cadenas y textos largos no hay desplazamiento horizontal en ningún tema.",
  },
  {
    id: "FP12",
    titulo: "Filtros de las peticiones recogidos junto a la ficha",
    criterio:
      "Con una ficha abierta, el botón «Filtros» dice cuántos hay puestos. Escape los recoge y devuelve el foco. Siguen filtrando sin cerrar la ficha.",
  },
  {
    id: "RG01",
    titulo: "Registros solo para el Administrador",
    criterio:
      "El menú y el inicio ofrecen los dos registros, dentro de «Administración», solo al Administrador. Calidad y Técnico, si escriben la dirección, ven el texto del servidor, sin filtros ni tabla.",
  },
  {
    id: "RG02",
    titulo: "Lista y detalle del registro de cambios",
    criterio:
      "Salen las ocho columnas del Access, de lo más reciente a lo más antiguo. El detalle enseña todo lo de la línea, también quién suplantaba.",
  },
  {
    id: "RG03",
    titulo: "Lista y detalle del registro de errores",
    criterio:
      "Salen las cinco columnas del Access, de lo más reciente a lo más antiguo. El detalle añade quién suplantaba, el procedimiento y el contexto, y «N/A» en lo que falta.",
  },
  {
    id: "RG04",
    titulo: "Filtros de los registros",
    criterio:
      "Cada filtro deja solo lo suyo y la dirección lleva solo ese filtro. Se suman, también lo escrito sin pulsar «Buscar». «Quitar filtros» lo deja todo vacío. Sin resultados, lo dice.",
  },
  {
    id: "RG05",
    titulo: "ID Registro no válido",
    criterio:
      "Se explica junto al campo, sin borrar lo escrito ni preguntar al servidor, también al recargar. Al corregirlo o quitar los filtros vuelve la lista.",
  },
  {
    id: "RG06",
    titulo: "Páginas y total de los registros",
    criterio:
      "Con 31 cambios hay dos páginas de 25 y 6, y al cambiar de página el recuento recibe el foco. Cambiar un filtro vuelve a la primera, y una página que no existe lleva a la última.",
  },
  {
    id: "RG07",
    titulo: "Atrás, recargar y compartir los registros",
    criterio:
      "Atrás y adelante recuperan filtros y resultados, recargar los mantiene y la misma dirección los abre en otra pestaña. Ir atrás cierra el detalle.",
  },
  {
    id: "RG08",
    titulo: "Textos largos, con HTML y saltos de línea",
    criterio:
      "La lista los corta y el detalle los enseña enteros, como texto. Se copian enteros con sus saltos de línea, el detalle sigue abierto si la lista cambia, y nada llega a la dirección, a la consola ni al almacenamiento del navegador.",
  },
  {
    id: "RG09",
    titulo: "Registros solo con teclado",
    criterio:
      "Se filtra, se abre el detalle y se recorre con el teclado. Al cerrarlo, el foco vuelve a su línea.",
  },
  {
    id: "RG10",
    titulo: "Carga, fallo del servidor y sesión caducada en los registros",
    criterio:
      "Avisa mientras busca y si fallan la lista o las opciones, y «Reintentar» las recupera. Con la sesión caducada ofrece volver a entrar.",
  },
  {
    id: "RG11",
    titulo: "Registros en los dos temas y de 1366 a 360",
    criterio:
      "La lista y el detalle se leen en los dos temas, con los valores más largos y sin desplazamiento horizontal. Donde no caben las columnas, cada línea es una ficha.",
  },
  {
    id: "RG12",
    titulo: "Registros sin base de datos",
    criterio: "Explica una sola vez que no hay base de datos y ofrece reintentar.",
  },
  {
    id: "EX01",
    titulo: "Búsqueda de expedientes solo para el Administrador",
    criterio:
      "El menú y el inicio ofrecen «Expedientes», dentro de «Administración», solo al Administrador. Calidad y Técnico, si escriben la dirección, ven el texto del servidor, sin filtros ni tabla.",
  },
  {
    id: "EX02",
    titulo: "Columnas de los expedientes",
    criterio:
      "Salen las seis columnas del Access, solo los expedientes con PECAL, del número más alto al más bajo, con un solo RAC y «N/A» en lo que falta. Lo guardado sale como texto.",
  },
  {
    id: "EX03",
    titulo: "Filtros de los expedientes",
    criterio:
      "Palabra clave, responsable de calidad y responsable técnico dejan solo los suyos, y la dirección lleva solo ese filtro. Se suman, también lo escrito sin pulsar «Buscar». «Quitar filtros» lo deja todo vacío. Sin resultados, lo dice.",
  },
  {
    id: "EX04",
    titulo: "Páginas y total de los expedientes",
    criterio:
      "Con 31 expedientes hay dos páginas de 25 y 6, y al cambiar de página el recuento recibe el foco. La ficha vuelve a la misma página. Cambiar un filtro vuelve a la primera, y una página que no existe lleva a la última.",
  },
  {
    id: "EX05",
    titulo: "Atrás, recargar y compartir los expedientes",
    criterio:
      "Atrás y adelante recuperan filtros y resultados, recargar los mantiene y la misma dirección los abre en otra pestaña. Los valores que no valen se descartan.",
  },
  {
    id: "EX06",
    titulo: "Abrir un expediente y volver a la búsqueda",
    criterio:
      "Un clic en cualquier parte de la fila abre su ficha. «Volver a la búsqueda» conserva los filtros y devuelve el foco a la fila, y atrás también conserva los filtros. Desde una petición sigue volviendo a la petición.",
  },
  {
    id: "EX07",
    titulo: "Expedientes solo con teclado",
    criterio: "Se filtra, se abre la ficha y se vuelve con el teclado, sin perder el foco.",
  },
  {
    id: "EX08",
    titulo: "Carga, fallo del servidor y sesión caducada en los expedientes",
    criterio:
      "Avisa mientras busca y si fallan la lista o las opciones, y «Reintentar» las recupera. Con la sesión caducada ofrece volver a entrar.",
  },
  {
    id: "EX09",
    titulo: "Expedientes en los dos temas y de 1366 a 360",
    criterio:
      "La lista se lee en los dos temas, con textos largos y sin desplazamiento horizontal. Donde no caben las columnas, cada fila es una ficha con el nombre de cada dato.",
  },
  {
    id: "EX10",
    titulo: "Expedientes sin base de datos",
    criterio: "Explica una sola vez que no hay base de datos y ofrece reintentar.",
  },
  {
    id: "CP01",
    titulo: "Número de tareas pendientes para Administrador y Calidad",
    criterio:
      "El menú y el inicio enseñan el número junto a «Tareas pendientes», dentro del enlace, y es el total de la lista que abre.",
  },
  {
    id: "CP02",
    titulo: "Número de tareas pendientes propias para Técnico",
    criterio:
      "Solo cuenta las suyas en desarrollo técnico, igual que su lista. Con una y con dos enseña solo el número.",
  },
  {
    id: "CP03",
    titulo: "Sin tareas pendientes no hay número",
    criterio: "Con cero, como en el Access, la entrada sale sin número y abre la lista vacía.",
  },
  {
    id: "CP04",
    titulo: "Fallo al contar las tareas pendientes",
    criterio:
      "Si no se puede contar, no sale ningún número, tampoco un cero, y la entrada abre la lista. El número vuelve al cambiar de pantalla.",
  },
  {
    id: "CP05",
    titulo: "El número se actualiza como la lista",
    criterio:
      "Cambia al pulsar «Buscar», a la vez que la lista, al cambiar de pantalla y al volver a la pestaña.",
  },
  {
    id: "CP06",
    titulo: "Tareas pendientes solo con teclado",
    criterio:
      "Con el tabulador se llega a la entrada del menú y a la del inicio, el nombre del enlace lleva el número e Intro abre la lista.",
  },
  {
    id: "CP07",
    titulo: "Número de tareas pendientes en los dos temas, a 1366 y a 390",
    criterio:
      "Con 124 pendientes, el número se lee en los dos temas junto al nombre, sin desplazamiento horizontal.",
  },
  {
    id: "AD01",
    titulo: "Adjuntos de una solicitud con cada perfil",
    criterio:
      "Los tres perfiles ven nombre, tipo, etapa y descripción, del más reciente al más antiguo, con el recuento en el título. Una etapa guardada como número enseña su estado. Lo que falta dice «N/A», uno sin nombre no se descarga y, sin adjuntos, lo dice. Lo guardado sale como texto.",
  },
  {
    id: "AD02",
    titulo: "Descargar un adjunto con cada perfil",
    criterio:
      "El fichero llega entero y con su nombre, también con tildes, espacios y signos, y la ficha sigue abierta.",
  },
  {
    id: "AD03",
    titulo: "Descargar los documentos del historial y de la petición",
    criterio:
      "Se descargan el documento de un estado, el de un envío al RAC y el original de la petición, desde la petición y desde su solicitud. Donde no hay documento no se ofrece.",
  },
  {
    id: "AD04",
    titulo: "De la solicitud a su petición",
    criterio:
      "Con cada perfil, el número lleva a la petición de la que proviene, y atrás vuelve a la solicitud.",
  },
  {
    id: "AD05",
    titulo: "Descargas que fallan",
    criterio:
      "Si falta el fichero, el adjunto ya no existe, no se puede leer, no hay carpeta, no hay conexión o la sesión ha caducado, lo dice junto al documento con el texto del servidor, sin salir de la ficha ni guardar nada. Al volver a pulsar se descarga.",
  },
  {
    id: "AD06",
    titulo: "Descargar con el teclado",
    criterio:
      "Se llega con el tabulador y se descarga con Intro. Mientras tanto lo dice, conserva el foco y otra pulsación no lo pide dos veces.",
  },
  {
    id: "AD07",
    titulo: "Adjuntos en los dos temas y de 1366 a 390",
    criterio:
      "Con nombres largos y un aviso de error no hay desplazamiento horizontal en ningún tema. Donde no caben las columnas, cada adjunto es una ficha con el nombre de cada dato.",
  },
  {
    id: "VC01",
    titulo: "«Ver como» con cada perfil de la persona vista",
    criterio:
      "La franja dice a quién se ve, que es solo lectura y quién mira. El menú, el nombre y los datos son los de esa persona: Administrador de Condor, Calidad o Técnico.",
  },
  {
    id: "VC02",
    titulo: "«Actuar como» otra persona",
    criterio:
      "La franja dice en nombre de quién se actúa, quién es de verdad y cómo se registra. No dice que sea solo lectura.",
  },
  {
    id: "VC03",
    titulo: "Volver a la sesión propia",
    criterio:
      "La franja lleva a la Lanzadera. Al terminar allí, Condor enseña la sesión propia, sin franja, también en una pestaña que ya estaba abierta.",
  },
  {
    id: "VC04",
    titulo: "La franja en todas las pantallas",
    criterio:
      "Sigue a la vista al bajar hasta el final de cada pantalla, y no tapa la ficha ni lo que recibe el foco.",
  },
  {
    id: "VC05",
    titulo: "La franja solo con teclado",
    criterio: "El tabulador llega a «Salir desde la Lanzadera», se ve el foco e Intro lo abre.",
  },
  {
    id: "VC06",
    titulo: "La franja en los dos temas, a 1366 y a 390",
    criterio:
      "Los dos modos se leen en los dos temas, también con nombres largos y sin desplazamiento horizontal.",
  },
  {
    id: "GU01",
    titulo: "El manual, desde el menú de Administración y de Calidad",
    criterio:
      "Con cada perfil, «Ayuda» del menú enseña abierta, con una sola pulsación, la guía general: los cuatro tipos, los ocho estados en su orden y el rechazo.",
  },
  {
    id: "GU02",
    titulo: "El manual, desde el menú del Técnico",
    criterio: "«Ayuda» del menú enseña la misma guía, abierta, con una sola pulsación.",
  },
  {
    id: "GU03",
    titulo: "El manual desde el inicio, solo con teclado",
    criterio:
      "Con los tres perfiles, el enlace «Ayuda» del texto de inicio la abre con Intro. Se encuentra buscando sin tildes, y se cierra y se abre con el teclado. El panel «?» del inicio también la ofrece.",
  },
  {
    id: "GU04",
    titulo: "El manual en los dos temas, a 1366 y a 390",
    criterio: "Se lee entero en los dos temas, sin desplazamiento horizontal.",
  },
  {
    id: "PD01",
    titulo: "Lo que falta se ve donde se buscaría",
    criterio:
      "Cada acción de la lista de pendientes sale en su pantalla, con cada fase en la que se ofrece, y con «Próximamente». La que tiene pantalla pintada lleva a ella; la que no, recibe el foco y al pulsarla no pide nada al servidor.",
  },
  {
    id: "PD02",
    titulo: "Lo que falta, según la fase y el perfil",
    criterio:
      "Una solicitud aprobada o rechazada solo ofrece lo suyo, y el Técnico no ve lo que el Access reserva a Calidad.",
  },
  {
    id: "PD03",
    titulo: "Todas las pantallas pendientes se ven pintadas",
    criterio:
      "Cada pantalla pendiente enseña su título, un solo aviso «Próximamente» y sus listas vacías; no deja escribir, no pide datos al servidor y cabe en 1366 y en 390, en los dos temas.",
  },
  {
    id: "PD04",
    titulo: "Cada acción pendiente lleva a su pantalla y la señala",
    criterio:
      "La pantalla nombra la acción y la señala. Por el menú y los botones se llega a las pantallas hijas, y cerrar, con el ratón o con Esc, o volver lleva a la misma ficha de la que se venía. El botón de ayuda abre la de esa pantalla.",
  },
  {
    id: "PD05",
    titulo: "El Técnico solo ve pintado lo que le toca",
    criterio:
      "Con Calidad se abren todas las pantallas; con el Técnico, solo la de los comentarios del RAC.",
  },
];
