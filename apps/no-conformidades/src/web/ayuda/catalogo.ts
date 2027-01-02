import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolNc = Me["rol"];

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [
    "SOLO_CALIDAD",
    "ALTA_SOLO_CALIDAD",
    "EDICION_SOLO_CALIDAD",
    "TIPOS_SOLO_CALIDAD",
    "INDICADORES_SOLO_CALIDAD",
  ],
} as const;

const SOLO_CALIDAD: readonly RolNc[] = ["administrador", "calidad"];

const captura = (archivo: string, alt: string, pie: string): CapturaAyuda => ({
  src: `${import.meta.env.BASE_URL}ayuda-capturas/${archivo}`,
  alt,
  pie,
});

export const ARTICULOS_NO_CONFORMIDADES: readonly ArticuloAyuda<RolNc>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en No Conformidades",
    resumen: "Cómo moverse entre las no conformidades, el seguimiento y las auditorías.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "lanzadera", "navegacion", "atajos"],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de No Conformidades con el menú lateral y accesos rápidos",
        "El inicio, con el menú y los accesos a cada pantalla.",
      ),
    ],
    pasos: [
      "Use el menú lateral para entrar en Proyectos, en Auditorías, si tiene permiso, o en Ayuda.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para ver la ayuda de la pantalla abierta.",
      "Pulse el selector de tema de la cabecera para elegir modo claro, oscuro o según el equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra.",
    ],
    contenido: [
      "En «Inicio» están los accesos a cada pantalla. En «Seguimiento» se ve cuántas tareas y cuántas no conformidades tiene pendientes. Lo que solo hacen Calidad y los administradores lo dice en el menú. Lo marcado como «Próximamente» aún no funciona.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "9898728cd5f8",
      "src/web/Menu.tsx": "ead98a2b9e44",
      "src/web/Cabecera.tsx": "09a3d8cf89cd",
      "src/web/pendientes/Pendientes.tsx": "617f06d93b44",
      "src/web/pendientes/lista.ts": "a37ea73c6a66",
    },
  },
  {
    id: "roles-y-permisos",
    titulo: "Perfiles y permisos en la aplicación",
    resumen: "Qué puede consultar y modificar cada perfil: Técnico, Calidad y Administrador.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "tecnico", "calidad", "administrador"],
    contenido: [
      "Un técnico busca y consulta las no conformidades de proyecto, sigue sus tareas y descarga los Excel y los informes. No cambia nada.",
      "Calidad y los administradores, además, dan de alta, editan y borran no conformidades, envían correos, gestionan los tipos, consultan los indicadores y trabajan con las auditorías.",
      "Si ve bajo la cabecera «Entorno de pruebas: los datos no son reales.», está en una instalación de pruebas: lo que consulte o cambie en ella no afecta a los datos reales.",
    ],
    revisado: {
      "src/web/App.tsx": "5d241a75b98b",
    },
  },
  {
    id: "buscar-nc-proyecto",
    titulo: "Buscar no conformidades de proyecto",
    resumen: "Cómo filtrar las no conformidades de proyecto y sacarlas en Excel o en Word.",
    categoria: "como-hacer",
    rutas: ["/proyecto"],
    palabrasClave: ["buscar", "filtros", "listado", "excel", "exportar", "expediente"],
    capturas: [
      captura(
        "buscar-nc-proyecto.webp",
        "Buscador de no conformidades de proyecto con barra de filtros y resultados",
        "Los filtros, el resultado y el botón para exportarlo a Excel.",
      ),
    ],
    pasos: [
      "Entre en «Buscar no conformidad», en el menú de Proyectos.",
      "Escriba o elija en los filtros. La lista cambia sola; en «Más filtros» están el código, el jefe de proyecto, el tipo y los demás.",
      "Si no recuerda el expediente, pulse «Buscar expediente» y escriba parte de su nemotécnico o de su título, o su identificador. También puede buscarlo por su responsable de Calidad.",
      "Pulse el código de una no conformidad para abrir su ficha.",
      "Pulse «Exportar a Excel» o «Informe Word» para descargar todas las del resultado, no solo las de la página que ve.",
    ],
    contenido: [
      "Al entrar salen solo las abiertas y, si es técnico, solo aquellas en las que es jefe de proyecto. Si no encuentra una, quite los filtros que aparecen encima de la lista.",
      "De una vinculada se ven el estado y el cierre de la original. Los filtros, el orden y el Excel siguen usando los que tiene ella, que pueden ser otros.",
      "El informe Word admite hasta 1.000 no conformidades; si el resultado tiene más, acote la búsqueda.",
    ],
    revisado: {
      "src/web/Buscar.tsx": "ff4da2c5d7c4",
      "src/web/BuscarFiltros.tsx": "902dcc28c509",
      "src/web/BuscarExpediente.tsx": "08096f3b6534",
      "src/web/ListaBusqueda.tsx": "6034d8ef5423",
      "src/web/ExportarExcel.tsx": "2a9c201d2354",
    },
  },
  {
    id: "consultar-ficha-proyecto",
    titulo: "Consultar una ficha de no conformidad",
    resumen: "Qué hay en cada pestaña de la ficha.",
    categoria: "referencia",
    rutas: ["/proyecto/:id"],
    palabrasClave: [
      "ficha",
      "detalle",
      "acciones",
      "eficacia",
      "notas",
      "documentos",
      "vinculadas",
    ],
    capturas: [
      captura(
        "ficha-proyecto.webp",
        "Ficha completa de una no conformidad de proyecto con secciones de datos, acciones y eficacia",
        "La ficha, con sus pestañas.",
      ),
    ],
    contenido: [
      "La ficha tiene varias pestañas: los datos generales, las acciones correctivas con sus tareas, el control de eficacia, las replanificaciones, las notas y los documentos.",
      "El estado y las fechas de cierre se calculan solos, a partir de las tareas y del control de eficacia.",
      "En «General» están los riesgos asociados. A Calidad y a los administradores se les avisa de los retirados y de los que no son de la última edición del expediente, que es la última entre todos sus proyectos. Con «Ver los riesgos del expediente» ven los de esa edición y cuáles están asociados. Una vinculada tiene los suyos, no los de la original. Elegirlos o quitarlos llegará próximamente.",
      "«Informe Word» descarga su informe, y «Ver como página» la abre entera en otra pestaña, lista para leer o imprimir.",
      "Si está vinculada a otra, la ficha enlaza con la original y enseña lo que esta tiene ahora: su estado, sus fechas de cierre, sus acciones y tareas, el control de eficacia, las notas y los documentos. Todo eso se cambia en la original; desde la vinculada solo se pueden añadir documentos a sus tareas, que se guardan en la original y no se admiten si está borrada. Con la original borrada, la ficha lo dice y enseña el estado que tendría si no lo estuviera. El informe Word y «Ver como página» llevan las acciones que se copiaron al crearla.",
    ],
    revisado: {
      "src/web/Ficha.tsx": "0ce9095c5bb3",
      "src/web/FichaPartes.tsx": "11353147b987",
      "src/web/RiesgosExpediente.tsx": "08156c68ae4a",
      "src/web/VerPagina.tsx": "1a4cd3e53f2f",
    },
  },
  {
    id: "editar-ficha-proyecto",
    titulo: "Editar una ficha de proyecto",
    resumen: "Cómo cambiar los datos, las acciones, el control de eficacia y los documentos.",
    categoria: "como-hacer",
    rutas: ["/proyecto/:id", "/proyecto/:id/editar"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["editar", "modificar", "guardar", "correo", "avisos", "conflicto"],
    pasos: [
      "En la ficha, pulse «Editar» para cambiar los datos generales, y después «Grabar».",
      "Las acciones, las tareas, el control de eficacia, las notas y los documentos se cambian en su propia pestaña, sin pulsar «Editar».",
      "Para mandar la no conformidad por correo, pulse «Enviar por correo».",
    ],
    contenido: [
      "Para dejar sin planificar una tarea que no está terminada, quite a la vez su inicio y su fin previsto: vuelve a «Registrada».",
      "Si otra persona la ha cambiado mientras tanto, no se graba encima: la aplicación avisa y le deja traer esos cambios sin perder lo que ha escrito.",
      "Si sale con cambios sin grabar, la aplicación pregunta antes.",
    ],
    revisado: {
      "src/web/Edicion.tsx": "51e3aec5fa63",
      "src/web/EdicionAcciones.tsx": "198826f94f77",
      "src/web/EdicionDocumentos.tsx": "2ea71d4c8c40",
      "src/web/EdicionEficacia.tsx": "95cf6aea6c1c",
      "src/web/EdicionNotas.tsx": "be154cca50a8",
      "src/web/EnviarCorreo.tsx": "1507ad8c63e7",
      "src/web/BorrarNc.tsx": "31e335568762",
    },
  },
  {
    id: "alta-nc-proyecto",
    titulo: "Dar de alta una nueva no conformidad de proyecto",
    resumen: "Qué hace falta para registrar una no conformidad de proyecto.",
    categoria: "como-hacer",
    rutas: ["/nueva"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["alta", "nueva", "crear", "registrar", "expediente", "responsables"],
    capturas: [
      captura(
        "alta-nc-proyecto.webp",
        "Formulario de alta de una nueva no conformidad de proyecto",
        "El alta: el expediente, la tipología y los responsables.",
      ),
    ],
    pasos: [
      "Entre en «Nueva no conformidad», en el menú de Proyectos.",
      "Busque el expediente y elíjalo.",
      "Rellene los datos marcados con un asterisco, que son obligatorios, y pulse «Grabar».",
    ],
    contenido: [
      "El código se pone solo al grabar. Nace en estado «Registrada», y después se añaden las acciones, las notas y los documentos. Elegir los riesgos asociados llegará próximamente.",
      "Al salir de la ficha recién creada se avisa por correo a Calidad, si ya tiene alguna acción correctiva.",
    ],
    revisado: {
      "src/web/Nueva.tsx": "6d30f32d1125",
      "src/web/NuevaExpediente.tsx": "c4cf9031cceb",
      "src/web/NuevaSecciones.tsx": "4173d94213d2",
      "src/web/AvisoDeAlta.tsx": "091e41daf98a",
    },
  },
  {
    id: "crear-nc-vinculada",
    titulo: "Crear una no conformidad vinculada",
    resumen: "Cómo registrar en otro expediente una no conformidad que ya existe.",
    categoria: "como-hacer",
    rutas: ["/proyecto/:id/vinculada"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["vinculada", "relacionada", "enlazada", "origen", "trazabilidad"],
    pasos: [
      "Abra la ficha de la original y pulse «Alta NC vinculada».",
      "Elija el expediente y revise la descripción, que viene de la original y se puede cambiar.",
      "Pulse «Grabar».",
    ],
    contenido: [
      "La causa raíz, la tipología, la entidad responsable, las acciones con sus tareas y el control de eficacia son los de la original: si cambian allí, la vinculada enseña lo nuevo. La original no cambia.",
      "También se puede vincular a una borrada: se avisa antes de grabar. La nueva no nace borrada.",
    ],
    revisado: {
      "src/web/Vinculada.tsx": "a3adb9a9672c",
    },
  },
  {
    id: "seguimiento-proyecto",
    titulo: "Usar el seguimiento de proyecto",
    resumen: "Cómo ver lo que tiene pendiente y lo que está fuera de plazo.",
    categoria: "como-hacer",
    rutas: ["/seguimiento"],
    palabrasClave: ["seguimiento", "pendientes", "bandeja", "vencimiento", "tareas"],
    capturas: [
      captura(
        "seguimiento-proyecto.webp",
        "Seguimiento de proyecto con sus tareas pendientes",
        "Las tareas pendientes, con su plazo.",
      ),
    ],
    pasos: [
      "Entre en «Seguimiento», en el menú de Proyectos.",
      "En «Tareas» están las que hay que atender o replanificar; en «Revisión de estados», las no conformidades que hay que revisar.",
      "Para ver solo un expediente, elíjalo en su filtro o pulse «Buscar expediente» y escriba parte de su nemotécnico o de su título.",
      "Pulse el código para abrir la ficha.",
    ],
    contenido: [
      "Al entrar sale lo suyo. Quite el filtro para ver lo de todo el equipo. Las tareas se pueden exportar a Excel, y de las no conformidades de la lista se puede sacar el informe Word (hasta 1.000 no conformidades).",
      "Una tarea que vence hoy ya sale entre las pendientes, como «Pendiente de replanificar». En las demás vistas y en su ficha sigue activa hasta que acabe el día.",
      "A Calidad y a los administradores, el menú les dice cuántos pendientes son suyos y cuántos hay en total.",
      "Los avisos por correo de las tareas próximas a caducar se ven debajo de la lista, marcados como «Próximamente».",
    ],
    revisado: {
      "src/web/Seguimiento.tsx": "d901b20a114c",
      "src/web/AvisoRevisar.tsx": "9f786efb4bec",
    },
  },
  {
    id: "seguimiento-auditorias",
    titulo: "Seguimiento de no conformidades de auditoría",
    resumen: "Cómo ver lo pendiente de las no conformidades de auditoría.",
    categoria: "como-hacer",
    rutas: ["/seguimiento-auditorias"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["seguimiento", "auditorias", "desviaciones", "evidencias", "plazos"],
    pasos: [
      "Entre en «Seguimiento», en el menú de Auditorías.",
      "En «Tareas» están las que hay que atender o replanificar; en «Revisión de estados», las no conformidades que hay que revisar.",
      "Pulse la auditoría y el número para abrir la ficha.",
    ],
    contenido: [
      "Solo lo ven Calidad y los administradores. Al entrar sale lo suyo; quite el filtro para ver lo de todos.",
      "Una tarea que vence hoy ya sale entre las pendientes, como «Pendiente de replanificar». En las demás vistas y en su ficha sigue activa hasta que acabe el día.",
    ],
    revisado: {
      "src/web/Seguimiento.tsx": "d901b20a114c",
    },
  },
  {
    id: "gestion-auditorias",
    titulo: "Consultar y dar de alta auditorías",
    resumen: "Cómo buscar auditorías, darlas de alta y trabajar con sus no conformidades.",
    categoria: "como-hacer",
    rutas: [
      "/auditorias",
      "/nueva-auditoria",
      "/auditorias/:id/documentos",
      "/nc-auditoria",
      "/nueva-nc-auditoria",
      "/nc-auditoria/:id",
      "/nc-auditoria/:id/editar",
    ],
    roles: SOLO_CALIDAD,
    palabrasClave: ["auditorias", "interna", "externa", "documentos", "nc auditoria"],
    capturas: [
      captura(
        "auditorias.webp",
        "Listado y gestión de auditorías internas y externas",
        "Las auditorías, con sus documentos y sus no conformidades.",
      ),
    ],
    pasos: [
      "En «Buscar auditorías» están todas, con sus documentos y cuántas no conformidades tiene cada una. Para añadir otra, pulse «Nueva auditoría».",
      "En «Buscar NC auditorías» se busca entre las no conformidades de todas las auditorías. Al entrar salen las abiertas de las que usted es responsable de implantación; quite los filtros para ver las demás.",
      "En «Nueva NC de auditoría» se registra una no conformidad, una observación o una oportunidad de mejora.",
    ],
    contenido: [
      "Las auditorías solo las ven Calidad y los administradores.",
      "Los documentos de una auditoría nueva se añaden después de grabarla, desde la lista. Adjuntarlos antes de grabar llegará próximamente.",
      "Al cambiar el tipo de una no conformidad se conserva su número. Si en la auditoría ya hay otra de ese tipo con ese número, se le ofrece el siguiente libre y no se graba nada hasta que usted lo confirme. Sus ficheros pasan a la carpeta del número nuevo; si falta alguno o no se puede quitar de la de antes, se le dice al grabar.",
      "Si dice que no requiere acciones correctivas, no se le pueden añadir ni cambiar; las que ya tuviera se siguen viendo.",
      "En una borrada se pueden cambiar la nota, el control de eficacia y los documentos de sus tareas, añadir o eliminar acciones y tareas, y añadirle documentos; la aplicación pide que lo confirme y sigue borrada. Para lo demás, habilítela.",
      "El único documento de una tarea terminada se puede eliminar: la aplicación pregunta otra vez y queda en el historial de la tarea.",
      "El responsable de una acción o de una tarea puede ser uno de la lista u otro escrito a mano. El seguimiento va por el responsable de implantación de la no conformidad, no por este.",
      "Para dejar sin planificar una tarea que no está terminada, quite a la vez su inicio y su fin previsto: vuelve a «Registrada».",
      "Tanto desde el listado de «Buscar NC auditorías» (hasta 1.000 registros) como desde la ficha de cada no conformidad se puede descargar el «Informe Word».",
    ],
    revisado: {
      "src/web/Auditorias.tsx": "317d2dd406ba",
      "src/web/AuditoriaVentanas.tsx": "07c0ea0569df",
      "src/web/AuditoriaDocumentos.tsx": "267815dd9bd6",
      "src/web/BuscarNcAuditoria.tsx": "2060a99ad6f0",
      "src/web/NuevaNcAuditoria.tsx": "462594c04c9f",
      "src/web/FichaNcAuditoria.tsx": "d38944f381f8",
      "src/web/EdicionNcAuditoria.tsx": "a31dabfd8143",
      "src/web/NcAuditoriaSecciones.tsx": "dc8b52b6731b",
    },
  },
  {
    id: "gestion-tipos",
    titulo: "Gestionar tipos de no conformidad",
    resumen: "Cómo añadir, renombrar y eliminar las tipologías de proyecto.",
    categoria: "referencia",
    rutas: ["/tipos"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["tipos", "tipologias", "catalogo", "mantenimiento"],
    contenido: [
      "Los tipos de esta pantalla son los que se eligen en «Tipología» en las no conformidades de proyecto.",
      "La lista dice cuántas usan cada uno, contando las borradas. Uno que se usa no se puede eliminar, pero sí cambiar de nombre.",
    ],
    revisado: {
      "src/web/Tipos.tsx": "c63ef10dea16",
    },
  },
  {
    id: "informe-indicadores",
    titulo: "Consultar el informe de indicadores semestrales",
    resumen: "Qué cuenta cada indicador y cómo descargar su Excel.",
    categoria: "explicacion",
    rutas: ["/indicadores"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["indicadores", "semestre", "informe", "excel", "exportar", "metricas"],
    capturas: [
      captura(
        "indicadores.webp",
        "Informe de indicadores semestrales de proyecto con opción de exportación a Excel",
        "Los cuatro indicadores del semestre y la descarga de su Excel.",
      ),
    ],
    pasos: [
      "Entre en «Informe indicador», en el menú de Proyectos.",
      "Elija el año y el semestre, y pulse «Calcular».",
      "Pulse «Descargar Excel» en un indicador para ver las no conformidades que cuenta.",
    ],
    contenido: [
      "Son cuatro: abiertas en el periodo, replanificadas, abiertas durante el periodo y con riesgo asociado. Una misma no conformidad puede contar en varios. Las borradas no cuentan.",
    ],
    revisado: {
      "src/web/Indicadores.tsx": "ed6c026cbdb6",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Banner.tsx":
    "Franja común de aviso cuando otra persona consulta o actúa en nombre de un usuario.",
  "src/web/BuscarTabla.tsx":
    "Primitivas compartidas de tabla y etiquetas de estado usadas por varias pantallas.",
  "src/web/CampoFichero.tsx": "Control auxiliar reutilizable de selección de ficheros adjuntos.",
  "src/web/Carga.tsx": "Indicador genérico de carga y error de red compartido entre pantallas.",
  "src/web/Detalle.tsx":
    "Auxiliar genérico de carga de detalle de fichas sin flujo editorial propio.",
  "src/web/Dialogo.tsx":
    "Contenedor modal reutilizable compartido por varios formularios y confirmaciones.",
  "src/web/FichaEditable.tsx":
    "Marco compartido de estado de edición y solo lectura reutilizado en fichas y ventanas.",
  "src/web/Formulario.tsx": "Auxiliar genérico de envío de formularios y control de concurrencia.",
  "src/web/Hecho.tsx":
    "Aviso transitorio de confirmación tras grabar cambios en cualquier pantalla.",
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/NuevaCampos.tsx":
    "Controles auxiliares de campos de formulario compartidos por altas y ediciones.",
  "src/web/NuevaMarco.tsx": "Marco visual común de mensajes de validación en formularios.",
  "src/web/PaginaAyuda.tsx":
    "Contenedor del propio Centro de Ayuda; no requiere artículo dedicado.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/SinGrabar.tsx": "Diálogo transversal de confirmación al salir con cambios sin grabar.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_NO_CONFORMIDADES: readonly NovedadAyuda[] = [
  {
    fecha: "2027-01",
    titulo: "Lo que falta, a la vista",
    resumen:
      "Las acciones de No Conformidades que faltan se ven ya en su sitio, marcadas como «Próximamente».",
  },
  {
    fecha: "2026-12",
    titulo: "Ayuda contextual y Centro de Ayuda integrado",
    resumen:
      "Pulse la interrogación de la cabecera para ver la ayuda de la pantalla abierta, o entre en «Ayuda» en el menú para verla toda.",
  },
];

export function soporteNoConformidades(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, propóngala en el tablero. Diga en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, dígaselo a Calidad. Cuente en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/nc",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Inicio"],
  ["/proyecto", "Buscar no conformidad"],
  ["/proyecto/:id", "Ficha de no conformidad"],
  ["/proyecto/:id/editar", "Edición de no conformidad"],
  ["/proyecto/:id/vinculada", "Nueva no conformidad vinculada"],
  ["/nueva", "Nueva no conformidad"],
  ["/seguimiento", "Seguimiento de proyecto"],
  ["/seguimiento-auditorias", "Seguimiento de auditorías"],
  ["/auditorias", "Buscar auditorías"],
  ["/nueva-auditoria", "Nueva auditoría"],
  ["/auditorias/:id/documentos", "Documentos de auditoría"],
  ["/nc-auditoria", "Buscar NC auditorías"],
  ["/nueva-nc-auditoria", "Nueva NC de auditoría"],
  ["/nc-auditoria/:id", "Ficha de NC de auditoría"],
  ["/nc-auditoria/:id/editar", "Edición de NC de auditoría"],
  ["/tipos", "Tipos de no conformidad"],
  ["/indicadores", "Indicadores de proyecto"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaNc(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "No Conformidades";
}
