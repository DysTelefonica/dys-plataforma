import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolCondor = Me["rol"];

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [],
} as const;

const captura = (archivo: string, alt: string, pie: string): CapturaAyuda => ({
  src: `${import.meta.env.BASE_URL}ayuda-capturas/${archivo}`,
  alt,
  pie,
});

export const ARTICULOS_CONDOR: readonly ArticuloAyuda<RolCondor>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en Condor",
    resumen: "Cómo moverse por el menú lateral, el inicio y las opciones comunes de la cabecera.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "lanzadera", "navegacion", "atajos", "tema"],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de Condor con el menú lateral y las tarjetas de gestión",
        "La pantalla «Inicio», con el menú lateral según su perfil y el aviso de próximas secciones.",
      ),
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», consultar las próximas secciones disponibles para su perfil o entrar en «Ayuda».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "En «Inicio» encontrará una vista general de las próximas pantallas de trabajo de Condor adaptadas a su perfil: «Solicitudes», «Peticiones a subcontratistas», «Consultas» y «Administración».",
      "Las secciones marcadas como «Próximamente» muestran la estructura prevista de trabajo y se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "4781259253fe",
      "src/web/Menu.tsx": "8c839cf70fdf",
      "src/web/Cabecera.tsx": "0ecd22878fe3",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en Condor",
    resumen: "Qué perfiles acceden a la aplicación: Administrador, Calidad y Técnico.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "calidad",
      "tecnico",
      "lanzadera",
    ],
    contenido: [
      "El acceso a Condor se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación distingue tres perfiles: «Administrador» (acceso completo, incluida «Administración»), «Calidad» (solicitudes, «Peticiones a subcontratistas» y «Consultas») y «Técnico» (solicitudes y «Consultas»).",
      "Los tres perfiles acceden a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas».",
      "En esta primera fase, el acceso viendo o actuando como otra persona no está disponible: salga antes de ese modo en la Lanzadera para entrar en Condor.",
    ],
    revisado: {
      "src/web/App.tsx": "2e32e4da6890",
    },
  },
  {
    id: "referencia-centro-ayuda",
    titulo: "Uso del Centro de Ayuda y atajos",
    resumen: "Cómo buscar artículos, filtrar por categoría y usar el panel lateral de ayuda.",
    categoria: "referencia",
    rutas: ["/ayuda"],
    palabrasClave: ["ayuda", "buscador", "atajo", "soporte", "mejoras", "propuestas"],
    pasos: [
      "Escriba una palabra clave en el buscador de «Centro de Ayuda» para localizar guías relacionadas.",
      "Filtre por categoría («Primeros pasos», «Explicación» o «Referencia») para acotar los resultados.",
      "Pulse «?» en cualquier pantalla para abrir o cerrar el panel de ayuda contextual; si lo prefiere, puede desactivar ese atajo desde el propio panel.",
    ],
    contenido: [
      "En la parte inferior de «Centro de Ayuda» tiene acceso directo al canal de «Mejoras y propuestas» para comunicar incidencias o sugerir nuevas consultas.",
    ],
    revisado: {
      "src/web/PaginaAyuda.tsx": "775d3edd3f9d",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_CONDOR: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12",
    titulo: "Armazón inicial de Condor con ayuda integrada",
    resumen:
      "Ya dispone del acceso desde la Lanzadera, la cabecera corporativa con modo oscuro compartido, el menú adaptado por perfil y el Centro de Ayuda.",
  },
];

export function soporteCondor(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero de mejoras y propuestas indicando en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníquelo a quien administra Condor indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/condor",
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

export function etiquetaPantallaCondor(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Condor";
}
