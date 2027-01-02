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
    id: "MA07",
    titulo: "Aviso de entorno de pruebas en todas las páginas",
    criterio:
      "Con el entorno marcado como de pruebas, Inicio, Buscador y Ayuda dicen que los datos no son reales, también al bajar, a 390 y a 1366; sin la marca no aparece.",
  },
  {
    id: "MU01",
    titulo: "Menú lateral y tarjetas activas de las cuatro secciones de Consulta",
    criterio:
      "Muestra Inicio, las cuatro secciones de Consulta como enlaces activos sin «Próximamente», Ayuda y módulos comunes. Lo que falta está en su propio apartado.",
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
    id: "ES01",
    titulo: "Alta de nuevo registro desde el buscador en modal y persistencia tras recarga",
    criterio:
      "Desde el buscador abre el modal de alta en modo claro y oscuro, crea un registro tipado con campos obligatorios y específicos, redirige a la ficha con aviso y persiste tras recargar.",
  },
  {
    id: "ES02",
    titulo:
      "Edición en sitio en ficha (Opción A) con panel contextual visible, modo oscuro y móvil",
    criterio:
      "Al pulsar Editar en la ficha el panel contextual permanece visible a la izquierda del formulario en sitio (claro, oscuro y móvil 390 px) y los cambios persisten tras recargar.",
  },
  {
    id: "ES03",
    titulo: "Copia literal de registro en modal sin prefijos ni adjuntos ni relaciones",
    criterio:
      "Copiar registro precarga el asunto exacto sin prefijos ni dependencias, muestra aviso informativo y crea un nuevo registro con distinto ID, mismos datos y 0 adjuntos y 0 relaciones.",
  },
  {
    id: "ES04",
    titulo:
      "Baja de un registro con sus adjuntos y relaciones de una vez, tras confirmar los recuentos",
    criterio:
      "Muestra cuántos adjuntos y relaciones se eliminarán con el registro; si han cambiado, no elimina nada (409) y muestra los nuevos; al confirmarlos lo elimina todo (204) y el registro relacionado sigue existiendo sin la relación.",
  },
  {
    id: "ES05",
    titulo: "Validación de formulario y tope legacy de 255 caracteres en notas de Buzón TE",
    criterio:
      "El alta vacía exige asunto, fecha principal y al menos una entidad jurídica, y Buzón TE aplica el contador y tope de 255 caracteres en notas tanto en cliente como en servidor.",
  },
  {
    id: "ES06",
    titulo: "Suplantación en modo «Ver como» (solo lectura) y modo «Actuar como» con confirmación",
    criterio:
      "En modo ver oculta los botones de escritura y muestra distintivo de solo lectura; en modo actuar bloquea el envío hasta marcar la confirmación explícita y envía X-Confirmar-Actuar: 1.",
  },
  {
    id: "ES07",
    titulo: "Editar un campo no altera los demás y sin cambios no se guarda nada",
    criterio:
      "Un registro con una entidad jurídica vacía, hora en las fechas, espacios y saltos de línea muestra marcada la entidad vacía; guardar sin cambios lo dice y no escribe; al cambiar solo el asunto, el resto queda igual en la base.",
  },
  {
    id: "ES08",
    titulo: "Valores ya usados como sugerencia en la ficha y en la búsqueda avanzada",
    criterio:
      "El alta y el filtro por tipo sugieren los valores ya usados de las columnas de texto con desplegable, admiten uno nuevo y, tras guardarlo, también lo sugieren; el filtro sigue buscando por una parte del valor.",
  },
  {
    id: "ES09",
    titulo: "Pregunta antes de salir de un formulario con cambios sin guardar",
    criterio:
      "Con cambios en edición, copia o alta, Cancelar, Escape, clic fuera, la X y cambiar de página preguntan, y recargar lo pregunta el navegador; «Seguir editando» conserva lo escrito, «Salir sin guardar» no guarda y «Guardar» valida, guarda y sigue a la página pedida; sin cambios o tras guardar no se pregunta.",
  },
  {
    id: "ES12",
    titulo: "Sin usuario de red no se guarda, y se dice por qué",
    criterio:
      "Quien no tiene usuario de red ve al crear y al editar un mensaje que dice qué hacer; no se escribe nada y lo que ha escrito sigue en el formulario.",
  },
  {
    id: "FA01",
    titulo: "Subir y descargar adjunto desde el panel izquierdo de la ficha",
    criterio:
      "Sube un PDF desde el panel izquierdo (modales claro y oscuro), muestra el código en almacén (<IDTipo>_<IDAdjunto>.pdf), descarga los mismos bytes exactos y detecta duplicados (aviso y 409).",
  },
  {
    id: "FA02",
    titulo: "Quitar un adjunto desde el panel izquierdo",
    criterio:
      "Al quitar el adjunto desde el panel izquierdo (204) desaparece de la ficha y el registro se elimina después sin adjuntos ni relaciones (204).",
  },
  {
    id: "FA03",
    titulo: "Añadir relación desde el panel izquierdo de la ficha mediante modal buscador",
    criterio:
      "Busca un registro certificado desde el modal, crea el vínculo (201), lo muestra en el panel izquierdo tras recargar y marca «Ya relacionado» al reabrir el buscador.",
  },
  {
    id: "FA04",
    titulo: "Añadir y quitar relación desde Registros con relaciones (/relaciones)",
    criterio:
      "En la vista dividida de /relaciones muestra «Añadir relación» y «Quitar» en el panel de detalle, permite añadir y quitar vínculos (201/204) y actualiza la vista.",
  },
  {
    id: "FA05",
    titulo: "Panel izquierdo con acciones de Fase 3 en modo oscuro y móvil (390 px)",
    criterio:
      "Mantiene el panel contextual a la izquierda de los datos en escritorio y renderiza sin desbordamiento horizontal en modo oscuro y móvil de 390 px.",
  },
  {
    id: "FA06",
    titulo: "Suplantación «Ver como» y «Actuar como» en relaciones y adjuntos",
    criterio:
      "En modo ver oculta los botones de escritura en ficha y /relaciones y rechaza POST/DELETE con 403; en modo actuar exige confirmación explícita y envía X-Confirmar-Actuar: 1.",
  },
  {
    id: "FA07",
    titulo: "Subir varios adjuntos a la vez y reintentar solo el que falla",
    criterio:
      "Admite varios archivos en varias veces y arrastrándolos, indica en su fila el que está vacío, repetido o supera 50 MB sin parar los demás; mientras suben no se sale de la página, y si el servidor rechaza uno sigue con el resto y al reintentar no repite los ya subidos. Al quitar uno el foco pasa a otro, soltar un archivo fuera de la zona no abre nada y con muchos archivos la cabecera y los botones siguen a la vista.",
  },
  {
    id: "FA08",
    titulo: "Subida con el servidor ocupado por otras tres",
    criterio:
      "Con tres archivos a medio recibir, el modal dice que se están subiendo otros y que no se ha guardado, conserva el archivo elegido y, cuando termina una, se sube al pulsar «Reintentar».",
  },
  {
    id: "FA09",
    titulo: "Subida sin respuesta del servidor",
    criterio:
      "Con un 502 de la puerta, el modal dice que no se sabe si el archivo se ha guardado y qué hacer; si además han pasado 5 minutos, dice que la subida ha tardado demasiado.",
  },
  {
    id: "CP01",
    titulo: "Elegir el tipo de registro en su catálogo",
    criterio:
      "Desde el menú se abre la búsqueda avanzada y su catálogo muestra los 21 tipos con su descripción; se filtra, se vuelven a ver todos y el elegido queda como filtro, también en el buscador unificado.",
  },
  {
    id: "CP02",
    titulo: "Quitar un filtro o vaciar todos los criterios",
    criterio:
      "Cada filtro aplicado se quita por separado y el listado cambia; «Limpiar» vacía de una vez los criterios de la búsqueda avanzada.",
  },
  {
    id: "CP03",
    titulo: "Alta, adjunto, copia y baja desde el buscador",
    criterio:
      "El alta toma el tipo del filtro, sugiere los valores usados y da el número; el adjunto se abre desde la vista rápida; la copia no lo lleva, y ambos registros se eliminan.",
  },
  {
    id: "CP04",
    titulo: "Relacionar un registro y quitar la relación",
    criterio:
      "Se busca el otro registro por tipo y texto, se quita el texto para ver todos los del tipo, se vincula y después se quita la relación sin borrar ninguno.",
  },
  {
    id: "CP05",
    titulo: "Editar un registro y volver al listado",
    criterio:
      "Al salir con cambios pregunta y los guarda; al volver al listado, este ya muestra el asunto nuevo.",
  },
  {
    id: "CP06",
    titulo: "Las mismas acciones desde la búsqueda avanzada",
    criterio:
      "Desde los resultados de un tipo: alta con sugerencias, ficha, adjunto, relaciones, exportación, copia y baja.",
  },
  {
    id: "CP07",
    titulo: "Volver a contar los anexos y abrir un relacionado",
    criterio:
      "La comprobación de anexos se repite al pedirla, y desde «Registros con relaciones» se abre la ficha de un relacionado.",
  },
  {
    id: "TI01",
    titulo: "Búsqueda avanzada de cada uno de los 21 tipos",
    criterio: "Cada tipo muestra sus propios filtros y solo sus registros.",
  },
  {
    id: "TI02",
    titulo: "Ficha de cada uno de los 21 tipos",
    criterio: "Cada tipo muestra sus propios datos, al consultar y al editar.",
  },
  {
    id: "PD01",
    titulo: "Las acciones pendientes se ven en su sitio, con «Próximamente»",
    criterio:
      "Cada acción que falta está en la pantalla donde se usará, recibe el foco y no hace nada; no se desborda en 1366 ni en 390. También se ve en tema oscuro.",
  },
  {
    id: "PD02",
    titulo: "Una acción pendiente solo se ve donde corresponde",
    criterio:
      "La fecha de hoy no se anuncia en los tipos que no la tienen, y elegir adjuntos antes de guardar, solo en un alta o una copia.",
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
