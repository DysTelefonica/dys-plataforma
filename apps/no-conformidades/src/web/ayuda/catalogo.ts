import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolNc = Me["rol"];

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
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra.",
    ],
    contenido: [
      "En «Inicio» están los accesos a cada pantalla. En «Seguimiento» se ve cuántas tareas y cuántas no conformidades tiene pendientes. Lo que solo hacen Calidad y los administradores lo dice en el menú.",
    ],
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
    ],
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
      "Pulse el código de una no conformidad para abrir su ficha.",
      "Pulse «Exportar a Excel» o «Informe Word» para descargar todas las del resultado, no solo las de la página que ve.",
    ],
    contenido: [
      "Al entrar salen solo las abiertas y, si es técnico, solo aquellas en las que es jefe de proyecto. Si no encuentra una, quite los filtros que aparecen encima de la lista.",
    ],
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
      "«Informe Word» descarga su informe, y «Ver como página» la abre entera en otra pestaña, lista para leer o imprimir. Si está vinculada a otra, la ficha enlaza con la original.",
    ],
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
      "Si otra persona la ha cambiado mientras tanto, no se graba encima: la aplicación avisa y le deja traer esos cambios sin perder lo que ha escrito.",
      "Si sale con cambios sin grabar, la aplicación pregunta antes.",
    ],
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
      "El código se pone solo al grabar. Nace en estado «Registrada», y después se añaden las acciones, las notas y los documentos.",
      "Al salir de la ficha recién creada se avisa por correo a Calidad, si ya tiene alguna acción correctiva.",
    ],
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
      "La causa raíz, la tipología, la entidad responsable y el control de eficacia son los de la original. La original no cambia.",
    ],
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
      "Pulse el código para abrir la ficha.",
    ],
    contenido: [
      "Al entrar sale lo suyo. Quite el filtro para ver lo de todo el equipo. Las tareas se pueden exportar a Excel, y de las no conformidades de la lista se puede sacar el informe Word.",
      "A Calidad y a los administradores, el menú les dice cuántos pendientes son suyos y cuántos hay en total.",
    ],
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
    ],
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
      "En «Buscar NC auditorías» se busca entre las no conformidades de todas las auditorías.",
      "En «Nueva NC de auditoría» se registra una no conformidad, una observación o una oportunidad de mejora.",
    ],
    contenido: ["Las auditorías solo las ven Calidad y los administradores."],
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
  },
];

export const NOVEDADES_NO_CONFORMIDADES: readonly NovedadAyuda[] = [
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
