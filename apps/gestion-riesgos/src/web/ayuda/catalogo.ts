import {
  type ArticuloAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolRiesgos = Me["rol"];

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: ["SIN_PERMISO", "SIN_PERMISO_PROYECTO", "SIN_PERMISO_NUEVA_GESTION"],
} as const;

export const ARTICULOS_GESTION_RIESGOS: readonly ArticuloAyuda<RolRiesgos>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en Gestión de Riesgos",
    resumen: "Cómo moverse por el inicio, el menú lateral y la cabecera de la aplicación.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "lanzadera", "navegacion", "atajos"],
    pasos: [
      "Use la pantalla de Inicio o el menú lateral para ver las áreas disponibles según su perfil.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda de la pantalla actual.",
      "Pulse el selector de aplicaciones, arriba a la izquierda, para cambiar a otra aplicación o volver a la Lanzadera.",
    ],
    contenido: [
      "La pantalla de Inicio agrupa las opciones en tres áreas: «Actividad inmediata», «Gestiones y seguimiento» y, para Calidad y administradores, «Gobierno y referencia».",
      "Si al entrar tiene tareas pendientes, se abre primero la bandeja de tareas; vuelva atrás o pulse «Inicio» para ver esta pantalla.",
      "La tarjeta «Último proyecto» muestra el nombre de la última gestión de riesgo registrada para su usuario y, al pie de la pantalla, figura la versión de la aplicación.",
      "Las pantallas aún en construcción figuran marcadas como «Próximamente» en el inicio y en el menú lateral.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "a7c17e3b2c58",
      "src/web/Menu.tsx": "cbf3794819b7",
      "src/web/Cabecera.tsx": "8efa2a083488",
    },
  },
  {
    id: "consultar-tareas-pendientes",
    titulo: "Consultar la bandeja de tareas pendientes",
    resumen:
      "Seguimiento por perfil de ediciones próximas a publicar, vencimientos, visados y decisiones pendientes.",
    categoria: "como-hacer",
    rutas: ["/tareas"],
    palabrasClave: [
      "tareas",
      "pendientes",
      "caducadas",
      "publicar",
      "visado",
      "retipificar",
      "materializados",
      "rechazadas",
    ],
    pasos: [
      "Acceda desde la tarjeta «Tareas pendientes» de la pantalla de Inicio o desde el menú lateral.",
      "Si accede con perfil de Calidad o Administrador, alterne entre «Mis proyectos» y «Todos los proyectos» con el selector superior.",
      "Use las etiquetas de categoría para filtrar una bandeja concreta o consulte todas las categorías con elementos pendientes.",
      "Pulse «Abrir árbol» o «Abrir ficha» en cualquier fila para ir directamente a la edición o al riesgo correspondiente.",
    ],
    contenido: [
      "Con perfil Técnico, la bandeja muestra cuatro categorías en sus proyectos autorizados: ediciones que requieren propuesta de publicación, ediciones propuestas rechazadas por Calidad, riesgos aceptados rechazados y riesgos retirados rechazados.",
      "Con perfil de Calidad o Administrador, la bandeja agrupa siete categorías: ediciones preparadas para publicar, ediciones caducadas, ediciones próximas a caducar, riesgos por retipificar, riesgos aceptados por visar, riesgos retirados por visar y riesgos materializados por decidir.",
      "En la pantalla de Inicio y en el menú lateral se muestra un indicador con el número actual de tareas pendientes y urgentes.",
    ],
    revisado: {
      "src/web/TareasPendientes.tsx": "eb65a5d21d78",
    },
  },
  {
    id: "buscar-gestiones-riesgo",
    titulo: "Buscar, dar de alta y eliminar gestiones de riesgo",
    resumen:
      "Cómo localizar un proyecto por expediente, estado o responsable, exportar el listado a Excel y, para Calidad, crear o eliminar gestiones.",
    categoria: "como-hacer",
    rutas: ["/gestiones"],
    palabrasClave: [
      "gestiones",
      "buscador",
      "filtros",
      "responsable",
      "fecha de cierre",
      "proxima publicacion",
      "excel",
      "ultimo proyecto",
      "nueva gestion",
      "eliminar",
    ],
    pasos: [
      "Escriba un código de expediente, nombre de proyecto, jurídica, cliente o código documental en el campo Buscar.",
      "Filtre por estado («Todas», «Activas» o «Cerradas»), por responsable del expediente o por responsable de Calidad y pulse «Buscar» para actualizar la tabla.",
      "Pulse «Limpiar» para quitar todos los filtros y ver todas las gestiones disponibles para su perfil.",
      "Pulse sobre el expediente o el nombre de cualquier fila para abrir su árbol de riesgos, o use «Exportar Excel» para descargar el listado filtrado.",
      "Con perfil de Calidad o Administrador, pulse «Nueva gestión» para dar de alta una gestión o utilice «Editar» y «Eliminar» en cada fila.",
    ],
    contenido: [
      "En modo «Ver como» no puede crear, editar ni eliminar gestiones. En modo «Actuar como» sí puede, con una confirmación antes de cada cambio.",
      "Al abrir la pantalla se muestran las gestiones activas. Con perfil Técnico, además, aquellas en las que consta como responsable del expediente; con perfil de Calidad, aquellas en las que figura como responsable de Calidad.",
      "Cada lista de responsables ofrece los nombres que constan en las gestiones disponibles para su perfil; la de Calidad puede incluir a personas que ya no estén en activo.",
      "La tabla indica la última edición publicada con su fecha, la próxima publicación, el cierre previsto, la fecha de cierre y el responsable de Calidad de cada gestión.",
      "Si accede con perfil Técnico, el listado muestra únicamente las gestiones de riesgo de los proyectos en los que consta como responsable o autorizado.",
      "La eliminación de una gestión solicita confirmación explícita y retira de forma permanente el proyecto y sus ediciones, riesgos y planes asociados.",
      "Desde «Último proyecto» en el inicio o el menú lateral accederá directamente al árbol de la última gestión de riesgo consultada por su usuario.",
    ],
    revisado: {
      "src/web/BuscadorGestiones.tsx": "76f1d4fc6088",
      "src/web/UltimoProyecto.tsx": "f652146f348f",
    },
  },
  {
    id: "alta-nueva-gestion-riesgo",
    titulo: "Dar de alta una nueva gestión de riesgo",
    resumen:
      "Selección de expediente, carga automática de datos contractuales, asignación de firmas y creación de la primera edición.",
    categoria: "como-hacer",
    rutas: ["/gestiones/nueva"],
    roles: ["calidad", "administrador"],
    palabrasClave: [
      "nueva gestion",
      "alta",
      "expediente",
      "primera edicion",
      "elaborado",
      "revisado",
      "aprobado",
      "ute",
    ],
    pasos: [
      "Acceda desde «Nueva gestión de riesgo» en Inicio o el menú lateral, o pulse «Nueva gestión» en el listado de gestiones.",
      "Busque el expediente por código, título o identificador y pulse «Seleccionar» para rellenar automáticamente los datos derivados.",
      "Revise el nombre del proyecto, los indicadores «Para informes y avisos» y «En UTE», y seleccione las personas responsables de Elaborado, Revisado y Aprobado.",
      "Pulse «Guardar gestión de riesgo» para registrar el proyecto con su edición 1 y acceder directamente a su árbol de riesgos.",
    ],
    contenido: [
      "Esta pantalla está reservada a los perfiles de Calidad y Administrador. La persona que elabora no puede coincidir con la persona que revisa, y el expediente debe contar con al menos un responsable autorizado.",
      "Si el expediente ya dispone de una gestión de riesgo previa, deberá marcar «Para informes y avisos» como «No» para registrar una gestión adicional.",
      "Use el botón «Actualizar desde expediente» si necesita recargar los datos más recientes del contrato antes de guardar.",
      "En modo «Ver como» no puede registrar la gestión. En modo «Actuar como», al guardar se le pedirá que confirme en nombre de quién lo hace; si cancela, no se guarda nada y conserva los datos del formulario.",
    ],
    revisado: {
      "src/web/NuevaGestion.tsx": "92e367568bb5",
    },
  },
  {
    id: "consultar-arbol-riesgos",
    titulo: "Consultar el árbol de riesgos y gestionar la edición",
    resumen:
      "Navegación por los cuatro niveles jerárquicos, filtros de vista, edición de metadatos, marca de última publicación, reapertura y borrado de ediciones.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/arbol"],
    palabrasClave: [
      "arbol",
      "riesgos",
      "edicion",
      "mitigacion",
      "contingencia",
      "acciones",
      "publicabilidad",
      "retirados",
      "excel",
      "ultima publicacion",
      "reabrir edicion",
      "eliminar edicion",
    ],
    pasos: [
      "Seleccione la edición en el desplegable superior para alternar entre la edición activa y las ediciones históricas publicadas.",
      "Explore la jerarquía de cuatro niveles (Edición › Riesgo › Plan PM/PC › Acción) con el ratón o las teclas de flecha (↑ ↓ ← →).",
      "Al seleccionar el nodo de la edición activa, pulse «Editar edición» para modificar las firmas (Elaborado, Revisado y Aprobado), la próxima publicación, la entrega a cliente o los comentarios.",
      "Si accede con perfil Técnico autorizado y la edición activa aún no está propuesta para publicación, utilice el selector «¿Es última publicación?» para activar o desactivar el modo cierre.",
      "Con perfil de Calidad o Administrador, puede reabrir la última edición publicada («Reabrir edición») o eliminar una edición activa posterior a la primera («Eliminar edición») previa confirmación explícita.",
    ],
    contenido: [
      "En una edición publicada nunca se muestran avisos de publicabilidad: se consulta siempre en modo histórico de solo lectura. Si se trata de la última edición del proyecto, Calidad o un administrador pueden reabrirla para devolverla al estado activo y restaurar las fechas de cierre de sus acciones.",
      "La marca «¿Es última publicación?» solo puede modificarla un Técnico autorizado mientras la edición esté activa y no propuesta para publicación; en modo cierre no se exigen acciones en los planes ni priorización, y al publicar se cerrará el proyecto.",
      "En una edición activa, los avisos de publicabilidad se evalúan en su propio nivel. La edición comprueba únicamente sus evidencias obligatorias, y cada plan necesita al menos una acción, salvo que el riesgo esté aceptado o retirado.",
      "Un riesgo aparece incompleto si le faltan datos generales o prioridad, si alguno de sus planes no tiene acciones, si está pendiente de retipificar o si Calidad tiene pendiente o ha rechazado su aceptación o su retirada. Un riesgo aceptado solo necesita prioridad; uno retirado con el visto bueno de Calidad no necesita nada más.",
      "Además, todo riesgo de valoración media o inferior necesita un plan de mitigación sin finalizar. Si es alto o muy alto, necesita acciones abiertas en un plan de mitigación y un plan de contingencia sin finalizar; si está materializado, necesita acciones abiertas en ambos tipos de plan. En modo cierre no se exigen los planes, sus acciones ni la prioridad.",
      "En modo «Ver como» todas las acciones de escritura sobre la edición quedan deshabilitadas. En modo «Actuar como» puede utilizarlas y se le pedirá confirmación antes de guardar cada cambio.",
    ],
    revisado: {
      "src/web/ArbolRiesgos.tsx": "437048ad5880",
    },
  },
  {
    id: "consultar-ficha-completa-riesgo",
    titulo: "Consultar la ficha completa de un riesgo",
    resumen:
      "Detalle completo en solo lectura de valoración, planes de mitigación y contingencia, aceptación, retirada, materializaciones, anexos e histórico.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/riesgos/:riesgoId"],
    palabrasClave: [
      "ficha",
      "riesgo",
      "valoracion",
      "mitigacion",
      "contingencia",
      "aceptacion",
      "retirada",
      "materializaciones",
      "no conformidades",
      "anexos",
      "historico",
    ],
    pasos: [
      "Desde el árbol de riesgos, seleccione un riesgo y pulse «Abrir ficha completa».",
      "Use la barra de apartados superior para desplazarse entre identificación y valoración, planes y acciones, aceptación y materializaciones, anexos e histórico de estados.",
      "Pulse «Volver al árbol» para regresar a la edición seleccionada del proyecto.",
    ],
    contenido: [
      "La ficha muestra todos los atributos registrados para el riesgo en la edición consultada, incluyendo los impactos por plazo, calidad y coste, la causa raíz y el visado de aceptación o retirada por Calidad.",
      "Si existen materializaciones o no conformidades vinculadas al riesgo, figuran en el tercer apartado junto con sus fechas de registro y decisión.",
    ],
    revisado: {
      "src/web/FichaRiesgo.tsx": "4008d4f797aa",
    },
  },
  {
    id: "consultar-anexos-gestion",
    titulo: "Consultar los anexos y evidencias de una gestión",
    resumen:
      "Listado en solo lectura de los documentos adjuntos por ámbito y sus distintivos de evidencia UTE o de suministrador.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/anexos"],
    palabrasClave: ["anexos", "evidencia", "ute", "suministrador", "documentos", "ambito"],
    pasos: [
      "Pulse «Anexos del nodo» desde el árbol de riesgos o «Anexos» desde la ficha de un riesgo.",
      "Filtre por ámbito («Proyecto», «Edición», «Riesgo» o «Acción») o pulse «Ver todos los anexos del proyecto» para quitar el filtro del nodo actual.",
      "Revise en la columna de evidencias los distintivos «Evidencia UTE» y «Evidencia suministrador».",
    ],
    contenido: [
      "Cada fila muestra la fecha, el título, el nombre de archivo, el ámbito al que pertenece y el enlace directo al riesgo cuando el anexo está asociado a uno.",
      "En esta fase la consulta de anexos es de solo lectura.",
    ],
    revisado: {
      "src/web/AnexosGestion.tsx": "c6a66faec11a",
    },
  },
  {
    id: "consultar-control-cambios",
    titulo: "Consultar el control de cambios entre ediciones",
    resumen:
      "Historial en solo lectura de los cambios registrados entre ediciones de una gestión de riesgo.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/cambios"],
    palabrasClave: ["cambios", "control de cambios", "ediciones", "historial", "trazabilidad"],
    pasos: [
      "Pulse «Control de cambios» desde la cabecera del árbol de riesgos o desde la ficha de un riesgo.",
      "Revise la tabla ordenada por edición final y fecha de registro para comprobar qué campo de cada riesgo ha cambiado.",
    ],
    contenido: [
      "Cada registro indica la transición de edición (edición inicial y edición final), el riesgo afectado, el campo modificado, la descripción del cambio y la fecha de registro.",
    ],
    revisado: {
      "src/web/CambiosGestion.tsx": "9f4130f6176d",
    },
  },
  {
    id: "consultar-biblioteca-riesgos",
    titulo: "Consultar la biblioteca de riesgos",
    resumen:
      "Catálogo maestro de riesgos de referencia con búsqueda por texto, familia y filtro de elementos activos.",
    categoria: "como-hacer",
    rutas: ["/biblioteca"],
    roles: ["calidad", "administrador"],
    palabrasClave: ["biblioteca", "catalogo", "familias", "riesgos tipo", "activos"],
    pasos: [
      "Acceda desde «Biblioteca de riesgos» en la pantalla de Inicio o en el menú lateral.",
      "Escriba un texto en «Buscar», seleccione una familia o desmarque «Solo activos» para incluir riesgos inactivos y pulse «Buscar».",
    ],
    contenido: [
      "La biblioteca de riesgos está reservada a los perfiles de Calidad y Administrador.",
      "Permite localizar riesgos de referencia por código, tipo, familia o descripción en modo de solo lectura.",
    ],
    revisado: {
      "src/web/BibliotecaRiesgos.tsx": "33ebb0b7ee7f",
    },
  },
  {
    id: "consultar-datos-proyecto",
    titulo: "Gestionar los datos del proyecto y los riesgos de oferta",
    resumen:
      "Vista en cuatro pestañas reservada a Calidad y Administración para editar datos generales, recargar desde expediente, gestionar riesgos de oferta en edición 1 y consultar responsables y suministradores.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/proyecto"],
    roles: ["calidad", "administrador"],
    palabrasClave: [
      "proyecto",
      "datos generales",
      "editar",
      "responsables",
      "riesgos de oferta",
      "biblioteca",
      "suministradores",
      "evidencia",
      "trasladado",
    ],
    pasos: [
      "Desde el árbol de riesgos o desde el listado de gestiones, acceda a «Datos del proyecto».",
      "En «Datos generales», actualice los campos del proyecto o pulse «Actualizar desde expediente» y confirme con «Guardar cambios».",
      "En «Riesgos de oferta», cuando la edición activa sea la edición 1 sin publicar, utilice «Nuevo riesgo de oferta», «Editar» o «Eliminar» para gestionar los riesgos y elegir su riesgo tipo desde la biblioteca.",
      "Pulse «Ir al árbol de riesgos» para regresar a la gestión de riesgo.",
    ],
    contenido: [
      "Esta pantalla está reservada a los perfiles de Calidad y Administrador. En modo «Ver como» se muestra únicamente para consulta con las acciones de escritura deshabilitadas; en modo «Actuar como» se le pedirá confirmación antes de guardar cada cambio.",
      "Al guardar, la fecha de firma del contrato se toma del expediente solo si la gestión aún no la tiene; si el expediente tampoco la tiene, queda vacía.",
      "La creación, edición y eliminación de riesgos de oferta solo está permitida en edición 1 activa sin publicar; al marcar un riesgo para traslado se genera automáticamente el riesgo vinculado en la edición.",
      "La pestaña «Suministradores» muestra los suministradores asociados por edición, el anexo vinculado y los distintivos de «Evidencia UTE» y «Evidencia suministrador».",
    ],
    revisado: {
      "src/web/DatosProyecto.tsx": "11358db5e446",
    },
  },
  {
    id: "consultar-control-cambios-global",
    titulo: "Consultar el control de cambios global",
    resumen:
      "Registro consolidado de los cambios recientes en los planes de riesgo con búsqueda por texto y acceso directo al árbol de cada proyecto.",
    categoria: "como-hacer",
    rutas: ["/cambios"],
    palabrasClave: ["cambios", "global", "historial", "ediciones", "seguimiento", "buscar"],
    pasos: [
      "Acceda desde «Control de cambios» en la pantalla de Inicio o en el menú lateral.",
      "Escriba un texto en «Buscar» para filtrar por código de proyecto, nombre, riesgo, campo o descripción y pulse «Buscar».",
      "Pulse sobre el proyecto de cualquier fila para abrir directamente su árbol de riesgos.",
    ],
    contenido: [
      "El listado muestra hasta los 200 cambios más recientes ordenados por fecha de registro en modo de solo lectura.",
      "Si accede con perfil Técnico, únicamente se muestran los cambios correspondientes a los proyectos en los que consta como responsable o autorizado.",
    ],
    revisado: {
      "src/web/CambiosGlobal.tsx": "ed20615c8a87",
    },
  },
  {
    id: "acciones-proximamente",
    titulo: "Acciones marcadas como «Próximamente»",
    resumen:
      "Qué significan los botones con borde discontinuo y las pantallas que enseñan cómo será lo que falta.",
    categoria: "explicacion",
    rutas: ["/versiones", "/indicadores", "/gestiones/:id/publicacion", "/pantallas/:clave"],
    palabrasClave: [
      "proximamente",
      "pendiente",
      "publicacion",
      "versiones",
      "indicadores",
      "informe indicador",
    ],
    pasos: [
      "Busque la acción en la pantalla donde la haría: el menú, el listado, la ficha o el apartado sobre el que actúa.",
      "Si figura con «Próximamente», la web todavía no la realiza ni guarda nada.",
      "Si además dice «Ver la pantalla», púlsela para ver la pantalla en la que estará, con la acción señalada.",
    ],
    contenido: [
      "Cada botón se ofrece según su perfil y, cuando la pantalla lo sabe, según la situación de la edición o del riesgo.",
      "Las que no llevan a ninguna pantalla no hacen nada al pulsarlas: completan una pantalla que ya funciona u ocurrirán solas, como los avisos por correo.",
      "Una pantalla con el aviso «Próximamente» enseña cómo será: sus pestañas, campos, listas y botones. No se puede escribir en ella ni enseña datos. Solo funcionan las pestañas y los botones que abren otra pantalla; si se abre como ventana, se cierra con «Cerrar» o con la tecla Esc.",
      "«Publicación», en la cabecera del árbol, enseña la pantalla de su perfil y, debajo, reúne por apartados lo que se hará al proponer, decidir y publicar una edición. «Versiones de la aplicación» y «Informe indicador», este último para Calidad y Administración, hacen lo mismo con su contenido.",
      "«Control de cambios» muestra los cambios de los planes de riesgo, no las versiones de la aplicación.",
    ],
    revisado: {
      "src/web/PaginaPendiente.tsx": "ad69507be162",
      "src/web/pendientes/PaginaPendientes.tsx": "33e816239935",
      "src/web/pendientes/Pendientes.tsx": "fcbd835fcb6c",
    },
  },
  {
    id: "roles-y-permisos",
    titulo: "Perfiles y permisos en Gestión de Riesgos",
    resumen: "Qué ve y qué puede hacer cada perfil: Técnico, Calidad y Administrador.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "tecnico",
      "calidad",
      "administrador",
      "ver como",
      "actuar como",
    ],
    contenido: [
      "Un perfil Técnico puede consultar sus tareas pendientes, el último proyecto, las gestiones de riesgo autorizadas y el control de cambios.",
      "Calidad y los administradores disponen además de los datos del proyecto, el alta de nuevas gestiones de riesgo, la biblioteca de riesgos, el informe indicador y el tablero de mejoras y propuestas.",
      "Una persona administradora puede entrar desde la Lanzadera como otra persona. Con «Ver como» solo consulta: no puede guardar ningún cambio.",
      "Con «Actuar como» puede guardar cambios en nombre de esa persona. Antes de cada uno, la aplicación le pide que lo confirme: si pulsa «Cancelar», no se guarda nada y conserva lo que haya escrito. Queda registrado quién ha hecho el cambio y en nombre de quién.",
      "Si ve bajo la cabecera «Entorno de pruebas: los datos no son reales.», está en una instalación de pruebas: lo que consulte o cambie en ella no afecta a los datos reales.",
    ],
    revisado: {
      "src/web/App.tsx": "51c69b3a7aa6",
      "src/web/ConfirmarActuar.tsx": "aed895270b1c",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {
  "/ultimo-proyecto":
    "Ruta de redirección directa al árbol de riesgos del último proyecto consultado.",
};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Banner.tsx":
    "Franja común de aviso cuando otra persona consulta o actúa en nombre de un usuario.",
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/PaginaAyuda.tsx":
    "Contenedor del propio Centro de Ayuda; no requiere artículo dedicado.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_GESTION_RIESGOS: readonly NovedadAyuda[] = [
  {
    fecha: "2027-01",
    titulo: "Las pantallas que faltan, a la vista",
    resumen:
      "Las acciones marcadas como «Próximamente» llevan a la pantalla en la que estarán: la ficha del riesgo, los planes, la publicación, los anexos, las tareas, los indicadores y las versiones.",
  },
  {
    fecha: "2027-01",
    titulo: "Las tareas pendientes se abren al entrar",
    resumen: "Si tiene tareas pendientes, la aplicación abre la bandeja de tareas al entrar.",
  },
  {
    fecha: "2026-12",
    titulo: "Fechas en el buscador y último proyecto en Inicio",
    resumen:
      "El buscador muestra las fechas de publicación y cierre y el responsable de Calidad. Inicio indica el nombre del último proyecto y la versión de la aplicación.",
  },
  {
    fecha: "2026-12",
    titulo: "Más filtros en el buscador de gestiones",
    resumen:
      "El buscador filtra por responsable del expediente y de Calidad y empieza por sus gestiones activas.",
  },
  {
    fecha: "2026-12",
    titulo: "Ciclo de vida de ediciones: metadatos, última publicación, reapertura y borrado",
    resumen:
      "Desde el nodo de edición del árbol ya es posible editar los datos de la edición activa, indicar si es la última publicación (reservado al perfil Técnico), reabrir la última edición publicada y eliminar ediciones activas posteriores a la primera con confirmación (Calidad y Administración).",
  },
  {
    fecha: "2026-12",
    titulo: "Alta, edición y eliminación de gestiones de riesgo y riesgos de oferta",
    resumen:
      "Los perfiles de Calidad y Administrador ya pueden dar de alta nuevas gestiones desde expedientes, editar sus datos generales con recarga desde el expediente, eliminar gestiones con confirmación y gestionar los riesgos de oferta de la edición 1.",
  },
  {
    fecha: "2026-12",
    titulo: "Datos del proyecto en cuatro pestañas y control de cambios global",
    resumen:
      "Nuevas pantallas de solo lectura para consultar datos generales, responsables, riesgos de oferta y suministradores del proyecto (Calidad y Administración), así como el control de cambios global con búsqueda.",
  },
  {
    fecha: "2026-12",
    titulo: "Bandeja de tareas pendientes por perfil e indicador en Inicio",
    resumen:
      "Nueva pantalla de tareas pendientes para Técnico, Calidad y Administrador con filtros por categoría, enlaces directos y contador en tiempo real en Inicio y el menú lateral.",
  },
  {
    fecha: "2026-12",
    titulo: "Ficha completa del riesgo, anexos, control de cambios y biblioteca",
    resumen:
      "Nuevas pantallas de solo lectura para la ficha completa del riesgo, el listado de anexos con evidencias, el control de cambios y la biblioteca de riesgos.",
  },
  {
    fecha: "2026-12",
    titulo: "Buscador de gestiones y árbol de riesgos de cuatro niveles",
    resumen:
      "Nuevas pantallas de consulta de gestiones de riesgo, acceso directo al último proyecto, árbol de riesgos con inspector contextual y exportación a Excel.",
  },
  {
    fecha: "2026-12",
    titulo: "Inicio de Gestión de Riesgos y Centro de Ayuda integrado",
    resumen:
      "Estructura inicial de la aplicación web con acceso mediante pase de la Lanzadera, cabecera compartida y ayuda integrada.",
  },
];

export function soporteGestionRiesgos(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero. Indique en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníqueselo a Calidad indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/riesgos",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/gestiones/:id/publicacion", "Publicación de la edición"],
  ["/indicadores", "Informe indicador"],
  ["/versiones", "Versiones de la aplicación"],
  ["/pantallas/:clave", "Próximamente"],
  ["/", "Inicio"],
  ["/tareas", "Tareas pendientes"],
  ["/gestiones", "Gestiones de riesgo"],
  ["/gestiones/nueva", "Nueva gestión de riesgo"],
  ["/gestiones/:id/arbol", "Árbol de riesgos"],
  ["/gestiones/:id/riesgos/:riesgoId", "Ficha completa del riesgo"],
  ["/gestiones/:id/anexos", "Anexos de la gestión"],
  ["/gestiones/:id/cambios", "Control de cambios"],
  ["/gestiones/:id/proyecto", "Datos del proyecto"],
  ["/cambios", "Control de cambios"],
  ["/biblioteca", "Biblioteca de riesgos"],
  ["/ultimo-proyecto", "Último proyecto"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaRiesgos(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Gestión de Riesgos";
}
