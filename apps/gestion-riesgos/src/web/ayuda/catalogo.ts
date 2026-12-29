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
  sinPermiso: [],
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
      "src/web/Inicio.tsx": "cf6d5d533e03",
      "src/web/Menu.tsx": "5d54161016c7",
      "src/web/Cabecera.tsx": "42d812d5975c",
    },
  },
  {
    id: "buscar-gestiones-riesgo",
    titulo: "Buscar gestiones de riesgo y abrir el último proyecto",
    resumen:
      "Cómo localizar un proyecto por expediente, jurídica o estado y exportar el listado a Excel.",
    categoria: "como-hacer",
    rutas: ["/gestiones"],
    palabrasClave: ["gestiones", "buscador", "filtros", "excel", "ultimo proyecto"],
    pasos: [
      "Escriba un código de expediente, nombre de proyecto, jurídica, cliente o código documental en el campo Buscar.",
      "Filtre por estado («Todas», «Activas» o «Cerradas») y pulse «Buscar» para actualizar la tabla.",
      "Pulse sobre el expediente o el nombre de cualquier fila para abrir su árbol de riesgos, o use «Exportar Excel» para descargar el listado filtrado.",
    ],
    contenido: [
      "Si accede con perfil Técnico, el listado muestra únicamente las gestiones de riesgo de los proyectos en los que consta como responsable o autorizado.",
      "Desde «Último proyecto» en el inicio o el menú lateral accederá directamente al árbol de la última gestión de riesgo consultada por su usuario.",
    ],
    revisado: {
      "src/web/BuscadorGestiones.tsx": "8304deeefd4a",
      "src/web/UltimoProyecto.tsx": "f652146f348f",
    },
  },
  {
    id: "consultar-arbol-riesgos",
    titulo: "Consultar el árbol de riesgos por edición",
    resumen:
      "Navegación por los cuatro niveles jerárquicos, filtros de vista, reglas de publicabilidad y exportación a Excel.",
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
    ],
    pasos: [
      "Seleccione la edición en el desplegable superior para alternar entre la edición activa y las ediciones históricas publicadas.",
      "Explore la jerarquía de cuatro niveles (Edición › Riesgo › Plan PM/PC › Acción) con el ratón o las teclas de flecha (↑ ↓ ← →).",
      "Use los controles superiores del árbol para buscar texto, mostrar riesgos retirados, cambiar entre descripción y estado o filtrar solo elementos incompletos.",
      "Consulte en el panel derecho la ruta del nodo, los detalles completos y el histórico de estados del riesgo hasta la edición seleccionada.",
    ],
    contenido: [
      "En una edición publicada nunca se muestran avisos de publicabilidad: se consulta siempre en modo histórico de solo lectura.",
      "En una edición activa, los avisos de publicabilidad se evalúan en su propio nivel: la edición comprueba únicamente sus evidencias obligatorias, el riesgo comprueba sus campos obligatorios y los planes de mitigación o contingencia requieren al menos una acción salvo que el riesgo esté aceptado o retirado.",
      "Las acciones nunca se marcan como incompletas en el árbol; si una fecha prevista está superada, se muestra únicamente un aviso informativo en el panel de detalle.",
    ],
    revisado: {
      "src/web/ArbolRiesgos.tsx": "da20c25a657f",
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
      "Calidad y los administradores disponen además del alta de nuevas gestiones de riesgo, la biblioteca de riesgos, el informe indicador y el tablero de mejoras y propuestas.",
    ],
    revisado: {
      "src/web/App.tsx": "bf3bf186c9c3",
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
  ["/gestiones", "Gestiones de riesgo"],
  ["/gestiones/:id/arbol", "Árbol de riesgos"],
  ["/ultimo-proyecto", "Último proyecto"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaRiesgos(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Gestión de Riesgos";
}
