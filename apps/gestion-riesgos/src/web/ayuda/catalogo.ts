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
      "Las pantallas aún en construcción figuran marcadas como «Próximamente» en el inicio y en el menú lateral.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "236a6475c311",
      "src/web/Menu.tsx": "0539821db685",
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
      "En las categorías «Riesgos aceptados por visar» y «Riesgos retirados por visar», con perfil de Calidad o Administrador, pulse «Visar…» para aprobar o rechazar directamente desde la bandeja sin abrir la ficha.",
      "En la categoría «Riesgos materializados por decidir», con perfil de Calidad o Administrador, pulse «Decidir NC…» para abrir el diálogo unificado y registrar si la materialización requiere vincular una no conformidad existente, no requiere NC o revocar una decisión previa.",
      "Pulse «Abrir árbol» o «Abrir ficha» en cualquier fila para ir directamente a la edición o al riesgo correspondiente.",
    ],
    contenido: [
      "Con perfil Técnico, la bandeja muestra cuatro categorías en sus proyectos autorizados: ediciones que requieren propuesta de publicación, ediciones propuestas rechazadas por Calidad, riesgos aceptados rechazados y riesgos retirados rechazados.",
      "Con perfil de Calidad o Administrador, la bandeja agrupa siete categorías: ediciones preparadas para publicar, ediciones caducadas, ediciones próximas a caducar, riesgos por retipificar, riesgos aceptados por visar, riesgos retirados por visar y riesgos materializados por decidir.",
      "Al aprobar o rechazar un visado o al guardar una decisión de no conformidad desde los diálogos modales de la bandeja, los contadores y las vistas del proyecto se actualizan automáticamente.",
    ],
    revisado: {
      "src/web/TareasPendientes.tsx": "0afb8c771f3b",
      "src/web/DecisionNcModal.tsx": "3437c808f6e4",
    },
  },
  {
    id: "buscar-gestiones-riesgo",
    titulo: "Buscar, dar de alta y eliminar gestiones de riesgo",
    resumen:
      "Cómo localizar un proyecto por expediente, jurídica o estado, exportar el listado a Excel y, para Calidad, crear o eliminar gestiones.",
    categoria: "como-hacer",
    rutas: ["/gestiones"],
    palabrasClave: [
      "gestiones",
      "buscador",
      "filtros",
      "excel",
      "ultimo proyecto",
      "nueva gestion",
      "eliminar",
    ],
    pasos: [
      "Escriba un código de expediente, nombre de proyecto, jurídica, cliente o código documental en el campo Buscar.",
      "Filtre por estado («Todas», «Activas» o «Cerradas») y pulse «Buscar» para actualizar la tabla.",
      "Pulse sobre el expediente o el nombre de cualquier fila para abrir su árbol de riesgos, o use «Exportar Excel» para descargar el listado filtrado.",
      "Con perfil de Calidad o Administrador, pulse «Nueva gestión» para dar de alta una gestión o utilice «Editar» y «Eliminar» en cada fila.",
    ],
    contenido: [
      "Si accede con perfil Técnico, el listado muestra únicamente las gestiones de riesgo de los proyectos en los que consta como responsable o autorizado.",
      "La eliminación de una gestión solicita confirmación explícita y retira de forma permanente el proyecto y sus ediciones, riesgos y planes asociados.",
      "Desde «Último proyecto» en el inicio o el menú lateral accederá directamente al árbol de la última gestión de riesgo consultada por su usuario.",
    ],
    revisado: {
      "src/web/BuscadorGestiones.tsx": "05626cc89faf",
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
    ],
    revisado: {
      "src/web/NuevaGestion.tsx": "6a6b238fc816",
    },
  },
  {
    id: "consultar-arbol-riesgos",
    titulo: "Consultar el árbol de riesgos y gestionar la edición y sus riesgos",
    resumen:
      "Navegación por los cuatro niveles jerárquicos, filtros de vista, reglas de publicabilidad, exportación a Excel, edición de metadatos, marca de última publicación, reapertura y borrado de ediciones, y gestión de riesgos, planes, acciones y priorización en la edición activa.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/arbol"],
    palabrasClave: [
      "arbol",
      "riesgos",
      "edicion",
      "mitigacion",
      "contingencia",
      "planes",
      "acciones",
      "priorizacion",
      "publicabilidad",
      "retirados",
      "excel",
      "ultima publicacion",
      "reabrir edicion",
      "eliminar edicion",
      "nuevo riesgo",
      "eliminar riesgo",
    ],
    pasos: [
      "Seleccione la edición en el desplegable superior para alternar entre la edición activa y las ediciones históricas publicadas.",
      "Explore la jerarquía de cuatro niveles (Edición › Riesgo › Plan PM/PC › Acción) con el ratón o las teclas de flecha (↑ ↓ ← →).",
      "Al seleccionar el nodo de la edición activa, pulse «Editar edición» para modificar las firmas (Elaborado, Revisado y Aprobado), la próxima publicación, la entrega a cliente o los comentarios.",
      "Si accede con perfil Técnico autorizado y la edición activa aún no está propuesta para publicación, utilice el selector «¿Es última publicación?» para activar o desactivar el modo cierre.",
      "Con perfil de Calidad o Administrador, puede reabrir la última edición publicada («Reabrir edición») o eliminar una edición activa posterior a la primera («Eliminar edición») previa confirmación explícita.",
      "Use los controles superiores del árbol para buscar texto, mostrar riesgos retirados, cambiar entre descripción y estado o filtrar solo elementos incompletos.",
      "En una edición activa y con permisos de edición, gestione riesgos («Nuevo riesgo», «Eliminar riesgo»), planes de mitigación y contingencia, sus acciones y acceda a «Priorización de riesgos».",
    ],
    contenido: [
      "En una edición publicada nunca se muestran avisos de publicabilidad: se consulta siempre en modo histórico de solo lectura. Si se trata de la última edición del proyecto, Calidad o un administrador pueden reabrirla para devolverla al estado activo y restaurar las fechas de cierre de sus acciones.",
      "La marca «¿Es última publicación?» solo puede modificarla un Técnico autorizado mientras la edición esté activa y no propuesta para publicación; en modo cierre no se exigen acciones en los planes ni priorización, y al publicar se cerrará el proyecto.",
      "En una edición activa, los avisos de publicabilidad se evalúan en su propio nivel: la edición comprueba únicamente sus evidencias obligatorias, el riesgo comprueba sus campos obligatorios y los planes de mitigación o contingencia requieren al menos una acción salvo que el riesgo esté aceptado, retirado o en modo cierre.",
      "En modo «Ver como» todas las acciones de escritura sobre la edición quedan deshabilitadas.",
      "Un riesgo solo puede eliminarse si ha nacido en la edición activa sin publicar, no procede de un riesgo de oferta y no tiene riesgos secundarios asociados. Al eliminar o modificar un riesgo se actualizan automáticamente el árbol y la bandeja de tareas pendientes.",
      "Desde el inspector del riesgo puede dar de alta planes de mitigación y contingencia si la ficha del riesgo está completa; desde cada plan puede editarlo, eliminarlo junto con sus acciones o añadir nuevas acciones con control de responsables autorizados y fechas; y desde cada acción puede editarla o eliminarla recalculando automáticamente el estado del plan.",
    ],
    revisado: {
      "src/web/ArbolRiesgos.tsx": "eab8e648a504",
      "src/web/PlanesEditor.tsx": "197bcecba86b",
    },
  },
  {
    id: "priorizar-riesgos-edicion",
    titulo: "Priorizar los riesgos activos de una edición",
    resumen:
      "Asignación de un orden único del 1 al N a todos los riesgos activos de la edición con consulta de la prioridad anterior y aviso de modo cierre.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/priorizacion"],
    palabrasClave: [
      "priorizacion",
      "prioridad",
      "orden",
      "riesgos activos",
      "edicion anterior",
      "ultima edicion",
      "cierre",
    ],
    pasos: [
      "Acceda desde el botón «Priorización de riesgos» de la cabecera o del inspector de edición del árbol de riesgos.",
      "Consulte la columna «Prioridad ed. anterior» como referencia de solo lectura y asigne un número único del 1 al total de riesgos activos (o utilice «Subir», «Bajar» y «Asignar orden secuencial»).",
      "Pulse «Guardar priorización» para registrar el orden en bloque y regresar al árbol con los riesgos ordenados por su nueva prioridad.",
    ],
    contenido: [
      "La tabla incluye todos los riesgos activos de la edición (incluidos los aceptados y materializados) y excluye los riesgos retirados. La prioridad de la edición anterior no se autorrellena nunca en la edición activa.",
      "Para guardar es obligatorio asignar un número entero único entre 1 y el número total de riesgos activos, sin huecos ni duplicados.",
      "Cuando la edición está marcada como última publicación de cierre, se muestra un aviso informativo indicando que la priorización queda dispensada al publicar y que usted puede revisar o actualizar el orden igualmente antes del cierre.",
    ],
    revisado: {
      "src/web/PriorizacionRiesgos.tsx": "a09650971699",
    },
  },
  {
    id: "alta-nuevo-riesgo",
    titulo: "Dar de alta un nuevo riesgo en la edición activa",
    resumen:
      "Formulario en tres pestañas para definir el riesgo (con o sin biblioteca y retipificación R-PR-30), calcular en vivo su valoración y establecer su estrategia de mitigación y contingencia.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/riesgos/nuevo"],
    palabrasClave: [
      "nuevo riesgo",
      "alta",
      "biblioteca",
      "retipificacion",
      "R-PR-30",
      "valoracion",
      "impacto global",
      "vulnerabilidad",
      "mitigacion",
      "contingencia",
      "riesgo principal",
    ],
    pasos: [
      "Desde el árbol de riesgos de una edición activa, pulse «Nuevo riesgo».",
      "En «1. Definición», seleccione un riesgo de biblioteca si el proyecto lo requiere (o el código R-PR-30 para redactar una descripción libre pendiente de retipificación por Calidad), indique la causa raíz, la fecha de detección, la entidad y quien lo detecta, el origen y, si procede, el riesgo principal y la priorización.",
      "En «2. Valoración», elija los niveles de plazo, coste, calidad y vulnerabilidad y compruebe en tiempo real el impacto global, la valoración resultante y si requiere plan de contingencia.",
      "En «3. Mitigación y contingencia», seleccione la estrategia de mitigación y pulse «Crear riesgo» para guardar y abrir su ficha.",
    ],
    contenido: [
      "Cuando plazo, coste y calidad coinciden en el mismo nivel (Bajo, Medio o Alto), el impacto global sube automáticamente un nivel; los extremos Muy Bajo y Muy Alto se mantienen.",
      "El selector de biblioteca muestra únicamente los riesgos tipo activos, además del código R-PR-30 para riesgos pendientes de retipificación.",
      "Si el riesgo tiene origen «Oferta», únicamente los perfiles de Calidad y Administrador pueden registrarlo. En modo «Ver como» o en ediciones publicadas o proyectos cerrados, el alta permanece deshabilitada.",
    ],
    revisado: {
      "src/web/FormularioRiesgo.tsx": "9b3240b493d9",
    },
  },
  {
    id: "consultar-ficha-completa-riesgo",
    titulo: "Consultar y editar la ficha completa de un riesgo",
    resumen:
      "Detalle completo y edición en tres pestañas de valoración, mitigación y contingencia, gestión de planes PM/PC y acciones, además de aceptación, retirada, materializaciones, anexos e histórico.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/riesgos/:riesgoId"],
    palabrasClave: [
      "ficha",
      "riesgo",
      "editar",
      "eliminar",
      "valoracion",
      "mitigacion",
      "contingencia",
      "planes",
      "acciones",
      "replanificacion",
      "retipificacion",
      "aceptacion",
      "retirada",
      "materializaciones",
      "no conformidades",
      "anexos",
      "historico",
    ],
    pasos: [
      "Desde el árbol de riesgos, seleccione un riesgo y pulse «Abrir ficha completa».",
      "Use la barra de apartados superior para desplazarse entre identificación y valoración, planes y acciones, aceptación y retirada, anexos e histórico de estados.",
      "En la edición activa y con permisos de edición, pulse «Editar riesgo» para modificar definición, valoración o mitigación en las tres pestañas y confirme con «Guardar cambios del riesgo».",
      "En «2. Planes de mitigación y contingencia», filtre por tipo (Todos, PM o PC) y utilice las acciones para dar de alta, editar o eliminar planes y sus acciones.",
      "En «3. Aceptación, retirada y materializaciones», utilice los paneles interactivos para proponer o cancelar la aceptación o retirada del riesgo, materializarlo (asociando su plan de contingencia), editar la materialización vigente o volver a habilitarlo.",
      "Con perfil de Calidad o Administrador, apruebe, rechace o deshaga visados de aceptación y retirada, o pulse «Decidir NC…» sobre una materialización registrada para indicar que no requiere no conformidad, vincular una no conformidad existente o revocar la decisión.",
    ],
    contenido: [
      "Al cambiar un riesgo marcado con el código R-PR-30 a otro código de la biblioteca, queda registrada automáticamente la fecha de retipificación y se bloquea la descripción al texto del catálogo.",
      "Solo se pueden crear o editar planes de mitigación y contingencia cuando la ficha del riesgo tiene cumplimentados todos sus datos obligatorios. El estado de cada plan se recalcula automáticamente a partir de las fechas de sus acciones (SinAcciones, Definido, Planificado, Activo o Finalizado) y las acciones con fecha fin prevista vencida sin fecha fin real se señalan para replanificación.",
      "La aceptación y la retirada requieren justificación y fecha válida no futura. Si Calidad rechaza una aceptación, deberá modificar la justificación antes de reenviarla. Al aprobar Calidad una retirada, se cierran automáticamente todas las acciones abiertas de PM y PC del riesgo; deshacer posteriormente esa aprobación devuelve el riesgo a RetiradoSinVisar sin reabrir acciones ya cerradas.",
      "Al materializar un riesgo se registra su fecha (no futura) y, si procede, el plan de contingencia asociado (preseleccionado automáticamente cuando el riesgo dispone de un único plan). Solo es editable la materialización vigente; al volver a habilitar el riesgo se recalcula su estado y queda registrado el evento de habilitación alternando en el historial cronológico. La creación directa de una nueva no conformidad desde Gestión de Riesgos no está disponible en esta fase.",
      "Cada alta, modificación, cambio de estado, materialización o eliminación actualiza la fecha y persona de último cambio y recalcula la fecha máxima de próxima publicación de la gestión.",
    ],
    revisado: {
      "src/web/FichaRiesgo.tsx": "513515ac53ef",
      "src/web/EstadosRiesgoPanel.tsx": "be00612247c9",
      "src/web/MaterializacionesPanel.tsx": "7bde8d2dea60",
      "src/web/DecisionNcModal.tsx": "3437c808f6e4",
      "src/web/PlanesEditor.tsx": "197bcecba86b",
    },
  },
  {
    id: "consultar-anexos-gestion",
    titulo: "Gestionar los anexos y evidencias de una gestión",
    resumen:
      "Alta, descarga, renombrado en línea y eliminación de documentos adjuntos por ámbito, con distintivos de evidencia UTE y de suministrador.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/anexos"],
    palabrasClave: [
      "anexos",
      "evidencia",
      "ute",
      "suministrador",
      "documentos",
      "ambito",
      "subir",
      "descargar",
      "renombrar",
      "eliminar",
    ],
    pasos: [
      "Pulse «Anexos del nodo» desde el árbol de riesgos o «Anexos» desde la ficha de un riesgo o el panel de publicación.",
      "Filtre por ámbito («Proyecto», «Edición», «Riesgo» o «Acción») o pulse «Ver todos los anexos del proyecto» para quitar el filtro del nodo actual.",
      "En una edición activa y con permisos de edición, pulse «Subir anexo», elija el ámbito (Edición, Riesgo o Acción), escriba un título único y seleccione el fichero para guardarlo.",
      "Utilice «Descargar» para obtener el fichero, «Renombrar» para actualizar su título en línea o «Eliminar» para retirarlo previa confirmación.",
    ],
    contenido: [
      "No está permitido adjuntar anexos directamente a nivel de plan: si llega desde un plan de mitigación o contingencia, seleccione la edición, un riesgo o una acción concreta.",
      "Los títulos de los anexos deben ser únicos dentro de su ámbito sin distinguir mayúsculas ni minúsculas, y el nombre del archivo en el almacén se asigna automáticamente.",
      "Las ediciones publicadas, los proyectos cerrados y el modo «Ver como» muestran el listado únicamente en solo lectura, manteniendo disponible la descarga.",
    ],
    revisado: {
      "src/web/AnexosGestion.tsx": "8db0b9cc109e",
    },
  },
  {
    id: "publicar-edicion-gestion",
    titulo: "Preparar, revisar y ejecutar la publicación de una edición",
    resumen:
      "Propuesta y retirada de publicación, rechazo con motivo y notas de Calidad, informe de publicabilidad en vivo, evidencias UTE y de suministradores, historial y ejecución definitiva de la publicación.",
    categoria: "como-hacer",
    rutas: ["/gestiones/:id/publicacion"],
    palabrasClave: [
      "publicacion",
      "proponer",
      "rechazar",
      "publicabilidad",
      "evidencia ute",
      "suministradores",
      "sincronizar",
      "notas de calidad",
      "historial",
      "ultima edicion",
      "publicar",
      "ejecutar publicacion",
      "cierre",
    ],
    pasos: [
      "Pulse «Publicación» desde la cabecera o el inspector de edición del árbol de riesgos y seleccione la edición que desea consultar.",
      "Revise la pestaña «Informe de publicabilidad» para comprobar los requisitos de edición y pulsar directamente sobre cualquier riesgo bloqueante para corregirlo en su ficha.",
      "Si el proyecto está en UTE o cuenta con suministradores, adjunte los acuerdos obligatorios desde las pestañas «Evidencia UTE» y «Suministradores» (utilizando «Sincronizar suministradores» si necesita actualizar la lista desde el expediente).",
      "En «Estado y propuesta», pulse «Proponer publicación» cuando no existan bloqueos, o «Retirar propuesta» si necesita seguir editando la edición.",
      "Con perfil de Calidad o Administrador, rechace propuestas pendientes indicando el motivo en «Estado y propuesta», registre observaciones internas en «Notas de Calidad» y consulte todos los eventos en «Historial».",
      "Con perfil de Calidad o Administrador y una propuesta técnica pendiente, pulse «Ejecutar publicación» para publicar la edición de forma definitiva y atómica.",
    ],
    contenido: [
      "La propuesta de publicación comprueba en vivo todos los requisitos de publicabilidad. Cuando la edición figura marcada como última edición de cierre, quedan dispensados los controles de priorización y de planes de mitigación y contingencia, pero se mantienen los requisitos de evidencias y valoración.",
      "La pestaña «Datos generales» muestra los firmantes vigentes del proyecto cuando la edición está activa y los firmantes congelados de la propia edición cuando ya está publicada.",
      "Las pestañas «Notas de Calidad», el rechazo de propuestas y la ejecución definitiva de la publicación están reservados a Calidad y Administración. El botón «Ejecutar publicación» solo aparece cuando la edición activa tiene una propuesta técnica pendiente y aún no está publicada.",
      "La publicación comprueba de nuevo la marca de última edición con la que se cargó la pantalla: si ha cambiado mientras tanto, se rechaza sin modificar nada. Si la edición no es publicable, se muestra el informe interactivo con los bloqueos pendientes y no se escribe ningún dato.",
      "Al publicar se guarda el informe de la edición y, en modo cierre, se cierran acciones y riesgos y se cierra la gestión de riesgo. Si la edición no es la última, se crea automáticamente la edición siguiente copiando riesgos, planes, acciones y suministradores.",
    ],
    revisado: {
      "src/web/PublicacionGestion.tsx": "6e32d5fc59b2",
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
    titulo: "Gestionar la biblioteca de riesgos",
    resumen:
      "Catálogo maestro de riesgos tipo para Calidad y Administración con búsqueda, alta con código automático R-PR-NN, edición, consulta de uso y eliminación protegida.",
    categoria: "como-hacer",
    rutas: ["/biblioteca"],
    roles: ["calidad", "administrador"],
    palabrasClave: [
      "biblioteca",
      "catalogo",
      "familias",
      "riesgos tipo",
      "activos",
      "nuevo riesgo tipo",
      "uso",
      "R-PR-30",
    ],
    pasos: [
      "Acceda desde «Biblioteca de riesgos» en la pantalla de Inicio o en el menú lateral.",
      "Escriba un texto en «Buscar», seleccione una familia o desmarque «Solo activos» para incluir riesgos inactivos y pulse «Buscar».",
      "Pulse «Nuevo riesgo tipo» para dar de alta una nueva entrada indicando familia, descripción única y estado (Activo o Inactivo); el código R-PR-NN se asigna automáticamente.",
      "En cada fila utilice «Ver uso» para comprobar en qué proyectos se referencia el código, «Editar» para actualizarlo o «Eliminar» si no está en uso ni reservado.",
    ],
    contenido: [
      "La gestión de la biblioteca de riesgos está reservada a los perfiles de Calidad y Administrador. En modo «Ver como» las acciones de alta, edición y eliminación permanecen deshabilitadas.",
      "El código reservado R-PR-30 (pendiente de retipificación) no se puede modificar ni eliminar. Tampoco se puede eliminar un riesgo tipo que esté referenciado por riesgos existentes en algún proyecto.",
      "Al marcar un riesgo tipo como «Inactivo», deja de aparecer en los selectores de alta de nuevos riesgos sin alterar los proyectos que ya lo referenciaban.",
    ],
    revisado: {
      "src/web/BibliotecaRiesgos.tsx": "499cc7c10562",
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
      "Esta pantalla está reservada a los perfiles de Calidad y Administrador. En modo «Ver como» se muestra únicamente para consulta con las acciones de escritura deshabilitadas.",
      "La creación, edición y eliminación de riesgos de oferta solo está permitida en edición 1 activa sin publicar; al marcar un riesgo para traslado se genera automáticamente el riesgo vinculado en la edición.",
      "La pestaña «Suministradores» muestra los suministradores asociados por edición, el anexo vinculado y los distintivos de «Evidencia UTE» y «Evidencia suministrador».",
    ],
    revisado: {
      "src/web/DatosProyecto.tsx": "70e217cad705",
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
      "src/web/CambiosGlobal.tsx": "34e60e0c2a1e",
    },
  },
  {
    id: "roles-y-permisos",
    titulo: "Perfiles y permisos en Gestión de Riesgos",
    resumen: "Qué ve y qué puede hacer cada perfil: Técnico, Calidad y Administrador.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "tecnico", "calidad", "administrador"],
    contenido: [
      "Un perfil Técnico puede consultar sus tareas pendientes, el último proyecto, las gestiones de riesgo autorizadas y el control de cambios.",
      "Calidad y los administradores disponen además de los datos del proyecto, el alta de nuevas gestiones de riesgo, la biblioteca de riesgos, el informe indicador y el tablero de mejoras y propuestas.",
    ],
    revisado: {
      "src/web/App.tsx": "99d6ee6bbe48",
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
    fecha: "2026-12",
    titulo: "Ciclo de vida de ediciones: metadatos, última publicación, reapertura y borrado",
    resumen:
      "Desde el nodo de edición del árbol ya es posible editar los datos de la edición activa, indicar si es la última publicación (reservado al perfil Técnico), reabrir la última edición publicada y eliminar ediciones activas posteriores a la primera con confirmación (Calidad y Administración).",
  },
  {
    fecha: "2026-12",
    titulo: "Ejecución definitiva de la publicación de una edición por Calidad",
    resumen:
      "Calidad y Administración ya pueden ejecutar la publicación de una edición con propuesta técnica pendiente: se comprueba la marca de última edición y la publicabilidad, se genera y guarda el informe, se actualizan los estados de riesgos y acciones, se registra el historial y, según corresponda, se crea la edición siguiente o se cierra la gestión de riesgo.",
  },
  {
    fecha: "2026-12",
    titulo: "Gestión completa de anexos, evidencias UTE/suministradores y panel de publicación",
    resumen:
      "Ya es posible subir, descargar, renombrar y eliminar anexos en la edición activa, gestionar las evidencias obligatorias de UTE y suministradores, consultar el informe de publicabilidad en vivo con enlaces a cada riesgo bloqueante, proponer o retirar publicaciones y, para Calidad y Administración, rechazar propuestas con motivo, guardar notas internas y revisar el historial de publicación.",
  },
  {
    fecha: "2026-12",
    titulo: "Materializaciones de riesgos y modal unificado de decisión de no conformidad",
    resumen:
      "Ya es posible materializar riesgos en la edición activa con preselección automática del plan de contingencia, editar la materialización vigente, volver a habilitar riesgos materializados con historial cronológico alternante y, para Calidad y Administración, emitir, vincular o revocar decisiones de no conformidad desde la ficha del riesgo o la bandeja de Tareas pendientes.",
  },
  {
    fecha: "2026-12",
    titulo: "Flujos de aceptación y retirada de riesgos, visado desde Tareas y CRUD de Biblioteca",
    resumen:
      "Ya es posible proponer y cancelar la aceptación o retirada de un riesgo desde su ficha, visar (aprobar, rechazar o deshacer) directamente desde la ficha o la bandeja de Tareas pendientes cerrando automáticamente acciones abiertas al aprobar retiradas, y dar de alta, editar, consultar uso y eliminar riesgos tipo en la Biblioteca de riesgos con protección de R-PR-30.",
  },
  {
    fecha: "2026-12",
    titulo: "Gestión de planes de mitigación y contingencia, acciones y priorización de riesgos",
    resumen:
      "Ya es posible dar de alta, editar y eliminar planes PM y PC y sus acciones desde el árbol y la ficha del riesgo con recálculo automático del estado del plan y validación de responsables y fechas, así como priorizar en bloque los riesgos activos de la edición.",
  },
  {
    fecha: "2026-12",
    titulo: "Alta, edición y eliminación de riesgos con valoración en vivo y retipificación",
    resumen:
      "Los usuarios autorizados ya pueden dar de alta, editar y eliminar riesgos en la edición activa desde el árbol y la ficha, con selección desde biblioteca o código R-PR-30, cálculo en vivo de impacto global y valoración, y recálculo automático de la fecha máxima de próxima publicación.",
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
  ["/", "Inicio"],
  ["/tareas", "Tareas pendientes"],
  ["/gestiones", "Gestiones de riesgo"],
  ["/gestiones/nueva", "Nueva gestión de riesgo"],
  ["/gestiones/:id/arbol", "Árbol de riesgos"],
  ["/gestiones/:id/priorizacion", "Priorización de riesgos"],
  ["/gestiones/:id/riesgos/nuevo", "Nuevo riesgo"],
  ["/gestiones/:id/riesgos/:riesgoId", "Ficha completa del riesgo"],
  ["/gestiones/:id/anexos", "Anexos de la gestión"],
  ["/gestiones/:id/publicacion", "Publicación de la edición"],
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
