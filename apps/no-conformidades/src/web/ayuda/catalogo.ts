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
    resumen: "Cómo moverse entre proyectos, seguimiento, auditorías y el menú lateral.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "lanzadera", "navegacion", "atajos"],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de No Conformidades con el menú lateral y accesos rápidos",
        "Pantalla principal con el menú de navegación y los accesos directos según tu perfil.",
      ),
    ],
    pasos: [
      "Usa el menú lateral izquierdo para entrar en Proyectos, Auditorías (si tu perfil lo permite) o Ayuda.",
      "Pulsa el icono de interrogación en la cabecera o la tecla ? para ver ayuda de la pantalla abierta.",
      "Utiliza el botón de cambio de aplicación en la esquina superior izquierda para volver a la Lanzadera o abrir otra aplicación.",
    ],
    contenido: [
      "La pantalla de inicio agrupa los accesos rápidos disponibles para tu perfil. Las opciones que no corresponden a tu perfil aparecen indicadas o se ocultan automáticamente.",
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
      "El perfil Técnico puede buscar no conformidades de proyecto, consultar sus fichas y revisar su bandeja de seguimiento.",
      "Los perfiles de Calidad y Administrador pueden además dar de alta y editar no conformidades de proyecto, crear vinculadas, gestionar tipos, consultar indicadores y trabajar en el área completa de auditorías.",
    ],
  },
  {
    id: "buscar-nc-proyecto",
    titulo: "Buscar no conformidades de proyecto",
    resumen:
      "Cómo filtrar por código, expediente, estado, tipología o responsable y exportar a Excel.",
    categoria: "como-hacer",
    rutas: ["/proyecto"],
    palabrasClave: ["buscar", "filtros", "listado", "excel", "exportar", "expediente"],
    capturas: [
      captura(
        "buscar-nc-proyecto.webp",
        "Buscador de no conformidades de proyecto con barra de filtros y resultados",
        "Filtros combinables y exportación a Excel desde el listado de no conformidades.",
      ),
    ],
    pasos: [
      "Abre «Proyectos → Buscar no conformidad» en el men�� lateral.",
      "Combina los filtros disponibles (código, expediente, estado, responsable o fechas) y ejecuta la búsqueda.",
      "Pulsa sobre cualquier fila para abrir su ficha completa o utiliza el botón de exportación para descargar el listado en Excel.",
    ],
    contenido: [
      "Los filtros vacíos no restringen la búsqueda. Si no encuentras una ficha reciente, comprueba que no quede un filtro de estado o de fechas activo.",
    ],
  },
  {
    id: "consultar-ficha-proyecto",
    titulo: "Consultar una ficha de no conformidad",
    resumen:
      "Estructura de la ficha: datos generales, acciones, control de eficacia, notas y documentos.",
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
        "Vista de ficha con los bloques de datos generales, acciones correctoras y control de eficacia.",
      ),
    ],
    contenido: [
      "Cada ficha reúne los datos del expediente, la descripción de la desviación, los responsables asignados, las acciones definidas, el control de eficacia, las notas de seguimiento y los documentos adjuntos.",
      "Si la ficha pertenece a una cadena de no conformidades relacionadas, verás los enlaces directos a la ficha origen y a sus vinculadas.",
    ],
  },
  {
    id: "editar-ficha-proyecto",
    titulo: "Editar una ficha de proyecto",
    resumen: "Cómo actualizar datos, acciones, eficacia, documentos y avisos por correo.",
    categoria: "como-hacer",
    rutas: ["/proyecto/:id", "/proyecto/:id/editar"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["editar", "modificar", "guardar", "correo", "avisos", "conflicto"],
    pasos: [
      "Desde la ficha de la no conformidad, pulsa «Editar» para activar el formulario.",
      "Actualiza los campos necesarios, las acciones correctoras, el control de eficacia o los documentos.",
      "Pulsa «Guardar» para confirmar los cambios; si otra persona ha modificado la ficha mientras la editabas, la aplicación te avisará antes de sobrescribir.",
    ],
    contenido: [
      "Solo Calidad y los administradores pueden modificar fichas existentes. Si sales sin guardar con cambios pendientes, se mostrará un aviso de confirmación.",
    ],
  },
  {
    id: "alta-nc-proyecto",
    titulo: "Dar de alta una nueva no conformidad de proyecto",
    resumen: "Requisitos mínimos para registrar una NC nueva con su expediente y responsables.",
    categoria: "como-hacer",
    rutas: ["/nueva"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["alta", "nueva", "crear", "registrar", "expediente", "responsables"],
    capturas: [
      captura(
        "alta-nc-proyecto.webp",
        "Formulario de alta de una nueva no conformidad de proyecto",
        "Formulario de alta con selección de expediente, tipología y responsables.",
      ),
    ],
    pasos: [
      "Entra en «Proyectos → Nueva no conformidad».",
      "Selecciona o busca el expediente asociado y completa la descripción, la tipología y los responsables.",
      "Revisa las fechas previstas y guarda el registro para generar automáticamente el código de la no conformidad.",
    ],
    contenido: [
      "Una vez creada, la ficha queda disponible de inmediato en la búsqueda y en las bandejas de seguimiento de las personas responsables.",
    ],
  },
  {
    id: "crear-nc-vinculada",
    titulo: "Crear una no conformidad vinculada",
    resumen:
      "Cómo abrir una nueva NC enlazada a otra existente conservando el contexto del expediente.",
    categoria: "como-hacer",
    rutas: ["/proyecto/:id/vinculada"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["vinculada", "relacionada", "enlazada", "origen", "trazabilidad"],
    pasos: [
      "Abre la ficha de la no conformidad origen y pulsa «Crear vinculada».",
      "Comprueba los datos heredados del expediente y completa la descripción y responsables de la nueva desviación.",
      "Guarda para dejar ambas fichas enlazadas entre sí.",
    ],
    contenido: [
      "Las vinculadas permiten seguir por separado desviaciones relacionadas sin perder la trazabilidad con la no conformidad original.",
    ],
  },
  {
    id: "seguimiento-proyecto",
    titulo: "Usar la bandeja de seguimiento de proyecto",
    resumen: "Cómo revisar tus fichas pendientes y priorizar las acciones próximas a vencer.",
    categoria: "como-hacer",
    rutas: ["/seguimiento"],
    palabrasClave: ["seguimiento", "pendientes", "bandeja", "vencimiento", "tareas"],
    capturas: [
      captura(
        "seguimiento-proyecto.webp",
        "Bandeja de seguimiento de no conformidades de proyecto con tareas pendientes",
        "Bandeja de seguimiento para controlar plazos y acciones pendientes.",
      ),
    ],
    pasos: [
      "Abre «Proyectos → Seguimiento» desde el menú lateral.",
      "Revisa la lista de no conformidades pendientes asignadas y filtra según tu necesidad.",
      "Pulsa en cada registro para abrir su ficha y consultar o actualizar el estado.",
    ],
    contenido: [
      "El contador del menú lateral muestra tus pendientes propios frente al total activo para perfiles de Calidad y administración.",
    ],
  },
  {
    id: "seguimiento-auditorias",
    titulo: "Seguimiento de no conformidades de auditoría",
    resumen: "Control de desviaciones abiertas derivadas de auditorías internas y externas.",
    categoria: "como-hacer",
    rutas: ["/seguimiento-auditorias"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["seguimiento", "auditorias", "desviaciones", "evidencias", "plazos"],
    pasos: [
      "Entra en «Auditorías → Seguimiento».",
      "Revisa las no conformidades de auditoría pendientes y su fecha límite.",
      "Accede a cada ficha para comprobar acciones correctoras y evidencias de cierre.",
    ],
    contenido: [
      "Esta bandeja es exclusiva de Calidad y administradores y agrupa todas las desviaciones de auditoría aún abiertas.",
    ],
  },
  {
    id: "gestion-auditorias",
    titulo: "Consultar y dar de alta auditorías",
    resumen:
      "Cómo localizar auditorías internas o externas, crear nuevas y gestionar sus documentos.",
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
        "Área de auditorías con búsqueda, documentos adjuntos y no conformidades asociadas.",
      ),
    ],
    pasos: [
      "Usa «Auditorías → Buscar auditorías» para consultar el listado o «Nueva auditoría» para registrar una nueva.",
      "Desde cada auditoría puedes abrir sus documentos adjuntos o dar de alta una no conformidad de auditoría asociada.",
      "Para localizar desviaciones concretas de auditoría, utiliza «Buscar NC auditorías».",
    ],
    contenido: ["Toda el área de auditorías está restringida a Calidad y administradores."],
  },
  {
    id: "gestion-tipos",
    titulo: "Gestionar tipos de no conformidad",
    resumen: "Mantenimiento del catálogo de tipologías disponibles en los formularios de proyecto.",
    categoria: "referencia",
    rutas: ["/tipos"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["tipos", "tipologias", "catalogo", "mantenimiento"],
    contenido: [
      "Los tipos definidos en esta pantalla son los que aparecen en el selector de «Tipología» al dar de alta o editar no conformidades de proyecto.",
      "Antes de desactivar o renombrar un tipo, comprueba su uso para mantener la coherencia de los informes semestrales.",
    ],
  },
  {
    id: "informe-indicadores",
    titulo: "Consultar el informe de indicadores semestrales",
    resumen:
      "Cómo interpretar los cuatro indicadores de proyecto por semestre y descargar su Excel.",
    categoria: "explicacion",
    rutas: ["/indicadores"],
    roles: SOLO_CALIDAD,
    palabrasClave: ["indicadores", "semestre", "informe", "excel", "exportar", "metricas"],
    capturas: [
      captura(
        "indicadores.webp",
        "Informe de indicadores semestrales de proyecto con opción de exportación a Excel",
        "Resumen de los cuatro indicadores semestrales y descarga del fichero Excel.",
      ),
    ],
    pasos: [
      "Abre «Proyectos → Informe indicador».",
      "Elige el año y el semestre que deseas consultar.",
      "Revisa los cuatro indicadores calculados y pulsa en exportar si necesitas el fichero Excel para seguimiento.",
    ],
    contenido: [
      "Los indicadores se calculan directamente sobre los registros consolidados del semestre seleccionado.",
    ],
  },
];

export const NOVEDADES_NO_CONFORMIDADES: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12",
    titulo: "Ayuda contextual y Centro de Ayuda integrado",
    resumen:
      "Ya puedes consultar guías de la pantalla actual pulsando ? en la cabecera o explorar el catálogo completo desde el menú lateral.",
  },
];

export function soporteNoConformidades(tablero: boolean): SoporteAyuda {
  return {
    canal: "Panel de tareas e incidencias",
    indicaciones:
      "Para registrar una incidencia o una mejora, ábrela en el panel de tareas indicando la aplicación, tu perfil y la pantalla consultada.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/nc",
            texto: "Registrar incidencia en el panel de tareas",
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
