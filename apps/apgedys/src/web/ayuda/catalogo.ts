import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolApgedys = Me["rol"];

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

export const ARTICULOS_APGEDYS: readonly ArticuloAyuda<RolApgedys>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en APGEDYS",
    resumen: "Cómo moverse por el menú lateral unificado, el inicio y la cabecera corporativa.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: [
      "inicio",
      "menu lateral",
      "ambito tecnico",
      "ambito economico",
      "lanzadera",
      "navegacion",
      "tema",
    ],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de APGEDYS con el menú lateral unificado y los ámbitos técnico y económico",
        "La pantalla «Inicio», con los bloques «Ámbito técnico», «Ámbito económico» y «Plataforma».",
      ),
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», consultar las áreas previstas en «Ámbito técnico» y «Ámbito económico» o acceder al bloque «Plataforma». Puede plegarlo a una barra de iconos con el botón situado junto al título «Menú».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "APGEDYS reúne en una única interfaz web las áreas de «Ámbito técnico» (DPDs, facturación y visado técnico, expedientes, ofertas, visado documental, consultas, informes y anexos técnicos) y de «Ámbito económico» (proyectos y pedidos, cestas, condicionamientos y adjudicación, facturación, pagos NoDYS, GTV, suministradores, provisiones y tareas).",
      "En esta fase inicial de solo lectura, las entradas marcadas como «Próximamente» muestran la estructura unificada y se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "e8d4950bd11d",
      "src/web/Menu.tsx": "1127781fad9e",
      "src/web/Cabecera.tsx": "0524b42575bf",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en APGEDYS",
    resumen:
      "Qué perfiles acceden a la aplicación unificada: Administrador, Calidad, Economía, Secretaría y Técnico.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "calidad",
      "economia",
      "secretaria",
      "tecnico",
      "lanzadera",
    ],
    contenido: [
      "El acceso a APGEDYS se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación reconoce cinco perfiles: «Administrador», «Calidad», «Economía», «Secretaría» y «Técnico». Todos consultan la aplicación unificada; las futuras operaciones de edición y visado quedarán acotadas a la capacidad de cada perfil.",
      "Todos los perfiles autorizados acceden a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas» en el bloque «Plataforma».",
      "En esta primera fase, el acceso viendo o actuando como otra persona no está disponible: salga antes de ese modo en la Lanzadera para entrar en APGEDYS.",
    ],
    revisado: {
      "src/web/App.tsx": "ae9371e9c679",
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
      "src/web/PaginaAyuda.tsx": "8e1d31755933",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_APGEDYS: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12",
    titulo: "Armazón inicial de APGEDYS con ayuda integrada",
    resumen:
      "Ya dispone del acceso desde la Lanzadera, la cabecera corporativa con modo oscuro compartido, el menú lateral unificado de los ámbitos técnico y económico y el Centro de Ayuda.",
  },
];

export function soporteApgedys(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero de mejoras y propuestas indicando en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníquelo a quien administra APGEDYS indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/apgedys",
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

export function etiquetaPantallaApgedys(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "APGEDYS";
}
