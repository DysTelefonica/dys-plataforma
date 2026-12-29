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
    id: "roles-y-permisos",
    titulo: "Perfiles y permisos en Gestión de Riesgos",
    resumen: "Qué ve y qué puede hacer cada perfil: Técnico, Calidad y Administrador.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "tecnico", "calidad", "administrador"],
    contenido: [
      "Un perfil Técnico puede consultar sus tareas pendientes, el último proyecto, las gestiones de riesgo y el control de cambios.",
      "Calidad y los administradores disponen además del alta de nuevas gestiones de riesgo, la biblioteca de riesgos, el informe indicador y el tablero de mejoras y propuestas.",
    ],
    revisado: {
      "src/web/App.tsx": "b8541f466505",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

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
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaRiesgos(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Gestión de Riesgos";
}
